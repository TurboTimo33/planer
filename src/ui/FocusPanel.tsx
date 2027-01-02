import { useState } from 'react';
import { dateOfISO, diffDays, isoWeekday } from '../core/dates';
import { backlogCheckDue, firstItemDate, weeklyReviewSuggested } from '../core/goals';
import { BacklogCheckSheet } from './Backlog';
import { thoughtOfDay } from '../core/template';
import { useNav } from './nav';
import { addDays, fmtRelative } from '../core/dates';
import { appointmentIcs } from '../core/ics';
import { effectivePriority } from '../core/priority';
import type { Item } from '../core/types';
import { useStore } from '../state/store';
import { DeleteButton, exportIcs, safeName } from './common';
import { sortByTime, TaskRow } from './PlanView';

/** Fokus-Bereich: alle heutigen Aufgaben mit Priorität „hoch“. */
export function FocusPanel() {
  const { plan, today, data } = useStore();
  const day = plan.days[0];
  const high = (i: Item) => effectivePriority(i, today).prio === 'must';
  const open = sortByTime(day.tasks.filter(high), data.settings);
  const done = sortByTime(day.doneTasks.filter((i) => i.priority === 'must'), data.settings);
  return (
    <>
      <div className="now-label">Fokus</div>
      <p className="subtle" style={{ margin: '0 0 10px' }}>Heute mit hoher Priorität</p>
      <div className="list">
        {open.map((t) => (
          <TaskRow key={t.id} item={t} showTime />
        ))}
        {done.map((t) => (
          <TaskRow key={t.id} item={t} done showTime />
        ))}
      </div>
      {open.length === 0 && (
        <p className="subtle" style={{ margin: done.length ? '10px 0 0' : 0 }}>
          {done.length ? 'Alles mit hoher Priorität ist erledigt.' : 'Heute steht nichts mit hoher Priorität an.'}
        </p>
      )}
    </>
  );
}

/** Gedanke des Tages: ein Leitsatz, jeden Tag ein anderer, ohne Kästchen */
export function ThoughtOfDay() {
  const { data, today } = useStore();
  const thought = thoughtOfDay(data.settings.thoughts, today);
  if (!thought) return null;
  return (
    <section className="thought-card" aria-label="Gedanke des Tages">
      <div className="thought-label">Gedanke des Tages</div>
      <p className="thought-text">{thought}</p>
    </section>
  );
}

/** Dashboard unter dem Fokus: Tag abschließen, Backlog-Check, Wochenreview */
export function DashboardActions() {
  const { data, today, undo, cloudStatus } = useStore();
  const nav = useNav();
  const [backlogOpen, setBacklogOpen] = useState(false);
  const s = data.settings;
  const closed = s.closedDay === today;
  const backlogDue = backlogCheckDue(data.items, s.lastBacklogReviewAt ?? s.lastSomedayReviewAt, today);
  const backlogCount = data.items.filter((i) => i.list === 'someday' && i.status === 'open').length;
  const cloudOn = !!s.cloud?.anonKey;
  const cloudDays = cloudStatus.lastOk ? diffDays(dateOfISO(cloudStatus.lastOk), today) : Infinity;
  const review = weeklyReviewSuggested(s.lastWeeklyReviewAt, today, isoWeekday(today), firstItemDate(data.items));
  return (
    <div className="stack">
      {closed ? (
        <div className="panel">
          <div style={{ marginBottom: 8 }}>Tag abgeschlossen. Offenes ist auf die nächsten Tage verteilt.</div>
          {s.closedHistoryId && (
            <button className="btn small" onClick={() => undo(s.closedHistoryId!)}>
              Tag wieder öffnen
            </button>
          )}
        </div>
      ) : (
        <button className="btn block" onClick={() => nav.go('close')}>
          Tag abschließen
        </button>
      )}
      {backlogDue && (
        <div className="panel">
          <div style={{ marginBottom: 8 }}>
            Backlog-Check: {backlogCount === 1 ? 'Ein Vorhaben wartet' : `${backlogCount} Vorhaben warten`}. Willst du etwas davon einplanen?
          </div>
          <button className="btn small primary" onClick={() => setBacklogOpen(true)}>
            Ansehen
          </button>
        </div>
      )}
      {cloudOn && cloudDays >= 2 && data.items.length > 0 && (
        <button className="panel" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => nav.go('settings')}>
          {cloudDays === Infinity ? 'Online-Sicherung noch nicht gelaufen.' : `Online-Sicherung zuletzt vor ${cloudDays} Tagen.`} Antippen zum Prüfen.
        </button>
      )}
      {review && (
        <button className="btn ghost block" onClick={() => nav.go('review')}>
          Wochenreview (empfohlen)
        </button>
      )}
      {backlogOpen && <BacklogCheckSheet onClose={() => setBacklogOpen(false)} />}
    </div>
  );
}

