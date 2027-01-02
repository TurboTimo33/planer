import { fmtDuration, fmtShort, minutesOf } from '../core/dates';
import { backupSuggested } from '../core/goals';
import { needsPostponeQuestion } from '../core/ops';
import { blockOfTime, type DayPlan, type RoutineSlot } from '../core/planner';
import type { Block, Item, Settings } from '../core/types';
import { useStore } from '../state/store';
import { CheckButton, itemSubtitle, PrioBadge, whenLabel } from './common';
import { useNav } from './nav';

type Slot = { key: string; sort: number; node: JSX.Element };

const BLOCKS: [Block | 'lunch', string][] = [
  ['morning', 'Morgens'],
  ['lunch', 'Mittagspause'],
  ['afternoon', 'Nachmittags'],
  ['evening', 'Abends'],
];

/** Hat die Aufgabe eine Uhrzeit oder Tageszeit? Sonst ist sie flexibel. */
export function isScheduled(i: Item): boolean {
  return !!i.time || i.window?.type === 'block';
}

/** Sortierschlüssel im Tagesablauf: Uhrzeit, bzw. Beginn des Blocks */
function whenSort(i: Item, s: Settings): number {
  if (i.time) return minutesOf(i.time);
  if (i.window?.type === 'block') return minutesOf(s.blocks[i.window.block][0]);
  return Infinity;
}

/** Chronologisch: Uhrzeit bzw. Tageszeit zuerst, flexible Aufgaben in Planungs-Reihenfolge dahinter */
export function sortByTime(items: Item[], s: Settings): Item[] {
  return items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => whenSort(a.item, s) - whenSort(b.item, s) || a.idx - b.idx)
    .map((x) => x.item);
}

function blockOfTask(i: Item, s: Settings): Block | 'lunch' {
  return i.time ? blockOfTime(i.time, s) : (i.window as { block: Block }).block;
}

/** Plan: heute oben (chronologisch), darunter eingeklappt die nächsten 7 Tage. Startansicht der App. */
export function PlanContent() {
  const { plan, today, data, undo, updateSettings, cloudStatus } = useStore();
  const nav = useNav();
  const s = data.settings;
  const todayPlan = plan.days[0];
  const rollover = s.lastRollover;
  const showRollover = rollover && rollover.date === today && !rollover.dismissed;
  const showBackup = backupSuggested(s.lastBackupAt, today, data.items, s.cloud?.anonKey ? cloudStatus.lastOk : undefined);
  const allDone = todayPlan.tasks.length === 0 && todayPlan.doneTasks.length > 0;

  return (
    <>
      {showRollover && (
        <div className="banner calm">
          Heute automatisch neu eingeplant: {rollover.count} {rollover.count === 1 ? 'offene Aufgabe' : 'offene Aufgaben'} von früher.
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn small" onClick={() => updateSettings({ lastRollover: { ...rollover, dismissed: true } })}>
              Gut so
            </button>
            <button className="btn small ghost" onClick={() => undo(rollover.historyId)}>
              Rückgängig
            </button>
          </div>
        </div>
      )}
      {plan.warnings.map((w) => (
        <div key={w.itemId} className="banner" onClick={() => nav.openDetail(w.itemId)} style={{ cursor: 'pointer' }}>
          {w.text}
        </div>
      ))}
      {showBackup && (
        <div className="banner calm">
          Kleine Erinnerung: Sichere deine Daten ab und zu.{' '}
          <button className="link-btn" onClick={() => nav.go('settings')}>
            Zum Backup
          </button>
        </div>
      )}

      <div className="section" style={{ marginTop: 4 }}>
        <div className="section-title">
          <span>Heute</span>
          <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>
            {fmtDuration(Math.max(0, todayPlan.usedMin))} von {fmtDuration(todayPlan.budget)}
          </span>
        </div>
        {s.closedDay === today ? (
          <div className="banner calm">Tag abgeschlossen. Offenes ist auf die nächsten Tage verteilt.</div>
        ) : (
          allDone && <div className="banner calm">Alle Aufgaben für heute sind erledigt. Alles Weitere ist eingeplant. Beenden kannst du den Tag mit „Tag abschließen“.</div>
        )}
        <DayList day={todayPlan} isToday />
        {data.items.length === 0 && (
          <div className="empty">
            Schreib unten alles auf, was dir im Kopf herumgeht. Ein Name reicht, die App plant es selbst ein. „Friseur Mi 15 Uhr“ wird ein Termin. Eine Liste aus Apple Notizen kannst du einfach einfügen.
          </div>
        )}
      </div>

      <div className="section">
        <div className="section-title">Nächste 7 Tage</div>
        {plan.days.slice(1, 8).map((d) => (
          <details key={d.date} className="day">
            <summary>
              <span>{fmtShort(d.date)}</span>
              <span className="subtle">{summary(d)}</span>
            </summary>
            <div className="list">
              <DayList day={d} />
              {d.tasks.length + d.appointments.length + d.routines.length === 0 && <div className="empty">Noch frei.</div>}
            </div>
          </details>
        ))}
      </div>
      <div className="center" style={{ marginTop: 18 }}>
        <button className="link-btn" onClick={() => nav.go('open')}>
          Übersicht: alles Offene
        </button>
      </div>
      <p className="kbd-hint">Die App verteilt Aufgaben selbst. Tag und Tageszeit kannst du beim Bearbeiten festlegen.</p>
    </>
  );
}

