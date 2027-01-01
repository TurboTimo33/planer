import { useMemo, useState } from 'react';
import { fmtLong, timeOf } from '../core/dates';
import { appointmentIcs, deadlineIcs, routineIcs } from '../core/ics';
import { firstOccurrenceFrom } from '../core/recurrence';
import { newItem, uid } from '../core/ops';
import { routineFitWarnings } from '../core/planner';
import type { Area, Block, Goal, Item, Kind, Priority, Recurrence } from '../core/types';
import { useStore } from '../state/store';
import { AREA_LABEL, Chips, exportIcs, Icons, safeName, Sheet } from './common';
import type { CaptureDraft } from './nav';

type Rhythm = 'once' | 'daily' | 'interval' | 'weekdays';

const WD: [number, string][] = [
  [1, 'Mo'],
  [2, 'Di'],
  [3, 'Mi'],
  [4, 'Do'],
  [5, 'Fr'],
  [6, 'Sa'],
  [7, 'So'],
];

function rhythmOf(r?: Recurrence): Rhythm {
  if (!r) return 'once';
  return r.type;
}

/**
 * Kompaktes Formular nach dem Namen. Alles außer dem Namen ist überspringbar:
 * Ohne Angaben wird es eine Aufgabe mit Standardwerten (mittel, 30 Min, flexibel).
 */
