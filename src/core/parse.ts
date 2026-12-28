import { addDays, isoWeekday, toISODate } from './dates';
import type { ISODate } from './types';

export interface QuickParse {
  title: string;
  date?: ISODate;
  time?: string;
  deadline?: ISODate;
  /** Uhrzeit erkannt → Vorschlag: Termin */
  isAppointment: boolean;
}

const WEEKDAY_WORDS: [RegExp, number, boolean][] = [
  [/montags?/, 1, false],
  [/dienstags?/, 2, false],
  [/mittwochs?/, 3, false],
  [/donnerstags?/, 4, false],
  [/freitags?/, 5, false],
  [/samstags?/, 6, false],
  [/sonntags?/, 7, false],
  [/mo\.?/, 1, true],
  [/di\.?/, 2, true],
  [/mi\.?/, 3, true],
  [/do\.?/, 4, true],
  [/fr\.?/, 5, true],
  [/sa\.?/, 6, true],
  [/so\.?/, 7, true],
];

function nextWeekday(today: ISODate, wd: number, forceNext: boolean): ISODate {
  let delta = (wd - isoWeekday(today) + 7) % 7;
  if (forceNext && delta === 0) delta = 7;
  return addDays(today, delta);
}

function resolveDate(word: string, today: ISODate): ISODate | undefined {
  const w = word.toLowerCase();
  if (w === 'heute') return today;
  if (w === 'morgen') return addDays(today, 1);
  if (w === 'übermorgen' || w === 'uebermorgen') return addDays(today, 2);
  const m = w.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})?$/);
  if (m) {
    const [y0] = today.split('-').map(Number);
    let year = m[3] ? Number(m[3]) : y0;
    if (year < 100) year += 2000;
    const d = new Date(year, Number(m[2]) - 1, Number(m[1]));
    let iso = toISODate(d);
    if (!m[3] && iso < today) iso = toISODate(new Date(year + 1, Number(m[2]) - 1, Number(m[1])));
    return iso;
  }
  for (const [re, wd] of WEEKDAY_WORDS) {
    if (new RegExp(`^${re.source}$`).test(w)) return nextWeekday(today, wd, false);
  }
  return undefined;
}

const DATE_WORD =
  '(?:heute|morgen|übermorgen|uebermorgen|\\d{1,2}\\.\\d{1,2}\\.(?:\\d{2,4})?|montags?|dienstags?|mittwochs?|donnerstags?|freitags?|samstags?|sonntags?|mo\\.?|di\\.?|mi\\.?|do\\.?|fr\\.?|sa\\.?|so\\.?)';

/**
 * Erkennt in einer schnellen Eingabe wie „Friseur Mi 15 Uhr“ Tag, Uhrzeit und
 * „bis Fr“ (Deadline). Mit Uhrzeit wird ein Termin vorgeschlagen.
 */
export function parseQuick(input: string, today: ISODate): QuickParse {
  let text = ` ${input.trim()} `;
  let time: string | undefined;
  let date: ISODate | undefined;
  let deadline: ISODate | undefined;

  const timePatterns = [
    /\s(?:um\s+|ab\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*uhr(?=\s)/i,
    /\s(?:um\s+|ab\s+)?(\d{1,2}):(\d{2})(?=\s)/i,
    /\sum\s+(\d{1,2})(?=\s)/i,
  ];
  for (const re of timePatterns) {
    const m = text.match(re);
    if (m) {
      const h = Number(m[1]);
      const min = m[2] ? Number(m[2]) : 0;
      if (h <= 23 && min <= 59) {
        time = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
        text = text.replace(m[0], ' ');
        break;
      }
    }
  }

  const dl = text.match(new RegExp(`\\s(?:bis|deadline)\\s+(?:zum\\s+|am\\s+)?(${DATE_WORD})(?=\\s)`, 'i'));
  if (dl) {
    const d = resolveDate(dl[1].replace(/\.$/, (s) => (/\d/.test(dl[1]) ? s : '')), today);
    if (d) {
      deadline = d;
      text = text.replace(dl[0], ' ');
    }
  }

  const re = new RegExp(`\\s(am\\s+|nächsten\\s+|nächste\\s+|kommenden\\s+)?(${DATE_WORD})(?=\\s)`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const word = m[2];
    const isShort = /^(mo|di|mi|do|fr|sa|so)\.?$/i.test(word);
    // Kurzformen wie „so“ oder „do“ nur mit Uhrzeit oder „am“, sonst sind es normale Wörter.
    if (isShort && !time && !m[1]) continue;
    const clean = /\d/.test(word) ? word : word.replace(/\.$/, '');
    const d = resolveDate(clean, today);
    if (d) {
      const forceNext = !!m[1] && /nächst|kommend/i.test(m[1]);
      date = forceNext && !/\d|heute|morgen/i.test(clean) ? nextWeekday(today, isoWeekday(d), true) : d;
      text = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
      break;
    }
  }

  const title = text
    .replace(/\s+/g, ' ')
    .replace(/\s(am|um|ab)\s*$/i, '')
    .trim();

  if (time && !date) date = today;
  return { title: title || input.trim(), date, time, deadline, isAppointment: !!time };
}

/**
 * Mehrzeiliges Einfügen (z. B. aus Apple Notizen): eine Zeile = ein Eintrag.
 * Aufzählungszeichen und Kästchen werden entfernt, reine Wochentags-Überschriften übersprungen.
 */
export function splitPastedLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^\s*(?:[-–•*·◦▪]|\[[ xX]?\]|☐|☑|✓|✔|\d+[.)])\s*/, '')
        .trim(),
    )
    .filter((l) => l.length > 0)
    .filter((l) => !/^(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\b[\s,.\d]*$/i.test(l));
}
