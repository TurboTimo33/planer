import { addDays, minutesOf, timeOf } from './dates';
import type { Item, Settings } from './types';

const DAY_CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function dt(date: string, time?: string): string {
  const d = date.replace(/-/g, '');
  if (!time) return d;
  return `${d}T${time.replace(':', '')}00`;
}

/** Zeilen über 75 Zeichen umbrechen (RFC 5545) */
function fold(line: string): string {
  if (line.length <= 74) return line;
  const parts: string[] = [];
  let rest = line;
  parts.push(rest.slice(0, 74));
  rest = rest.slice(74);
  while (rest.length) {
    parts.push(' ' + rest.slice(0, 73));
    rest = rest.slice(73);
  }
  return parts.join('\r\n');
}

function wrap(events: string[][], nowUtc: string): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Planer//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const ev of events) lines.push('BEGIN:VEVENT', `DTSTAMP:${nowUtc}`, ...ev, 'END:VEVENT');
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

function alarm(trigger: string, text: string): string[] {
  return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(text)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
}

export function utcStamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Termin mit Erinnerung rechtzeitig vor dem Losgehen */
export function appointmentIcs(a: Item, now: Date): string {
  const start = a.time ?? '09:00';
  const dur = a.durationMin ?? 60;
  const endMin = minutesOf(start) + dur;
  const endDate = endMin >= 1440 ? addDays(a.date!, 1) : a.date!;
  const before = (a.travelMin ?? 0) + 15;
  const ev = [
    `UID:${a.id}@planer`,
    `SUMMARY:${esc(a.title)}`,
    `DTSTART:${dt(a.date!, start)}`,
    `DTEND:${dt(endDate, timeOf(endMin))}`,
  ];
  if (a.location) ev.push(`LOCATION:${esc(a.location)}`);
  const desc = [a.notes, a.travelMin ? `Wegzeit: ${a.travelMin} Min` : ''].filter(Boolean).join('\n');
  if (desc) ev.push(`DESCRIPTION:${esc(desc)}`);
  ev.push(...alarm(`-PT${before}M`, a.travelMin ? `Losgehen: ${a.title}` : a.title));
  return wrap([ev], utcStamp(now));
}

/** Harte Deadline: ganztägiger Eintrag, Erinnerung am Vortag um 9 Uhr und am Tag selbst um 8 Uhr */
export function deadlineIcs(t: Item, now: Date): string {
  const ev = [
    `UID:${t.id}-deadline@planer`,
    `SUMMARY:${esc(`Deadline: ${t.title}`)}`,
    `DTSTART;VALUE=DATE:${dt(t.deadline!)}`,
    `DTEND;VALUE=DATE:${dt(addDays(t.deadline!, 1))}`,
  ];
  if (t.notes) ev.push(`DESCRIPTION:${esc(t.notes)}`);
  ev.push(...alarm('-PT15H', `Morgen Deadline: ${t.title}`), ...alarm('PT8H', `Heute Deadline: ${t.title}`));
  return wrap([ev], utcStamp(now));
}

/** Routine als wiederkehrender Termin */
export function routineIcs(r: Item, settings: Settings, now: Date): string {
  const rec = r.recurrence ?? { type: 'daily' as const };
  const start =
    r.window?.type === 'time' ? r.window.time : r.window ? settings.blocks[r.window.block][0] : '08:00';
  const dur = r.durationMin ?? 30;
  const startDate = r.startDate ?? new Date().toISOString().slice(0, 10);
  let rrule: string;
  if (rec.type === 'daily') rrule = 'FREQ=DAILY';
  else if (rec.type === 'interval') rrule = `FREQ=DAILY;INTERVAL=${Math.max(1, rec.days)}`;
  else rrule = `FREQ=WEEKLY;BYDAY=${[...rec.days].sort().map((d) => DAY_CODES[d - 1]).join(',')}`;
  const ev = [
    `UID:${r.id}-routine@planer`,
    `SUMMARY:${esc(r.title)}`,
    `DTSTART:${dt(startDate, start)}`,
    `DTEND:${dt(startDate, timeOf(minutesOf(start) + dur))}`,
    `RRULE:${rrule}`,
  ];
  if (r.notes) ev.push(`DESCRIPTION:${esc(r.notes)}`);
  ev.push(...alarm('-PT10M', r.title));
  return wrap([ev], utcStamp(now));
}
