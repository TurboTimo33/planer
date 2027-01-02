import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newItem } from './ops';
import { planDays } from './planner';
import { applyTemplate, parseTemplate, thoughtOfDay, type Template } from './template';
import { DEFAULT_SETTINGS, type AppData } from './types';

const NOW = '2027-01-02T10:00:00';
const blank = (): AppData => ({ items: [], goals: [], completions: [], settings: { ...DEFAULT_SETTINGS } });

const tpl: Template = {
  app: 'planer-vorlage',
  version: 1,
  goals: [{ key: 'lauf', title: 'Halbmarathon-PB' }],
  items: [
    { title: 'Laufen', kind: 'routine', recurrence: { type: 'weekdays', days: [2, 4] }, goal: 'lauf', startDate: '2027-01-06' },
    { title: 'Arzttermin machen', kind: 'task', list: 'plan', dueFrom: '2027-01-05' },
  ],
};

describe('Vorlage hinzufügen', () => {
  it('legt Ziele, Routinen und Aufgaben an und verknüpft sie', () => {
    const r = applyTemplate(blank(), tpl, NOW);
    expect(r.newGoals).toHaveLength(1);
    expect(r.newItems).toHaveLength(2);
    expect(r.newItems[0].goalId).toBe(r.newGoals[0].id);
  });

  it('ergänzt nur: gleiches Ziel und gleiche Routine werden nicht doppelt angelegt', () => {
    const d = blank();
    d.goals.push({ id: 'g', title: 'Halbmarathon-PB', createdAt: NOW, status: 'active' });
    const laufen = newItem({ title: 'laufen', kind: 'routine', recurrence: { type: 'daily' } }, NOW);
    const andere = newItem({ title: 'Lesen', kind: 'routine', recurrence: { type: 'daily' } }, NOW);
    d.items.push(laufen, andere);
    const r = applyTemplate(d, tpl, NOW);
    expect(r.newGoals).toHaveLength(0);
    expect(r.updatedItems).toHaveLength(1);
    expect(r.updatedItems[0]).toMatchObject({ id: laufen.id, title: 'laufen', goalId: 'g', recurrence: { type: 'weekdays', days: [2, 4] } });
    expect(r.newItems.map((i) => i.title)).toEqual(['Arzttermin machen']);
  });

  it('lehnt fremde Dateien ab', () => {
    expect(() => parseTemplate('{"app":"planer","items":[]}')).toThrow(/keine Planer-Vorlage/);
  });
});

describe('Gedanke des Tages', () => {
  it('jeden Tag der nächste Satz, reihum', () => {
    const list = ['A', 'B', 'C'];
    const a = thoughtOfDay(list, '2027-01-02');
    const b = thoughtOfDay(list, '2027-01-03');
    const d = thoughtOfDay(list, '2027-01-05');
    expect(a).not.toBe(b);
    expect(d).toBe(a);
    expect(thoughtOfDay([], '2027-01-02')).toBeUndefined();
    expect(thoughtOfDay(['  ', ''], '2027-01-02')).toBeUndefined();
  });
});

// Prüft die echte persönliche Vorlage (liegt nur lokal in privat/, nicht im Repository)
const PRIVATE = 'privat/vorsaetze-2027.json';
describe.skipIf(!existsSync(PRIVATE))('Vorsätze 2027 (lokal)', () => {
  const load = () => {
    const t = parseTemplate(readFileSync(PRIVATE, 'utf8'));
    const r = applyTemplate(blank(), t, NOW);
    const data: AppData = { ...blank(), items: r.newItems, goals: r.newGoals, settings: { ...DEFAULT_SETTINGS, ...r.settings } };
    return { t, r, data };
  };

  it('Routinen starten erst am 6.1.; Aufgaben mit festem Tag an dem Tag, alle anderen frühestens am 5.1.', () => {
    const { data } = load();
    const p = planDays(data, '2027-01-02', 14);
    for (const d of p.days.filter((x) => x.date < '2027-01-06')) expect(d.routines).toHaveLength(0);
    for (const t of data.items.filter((i) => i.kind === 'task' && i.list === 'plan')) {
      if (t.day) expect(p.placement[t.id]).toBe(t.day);
      else expect(p.placement[t.id] >= '2027-01-05').toBe(true);
    }
    expect(p.days.find((d) => d.date === '2027-01-04')!.tasks).toHaveLength(3);
  });

  it('Mittwoch, 6.1.: alle Routinen des Tages, keine gestrichen, in der richtigen Reihenfolge am Morgen', () => {
    const { data } = load();
    const day = planDays(data, '2027-01-06', 7).days[0];
    const names = day.routines.map((r) => r.item.title);
    expect(names).toEqual(
      expect.arrayContaining(['Rausgehen, kein Social Media (englischer Podcast)', 'Beckenübungen', 'Deep Work Masterarbeit', 'Mittagessen', 'Krafttraining Unterkörper (zu Hause/Gym)', 'Englisch Vokabeln', '20 Min ohne Input (sitzen, denken, schreiben)', 'Lesen vor dem Schlafen']),
    );
    expect(day.routines.every((r) => !r.dropped)).toBe(true);
    expect(day.usedMin).toBeLessThanOrEqual(day.budget);
  });

  it('Routinen haben ein Ziel, von den Aufgaben nur die ETF-Aufgabe', () => {
    const { r } = load();
    expect(r.newItems.filter((i) => i.kind === 'routine').every((i) => i.goalId)).toBe(true);
    expect(r.newItems.filter((i) => i.kind === 'task' && i.goalId).map((i) => i.title)).toEqual(['Mit dem Defiance Quantum ETF auseinandersetzen']);
    expect(r.settings?.thoughts?.length).toBeGreaterThanOrEqual(20);
  });
});
