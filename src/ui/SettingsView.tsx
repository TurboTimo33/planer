import { useRef, useState } from 'react';
import { Sheet } from './common';
import { dateOfISO, diffDays, fmtShort } from '../core/dates';
import type { BlockTimes } from '../core/types';
import { parseBackup, saveFile, toBackupJson } from '../data/backup';
import { applyTemplate, parseTemplate, type TemplateResult } from '../core/template';
import { useStore } from '../state/store';
import { CloudSection } from './CloudSection';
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
  const tplRef = useRef<HTMLInputElement>(null);
  const [tpl, setTpl] = useState<TemplateResult | null>(null);
  const [tplErr, setTplErr] = useState('');
  const loadTemplate = async (file: File) => {
    setTplErr('');
    try {
      setTpl(applyTemplate(data, parseTemplate(await file.text()), stampNow()));
    } catch (e) {
      setTplErr((e as Error).message || 'Datei konnte nicht gelesen werden.');
    }
    if (tplRef.current) tplRef.current.value = '';
  };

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

      <ThoughtsSection />

      <div className="section">
        <div className="section-title">Vorlage hinzufügen</div>
        <p className="subtle" style={{ marginTop: 0 }}>Routinen, Aufgaben und Ziele aus einer Vorlage-Datei ergänzen. Es wird nichts gelöscht oder überschrieben, Vorhandenes mit gleichem Namen wird nur angepasst.</p>
        <button className="btn block" onClick={() => tplRef.current?.click()}>
          Vorlage laden …
        </button>
        <input ref={tplRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && loadTemplate(e.target.files[0])} />
        {tplErr && <div className="banner">{tplErr}</div>}
      </div>
      {tpl && <TemplatePreview result={tpl} onClose={() => setTpl(null)} />}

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

      <CloudSection />

      <div className="section">
        <div className="section-title">Über</div>
        <p className="subtle" style={{ marginTop: 0 }}>
          Planer 1.0 · Keine Konten, keine Werbung, keine KI. Alles bleibt auf deinem Gerät, nur die Siri-Anbindung (optional) ist online.
        </p>
      </div>
    </Screen>
  );
}

/** Vorschau: was aus der Vorlage übernommen wird */
function TemplatePreview({ result, onClose }: { result: TemplateResult; onClose: () => void }) {
  const { commit, updateSettings } = useStore();
  const routines = [...result.newItems, ...result.updatedItems].filter((i) => i.kind === 'routine');
  const tasks = result.newItems.filter((i) => i.kind === 'task' && i.list === 'plan');
  const backlog = result.newItems.filter((i) => i.list === 'someday');
  const apply = async () => {
    await commit(
      'Vorlage hinzugefügt',
      { items: [...result.newItems, ...result.updatedItems], goals: result.newGoals },
      { toast: 'Vorlage übernommen.' },
    );
    if (result.settings) await updateSettings(result.settings);
    onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <h2 style={{ margin: '0 0 8px', fontSize: 20 }}>Vorlage übernehmen?</h2>
      <div className="stack" style={{ marginBottom: 14 }}>
        <div className="panel">
          <h3>Ziele ({result.newGoals.length} neu)</h3>
          {result.newGoals.map((g) => <div key={g.id}>{g.title}</div>)}
        </div>
        <div className="panel">
          <h3>Routinen ({routines.length})</h3>
          {routines.map((r) => (
            <div key={r.id}>
              {r.title}
              {result.updatedItems.includes(r) ? ' (wird angepasst)' : ''}
            </div>
          ))}
        </div>
        {tasks.length > 0 && (
          <div className="panel">
            <h3>Aufgaben ({tasks.length})</h3>
            {tasks.map((t) => <div key={t.id}>{t.title}</div>)}
          </div>
        )}
        {backlog.length > 0 && (
          <div className="panel">
            <h3>Backlog ({backlog.length})</h3>
            {backlog.map((t) => <div key={t.id}>{t.title}</div>)}
          </div>
        )}
        {result.settings && (
          <div className="panel">
            <h3>Einstellungen</h3>
            {result.settings.budgetWeekday !== undefined && <div>Tagesbudget Mo–Fr: {result.settings.budgetWeekday / 60} h</div>}
            {result.settings.budgetWeekend !== undefined && <div>Tagesbudget Sa–So: {result.settings.budgetWeekend / 60} h</div>}
            {result.settings.thoughts && <div>Gedanke des Tages: {result.settings.thoughts.length} Sätze</div>}
          </div>
        )}
      </div>
      <div className="row2">
        <button className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button className="btn primary" onClick={apply}>
          Übernehmen
        </button>
      </div>
    </Sheet>
  );
}

/** Gedanke des Tages: eigene Leitsätze bearbeiten (eine Zeile pro Satz) */
function ThoughtsSection() {
  const { data, updateSettings, showToast } = useStore();
  const [text, setText] = useState((data.settings.thoughts ?? []).join('\n'));
  const save = () => {
    const thoughts = text.split('\n').map((t) => t.trim()).filter(Boolean);
    if (JSON.stringify(thoughts) === JSON.stringify(data.settings.thoughts ?? [])) return;
    updateSettings({ thoughts });
    showToast('Gedanken gespeichert.');
  };
  return (
    <div className="section">
      <div className="section-title">Gedanke des Tages</div>
      <p className="subtle" style={{ marginTop: 0 }}>Deine Leitsätze. Jeden Tag steht einer davon auf dem Dashboard, reihum. Eine Zeile pro Satz.</p>
      <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} onBlur={save} style={{ minHeight: 160 }} placeholder="z. B. Sei bei dem, was du gerade tust, ganz da." />
    </div>
  );
}
