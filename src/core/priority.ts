import { dateOfISO, diffDays } from './dates';
import { DEFAULT_DURATION, type ISODate, type Item, type Priority } from './types';

export const PRIO_RANK: Record<Priority, number> = { must: 0, should: 1, could: 2 };
export const PRIO_LABEL: Record<Priority, string> = { must: 'hoch', should: 'mittel', could: 'gering' };

/** Aufgaben mit Priorität „gering“ steigen nach so vielen Tagen eine Stufe (höchstens bis „mittel“). */
export const AGING_DAYS = 14;
/** Deadlines in diesem Abstand gelten als „nah“ und gehen vor Priorität. */
export const URGENT_DAYS = 7;

export function effectivePriority(item: Item, today: ISODate): { prio: Priority; aged: boolean } {
  const p = item.priority ?? 'should';
  if (p === 'could') {
    const since = dateOfISO(item.priorityAt ?? item.createdAt);
    if (diffDays(since, today) >= AGING_DAYS) return { prio: 'should', aged: true };
  }
  return { prio: p, aged: false };
}

export function duration(item: Item): number {
  return item.durationMin ?? DEFAULT_DURATION;
}

export function hasUrgentDeadline(item: Item, today: ISODate): boolean {
  return !!item.deadline && diffDays(today, item.deadline) <= URGENT_DAYS;
}

/**
 * Feste Reihenfolge: nahe Deadline vor Priorität vor (fernerer) Deadline vor Alter.
 * Negativ = a kommt zuerst.
 */
export function compareTasks(a: Item, b: Item, today: ISODate): number {
  const ua = hasUrgentDeadline(a, today);
  const ub = hasUrgentDeadline(b, today);
  if (ua !== ub) return ua ? -1 : 1;
  if (ua && ub && a.deadline !== b.deadline) return a.deadline! < b.deadline! ? -1 : 1;
  const pa = PRIO_RANK[effectivePriority(a, today).prio];
  const pb = PRIO_RANK[effectivePriority(b, today).prio];
  if (pa !== pb) return pa - pb;
  const da = a.deadline ?? '9999-12-31';
  const db = b.deadline ?? '9999-12-31';
  if (da !== db) return da < db ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
