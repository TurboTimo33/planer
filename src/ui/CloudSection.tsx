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
  setupSql,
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

  useEffect(() => {
    if (!cloud?.secret) {
      updateSettings({ cloud: { url: cloud?.url ?? '', anonKey: cloud?.anonKey ?? '', secret: generateSecret() } });
      return;
    }
    setupSql(cloud.secret).then(setSql);
    authToken(cloud.secret).then(setSiriKey);
  }, [cloud?.secret]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = (text: string, what: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => showToast(`${what} kopiert.`))
      .catch(() => window.prompt(`${what} kopieren:`, text));
  };

  const hasLocalData = data.items.length + data.goals.length + data.completions.length > 0;
  const fail = (e: unknown) => setStatus(`Das hat nicht geklappt: ${(e as Error).message}`);

  /** Schritt 1: SQL kopieren (enthält nur den Hash des Schlüssels) */
  const copySql = () => sql && copy(sql, 'SQL');

  /** Wiederherstellen aus einer Online-Sicherung (ohne Tag: die neueste) */
  const restore = async (c: CloudSettings, day?: string) => {
    const json = await fetchBackup(c, day);
    if (!json) return false;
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
      if (hasLocalData && !window.confirm('Die Online-Sicherung ersetzt die Daten, die gerade auf diesem Gerät sind. Fortfahren?')) {
        setStatus('');
        return;
      }
      await restore(c);
      setStatus(`Fertig. Die Sicherung vom ${fmtShort(existing[0].day)} ist geladen.`);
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

  const restoreDay = async (day: string) => {
    if (!cloud) return;
    if (!window.confirm(`Die Sicherung vom ${fmtShort(day)} laden? Der aktuelle Stand auf diesem Gerät wird ersetzt.`)) return;
    setBusy(true);
    try {
      await restore(cloud, day);
      showToast(`Sicherung vom ${fmtShort(day)} geladen.`);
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
                  <div className="row-item" key={v.day}>
                    <div className="main">
                      <div className="t">{fmtShort(v.day)}</div>
                      <div className="s">zuletzt um {new Date(v.updated_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr</div>
                    </div>
                    <button className="btn small" disabled={busy} onClick={() => restoreDay(v.day)}>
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
            <button className="btn primary block" disabled={busy || !code.trim()} onClick={connectWithCode}>
              Daten wiederherstellen
            </button>
          </>
        )}
        {status && <div className="banner calm">{status}</div>}
      </div>
    </div>
  );
}
