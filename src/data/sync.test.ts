import { describe, expect, it } from 'vitest';
import { completeItem, newItem } from '../core/ops';
import { DEFAULT_SETTINGS, type AppData } from '../core/types';
import { applyState, asNewTruth, fingerprint, mergeStates, stateOf } from './sync';

const T = (h: number) => `2027-01-01T${String(h).padStart(2, '0')}:00:00`;
const TODAY = '2027-01-01';

function data(partial: Partial<AppData> = {}): AppData {
  return { items: [], goals: [], completions: [], settings: { ...DEFAULT_SETTINGS }, ...partial };
}

describe('Sync: Zusammenführen', () => {
  it('neue Einträge von beiden Geräten landen überall', () => {
    const laptop = data({ items: [newItem({ title: 'Vom Laptop' }, T(8))] });
    const iphone = data({ items: [newItem({ title: 'Vom iPhone' }, T(9))] });
    const m = mergeStates(stateOf(laptop), stateOf(iphone), TODAY);
    expect(m.items.map((i) => i.title).sort()).toEqual(['Vom Laptop', 'Vom iPhone'].sort());
  });

  it('bei derselben Aufgabe gewinnt die jüngste Änderung', () => {
    const base = newItem({ title: 'Hausarbeit', priority: 'should' }, T(8));
    const onLaptop = { ...base, priority: 'must' as const, updatedAt: T(10) };
    const onIphone = { ...base, title: 'Hausarbeit (alt)', updatedAt: T(9) };
    const m = mergeStates(stateOf(data({ items: [onLaptop] })), stateOf(data({ items: [onIphone] })), TODAY);
    expect(m.items).toHaveLength(1);
    expect(m.items[0]).toMatchObject({ title: 'Hausarbeit', priority: 'must' });
  });

  it('Reihenfolge egal: beide Geräte kommen zum selben Ergebnis', () => {
    const a = data({ items: [newItem({ title: 'A' }, T(8)), { ...newItem({ title: 'X' }, T(8)), id: 'x', updatedAt: T(11) }] });
    const b = data({ items: [newItem({ title: 'B' }, T(9)), { ...newItem({ title: 'X alt' }, T(8)), id: 'x', updatedAt: T(10) }] });
    const ab = mergeStates(stateOf(a), stateOf(b), TODAY);
    const ba = mergeStates(stateOf(b), stateOf(a), TODAY);
    expect(fingerprint(ab)).toBe(fingerprint(ba));
  });

  it('Abhaken auf dem iPhone, danach „wieder öffnen“: kommt nicht vom Laptop zurück', () => {
    const task = newItem({ title: 'Laufen', kind: 'routine', recurrence: { type: 'daily' } }, T(7));
    const done = completeItem(task, T(8));
    // Laptop kennt das Abhaken schon (früherer Sync)
    const laptop = data({ items: [done.item], completions: [done.completion] });
    // iPhone hat es wieder geöffnet: Archiv-Eintrag entfernt, Grabstein gesetzt
    const iphone = data({ items: [{ ...done.item, updatedAt: T(9) }], settings: { ...DEFAULT_SETTINGS, tombstones: { [done.completion.id]: T(9) } } });
    const m = mergeStates(stateOf(laptop), stateOf(iphone), TODAY);
    expect(m.completions).toHaveLength(0);
  });

  it('Abhaken wird nie verdoppelt oder verloren', () => {
    const task = newItem({ title: 'Müll' }, T(7));
    const done = completeItem(task, T(8));
    const a = data({ items: [done.item], completions: [done.completion] });
    const b = data({ items: [task] });
    const m = mergeStates(stateOf(a), stateOf(b), TODAY);
    expect(m.completions).toHaveLength(1);
    expect(m.items[0].status).toBe('done');
  });

  it('gemeinsame Einstellungen: jüngste gewinnt, Geräte-Einstellungen bleiben', () => {
    const laptop = data({ settings: { ...DEFAULT_SETTINGS, budgetWeekday: 300, sharedUpdatedAt: T(10), lastBackupAt: T(1) } });
    const iphone = data({ settings: { ...DEFAULT_SETTINGS, budgetWeekday: 420, sharedUpdatedAt: T(9), lastBackupAt: T(5) } });
    const m = mergeStates(stateOf(iphone), stateOf(laptop), TODAY);
    const applied = applyState(iphone, m);
    expect(applied.settings.budgetWeekday).toBe(300);
    expect(applied.settings.lastBackupAt).toBe(T(5));
  });

  it('„Tag abschließen“ auf dem Laptop gilt auch auf dem iPhone', () => {
    const laptop = data({ settings: { ...DEFAULT_SETTINGS, closedDay: TODAY, sharedUpdatedAt: T(21) } });
    const iphone = data();
    const applied = applyState(iphone, mergeStates(stateOf(iphone), stateOf(laptop), TODAY));
    expect(applied.settings.closedDay).toBe(TODAY);
  });

  it('keine Änderung, wenn beide gleich sind (kein unnötiges Hochladen)', () => {
    const d = data({ items: [newItem({ title: 'A' }, T(8))] });
    const m = mergeStates(stateOf(d), stateOf(d), TODAY);
    expect(fingerprint(m)).toBe(fingerprint(stateOf(d)));
  });

  it('eine alte Sicherung laden wird der neue gemeinsame Stand', () => {
    const old = newItem({ title: 'Alt' }, T(6));
    const neu = newItem({ title: 'Neu, später gelöscht werden soll' }, T(8));
    const current = data({ items: [{ ...old, title: 'Alt (geändert)', updatedAt: T(9) }, neu] });
    const restored = data({ items: [old] });
    const truth = asNewTruth(current, restored, T(12));
    // Das andere Gerät hat noch den aktuellen Stand; nach dem Zusammenführen gilt die Sicherung
    const other = data({ items: current.items });
    const m = mergeStates(stateOf(truth), stateOf(other), TODAY);
    expect(m.items.map((i) => i.title)).toEqual(['Alt']);
  });
});