/** Siri-Termin: Hinweis auf den Kalender-Export */
export function CalendarHint({ item }: { item: Item }) {
  const { commit, stampNow } = useStore();
  return (
    <div className="panel note">
      <div style={{ marginBottom: 8 }}>Per Siri angelegt. In den iPhone-Kalender übernehmen, damit du erinnert wirst?</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          className="btn small primary"
          onClick={async () => {
            exportIcs(`${safeName(item.title)}.ics`, appointmentIcs(item, new Date()));
            await commit('Kalender-Hinweis erledigt', { items: [{ ...item, suggestCalendar: false, updatedAt: stampNow() }] }, { toast: false });
          }}
        >
          In den Kalender
        </button>
        <button className="btn small" onClick={() => commit('Kalender-Hinweis ausgeblendet', { items: [{ ...item, suggestCalendar: false, updatedAt: stampNow() }] }, { toast: false })}>
          Nicht nötig
        </button>
      </div>
    </div>
  );
}

/** Nach dem dritten Verschieben: kleiner nächster Schritt, fest terminieren, Backlog oder löschen */
export function PostponeQuestion({ item }: { item: Item }) {
  const { commit, stampNow, today } = useStore();
  const [mode, setMode] = useState<'ask' | 'step' | 'date'>('ask');
  const [step, setStep] = useState('');
  const [date, setDate] = useState(addDays(today, 1));
  const save = (label: string, patch: Partial<Item>, toast: string) =>
    commit(label, { items: [{ ...item, ...patch, updatedAt: stampNow() }] }, { toast });
  return (
    <div className="panel note">
      <div style={{ marginBottom: 10 }}>Das hat sich jetzt {item.postponeCount}× verschoben. Was würde helfen?</div>
      {mode === 'ask' && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn small" onClick={() => setMode('step')}>
            Kleineren Schritt festlegen
          </button>
          <button className="btn small" onClick={() => setMode('date')}>
            Fest terminieren
          </button>
          <button className="btn small" onClick={() => save(`In den Backlog: ${item.title}`, { list: 'someday', postponeCount: 0, day: undefined, plannedDate: undefined, lastViewedAt: stampNow() }, 'In den Backlog verschoben.')}>
            In den Backlog
          </button>
          <DeleteButton small onConfirm={() => save(`Gelöscht: ${item.title}`, { status: 'deleted' }, 'Gelöscht.')} />
        </div>
      )}
      {mode === 'step' && (
        <div className="stack">
          <input className="input" autoFocus value={step} onChange={(e) => setStep(e.target.value)} placeholder="Was wäre ein Schritt von 10 Minuten?" />
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn small primary" disabled={!step.trim()} onClick={() => save(`Kleinerer Schritt: ${item.title}`, { nextStep: step.trim(), postponeCount: 0, durationMin: 15 }, 'Nächster Schritt gespeichert.')}>
              Speichern
            </button>
            <button className="btn small ghost" onClick={() => setMode('ask')}>
              Zurück
            </button>
          </div>
        </div>
      )}
      {mode === 'date' && (
        <div className="stack">
          <input className="input" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn small primary" onClick={() => save(`Fest terminiert: ${item.title}`, { day: date, postponeCount: 0, plannedDate: undefined }, `Fest auf ${fmtRelative(date, today)} gelegt.`)}>
              Festlegen
            </button>
            <button className="btn small ghost" onClick={() => setMode('ask')}>
              Zurück
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
