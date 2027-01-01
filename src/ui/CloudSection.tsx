import { useEffect, useState } from 'react';
import { dateOfISO, fmtShort } from '../core/dates';
import type { CloudSettings } from '../core/types';
import { parseBackup } from '../data/backup';
import {
  authToken,
  decodeRecoveryCode,
  encodeRecoveryCode,
  fetchBackup,
  generateSecret,
  listBackups,
  pushBackup,
  setupSql,
  thisDevice,
  type BackupVersion,
} from '../data/cloud';
import { sendSiriTest } from '../data/siri';
import { useStore } from '../state/store';

/** Online-Sicherung und Siri über Supabase: Einrichtung, Status, Wiederherstellen */
export function CloudSection() {
  const { data, updateSettings, replaceAll, refreshSiri, showToast, cloudStatus, backupNow } = useStore();
  const cloud = data.settings.cloud;
  const connected = !!(cloud?.url && cloud.anonKey && cloud.secret);
  const [url, setUrl] = useState(cloud?.url ?? '');
  const [key, setKey] = useState(cloud?.anonKey ?? '');
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<'new' | 'code'>('new');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [versions, setVersions] = useState<BackupVersion[] | null>(null);
  // Vorbereitet, damit Kopieren sofort beim Tippen passiert (Safari auf dem iPhone verlangt das)
  const [sql, setSql] = useState('');
  const [siriKey, setSiriKey] = useState('');
  /** Beim Verbinden per Code: online und auf dem Gerät liegen Daten, du entscheidest */
  const [choice, setChoice] = useState<{ c: CloudSettings; latest: BackupVersion } | null>(null);

  useEffect(() => {
    if (!cloud?.secret) {
      updateSettings({ cloud: { url: cloud?.url ?? '', anonKey: cloud?.anonKey ?? '', secret: generateSecret() } });
      return;
    }
    setupSql(cloud.secret).then(setSql);
    authToken(cloud.secret).then(setSiriKey);
  }, [cloud?.secret]); // eslint-disable-line react-hooks/exhaustive-deps

  // Kopieren: erst der klassische Weg (klappt fast überall sofort beim Tippen), dann die neue
  // Zwischenablage-Schnittstelle, und wenn beides blockiert ist, ein Textfeld zum selbst Kopieren.
  const [manual, setManual] = useState<{ what: string; text: string } | null>(null);
  const copy = (text: string, what: string) => {
    if (legacyCopy(text)) {
      setManual(null);
      showToast(`${what} kopiert.`);
      return;
    }
    if (!navigator.clipboard?.writeText) return setManual({ what, text });
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setManual(null);
        showToast(`${what} kopiert.`);
      })
      .catch(() => setManual({ what, text }));
  };
  const manualBox = manual && (
    <div className="panel stack">
      <div>
        Automatisches Kopieren ist in diesem Browser blockiert. Tippe ins Feld, markiere alles (<strong>Strg+A</strong> bzw. lange drücken → „Alles auswählen“) und kopiere es (<strong>Strg+C</strong>).
      </div>
      <textarea className="code" readOnly value={manual.text} rows={6} onFocus={(e) => e.currentTarget.select()} style={{ width: '100%', resize: 'vertical' }} />
      <button className="btn small" onClick={() => setManual(null)} style={{ justifySelf: 'start' }}>
        Schließen
      </button>
    </div>
  );

  const hasLocalData = data.items.length + data.goals.length + data.completions.length > 0;
  const fail = (e: unknown) => setStatus(`Das hat nicht geklappt: ${(e as Error).message}`);

  /** Schritt 1: SQL kopieren (enthält nur den Hash des Schlüssels) */
  const copySql = () => sql && copy(sql, 'SQL');

  /** Wiederherstellen aus einer Online-Sicherung (ohne Angabe: die neueste) */
  const restore = async (c: CloudSettings, v?: BackupVersion) => {
    const json = await fetchBackup(c, v);
    if (!json) return false;
    // Den bisherigen Stand dieses Geräts vorher in einer eigenen Ablage sichern, damit nichts verloren geht
    if (hasLocalData) {
      const dev = thisDevice();
      await pushBackup(c, data, { id: `${dev.id}-vorher`, name: `${dev.name} (vor dem Laden)` });
    }
    const parsed = parseBackup(json);
    await replaceAll({ ...parsed, settings: { ...parsed.settings, cloud: c } });
    return true;
  };

  /** Neu verbinden: prüft, ob das SQL ausgeführt wurde, dann erste Sicherung */
  const connect = async () => {
    if (!cloud?.secret) return setStatus('Bitte zuerst Schritt 1: SQL kopieren und in Supabase ausführen.');
    const c: CloudSettings = { url: url.trim(), anonKey: key.trim(), secret: cloud.secret };
    setBusy(true);
    setStatus('Verbinde …');
    try {
      const existing = await listBackups(c);
      await updateSettings({ cloud: c });
      if (existing.length && !hasLocalData) {
        await restore(c);
        setStatus('Verbunden. Deine Online-Sicherung wurde geladen.');
      } else {
        await backupNow();
        setStatus('Verbunden. Ab jetzt wird automatisch gesichert. Kopiere jetzt deinen Sicherungscode und lege ihn sicher ab.');
      }
      setShowCode(true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  /** Auf einem neuen Gerät: Sicherungscode eingeben und Daten holen */
  const connectWithCode = async () => {
    setBusy(true);
    setStatus('Prüfe den Sicherungscode …');
    try {
      const c = decodeRecoveryCode(code);
      const existing = await listBackups(c);
      if (!existing.length) {
        await updateSettings({ cloud: c });
        await backupNow();
        setStatus('Verbunden. Online lag noch keine Sicherung, ab jetzt wird automatisch gesichert.');
        return;
      }
      // Online liegt schon etwas: immer nachfragen, nie ungefragt laden
      setChoice({ c, latest: existing[0] });
      setStatus('');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const loadVersions = async () => {
    if (!cloud) return;
    try {
      setVersions(await listBackups(cloud));
    } catch (e) {
      fail(e);
    }
  };

  /** Auswahl beim Verbinden per Code */
  const chooseOnline = async () => {
    if (!choice) return;
    setBusy(true);
    try {
      await restore(choice.c, choice.latest);
      setStatus(`Fertig. Die Sicherung vom ${fmtShort(choice.latest.day)} (${choice.latest.device_name ?? 'Gerät'}) ist geladen.`);
      setChoice(null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const chooseLocal = async () => {
    if (!choice) return;
    setBusy(true);
    try {
      await updateSettings({ cloud: choice.c });
      await backupNow();
      setStatus('Verbunden. Die Daten von diesem Gerät werden ab jetzt automatisch gesichert.');
      setChoice(null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const restoreVersion = async (v: BackupVersion) => {
    if (!cloud) return;
    const label = `${v.device_name ?? 'Gerät'}, ${fmtShort(v.day)}`;
    if (!window.confirm(`Die Sicherung „${label}“ laden? Der aktuelle Stand auf diesem Gerät wird ersetzt.`)) return;
    setBusy(true);
    try {
      await restore(cloud, v);
      showToast(`Sicherung „${label}“ geladen.`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const testSiri = async () => {
    if (!cloud) return;
    setStatus('Teste Siri …');
    try {
      await sendSiriTest(cloud);
      const n = await refreshSiri();
      setStatus(n > 0 ? 'Siri-Anbindung funktioniert. Die Aufgabe „Test vom Planer“ ist eingeplant, du kannst sie löschen.' : 'Gesendet, aber nichts abgeholt.');
    } catch (e) {
      fail(e);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Online-Sicherung auf diesem Gerät ausschalten? Die Sicherungen online bleiben erhalten. Mit deinem Sicherungscode kommst du wieder dran.')) return;
    await updateSettings({ cloud: undefined });
    setStatus('');
  };

  const lastOk = cloudStatus.lastOk;

  if (connected) {
    return (
      <div className="section">
        <div className="section-title">Online-Sicherung und Siri</div>
        <div className="stack">
          <div className="banner calm" style={{ margin: 0 }}>
            <strong>Automatisch aktiv.</strong> Nach jeder Änderung wird verschlüsselt gesichert, die letzten 30 Tage bleiben erhalten.
            <div className="subtle" style={{ marginTop: 4 }}>
              {lastOk ? `Zuletzt gesichert: ${fmtShort(dateOfISO(lastOk))}, ${lastOk.slice(11, 16)} Uhr` : 'Auf diesem Gerät noch nicht gesichert.'}
              {cloudStatus.error ? ` · Letzter Versuch: ${cloudStatus.error}` : ''}
            </div>
          </div>
          <button className="btn block" disabled={busy} onClick={async () => showToast((await backupNow()) ? 'Online gesichert.' : 'Sichern gerade nicht möglich.')}>
            Jetzt sichern
          </button>

          <div className="panel">
            <h3>Dein Sicherungscode</h3>
            <p className="subtle" style={{ margin: '0 0 8px' }}>
              Damit holst du deine Daten auf ein neues Gerät oder nach dem Löschen der App zurück. Lege ihn sicher ab, z. B. in der iPhone-App „Passwörter“ oder als Notiz. Ohne den Code kann niemand die Sicherung lesen, auch du nicht.
            </p>
            {showCode && (
              <div className="code" style={{ marginBottom: 8 }}>
                {encodeRecoveryCode(cloud!)}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn small primary" onClick={() => copy(encodeRecoveryCode(cloud!), 'Sicherungscode')}>
                Code kopieren
              </button>
              <button className="btn small" onClick={() => setShowCode((x) => !x)}>
                {showCode ? 'Verbergen' : 'Anzeigen'}
              </button>
            </div>
          </div>

          <div className="panel">
            <h3>Wiederherstellen</h3>
            {versions === null ? (
              <button className="btn small" onClick={loadVersions}>
                Sicherungen anzeigen
              </button>
            ) : versions.length === 0 ? (
              <p className="subtle" style={{ margin: 0 }}>
                Noch keine Sicherung online.
              </p>
            ) : (
              <div className="list">
                {versions.map((v) => (
                  <div className="row-item" key={`${v.device_id}-${v.day}`}>
                    <div className="main">
                      <div className="t">
                        {fmtShort(v.day)} · {v.device_name ?? 'Gerät'}
                        {v.device_id === thisDevice().id ? ' (dieses Gerät)' : ''}
                      </div>
                      <div className="s">zuletzt um {new Date(v.updated_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr</div>
                    </div>
                    <button className="btn small" disabled={busy} onClick={() => restoreVersion(v)}>
                      Laden
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="panel">
            <h3>Siri</h3>
            <p className="subtle" style={{ margin: '0 0 8px' }}>
              Für den Kurzbefehl „Neuer Eintrag“ (Anleitung: SIRI-ANLEITUNG.md). Der Siri-Schlüssel kann deine Sicherung nicht entschlüsseln.
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn small" disabled={!siriKey} onClick={() => copy(siriKey, 'Siri-Schlüssel')}>
                Siri-Schlüssel kopieren
              </button>
              <button className="btn small" onClick={() => copy(cloud!.url, 'Project URL')}>
                URL kopieren
              </button>
              <button className="btn small" onClick={() => copy(cloud!.anonKey, 'API-Schlüssel')}>
                API-Schlüssel kopieren
              </button>
              <button className="btn small" onClick={testSiri}>
                Siri testen
              </button>
            </div>
          </div>
          {manualBox}
          {status && <div className="banner calm">{status}</div>}
          <button className="link-btn" onClick={disconnect} style={{ justifySelf: 'start' }}>
            Online-Sicherung auf diesem Gerät ausschalten
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="section">
      <div className="section-title">Online-Sicherung und Siri</div>
      <div className="stack">
        <p className="subtle" style={{ margin: 0 }}>
          Automatisches, verschlüsseltes Backup über dein kostenloses Supabase-Projekt. Einmal einrichten, danach musst du nichts mehr tun.
        </p>
        <div className="chips">
          <button className={`chip${mode === 'new' ? ' on' : ''}`} onClick={() => setMode('new')}>
            Neu einrichten
          </button>
          <button className={`chip${mode === 'code' ? ' on' : ''}`} onClick={() => setMode('code')}>
            Ich habe einen Sicherungscode
          </button>
        </div>
        {mode === 'new' ? (
          <>
            <div className="field">
              <span className="label">1 · SQL kopieren und in Supabase ausführen</span>
              <button className="btn small" disabled={!sql} onClick={copySql} style={{ justifySelf: 'start' }}>
                SQL kopieren
              </button>
              <p className="hint">In Supabase links „SQL Editor“ → einfügen → „Run“. Erwartet: „Success. No rows returned“.</p>
              {manualBox}
            </div>
            <div className="field">
              <label htmlFor="c-url">2 · Project URL</label>
              <input id="c-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://xxxx.supabase.co" />
              <p className="hint">Steht in Supabase ganz oben auf der Projektseite („Copy“).</p>
            </div>
            <div className="field">
              <label htmlFor="c-key">3 · API-Schlüssel (publishable oder anon public)</label>
              <input id="c-key" className="input" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sb_publishable_… oder eyJ…" />
              <p className="hint">Supabase → Project Settings → API Keys. Dieser Schlüssel ist öffentlich gedacht und bringt allein niemandem etwas.</p>
            </div>
            <button className="btn primary block" disabled={busy || !url.trim() || !key.trim()} onClick={connect}>
              Verbinden
            </button>
          </>
        ) : (
          <>
            <textarea className="textarea" value={code} onChange={(e) => setCode(e.target.value)} placeholder="PLANER1-…" style={{ minHeight: 90 }} />
            {!choice ? (
              <button className="btn primary block" disabled={busy || !code.trim()} onClick={connectWithCode}>
                Verbinden
              </button>
            ) : (
              <div className="panel stack">
                <div>
                  Online liegt eine Sicherung vom {fmtShort(choice.latest.day)} ({choice.latest.device_name ?? 'Gerät'}).
                  {hasLocalData ? ' Auf diesem Gerät sind auch Daten. Welche möchtest du behalten?' : ' Soll sie auf dieses Gerät geladen werden?'}
                </div>
                <button className="btn block" disabled={busy} onClick={chooseOnline}>
                  {hasLocalData ? 'Online-Stand laden (ersetzt dieses Gerät)' : 'Ja, laden'}
                </button>
                <button className="btn block" disabled={busy} onClick={chooseLocal}>
                  {hasLocalData ? 'Daten von diesem Gerät behalten' : 'Nein, leer starten'}
                </button>
                <p className="hint" style={{ margin: 0 }}>Keine Sorge: Die jeweils andere Sicherung bleibt online erhalten und kann später noch geladen werden.</p>
              </div>
            )}
          </>
        )}
        {status && <div className="banner calm">{status}</div>}
      </div>
    </div>
  );
}

/** Kopieren über ein unsichtbares Textfeld. Funktioniert auch dort, wo die Zwischenablage-Schnittstelle blockiert ist. */
function legacyCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.left = '0';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
