import { dateOfISO } from './dates';
import { currentTopic, firstOccurrenceFrom, nextAfterDone } from './recurrence';
import type { AppData, Completion, ISODate, Item } from './types';

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function isDuty(item: Item): boolean {
  return item.kind === 'task' && !!item.recurrence;
}

/** Neuer Eintrag mit sinnvollen Standardwerten */
export function newItem(partial: Partial<Item> & { title: string }, nowStamp: string): Item {
  const today = dateOfISO(nowStamp);
  const item: Item = {
    id: uid(),
    kind: 'task',
    status: 'open',
    list: 'plan',
    createdAt: nowStamp,
    updatedAt: nowStamp,
    postponeCount: 0,
    ...partial,
    title: partial.title.trim(),
  };
  if (item.priority && !item.priorityAt) item.priorityAt = nowStamp;
  if (isDuty(item) && !item.dueFrom) item.dueFrom = firstOccurrenceFrom(item.recurrence!, item.day ?? today);
  if (isDuty(item)) item.day = undefined;
  if (item.kind === 'routine' && !item.startDate) item.startDate = today;
  if (item.list === 'someday' && !item.lastViewedAt) item.lastViewedAt = nowStamp;
  return item;
}

/**
 * Abhaken. Gibt den geänderten Eintrag und den Archiv-Eintrag zurück.
 * - Aufgabe: erledigt, wandert ins Archiv.
 * - Pflicht: Archiv-Eintrag, bleibt offen mit neuem Fälligkeitstag (stapelt sich nicht).
 * - Routine: Archiv-Eintrag, nächstes Thema, letzter Erledigt-Tag für „alle X Tage“.
 * - Termin: erledigt.
 */
export function completeItem(item: Item, nowStamp: string): { item: Item; completion: Completion } {
  const today = dateOfISO(nowStamp);
  const completion: Completion = {
    id: uid(),
    itemId: item.id,
    title: item.title,
    kind: item.kind,
    date: today,
    at: nowStamp,
    goalId: item.goalId,
    durationMin: item.durationMin,
  };
  let next: Item = { ...item, updatedAt: nowStamp };
  if (item.kind === 'routine') {
    completion.topic = currentTopic(item);
    next.lastDoneDate = today;
    if (item.topics?.length) next.topicIndex = ((item.topicIndex ?? 0) + 1) % item.topics.length;
  } else if (isDuty(item)) {
    next = {
      ...next,
      dueFrom: nextAfterDone(item.recurrence!, today),
      plannedDate: undefined,
      day: undefined,
      postponeCount: 0,
      lastDoneDate: today,
    };
  } else {
    next = { ...next, status: 'done', doneAt: nowStamp };
  }
  return { item: next, completion };
}

/**
 * Abhaken zurücknehmen (zweiter Klick auf den Haken). `completion` ist der Archiv-Eintrag,
 * der entfernt wird; `others` sind die übrigen Archiv-Einträge desselben Eintrags.
 */
export function uncompleteItem(item: Item, completion: Completion, others: Completion[], nowStamp: string): Item {
  const prev = others
    .filter((c) => c.id !== completion.id)
    .map((c) => c.date)
    .sort()
    .pop();
  const next: Item = { ...item, updatedAt: nowStamp };
  if (item.kind === 'routine') {
    next.lastDoneDate = prev;
    if (item.topics?.length) next.topicIndex = ((item.topicIndex ?? 0) - 1 + item.topics.length) % item.topics.length;
  } else if (isDuty(item)) {
    next.dueFrom = completion.date;
    next.lastDoneDate = prev;
  } else {
    next.status = 'open';
    next.doneAt = undefined;
  }
  return next;
}

/**
 * „Tag abschließen“: Offene Aufgaben von heute werden sofort frei gegeben (fester Tag „heute“
 * entfällt) und zählen als einmal verschoben. Der Planer legt sie dann auf die nächsten Tage,
 * weil `settings.closedDay` den heutigen Tag für Flexibles sperrt.
 */
export function closeDay(openToday: Item[], today: ISODate, nowStamp: string): Item[] {
  return openToday.map((t) => {
    const next: Item = { ...t, updatedAt: nowStamp };
    if (t.day && t.day <= today) next.day = undefined;
    if (t.nextStepAt && dateOfISO(t.nextStepAt) <= today) next.nextStepAt = undefined;
    if (!isDuty(t)) next.postponeCount = (t.postponeCount ?? 0) + 1;
    return next;
  });
}

export interface RolloverResult {
  changed: Item[];
  completions: Completion[];
  /** Anzahl Aufgaben, die neu eingeplant werden */
  postponed: number;
}

/**
 * Tageswechsel beim Öffnen der App: Offene Aufgaben vergangener Tage werden neu eingeplant
 * (Zähler „verschoben“ +1, egal wie viele Tage die App nicht offen war). Vergangene Termine
 * wandern ins Archiv. Gewohnheiten brauchen nichts: verpasste verfallen von selbst.
 */
export function rollover(data: AppData, today: ISODate, nowStamp: string): RolloverResult {
  const changed: Item[] = [];
  const completions: Completion[] = [];
  let postponed = 0;
  for (const item of data.items) {
    if (item.status !== 'open') continue;
    if (item.kind === 'task' && item.list === 'plan' && item.plannedDate && item.plannedDate < today) {
      const duty = isDuty(item);
      if (!duty) postponed++;
      changed.push({
        ...item,
        plannedDate: undefined,
        day: item.day && item.day < today ? undefined : item.day,
        postponeCount: duty ? item.postponeCount ?? 0 : (item.postponeCount ?? 0) + 1,
        updatedAt: nowStamp,
      });
    } else if (item.kind === 'appointment' && item.date && item.date < today) {
      const res = completeItem(item, nowStamp);
      res.completion.date = item.date;
      changed.push(res.item);
      completions.push(res.completion);
    }
  }
  return { changed, completions, postponed };
}

/** Manuelles Verschieben (Ausnahme): legt einen Tag fest und zählt mit. */
export function postponeTo(item: Item, day: ISODate, nowStamp: string): Item {
  return {
    ...item,
    day,
    plannedDate: undefined,
    postponeCount: (item.postponeCount ?? 0) + 1,
    updatedAt: nowStamp,
  };
}

export const POSTPONE_ASK_AT = 3;

export function needsPostponeQuestion(item: Item): boolean {
  return item.kind === 'task' && !isDuty(item) && item.status === 'open' && (item.postponeCount ?? 0) >= POSTPONE_ASK_AT;
}
