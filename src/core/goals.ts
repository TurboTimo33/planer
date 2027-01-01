import { addDays, addMonths, dateOfISO, diffDays } from './dates';
import { plannedCount } from './recurrence';
import type { AppData, Goal, ISODate, Item } from './types';

export interface GoalProgress {
  total: number;
  recentDone: number;
  recentPlanned: number;
  /** „4-mal am Ziel gearbeitet: Laufen 3×, Intervalltraining 1×“ */
  headline: string;
  /** „Letzte 4 Wochen: 3 von 4 geplanten Malen erledigt“ (leer, wenn nichts geplant war) */
  recent: string;
  /** Heute Abgehaktes, das erst mit dem Tagesabschluss zählt */
  pending: number;
  pendingText: string;
}

/**
 * Fortschritt eines Ziels: wie oft und womit daran gearbeitet wurde – bewusst ohne Streaks.
 * Heute Abgehaktes zählt erst, wenn der Tag abgeschlossen ist (oder vorbei ist),
 * damit versehentliches Abhaken und Wieder-Öffnen nie mitzählt.
 */
export function goalProgress(goal: Goal, data: AppData, today: ISODate): GoalProgress {
  const closed = data.settings.closedDay === today;
  // Zeitraum: die letzten 4 Wochen bis einschließlich des letzten gezählten Tages
  const until = closed ? today : addDays(today, -1);
  const from = addDays(until, -27);
  const all = data.completions.filter((c) => c.goalId === goal.id);
  const comps = all.filter((c) => c.date <= until);
  const pending = all.length - comps.length;
  const total = comps.length;
  const recent = comps.filter((c) => c.date >= from && c.date <= until);
  const recentDone = recent.length;

  let planned = 0;
  const linked = data.items.filter((i) => i.goalId === goal.id && i.status !== 'deleted');
  for (const item of linked) {
    if (item.kind === 'routine') {
      const doneDates = recent.filter((c) => c.itemId === item.id).map((c) => c.date);
      planned += plannedCount(item, from, until, doneDates);
    } else {
      const doneHere = recent.filter((c) => c.itemId === item.id).length;
      // Einmalige Aufgaben zählen als geplant, wenn sie im Zeitraum erledigt wurden oder heute/früher dran waren.
      const dueRecently = item.status === 'open' && item.plannedDate && item.plannedDate <= until;
      planned += Math.max(doneHere, dueRecently ? 1 : 0);
    }
  }
  planned = Math.max(planned, recentDone);

  // Womit wurde am Ziel gearbeitet? (Titel der Aufgaben/Routinen, häufigste zuerst)
  const counts = new Map<string, number>();
  for (const c of comps) {
    const title = data.items.find((i) => i.id === c.itemId)?.title ?? c.title;
    counts.set(title, (counts.get(title) ?? 0) + 1);
  }
  const by = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${t} ${n}×`)
    .join(', ');

  const headline =
    total === 0
      ? linked.length || pending
        ? 'Noch nicht daran gearbeitet'
        : 'Noch nichts verknüpft. Wähle das Ziel bei einer Aufgabe oder Routine.'
      : `${total === 1 ? 'Einmal' : `${total}-mal`} am Ziel gearbeitet: ${by}`;
  const recentText = planned > 0 ? `Letzte 4 Wochen: ${recentDone} von ${planned} geplanten Malen erledigt` : '';
  const pendingText = pending ? `Heute ${pending}× abgehakt, zählt nach dem Tagesabschluss` : '';
  return { total, recentDone, recentPlanned: planned, headline, recent: recentText, pending, pendingText };
}

/**
 * Backlog-Wiedervorlage: höchstens 5 Einträge, die am längsten nicht angeschaut wurden.
 * Einträge mit „Später“ erscheinen erst wieder ab ihrem Wiedervorlage-Datum.
 */
export function somedayResurface(items: Item[], today: ISODate, max = 5): Item[] {
  const key = (i: Item) => (i.resurfaceAt ? `0${i.resurfaceAt}` : `1${i.lastViewedAt ?? i.createdAt}`);
  return items
    .filter((i) => i.list === 'someday' && i.status === 'open')
    .filter((i) => !i.resurfaceAt || i.resurfaceAt <= today)
    .sort((a, b) => key(a).localeCompare(key(b)))
    .slice(0, max);
}

/**
 * Backlog-Check fällig? Wenn ein Eintrag sein Erinnerungsdatum erreicht hat,
 * oder spätestens alle 4 Wochen, solange der Backlog nicht leer ist.
 */
export function backlogCheckDue(items: Item[], lastReviewAt: string | undefined, today: ISODate): boolean {
  const open = items.filter((i) => i.list === 'someday' && i.status === 'open');
  if (open.length === 0) return false;
  if (open.some((i) => i.resurfaceAt && i.resurfaceAt <= today)) return true;
  // Noch nie geprüft: ab 4 Wochen nach dem ältesten Eintrag
  const since = lastReviewAt ?? open.reduce((min, i) => (i.createdAt < min ? i.createdAt : min), open[0].createdAt);
  return somedayCardDue(since, today) && somedayResurface(items, today).length > 0;
}

/** Die Wiedervorlage-Karte erscheint alle 4 Wochen im Wochenreview. */
export function somedayCardDue(lastSomedayReviewAt: string | undefined, today: ISODate): boolean {
  if (!lastSomedayReviewAt) return true;
  return diffDays(dateOfISO(lastSomedayReviewAt), today) >= 28;
}

export function laterDate(today: ISODate, months: 1 | 3 | 6): ISODate {
  return addMonths(today, months);
}

/**
 * Wochenreview empfohlen: sonntags oder wenn das letzte länger als 7 Tage her ist.
 * Noch nie gemacht: frühestens eine Woche nach dem ersten Eintrag.
 */
export function weeklyReviewSuggested(last: string | undefined, today: ISODate, weekday: number, firstUse?: string): boolean {
  if (!last) return !!firstUse && diffDays(dateOfISO(firstUse), today) >= 7;
  const days = diffDays(dateOfISO(last), today);
  return days >= 7 || (weekday === 7 && days >= 1);
}

/** Backup-Erinnerung: alle 7 Tage, frühestens eine Woche nach dem ersten Eintrag */
export function backupSuggested(lastBackupAt: string | undefined, today: ISODate, items: Item[], lastCloudAt?: string): boolean {
  if (items.length === 0) return false;
  if (lastCloudAt && diffDays(dateOfISO(lastCloudAt), today) < 7) return false;
  const since = lastBackupAt ?? items.reduce((min, i) => (i.createdAt < min ? i.createdAt : min), items[0].createdAt);
  return diffDays(dateOfISO(since), today) >= 7;
}

/** Zeitpunkt des ältesten Eintrags (für Erinnerungen, die erst nach einer Weile sinnvoll sind) */
export function firstItemDate(items: Item[]): string | undefined {
  return items.reduce<string | undefined>((min, i) => (!min || i.createdAt < min ? i.createdAt : min), undefined);
}