export function CaptureForm({ draft, onClose }: { draft: CaptureDraft; onClose: () => void }) {
  const { commit, stampNow, today, data, now } = useStore();
  const existing = draft.item;
  const p = draft.parse;
  const base: Partial<Item> = { ...(existing ?? {}), ...(draft.preset ?? {}) };

  const [title, setTitle] = useState(existing?.title ?? p?.title ?? draft.title);
  const [kind, setKind] = useState<Kind>(base.kind ?? (p?.isAppointment ? 'appointment' : 'task'));
  const [rhythm, setRhythm] = useState<Rhythm>(rhythmOf(base.recurrence) === 'once' && base.kind === 'routine' ? 'daily' : rhythmOf(base.recurrence));
  const [intervalDays, setIntervalDays] = useState(base.recurrence?.type === 'interval' ? base.recurrence.days : 2);
  const [weekdays, setWeekdays] = useState<number[]>(base.recurrence?.type === 'weekdays' ? base.recurrence.days : [1, 3, 5]);
  const [priority, setPriority] = useState<Priority>(base.priority ?? 'should');
  const [day, setDay] = useState(base.day ?? (!p?.isAppointment ? p?.date : undefined) ?? '');
  const [deadline, setDeadline] = useState(base.deadline ?? p?.deadline ?? '');
  const [duration, setDuration] = useState<number>(base.durationMin ?? (base.kind === 'appointment' || p?.isAppointment ? 60 : 30));
  const [area, setArea] = useState<Area | undefined>(base.area);
  const [goalId, setGoalId] = useState(base.goalId ?? '');
  const [newGoal, setNewGoal] = useState('');
  const [notes, setNotes] = useState(base.notes ?? '');
  const [nextStep, setNextStep] = useState(base.nextStep ?? '');
  const [nextStepAt, setNextStepAt] = useState(base.nextStepAt ?? '');
  const [windowType, setWindowType] = useState<'block' | 'time'>(base.window?.type ?? 'block');
  const [block, setBlock] = useState<Block>(base.window?.type === 'block' ? base.window.block : 'morning');
  const [wTime, setWTime] = useState(base.window?.type === 'time' ? base.window.time : '07:00');
  const [topics, setTopics] = useState((base.topics ?? []).join('\n'));
  const [date, setDate] = useState(base.date ?? p?.date ?? today);
  const [time, setTime] = useState(base.time ?? p?.time ?? timeOf(Math.ceil((now.getHours() * 60 + now.getMinutes() + 30) / 60) * 60));
  const [location, setLocation] = useState(base.location ?? '');
  const [taskTime, setTaskTime] = useState(base.kind === 'task' ? base.time ?? '' : '');
  // Tageszeit einer Aufgabe: flexibel, Block (morgens/nachmittags/abends) oder genaue Uhrzeit
  const [taskWhen, setTaskWhen] = useState<'flex' | Block | 'time'>(
    base.kind === 'task' ? (base.time ? 'time' : base.window?.type === 'block' ? base.window.block : 'flex') : 'flex',
  );
  const [travel, setTravel] = useState(base.travelMin ?? 0);
  const [showMore, setShowMore] = useState(!!existing && !!(base.day || base.deadline || base.area || base.notes || base.nextStep));
  const [after, setAfter] = useState<{ item: Item; warnings: string[] } | null>(null);

  const t = <T,>(set: (v: T) => void) => (v: T) => set(v);

  const goals = data.goals.filter((g) => g.status === 'active');
  const primaryLabel = kind === 'appointment' ? 'Termin speichern' : kind === 'routine' ? 'Routine speichern' : existing ? 'Speichern' : 'Einplanen';

  const recurrence = useMemo<Recurrence | undefined>(() => {
    if (rhythm === 'once') return undefined;
    if (rhythm === 'daily') return { type: 'daily' };
    if (rhythm === 'interval') return { type: 'interval', days: Math.max(1, intervalDays) };
    return { type: 'weekdays', days: weekdays.length ? weekdays : [1] };
  }, [rhythm, intervalDays, weekdays]);

  const save = async () => {
    const name = title.trim();
    if (!name) return;
    const now = stampNow();
    const extraGoals: Goal[] = [];
    let gid = goalId || undefined;
    if (goalId === '__new' && newGoal.trim()) {
      const g: Goal = { id: uid(), title: newGoal.trim(), createdAt: now, status: 'active' };
      extraGoals.push(g);
      gid = g.id;
    } else if (goalId === '__new') gid = undefined;

    let item: Item;
    const common: Partial<Item> = {
      title: name,
      kind,
      notes: notes.trim() || undefined,
      goalId: gid,
      area,
      status: 'open',
    };
    let fields: Partial<Item>;
    if (kind === 'appointment') {
      fields = { ...common, date, time, durationMin: duration, location: location.trim() || undefined, travelMin: travel || undefined, list: 'plan', recurrence: undefined, window: undefined };
    } else if (kind === 'routine') {
      fields = {
        ...common,
        list: 'plan',
        recurrence: recurrence ?? { type: 'daily' },
        durationMin: duration,
        priority,
        window: windowType === 'time' ? { type: 'time', time: wTime } : { type: 'block', block },
        topics: topics.split('\n').map((s) => s.trim()).filter(Boolean),
        day: undefined,
        deadline: undefined,
      };
      if (!fields.topics!.length) fields.topics = undefined;
    } else {
      fields = {
        ...common,
        list: existing?.list === 'someday' ? 'someday' : 'plan',
        recurrence,
        priority,
        durationMin: duration,
        day: recurrence ? undefined : day || undefined,
        time: taskWhen === 'time' && taskTime ? taskTime : undefined,
        deadline: deadline || undefined,
        nextStep: nextStep.trim() || undefined,
        nextStepAt: nextStep.trim() && nextStepAt ? nextStepAt : undefined,
        window: taskWhen !== 'flex' && taskWhen !== 'time' ? { type: 'block', block: taskWhen } : undefined,
      };
    }
    if (existing) {
      item = { ...existing, ...fields, updatedAt: now };
      if (existing.priority !== item.priority) item.priorityAt = now;
      if (existing.day !== item.day) item.plannedDate = undefined;
      if (item.kind === 'task' && item.recurrence && JSON.stringify(existing.recurrence) !== JSON.stringify(item.recurrence)) {
        item.dueFrom = firstOccurrenceFrom(item.recurrence, today);
      }
      if (item.kind === 'routine' && !item.startDate) item.startDate = today;
    } else {
      item = newItem({ ...fields, title: name }, now);
    }

    const label = existing ? `Geändert: ${name}` : `Neu: ${name}`;
    const toast = existing ? 'Gespeichert.' : kind === 'appointment' ? 'Termin gespeichert.' : 'Eingeplant.';
    await commit(label, { items: [item], goals: extraGoals }, { toast });

    const warnings = item.kind === 'routine' ? routineFitWarnings(data.items.filter((i) => i.id !== item.id).concat(item), data.settings, today) : [];
    const offerCalendar = !existing && (item.kind === 'appointment' || (item.kind === 'task' && !!item.deadline));
    if (warnings.length || offerCalendar || (!existing && item.kind === 'routine')) setAfter({ item, warnings });
    else onClose();
  };

  /** Löschen (weich: landet unter „Gelöscht“ in der Suche, Rückgängig möglich) */
  const remove = async () => {
    if (!existing) return;
    await commit(`Gelöscht: ${existing.title}`, { items: [{ ...existing, status: 'deleted', updatedAt: stampNow() }] }, { toast: 'Gelöscht.' });
    onClose();
  };

  if (after) return <AfterSave item={after.item} warnings={after.warnings} onClose={onClose} />;

  return (
    <Sheet onClose={onClose} tall>
      <input
        className="title-input"
        value={title}
        autoFocus={!title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Name"
        aria-label="Name"
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
      {p?.isAppointment && !existing && (
        <div className="banner calm">
          Als Termin erkannt: {fmtLong(date)}, {time} Uhr. Stimmt das? Sonst unten ändern.
        </div>
      )}

      <div className="field">
        <span className="label">Art</span>
        <Chips<Kind>
          options={[
            ['task', 'Aufgabe'],
            ['routine', 'Routine'],
            ['appointment', 'Termin'],
          ]}
          value={kind}
          onChange={t((k: Kind) => {
            setKind(k);
            if (k === 'routine' && rhythm === 'once') setRhythm('daily');
            if (k === 'appointment' && duration === 30) setDuration(60);
          })}
        />
      </div>

      {kind === 'appointment' ? (
        <>
          <div className="row2">
            <div className="field">
              <label htmlFor="f-date">Datum</label>
              <input id="f-date" className="input" type="date" value={date} onChange={(e) => t(setDate)(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="f-time">Uhrzeit</label>
              <input id="f-time" className="input" type="time" value={time} onChange={(e) => t(setTime)(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <span className="label">Dauer</span>
            <Chips<number>
              options={[
                [30, '30 Min'],
                [60, '1 h'],
                [90, '1,5 h'],
                [120, '2 h'],
                [180, '3 h'],
              ]}
              value={duration}
              onChange={t(setDuration)}
            />
          </div>
          <div className="field">
            <label htmlFor="f-loc">Ort (optional)</label>
            <input id="f-loc" className="input" value={location} onChange={(e) => t(setLocation)(e.target.value)} placeholder="z. B. Hauptstraße 1" />
          </div>
          <div className="field">
            <span className="label">Wegzeit (pro Richtung)</span>
            <Chips<number>
              options={[
                [0, 'keine'],
                [10, '10 Min'],
                [15, '15 Min'],
                [30, '30 Min'],
                [45, '45 Min'],
                [60, '1 h'],
              ]}
              value={travel}
              onChange={t(setTravel)}
            />
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <span className="label">Rhythmus</span>
            <Chips<Rhythm>
              options={[
                ...(kind === 'task' ? ([['once', 'einmalig']] as [Rhythm, string][]) : []),
                ['daily', 'täglich'],
                ['interval', 'alle X Tage'],
                ['weekdays', 'Wochentage'],
              ]}
              value={rhythm}
              onChange={t(setRhythm)}
            />
            {rhythm === 'interval' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                alle
                <input className="input" type="number" min={1} max={365} value={intervalDays} onChange={(e) => t(setIntervalDays)(Number(e.target.value) || 1)} style={{ width: 80 }} />
                Tage, gerechnet ab dem letzten Erledigen
              </div>
            )}
            {rhythm === 'weekdays' && (
              <div className="chips">
                {WD.map(([n, l]) => (
                  <button
                    type="button"
                    key={n}
                    className={`chip${weekdays.includes(n) ? ' on' : ''}`}
                    onClick={() => t(setWeekdays)(weekdays.includes(n) ? weekdays.filter((x) => x !== n) : [...weekdays, n].sort())}
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
            {kind === 'task' && rhythm !== 'once' && <p className="hint">Wiederkehrende Aufgaben (Pflichten wie Müll oder Wäsche) bleiben offen, bis sie erledigt sind, und stapeln sich nicht.</p>}
            {kind === 'routine' && <p className="hint">Routinen sind Gewohnheiten wie Training: Verpasst ist verpasst, sie verfallen ohne Nachholen.</p>}
          </div>

          <div className="field">
            <span className="label">{kind === 'routine' ? 'Priorität (entscheidet, was an vollen Tagen entfällt)' : 'Priorität'}</span>
            <Chips<Priority>
              options={[
                ['must', 'hoch'],
                ['should', 'mittel'],
                ['could', 'gering'],
              ]}
              value={priority}
              onChange={t(setPriority)}
            />
          </div>

          <div className="field">
            <span className="label">Dauer</span>
            <Chips<number>
              options={[
                [15, '15 Min'],
                [30, '30 Min'],
                [60, '60+ Min'],
              ]}
              value={duration}
              onChange={t(setDuration)}
            />
          </div>

          {kind === 'task' && (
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
                value={taskWhen}
                  onChange={t((v: string) => setTaskWhen(v as 'flex' | Block | 'time'))}
              />
              {taskWhen === 'time' && (
                <input className="input" type="time" value={taskTime} onChange={(e) => t(setTaskTime)(e.target.value)} style={{ maxWidth: 160 }} aria-label="Uhrzeit" />
              )}
            </div>
          )}

          {kind === 'routine' && (
            <div className="field">
              <span className="label">Zeitfenster</span>
              <Chips<string>
                options={[
                  ['morning', 'Morgens'],
                  ['afternoon', 'Nachmittags'],
                  ['evening', 'Abends'],
                  ['time', 'Feste Uhrzeit'],
                ]}
                value={windowType === 'time' ? 'time' : block}
                onChange={t((v: string) => {
                  if (v === 'time') setWindowType('time');
                  else {
                    setWindowType('block');
                    setBlock(v as Block);
                  }
                })}
              />
              {windowType === 'time' && <input className="input" type="time" value={wTime} onChange={(e) => t(setWTime)(e.target.value)} style={{ maxWidth: 160 }} />}
            </div>
          )}
        </>
      )}

      {kind !== 'appointment' && (
        <div className="field">
          <label htmlFor="f-goal">Ziel</label>
          <select id="f-goal" className="input" value={goalId} onChange={(e) => t(setGoalId)(e.target.value)}>
            <option value="">kein Ziel</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
            <option value="__new">+ Neues Ziel …</option>
          </select>
          {goalId === '__new' && <input className="input" autoFocus value={newGoal} onChange={(e) => setNewGoal(e.target.value)} placeholder="Name des Ziels" />}
          {goalId && goalId !== '__new' && <p className="hint">Jedes Abhaken zählt automatisch für dieses Ziel.</p>}
        </div>
      )}

      <button type="button" className="more-toggle" onClick={() => setShowMore((s) => !s)}>
        {showMore ? 'Weniger' : kind === 'appointment' ? 'Notizen …' : 'Tag, Deadline, Bereich, Notizen …'}
      </button>

      {showMore && (
        <>
          {kind === 'task' && rhythm === 'once' && (
            <div className="row2">
              <div className="field">
                <label htmlFor="f-day">Tag (Ausnahme)</label>
                <input id="f-day" className="input" type="date" min={today} value={day} onChange={(e) => t(setDay)(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="f-dl">Deadline</label>
                <input id="f-dl" className="input" type="date" value={deadline} onChange={(e) => t(setDeadline)(e.target.value)} />
              </div>
            </div>
          )}
          {kind === 'task' && rhythm === 'once' && day && <p className="hint" style={{ marginTop: -8, marginBottom: 12 }}>Normalerweise plant die App selbst. Ein fester Tag ist die Ausnahme.</p>}
          {kind !== 'appointment' && (
            <div className="field">
              <span className="label">Bereich</span>
              <Chips<Area>
                options={Object.entries(AREA_LABEL) as [Area, string][]}
                value={area}
                onChange={t((a: Area) => setArea(area === a ? undefined : a))}
              />
            </div>
          )}
          {kind === 'task' && (
            <div className="field">
              <label htmlFor="f-ns">Nächster Schritt (optional, mit Zeitpunkt)</label>
              <input id="f-ns" className="input" value={nextStep} onChange={(e) => t(setNextStep)(e.target.value)} placeholder="z. B. Dokument öffnen und Gliederung schreiben" />
              {nextStep && <input className="input" type="datetime-local" value={nextStepAt} onChange={(e) => t(setNextStepAt)(e.target.value)} />}
            </div>
          )}
          {kind === 'routine' && (
            <div className="field">
              <label htmlFor="f-topics">Wechselnde Themen (optional, eins pro Zeile)</label>
              <textarea id="f-topics" className="textarea" value={topics} onChange={(e) => t(setTopics)(e.target.value)} placeholder={'z. B. für einen Deep Dive:\nAltersvorsorge\nStatistik\nRust'} />
            </div>
          )}
          <div className="field">
            <label htmlFor="f-notes">Notizen</label>
            <textarea id="f-notes" className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </>
      )}

      <div style={{ flex: 1 }} />
      <div className="sheet-footer">
        {existing && existing.status === 'open' && (
          <button className="btn small delete" style={{ marginBottom: 10 }} onClick={remove}>
            {Icons.trash} Eintrag löschen
          </button>
        )}
        <div className="row2">
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" onClick={save} disabled={!title.trim()}>
            {primaryLabel}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/** Nach dem Speichern: Kalender-Export anbieten, Hinweis wenn Routinen nicht passen */
function AfterSave({ item, warnings, onClose }: { item: Item; warnings: string[]; onClose: () => void }) {
  const { data } = useStore();
  const exp = () => {
    const now = new Date();
    if (item.kind === 'appointment') exportIcs(`${safeName(item.title)}.ics`, appointmentIcs(item, now));
    else if (item.kind === 'routine') exportIcs(`${safeName(item.title)}.ics`, routineIcs(item, data.settings, now));
    else exportIcs(`deadline-${safeName(item.title)}.ics`, deadlineIcs(item, now));
    onClose();
  };
  const what = item.kind === 'appointment' ? 'Termin' : item.kind === 'routine' ? 'Routine' : 'Deadline';
  return (
    <Sheet onClose={onClose}>
      <h2 style={{ margin: '0 0 8px', fontSize: 20 }}>{item.kind === 'appointment' ? 'Termin gespeichert' : item.kind === 'routine' ? 'Routine gespeichert' : 'Eingeplant'}</h2>
      {warnings.length > 0 && (
        <div className="banner">
          <strong>Passt nicht ganz in deinen Tag:</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <div style={{ marginTop: 6 }}>Du kannst das Tagesbudget in den Einstellungen anpassen.</div>
        </div>
      )}
      <p className="hint" style={{ marginTop: 0 }}>
        {item.kind === 'appointment'
          ? 'Die App schickt keine Push-Nachrichten. Soll der Termin mit Erinnerung in deinen iPhone-Kalender?'
          : item.kind === 'routine'
            ? 'Optional: als wiederkehrenden Termin mit Erinnerung in deinen Kalender übernehmen.'
            : 'Ist das eine harte Deadline? Dann kannst du sie mit Erinnerung in den Kalender übernehmen.'}
      </p>
      <div className="stack" style={{ marginTop: 14 }}>
        <button className="btn primary block" onClick={exp}>
          {Icons.calendar} {what} in den Kalender
        </button>
        <button className="btn block" onClick={onClose}>
          Nein danke
        </button>
      </div>
      {item.kind === 'appointment' && item.date && <p className="kbd-hint">{fmtLong(item.date)} · {item.time} Uhr</p>}
    </Sheet>
  );
}
