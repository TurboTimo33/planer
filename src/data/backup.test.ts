import { describe, expect, it } from 'vitest';
import { completeItem, newItem } from '../core/ops';
import { DEFAULT_SETTINGS, type AppData } from '../core/types';
import { parseBackup, toBackupJson } from './backup';

describe('Backup', () => {
  it('Sichern und Laden verliert nichts (Aufgaben, Routinen, Termine, Ziele, Archiv, Einstellungen)', () => {
    const now = '2027-01-01T10:00:00';
    const task = newItem({ title: 'Hausarbeit', priority: 'must', deadline: '2027-01-15', notes: 'Kapitel 2\nmit Umlauten äöüß', goalId: 'g1' }, now);
    const routine = newItem({ title: 'Laufen', kind: 'routine', recurrence: { type: 'weekdays', days: [1, 3, 5] }, window: { type: 'block', block: 'morning' }, goalId: 'g1' }, now);
    const appt = newItem({ title: 'Friseur', kind: 'appointment', date: '2027-01-06', time: '15:00', travelMin: 15 }, now);
    const idea = newItem({ title: 'Spanisch lernen', list: 'someday', resurfaceAt: '2027-04-01' }, now);
    const done = completeItem(routine, now);
    const data: AppData = {
      items: [task, done.item, appt, idea],
      goals: [{ id: 'g1', title: 'Halbmarathon', createdAt: now, status: 'active' }],
      completions: [done.completion],
      settings: { ...DEFAULT_SETTINGS, budgetWeekday: 300, maxTasks: 8 },
    };
    const restored = parseBackup(toBackupJson(data, now));
    expect(restored).toEqual(data);
  });

  it('lehnt fremde Dateien ab, statt Daten zu überschreiben', () => {
    expect(() => parseBackup('{"foo": 1}')).toThrow(/keine Planer-Sicherung/);
    expect(() => parseBackup('kein json')).toThrow();
  });
});
