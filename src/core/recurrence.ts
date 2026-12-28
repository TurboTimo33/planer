import { addDays, dateOfISO, diffDays, isoWeekday } from './dates';
import type { ISODate, Item, Recurrence } from './types';

/** Erster Tag >= from, an dem der Rhythmus greift (für Wochentage), sonst from selbst. */
export function firstOccurrenceFrom(rec: Recurrence, from: ISODate): ISODate {
  if (rec.type !== 'weekdays' || rec.days.length === 0) return from;
  for (let i = 0; i < 7; i++) {
    const d = addDays(from, i);
    if (rec.days.includes(isoWeekday(d))) return d;
  }
  return from;
}

/** Nächster fälliger Tag nach dem Erledigen am Tag `doneDate`. */
export function nextAfterDone(rec: Recurrence, doneDate: ISODate): ISODate {
  switch (rec.type) {
    case 'daily':
      return addDays(doneDate, 1);
    case 'interval':
      return addDays(doneDate, Math.max(1, rec.days));
    case 'weekdays':
      return firstOccurrenceFrom(rec, addDays(doneDate, 1));
  }
}

export function routineStart(r: Item): ISODate {
  return r.startDate ?? dateOfISO(r.createdAt);
}

/**
 * Ist eine Gewohnheit (Routine) am Tag `day` fällig? `today` ist der heutige Tag;
 * Tage vor heute werden nicht nachgeholt (verpasste Gewohnheiten verfallen).
 *
 * „Alle X Tage“ rechnet ab dem letzten Erledigen. Ist der Termin verpasst,
 * ist die Routine heute fällig, aber nur einmal (kein Stapeln).
 */
export function habitDueOn(r: Item, day: ISODate, today: ISODate): boolean {
  const rec = r.recurrence;
  if (!rec || day < today) return false;
  const start = routineStart(r);
  if (day < start) return false;
  switch (rec.type) {
    case 'daily':
      return true;
    case 'weekdays':
      return rec.days.includes(isoWeekday(day));
    case 'interval': {
      const x = Math.max(1, rec.days);
      let next = r.lastDoneDate ? addDays(r.lastDoneDate, x) : start;
      if (next < today) next = today;
      if (day < next) return false;
      return diffDays(next, day) % x === 0;
    }
  }
}

/** Wie oft war eine Gewohnheit im Zeitraum [from, to] geplant? (für den Ziel-Fortschritt) */
export function plannedCount(r: Item, from: ISODate, to: ISODate, doneDates: ISODate[]): number {
  const rec = r.recurrence;
  if (!rec) return 0;
  const start = routineStart(r);
  const begin = start > from ? start : from;
  if (begin > to) return 0;
  const days = diffDays(begin, to) + 1;
  switch (rec.type) {
    case 'daily':
      return days;
    case 'weekdays': {
      let n = 0;
      for (let i = 0; i < days; i++) if (rec.days.includes(isoWeekday(addDays(begin, i)))) n++;
      return n;
    }
    case 'interval': {
      // Mindestens so oft, wie es erledigt wurde; sonst Länge/Intervall.
      const ideal = Math.ceil(days / Math.max(1, rec.days));
      const done = doneDates.filter((d) => d >= begin && d <= to).length;
      return Math.max(ideal, done);
    }
  }
}

export function recurrenceLabel(rec?: Recurrence): string {
  if (!rec) return 'einmalig';
  switch (rec.type) {
    case 'daily':
      return 'täglich';
    case 'interval':
      return rec.days === 1 ? 'täglich' : `alle ${rec.days} Tage`;
    case 'weekdays': {
      const names = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
      return [...rec.days].sort().map((d) => names[d - 1]).join(', ');
    }
  }
}

/** Aktuelles Thema eines Deep-Dive-Blocks */
export function currentTopic(r: Item): string | undefined {
  if (!r.topics || r.topics.length === 0) return undefined;
  return r.topics[(r.topicIndex ?? 0) % r.topics.length];
}
