import { useEffect, useRef, useState } from 'react';
import { addDays, fmtDuration, fmtLong, fmtRelative, stamp } from '../core/dates';
import { appointmentIcs, deadlineIcs, routineIcs } from '../core/ics';
import { isDuty, needsPostponeQuestion, postponeTo } from '../core/ops';
import { effectivePriority, PRIO_LABEL } from '../core/priority';
import { currentTopic, recurrenceLabel } from '../core/recurrence';
import type { Block, Item, Priority } from '../core/types';
import { useStore } from '../state/store';
import { AREA_LABEL, BLOCK_LABEL, Chips, DeleteButton, exportIcs, Icons, kindLabel, safeName, Screen, whenLabel } from './common';
import { useNav } from './nav';
import { CalendarHint, PostponeQuestion } from './FocusPanel';

/** Details einer Aufgabe – immer allein, ohne die übrige Liste */
export function ItemDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, plan, today, complete, commit, stampNow } = useStore();
  const nav = useNav();
  const item = data.items.find((i) => i.id === id);
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [title, setTitle] = useState(item?.title ?? '');
  const [timeMode, setTimeMode] = useState(false);
  const [showWhy, setShowWhy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [moveDate, setMoveDate] = useState(addDays(today, 1));
  const viewedRef = useRef(false);

  // Backlog-Einträge: „angeschaut“ merken (für die Wiedervorlage)
  useEffect(() => {
    if (!item || viewedRef.current || item.list !== 'someday') return;
    viewedRef.current = true;
    commit('Angeschaut', { items: [{ ...item, lastViewedAt: stamp(new Date()) }] }, { toast: false, silent: true });
  }, [item, commit]);

  if (!item) {
    return (
      <Screen onBack={onClose}>
        <div className="empty">Dieser Eintrag existiert nicht mehr.</div>
      </Screen>
    );
  }

  const save = (label: string, patch: Partial<Item>, toast?: string | false) =>
    commit(label, { items: [{ ...item, ...patch, updatedAt: stampNow() }] }, { toast });

  const saveNotes = () => {
    if ((item.notes ?? '') !== notes) save(`Notiz geändert: ${item.title}`, { notes: notes.trim() ? notes : undefined }, false);
  };

  const placed = plan.placement[item.id];
  const reason = plan.reasons[item.id];
  const closed = item.status !== 'open';
  const facts: [string, string][] = [['Art', kindLabel(item)]];
  if (item.kind === 'appointment') {
    if (item.date) facts.push(['Wann', `${fmtLong(item.date)}${item.time ? `, ${item.time} Uhr` : ''}`]);
    facts.push(['Dauer', fmtDuration(item.durationMin ?? 60)]);
    if (item.location) facts.push(['Ort', item.location]);
    if (item.travelMin) facts.push(['Wegzeit', `${item.travelMin} Min pro Richtung`]);
  } else {
    if (item.kind === 'routine' || isDuty(item)) facts.push(['Rhythmus', recurrenceLabel(item.recurrence)]);
    if (item.window && item.kind === 'routine') facts.push(['Zeitfenster', item.window.type === 'time' ? `${item.window.time} Uhr` : BLOCK_LABEL[item.window.block]]);
    if (item.kind !== 'routine' && placed && item.list === 'plan' && !closed) facts.push(['Eingeplant', `${fmtRelative(placed, today)}${item.time ? `, ${item.time} Uhr` : whenLabel(item) ? `, ${whenLabel(item)}` : ''}`]);
    if (item.deadline) facts.push(['Deadline', fmtLong(item.deadline)]);
    if (item.status !== 'open' || item.list !== 'plan') {
      if (item.priority) facts.push(['Priorität', PRIO_LABEL[item.priority]]);
      facts.push(['Dauer', fmtDuration(item.durationMin ?? 30)]);
    }
    if (item.area) facts.push(['Bereich', AREA_LABEL[item.area]]);
    if (isDuty(item) && item.dueFrom) facts.push(['Wieder fällig', fmtRelative(item.dueFrom, today)]);
    const topic = currentTopic(item);
    if (topic) facts.push(['Aktuelles Thema', topic]);
  }
  const goal = item.goalId ? data.goals.find((g) => g.id === item.goalId) : undefined;
  if (goal) facts.push(['Ziel', goal.title]);
  if (item.postponeCount) facts.push(['Verschoben', `${item.postponeCount}×`]);
  if (item.source === 'siri') facts.push(['Quelle', 'Siri']);

  const doExport = () => {
    const now = new Date();
    if (item.kind === 'appointment') exportIcs(`${safeName(item.title)}.ics`, appointmentIcs(item, now));
    else if (item.kind === 'routine') exportIcs(`${safeName(item.title)}.ics`, routineIcs(item, data.settings, now));
    else if (item.deadline) exportIcs(`deadline-${safeName(item.title)}.ics`, deadlineIcs(item, now));
    if (item.suggestCalendar) save('Kalender-Hinweis erledigt', { suggestCalendar: false }, false);
  };
  const canExport = item.kind === 'appointment' || item.kind === 'routine' || !!item.deadline;
  const whyTitle = placed === today ? 'Warum heute?' : placed ? `Warum ${fmtRelative(placed, today)}?` : 'Warum?';

  return (
    <Screen onBack={onClose} right={<button className="icon-btn" onClick={() => nav.openCapture({ title: item.title, item })}>Bearbeiten</button>}>
      <input
        className="title-input"
        style={{ fontSize: 26, margin: '12px 0 10px' }}
        value={title}
        aria-label="Titel"
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => title.trim() && title.trim() !== item.title && save(`Umbenannt: ${title.trim()}`, { title: title.trim() }, 'Gespeichert.')}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {!closed && item.list === 'plan' && (item.kind === 'task' || item.kind === 'routine') && (
        <div className="panel" style={{ marginBottom: 14 }}>
          <div className="field">
            <span className="label">Priorität</span>
            <Chips<Priority>
              options={[
                ['must', 'hoch'],
                ['should', 'mittel'],
                ['could', 'gering'],
              ]}
              value={item.priority ?? 'should'}
              onChange={(p) => p !== (item.priority ?? 'should') && save(`Priorität ${PRIO_LABEL[p]}: ${item.title}`, { priority: p, priorityAt: stampNow() }, `Priorität ${PRIO_LABEL[p]}.`)}
            />
            {effectivePriority(item, today).aged && <p className="hint">Seit über 2 Wochen offen, zählt bei der Planung jetzt wie „mittel“.</p>}
          </div>
          {item.kind === 'task' && (
            <div className="field">
              <span className="label">Tageszeit</span>
              <Chips<string>
                options={[
                  ['flex', 'Flexibel'],
                  ['morning', 'Morgens'],
                  ['afternoon', 'Nachmittags'],
                  ['evening', 'Abends'],
                  ['time', 'Uhrzeit'],
                ]}
                value={item.time || timeMode ? 'time' : item.window?.type === 'block' ? item.window.block : 'flex'}
                onChange={(v) => {
                  if (v === 'time') return setTimeMode(true);
                  setTimeMode(false);
                  save(`Tageszeit: ${item.title}`, { time: undefined, window: v === 'flex' ? undefined : { type: 'block', block: v as Block } }, 'Gespeichert.');
                }}
              />
              {(item.time || timeMode) && (
                <input
                  className="input"
                  type="time"
                  aria-label="Uhrzeit"
                  style={{ maxWidth: 160 }}
                  value={item.time ?? ''}
                  onChange={(e) => e.target.value && save(`Uhrzeit: ${item.title}`, { time: e.target.value, window: undefined }, false)}
                />
              )}
            </div>
          )}
          <div className="field" style={{ marginBottom: 4 }}>
            <span className="label">Dauer</span>
            <Chips<number>
              options={[
                [15, '15 Min'],
                [30, '30 Min'],
                [60, '60+ Min'],
              ]}
              value={item.durationMin ?? 30}
              onChange={(d) => save(`Dauer: ${item.title}`, { durationMin: d }, 'Gespeichert.')}
            />
          </div>
          <button className="link-btn" onClick={() => nav.openCapture({ title: item.title, item })}>
            Weitere Einstellungen (Tag, Deadline, Rhythmus, Ziel …)
          </button>
        </div>
      )}
      {closed && <div className="banner calm">{item.status === 'done' ? `Erledigt${item.doneAt ? ` am ${fmtLong(item.doneAt.slice(0, 10))}` : ''}.` : 'Gelöscht.'}</div>}

      {item.kind === 'appointment' && item.suggestCalendar && !closed && (
        <div style={{ marginBottom: 14 }}>
          <CalendarHint item={item} />
        </div>
      )}
      {needsPostponeQuestion(item) && (
        <div style={{ marginBottom: 14 }}>
          <PostponeQuestion item={item} />
        </div>
      )}

      {item.nextStep && (
        <div className="panel" style={{ marginBottom: 12 }}>
          <h3>Nächster Schritt</h3>
          <div>{item.nextStep}</div>
          {item.nextStepAt && <div className="subtle">{item.nextStepAt.replace('T', ', ')}</div>}
        </div>
      )}

      <div className="field">
        <label htmlFor="d-notes">Notizen</label>
        <textarea id="d-notes" className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} placeholder="Details, Links, Gedanken …" style={{ minHeight: 120 }} />
      </div>

      <div className="panel" style={{ marginBottom: 12 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '5px 0' }}>
            <span className="subtle">{k}</span>
            <span style={{ textAlign: 'right' }}>{v}</span>
          </div>
        ))}
      </div>

      {reason && !closed && (
        <div style={{ marginBottom: 14 }}>
          <button className="link-btn" onClick={() => setShowWhy((s) => !s)}>
            {showWhy ? 'Erklärung ausblenden' : whyTitle}
          </button>
          {showWhy && <div className="panel" style={{ marginTop: 6 }}>{reason}</div>}
        </div>
      )}

      {!closed ? (
        <div className="stack">
          {item.list === 'plan' && (
            <button className="btn primary block" onClick={async () => { await complete(item); onClose(); }}>
              {Icons.check} Fertig
            </button>
          )}
          {item.list !== 'plan' && (
            <button className="btn primary block" onClick={() => save(`Eingeplant: ${item.title}`, { list: 'plan', resurfaceAt: undefined }, 'Eingeplant. Die App sucht den passenden Tag.')}>
              Einplanen
            </button>
          )}
          {item.kind === 'task' && item.list === 'plan' && !isDuty(item) && (
            <>
              {!moving ? (
                <button className="btn block" onClick={() => setMoving(true)}>
                  Verschieben (Ausnahme)
                </button>
              ) : (
                <div className="panel stack">
                  <div className="subtle">Auf welchen Tag? Die App respektiert das als Ausnahme.</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="btn small" onClick={() => setMoveDate(addDays(today, 1))}>morgen</button>
                    <button className="btn small" onClick={() => setMoveDate(addDays(today, 7))}>in einer Woche</button>
                  </div>
                  <input className="input" type="date" min={today} value={moveDate} onChange={(e) => setMoveDate(e.target.value)} />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn small primary" onClick={async () => { await commit(`Verschoben: ${item.title}`, { items: [postponeTo(item, moveDate, stampNow())] }, { toast: `Auf ${fmtRelative(moveDate, today)} gelegt.` }); setMoving(false); }}>
                      Auf {fmtRelative(moveDate, today)} legen
                    </button>
                    {item.day && (
                      <button className="btn small" onClick={() => { save(`Wieder automatisch: ${item.title}`, { day: undefined }, 'Die App plant wieder selbst.'); setMoving(false); }}>
                        Wieder automatisch
                      </button>
                    )}
                    <button className="btn small ghost" onClick={() => setMoving(false)}>Abbrechen</button>
                  </div>
                </div>
              )}
            </>
          )}
          {canExport && (
            <button className="btn block" onClick={doExport}>
              {Icons.calendar} {item.kind === 'appointment' ? 'In den Kalender' : item.kind === 'routine' ? 'Als wiederkehrenden Termin in den Kalender' : 'Deadline in den Kalender'}
            </button>
          )}
          {item.kind === 'task' && item.list !== 'someday' && (
            <button className="btn block" onClick={() => { save(`In den Backlog: ${item.title}`, { list: 'someday', day: undefined, plannedDate: undefined, lastViewedAt: stampNow() }, 'In den Backlog verschoben.'); onClose(); }}>
              In den Backlog
            </button>
          )}
          <DeleteButton
            block
            label={item.kind === 'appointment' ? 'Termin löschen' : item.kind === 'routine' ? 'Routine löschen' : 'Aufgabe löschen'}
            onConfirm={() => {
              save(`Gelöscht: ${item.title}`, { status: 'deleted' }, 'Gelöscht.');
              onClose();
            }}
          />
        </div>
      ) : (
        <button className="btn block" onClick={() => save(`Wieder geöffnet: ${item.title}`, { status: 'open', doneAt: undefined }, 'Wieder offen.')}>
          Wieder öffnen
        </button>
      )}
    </Screen>
  );
}
