import { useRef, useState } from 'react';
import { dateOfISO, diffDays, fmtShort } from '../core/dates';
import type { BlockTimes, SiriSettings } from '../core/types';
import { parseBackup, saveFile, toBackupJson } from '../data/backup';
import { generateSecret, sendSiriTest, setupSql } from '../data/siri';
import { useStore } from '../state/store';
import { Chips, Screen } from './common';
import { useNav } from './nav';

const BLOCK_ROWS: [keyof BlockTimes, string][] = [
  ['morning', 'Morgens'],
  ['lunch', 'Mittagspause'],
  ['afternoon', 'Nachmittags'],
  ['evening', 'Abends'],
];

export function SettingsView() {
  const { data, today, updateSettings, replaceAll, history, undo, stampNow, showToast } = useStore();
  const nav = useNav();
  const s = data.settings;
  const fileRef = useRef<HTMLInputElement>(null);
  const [importErr, setImportErr] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  const hours = (min: number) => String(Math.round((min / 60) * 10) / 10).replace('.', ',');
  const setHours = (key: 'budgetWeekday' | 'budgetWeekend', v: string) => {
    const n = Number(v.replace(',', '.'));
    if (!Number.isNaN(n) && n >= 0 && n <= 24) updateSettings({ [key]: Math.round(n * 60) });
  };

  const exportBackup = async () => {
    const at = stampNow();
    await saveFile(`planer-backup-${today}.json`, toBackupJson(data, at), 'application/json');
    await updateSettings({ lastBackupAt: at });
    showToast('Backup erstellt.');
  };

  const importBackup = async (file: File) => {
    setImportErr('');
    try {
      const parsed = parseBackup(await file.text());
      const ok = window.confirm(
        `Sicherung mit ${parsed.items.length} Einträgen laden? Die aktuellen Daten auf diesem Gerät werden dabei ersetzt.`,
      );
      if (!ok) return;
      await replaceAll(parsed);
      showToast('Sicherung geladen.');
    } catch (e) {
      setImportErr((e as Error).message || 'Datei konnte nicht gelesen werden.');
    }
  };

  const lastBackup = s.lastBackupAt ? `${fmtShort(dateOfISO(s.lastBackupAt))} (vor ${diffDays(dateOfISO(s.lastBackupAt), today)} Tagen)` : 'noch nie';

  return (
    <Screen title="Einstellungen" onBack={() => nav.go('now')} backLabel="Plan">
      <div className="section">
        <div className="section-title">Tagesbudget</div>
        <p className="subtle" style={{ marginTop: 0 }}>So viel Zeit verplant die App pro Tag für Aufgaben, Routinen und Termine (inkl. Wegzeit).</p>
        <div className="row2">
          <div className="field">
            <label htmlFor="s-wd">Mo–Fr (Stunden)</label>
            <input id="s-wd" className="input" inputMode="decimal" defaultValue={hours(s.budgetWeekday)} onBlur={(e) => setHours('budgetWeekday', e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="s-we">Sa–So (Stunden)</label>
            <input id="s-we" className="input" inputMode="decimal" defaultValue={hours(s.budgetWeekend)} onBlur={(e) => setHours('budgetWeekend', e.target.value)} />
          </div>
        </div>
      </div>

      <div className="section">
        <div className="section-title">Zeitfenster</div>
        {BLOCK_ROWS.map(([key, label]) => (
          <div key={key} style={{ display: 'grid', gridTemplateColumns: '1fr auto auto auto', gap: 8, alignItems: 'center', marginBottom: 8 }}>
            <span>{label}</span>
            <input className="input" type="time" value={s.blocks[key][0]} onChange={(e) => updateSettings({ blocks: { ...s.blocks, [key]: [e.target.value, s.blocks[key][1]] } })} style={{ width: 110 }} />
            <span className="subtle">bis</span>
            <input className="input" type="time" value={s.blocks[key][1]} onChange={(e) => updateSettings({ blocks: { ...s.blocks, [key]: [s.blocks[key][0], e.target.value] } })} style={{ width: 110 }} />
          </div>
        ))}
        <p className="hint">In der Mittagspause plant die App nichts ein.</p>
      </div>

      <div className="section">
        <div className="section-title">Aufgaben pro Tag</div>
        <div className="field">
          <span className="label">Höchstens so viele Aufgaben plant die App pro Tag ein (zusätzlich zum Zeitbudget)</span>
          <Chips<number> options={[[3, '3'], [5, '5'], [8, '8'], [0, 'egal, nur Zeitbudget']]} value={s.maxTasks} onChange={(v) => updateSettings({ maxTasks: v })} />
        </div>
      </div>

      <div className="section">
        <div className="section-title">Backup</div>
        <p className="subtle" style={{ marginTop: 0 }}>
          Deine Daten liegen nur auf diesem Gerät. Sichere sie regelmäßig als Datei, zum Beispiel in iCloud Drive. Letztes Backup: {lastBackup}.
        </p>
        <div className="stack">
          <button className="btn primary block" onClick={exportBackup}>
            Backup jetzt sichern
          </button>
          <button className="btn block" onClick={() => fileRef.current?.click()}>
            Backup laden …
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && importBackup(e.target.files[0])} />
          {importErr && <div className="banner">{importErr}</div>}
        </div>
        <p className="hint">Auch zum Übertragen zwischen Laptop und iPhone: hier sichern, dort laden.</p>
      </div>

      <div className="section">
        <div className="section-title">Verlauf (Rückgängig)</div>
        <p className="subtle" style={{ marginTop: 0 }}>Alles, auch Automatisches, lässt sich hier rückgängig machen.</p>
        <button className="link-btn" onClick={() => setShowHistory((x) => !x)}>
          {showHistory ? 'Ausblenden' : `Letzte Änderungen anzeigen (${history.length})`}
        </button>
        {showHistory && (
          <div className="list" style={{ marginTop: 8 }}>
            {[...history].reverse().slice(0, 30).map((h) => (
              <div className="row-item" key={h.id}>
                <div className="main">
                  <div className="t">{h.label}</div>
                  <div className="s">{h.auto ? 'automatisch · ' : ''}{fmtShort(dateOfISO(h.at))}, {h.at.slice(11, 16)}</div>
                </div>
                <button className="btn small" onClick={() => undo(h.id)}>
                  Rückgängig
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <SiriSection />

      <div className="section">
        <div className="section-title">Über</div>
        <p className="subtle" style={{ marginTop: 0 }}>
          Planer 1.0 · Keine Konten, keine Werbung, keine KI. Alles bleibt auf deinem Gerät, nur die Siri-Anbindung (optional) ist online.
        </p>
      </div>
    </Screen>
  );
}

function SiriSection() {
  const { data, updateSettings, refreshSiri, showToast } = useStore();
  const current = data.settings.siri;
  const [url, setUrl] = useState(current?.url ?? '');
  const [key, setKey] = useState(current?.anonKey ?? '');
  const [secret, setSecret] = useState(current?.secret ?? '');
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('');

  const save = async () => {
    const siri: SiriSettings = { url: url.trim(), anonKey: key.trim(), secret: secret.trim() };
    await updateSettings({ siri });
    showToast('Siri-Anbindung gespeichert.');
  };
  const test = async () => {
    setStatus('Teste …');
    try {
      const siri: SiriSettings = { url: url.trim(), anonKey: key.trim(), secret: secret.trim() };
      await updateSettings({ siri });
      await sendSiriTest(siri);
      const n = await refreshSiri();
      setStatus(n > 0 ? 'Funktioniert! Die Aufgabe „Test vom Planer“ ist jetzt eingeplant.' : 'Gesendet, aber nichts abgeholt. Stimmt der Schlüssel?');
    } catch (e) {
      setStatus(`Fehler: ${(e as Error).message.slice(0, 200)}`);
    }
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${what} kopiert.`);
    } catch {
      window.prompt(`${what} kopieren:`, text);
    }
  };

  return (
    <div className="section">
      <div className="section-title">Siri-Anbindung (optional)</div>
      <p className="subtle" style={{ marginTop: 0 }}>
        Damit „Hey Siri, neuer Eintrag“ funktioniert, braucht es einen kleinen kostenlosen Online-Speicher (Supabase). Die Schritt-für-Schritt-Anleitung steht in der Datei SIRI-ANLEITUNG.md.
        {current?.url ? ' Status: eingerichtet.' : ''}
      </p>
      <button className="link-btn" onClick={() => setOpen((o) => !o)}>
        {open ? 'Ausblenden' : current?.url ? 'Einrichtung ansehen' : 'Einrichten'}
      </button>
      {open && (
        <div className="stack" style={{ marginTop: 8 }}>
          <div className="field">
            <span className="label">1 · Geheimer Schlüssel</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="wird erzeugt" />
              <button className="btn small" onClick={() => setSecret(generateSecret())}>
                Erzeugen
              </button>
            </div>
            {secret && (
              <button className="btn small" onClick={() => copy(secret, 'Schlüssel')}>
                Schlüssel kopieren (für den Kurzbefehl)
              </button>
            )}
          </div>
          <div className="field">
            <span className="label">2 · SQL für Supabase kopieren und dort im SQL Editor ausführen</span>
            <button className="btn small" disabled={!secret} onClick={() => copy(setupSql(secret), 'SQL')}>
              SQL kopieren
            </button>
          </div>
          <div className="field">
            <label htmlFor="siri-url">3 · Project URL (Supabase → Project Settings → API)</label>
            <input id="siri-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://xxxx.supabase.co" />
          </div>
          <div className="field">
            <label htmlFor="siri-key">4 · anon public key</label>
            <input id="siri-key" className="input" value={key} onChange={(e) => setKey(e.target.value)} placeholder="eyJ…" />
          </div>
          <div className="row2">
            <button className="btn" onClick={save} disabled={!url || !key || !secret}>
              Speichern
            </button>
            <button className="btn primary" onClick={test} disabled={!url || !key || !secret}>
              Testen
            </button>
          </div>
          {status && <div className="banner calm">{status}</div>}
        </div>
      )}
    </div>
  );
}