function summary(d: DayPlan): string {
  const parts: string[] = [];
  if (d.tasks.length) parts.push(`${d.tasks.length} ${d.tasks.length === 1 ? 'Aufgabe' : 'Aufgaben'}`);
  if (d.appointments.length) parts.push(`${d.appointments.length} ${d.appointments.length === 1 ? 'Termin' : 'Termine'}`);
  const r = d.routines.filter((x) => !x.dropped).length;
  if (r) parts.push(`${r} ${r === 1 ? 'Routine' : 'Routinen'}`);
  return parts.join(' · ') || 'frei';
}

export function TaskRow({ item, showDay, done, showTime }: { item: Item; showDay?: boolean; done?: boolean; showTime?: boolean }) {
  const { complete, uncomplete, today, data } = useStore();
  const nav = useNav();
  const sub = [itemSubtitle(item, today, data.settings, { showDay }), !done && needsPostponeQuestion(item) ? `${item.postponeCount}× verschoben` : '']
    .filter(Boolean)
    .join(' · ');
  return (
    <div className={`row-item${done ? ' done' : ''}`}>
      <CheckButton
        on={done}
        onClick={() => (done ? uncomplete(item) : complete(item))}
        label={done ? `${item.title} wieder öffnen` : `${item.title} erledigt`}
      />
      {showTime && whenLabel(item) && <span className="time-tag">{whenLabel(item)}</span>}
      <button className="main" onClick={() => nav.openDetail(item.id)}>
        <div className="t">{item.title}</div>
        {sub && <div className="s">{sub}</div>}
      </button>
      {!done && <PrioBadge item={item} />}
    </div>
  );
}

