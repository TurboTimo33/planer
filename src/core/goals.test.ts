import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import { goalProgress, somedayCardDue, somedayResurface } from './goals';
import { completeItem, newItem } from './ops';
import { rowToItem } from '../data/siri';
import { DEFAULT_SETTINGS, type AppData, type Goal } from './types';

const MON = '2027-01-04';

describe('Ziel-Fortschritt', () => {
  it('zählt Abhaken automatisch, ohne Streaks', () => {
    const goal: Goal = { id: 'g', title: 'Fit bleiben', createdAt: `${addDays(MON, -30)}T08:00:00`, status: 'active' };
    let r = newItem({ title: 'Laufen', kind: 'routine', recurrence: { type: 'weekdays', days: [1, 3, 5] }, goalId: 'g', startDate: addDays(MON, -27) }, `${addDays(MON, -27)}T08:00:00`);
    const comps = [];
    for (const d of [-27, -25, -20, -13, -6, 0]) {
      const res = completeItem(r, `${addDays(MON, d)}T18:00:00`);
      r = res.item;
      comps.push(res.completion);
    }
    const data: AppData = { items: [r], goals: [goal], completions: comps, settings: DEFAULT_SETTINGS };
    // Tag noch offen: heutiges Abhaken ist nur vorgemerkt
    const open = goalProgress(goal, data, MON);
    expect(open.total).toBe(5);
    expect(open.pending).toBe(1);
    expect(open.headline).toBe('5-mal am Ziel gearbeitet: Laufen 5×');
    expect(open.pendingText).toBe('Heute 1× abgehakt, zählt nach dem Tagesabschluss');
    // Tag abgeschlossen: zählt mit
    const closed = goalProgress(goal, { ...data, settings: { ...DEFAULT_SETTINGS, closedDay: MON } }, MON);
    expect(closed.total).toBe(6);
    expect(closed.pending).toBe(0);
    expect(closed.recentPlanned).toBe(12);
    expect(closed.headline).toBe('6-mal am Ziel gearbeitet: Laufen 6×');
    expect(closed.recent).toBe('Letzte 4 Wochen: 6 von 12 geplanten Malen erledigt');
    // Am nächsten Tag zählt es auch ohne Abschluss
    expect(goalProgress(goal, data, addDays(MON, 1)).total).toBe(6);
  });
});

describe('Irgendwann-Wiedervorlage', () => {
  it('höchstens 5, am längsten nicht angeschaut zuerst, „Später“ respektiert', () => {
    const items = Array.from({ length: 8 }, (_, i) =>
      newItem({ title: `Idee ${i}`, list: 'someday', lastViewedAt: `${addDays(MON, -100 + i)}T08:00:00` }, `${addDays(MON, -100)}T08:00:00`),
    );
    items[0].resurfaceAt = addDays(MON, 30);
    const card = somedayResurface(items, MON);
    expect(card.map((i) => i.title)).toEqual(['Idee 1', 'Idee 2', 'Idee 3', 'Idee 4', 'Idee 5']);
  });

  it('Backlog-Check: fällig bei Erinnerungsdatum oder alle 4 Wochen', async () => {
    const { backlogCheckDue } = await import('./goals');
    const idea = newItem({ title: 'Altersvorsorge', list: 'someday' }, `${addDays(MON, -10)}T08:00:00`);
    expect(backlogCheckDue([], undefined, MON)).toBe(false);
    expect(backlogCheckDue([idea], `${addDays(MON, -3)}T08:00:00`, MON)).toBe(false);
    expect(backlogCheckDue([idea], `${addDays(MON, -28)}T08:00:00`, MON)).toBe(true);
    const remind = { ...idea, resurfaceAt: MON };
    expect(backlogCheckDue([remind], `${addDays(MON, -1)}T08:00:00`, MON)).toBe(true);
    expect(backlogCheckDue([{ ...idea, resurfaceAt: addDays(MON, 5) }], `${addDays(MON, -40)}T08:00:00`, MON)).toBe(false);
  });

  it('Karte alle 4 Wochen', () => {
    expect(somedayCardDue(undefined, MON)).toBe(true);
    expect(somedayCardDue(`${addDays(MON, -27)}T10:00:00`, MON)).toBe(false);
    expect(somedayCardDue(`${addDays(MON, -28)}T10:00:00`, MON)).toBe(true);
  });
});

describe('Siri-Anbindung', () => {
  const row = (title: string, kind: string | null, when_text: string | null = null, priority: string | null = null) => ({
    id: 1,
    created_at: '',
    title,
    kind,
    when_text,
    priority,
  });
  const now = `${MON}T08:00:00`;

  it('Termin mit Tag und Uhrzeit', () => {
    const i = rowToItem(row('Friseur', 'Termin', 'Mittwoch 15 Uhr'), MON, now);
    expect(i).toMatchObject({ kind: 'appointment', date: '2027-01-06', time: '15:00', suggestCalendar: true, source: 'siri' });
  });

  it('Termin ohne erkennbare Uhrzeit wird sicher als Aufgabe eingeplant', () => {
    const i = rowToItem(row('Arzt', 'Termin', 'irgendwann nächste Woche'), MON, now);
    expect(i).toMatchObject({ kind: 'task', list: 'plan' });
    expect(i.notes).toMatch(/nächste Woche/);
  });

  it('ein einziger gesprochener Satz wird richtig eingeordnet', () => {
    const one = (t: string) => rowToItem(row(t, null), MON, now);
    expect(one('Mail an Prof Müller')).toMatchObject({ kind: 'task', list: 'plan', title: 'Mail an Prof Müller' });
    expect(one('Friseur Mittwoch 15 Uhr')).toMatchObject({ kind: 'appointment', title: 'Friseur', date: '2027-01-06', time: '15:00' });
    expect(one('Hausarbeit abgeben bis Freitag')).toMatchObject({ kind: 'task', title: 'Hausarbeit abgeben', deadline: '2027-01-08' });
    expect(one('Idee Spanisch lernen')).toMatchObject({ list: 'someday', title: 'Spanisch lernen' });
    expect(one('Wichtig Steuer machen')).toMatchObject({ priority: 'must', title: 'Steuer machen' });
    expect(one('wäsche morgen')).toMatchObject({ title: 'Wäsche', day: '2027-01-05' });
  });

  it('Aufgabe wird eingeplant, Idee kommt in den Backlog', () => {
    expect(rowToItem(row('Mail an X', 'Aufgabe'), MON, now).list).toBe('plan');
    expect(rowToItem(row('Spanisch lernen', 'Idee'), MON, now).list).toBe('someday');
    expect(rowToItem(row('Mail an X', 'Aufgabe', null, 'Muss'), MON, now)).toMatchObject({ list: 'plan', priority: 'must' });
  });
});
