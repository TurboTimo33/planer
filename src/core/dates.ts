import type { ISODate } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

export function toISODate(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseISODate(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: ISODate, n: number): ISODate {
  const [y, m, d] = s.split('-').map(Number);
  return toISODate(new Date(y, m - 1, d + n));
}

/** Tage von a nach b (b - a), unabhängig von Sommerzeit */
export function diffDays(a: ISODate, b: ISODate): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

/** 1 = Montag … 7 = Sonntag */
export function isoWeekday(s: ISODate): number {
  const wd = parseISODate(s).getDay();
  return wd === 0 ? 7 : wd;
}

export function isWeekend(s: ISODate): boolean {
  return isoWeekday(s) >= 6;
}

export function addMonths(s: ISODate, n: number): ISODate {
  const [y, m, d] = s.split('-').map(Number);
  const target = new Date(y, m - 1 + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d, last));
  return toISODate(target);
}

export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function timeOf(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

export function nowMinutes(now: Date): number {
  return now.getHours() * 60 + now.getMinutes();
}

export const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const MONTHS = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];

/** "Mi, 30.12." */
export function fmtShort(s: ISODate): string {
  const d = parseISODate(s);
  return `${WEEKDAYS_SHORT[isoWeekday(s) - 1]}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;
}

/** "Mittwoch, 30. Dez." */
export function fmtLong(s: ISODate): string {
  const d = parseISODate(s);
  return `${WEEKDAYS_LONG[isoWeekday(s) - 1]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}`;
}

/** "heute", "morgen", "übermorgen", sonst "Mi, 30.12." */
export function fmtRelative(s: ISODate, today: ISODate): string {
  const d = diffDays(today, s);
  if (d === 0) return 'heute';
  if (d === 1) return 'morgen';
  if (d === 2) return 'übermorgen';
  if (d === -1) return 'gestern';
  return fmtShort(s);
}

export function fmtDuration(min: number): string {
  if (min < 60) return `${min} Min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}

/** Lokaler Zeitstempel "YYYY-MM-DDTHH:mm:ss" (bewusst ohne Zeitzone, damit das Datum lokal stimmt) */
export function stamp(d: Date): string {
  return `${toISODate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function dateOfISO(iso: string): ISODate {
  return iso.slice(0, 10);
}