/** Ein Tag: zuerst Aufgaben ohne Uhrzeit, dann alles mit Zeit chronologisch (Termine, Routinen, Aufgaben) */
function DayList({ day, isToday }: { day: DayPlan; isToday?: boolean }) {
  const { data, complete, uncomplete } = useStore();
  const nav = useNav();
  const s = data.settings;
  const groups = new Map<Block | 'lunch', Slot[]>();
  const add = (b: Block | 'lunch', slot: Slot) => groups.set(b, [...(groups.get(b) ?? []), slot]);

  const untimed = day.tasks.filter((t) => !isScheduled(t));
  const untimedDone = day.doneTasks.filter((t) => !isScheduled(t));

  // Aufgaben mit Uhrzeit zeigen sie links; mit Tageszeit stehen sie am Anfang ihres Blocks
  for (const t of day.tasks.filter(isScheduled)) {
    add(blockOfTask(t, s), { key: t.id, sort: whenSort(t, s), node: <TaskRow key={t.id} item={t} showTime={!!t.time} /> });
  }
  for (const t of day.doneTasks.filter(isScheduled)) {
    add(blockOfTask(t, s), { key: t.id, sort: whenSort(t, s), node: <TaskRow key={t.id} item={t} done showTime={!!t.time} /> });
  }

  for (const a of day.appointments) {
    if (a.status === 'deleted') continue;
    const done = a.status === 'done';
    const travel = a.travelMin ? ` · ${a.travelMin} Min Weg` : '';
    add(blockOfTime(a.time ?? '09:00', s), {
      key: a.id,
      sort: minutesOf(a.time ?? '09:00'),
      node: (
        <div className={`row-item${done ? ' done' : ''}`} key={a.id}>
          {isToday && <CheckButton on={done} onClick={() => (done ? uncomplete(a) : complete(a))} label={done ? `${a.title} wieder öffnen` : `${a.title} erledigt`} />}
          <span className="time-tag">{a.time}</span>
          <button className="main" onClick={() => nav.openDetail(a.id)}>
            <div className="t">{a.title}</div>
            <div className="s">
              Termin{a.location ? ` · ${a.location}` : ''}
              {travel}
              {a.suggestCalendar ? ' · in den Kalender übernehmen?' : ''}
            </div>
          </button>
        </div>
      ),
    });
  }

  for (const r of day.routines) {
    const w = r.item.window;
    const b = w ? (w.type === 'time' ? blockOfTime(w.time, s) : w.block) : 'morning';
    const sort = w?.type === 'time' ? minutesOf(w.time) : minutesOf(s.blocks[b][0]);
    add(b, { key: r.item.id, sort, node: <RoutineRow key={r.item.id} slot={r} isToday={!!isToday} onToggle={() => (r.done ? uncomplete(r.item) : complete(r.item))} /> });
  }

  return (
    <>
      {(untimed.length > 0 || untimedDone.length > 0) && (
        <div>
          <h3 className="block-label">Flexibel</h3>
          <div className="list">
            {untimed.map((t) => (
              <TaskRow key={t.id} item={t} />
            ))}
            {untimedDone.map((t) => (
              <TaskRow key={t.id} item={t} done />
            ))}
          </div>
        </div>
      )}
      {groups.size > 0 && <h3 className="day-heading">Tagesablauf</h3>}
      {BLOCKS.filter(([b]) => groups.has(b)).map(([b, label]) => (
        <div key={b}>
          <h3 className="block-label">{label}</h3>
          <div className="list">{groups.get(b)!.sort((x, y) => x.sort - y.sort).map((x) => x.node)}</div>
        </div>
      ))}
    </>
  );
}

function RoutineRow({ slot, isToday, onToggle }: { slot: RoutineSlot; isToday: boolean; onToggle: () => void }) {
  const nav = useNav();
  const { data, today } = useStore();
  const r = slot.item;
  const w = r.window;
  // Bei Erledigtem das Thema zeigen, das tatsächlich dran war
  const topic = slot.done ? data.completions.filter((c) => c.itemId === r.id && c.date === today).pop()?.topic : slot.topic;
  return (
    <div className={`row-item${slot.dropped ? ' dim' : ''}${slot.done ? ' done' : ''}`}>
      {isToday && !slot.dropped && <CheckButton on={slot.done} onClick={onToggle} label={slot.done ? `${r.title} wieder öffnen` : `${r.title} erledigt`} />}
      {w?.type === 'time' && <span className="time-tag">{w.time}</span>}
      <button className="main" onClick={() => nav.openDetail(r.id)}>
        <div className="t">
          {r.title}
          {topic ? `: ${topic}` : ''}
        </div>
        <div className="s">{slot.dropped ? 'Entfällt heute, der Tag ist voll' : `Routine · ${fmtDuration(r.durationMin ?? 30)}`}</div>
      </button>
    </div>
  );
}
