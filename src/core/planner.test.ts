import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import { completeItem, newItem, rollover } from './ops';
import { planDays, routineFitWarnings } from './planner';
import { effectivePriority } from './priority';
import { habitDueOn } from './recurrence';
import { DEFAULT_SETTINGS, type AppData, type Item } from './types';

// Montag, 4. Januar 2027
const MON = '2027-01-04';
const at = (d: string, t = '09:00:00') => `${d}T${t}`;

function data(items: Item[], completions: AppData['completions'] = []): AppData {
  return { items, completions, goals: [], settings: { ...DEFAULT_SETTINGS, maxTasks: 3, budgetWeekday: 360, budgetWeekend: 180 } };
}

let seq = 0;
/** Aufgaben bekommen aufsteigende Zeitstempel, damit „Alter“ eindeutig ist */
function task(title: string, extra: Partial<Item> = {}, created = MON): Item {
  seq++;
  const t = `08:${String(Math.floor(seq / 60) % 60).padStart(2, '0')}:${String(seq % 60).padStart(2, '0')}`;
  return newItem({ title, priority: 'should', durationMin: 60, ...extra }, at(created, t));
}

/** Simuliert: App öffnen an `today` → Rollover → Planen → plannedDate speichern */
function openApp(d: AppData, today: string): { data: AppData; postponed: number } {
  const r = rollover(d, today, at(today, '07:00:00'));
  const map = new Map(d.items.map((i) => [i.id, i]));
  r.changed.forEach((c) => map.set(c.id, c));
  let items = [...map.values()];
  const next: AppData = { ...d, items, completions: [...d.completions, ...r.completions] };
  const p = planDays(next, today);
  items = items.map((i) => (p.placement[i.id] ? { ...i, plannedDate: p.placement[i.id] } : i));
  return { data: { ...next, items }, postponed: r.postponed };
}

describe('Verteilung nach Regeln', () => {
  it('Höchstzahl Aufgaben pro Tag, Überschuss auf spätere Tage', () => {
    const items = ['A', 'B', 'C', 'D', 'E'].map((t, i) => task(t, {}, addDays(MON, -10 + i)));
    const p = planDays(data(items), MON);
    expect(p.days[0].tasks.map((i) => i.title)).toEqual(['A', 'B', 'C']);
    expect(p.days[1].tasks.map((i) => i.title)).toEqual(['D', 'E']);
  });

  it('Priorität vor Alter: neue „muss“ verdrängt ältere „sollte“', () => {
    const old = ['A', 'B', 'C'].map((t) => task(t, {}, addDays(MON, -5)));
    const must = task('Wichtig', { priority: 'must' });
    const p = planDays(data([...old, must]), MON);
    expect(p.days[0].tasks[0].title).toBe('Wichtig');
    expect(p.placement[old[2].id]).toBe(addDays(MON, 1));
  });

  it('nahe Deadline geht vor Priorität', () => {
    const musts = ['M1', 'M2', 'M3'].map((t) => task(t, { priority: 'must' }));
    const dl = task('Abgabe', { priority: 'could', deadline: addDays(MON, 2) });
    const p = planDays(data([...musts, dl]), MON);
    expect(p.days[0].tasks[0].title).toBe('Abgabe');
  });

  it('ferne Deadline geht nicht vor Priorität', () => {
    const musts = ['M1', 'M2', 'M3'].map((t) => task(t, { priority: 'must' }));
    const dl = task('Hausarbeit', { priority: 'should', deadline: addDays(MON, 30) });
    const p = planDays(data([...musts, dl]), MON);
    expect(p.placement[dl.id]).toBe(addDays(MON, 1));
  });

  it('„kann“ steigt nach 2 Wochen auf „sollte“, aber nicht höher', () => {
    const c = task('Alt', { priority: 'could' }, addDays(MON, -14));
    expect(effectivePriority(c, MON)).toEqual({ prio: 'should', aged: true });
    const young = task('Jung', { priority: 'could' }, addDays(MON, -13));
    expect(effectivePriority(young, MON).prio).toBe('could');
    const musts = ['M1', 'M2'].map((t) => task(t, { priority: 'must' }));
    const p = planDays(data([young, c, ...musts]), MON);
    expect(p.days[0].tasks.map((i) => i.title)).toEqual(['M1', 'M2', 'Alt']);
  });

  it('jede Aufgabe hat eine Erklärung', () => {
    const t = task('X');
    const p = planDays(data([t]), MON);
    expect(p.reasons[t.id]).toMatch(/heute/);
  });

  it('kurze Aufgaben und Haushalt sind ganz normale Aufgaben', () => {
    const items = [task('A'), task('Müll', { durationMin: 10, area: 'haushalt' }), task('Mail an X', { durationMin: 15 }), task('B')];
    const p = planDays(data(items), MON);
    expect(p.days[0].tasks.map((i) => i.title)).toEqual(['A', 'Müll', 'Mail an X']);
    expect(p.placement[items[3].id]).toBe(addDays(MON, 1));
  });

  it('ohne Höchstzahl zählt nur das Zeitbudget', () => {
    const items = Array.from({ length: 8 }, (_, i) => task(`K${i}`, { durationMin: 30 }));
    const d = { ...data(items), settings: { ...DEFAULT_SETTINGS, maxTasks: 0 } };
    // 360 Min / 30 = 12 → alle 8 heute
    expect(planDays(d, MON).days[0].tasks).toHaveLength(8);
  });

  it('von Hand festgelegter Tag wird respektiert', () => {
    const t = task('Fest', { day: addDays(MON, 3), priority: 'could' });
    const p = planDays(data([t]), MON);
    expect(p.placement[t.id]).toBe(addDays(MON, 3));
  });

  it('nächster Schritt mit Zeitpunkt legt den Tag fest', () => {
    const t = task('Bewerbung', { nextStep: 'Lebenslauf öffnen', nextStepAt: `${addDays(MON, 2)}T10:00` });
    expect(planDays(data([t]), MON).placement[t.id]).toBe(addDays(MON, 2));
  });
});

describe('Zeitbudget', () => {
  it('Termine inkl. Hin- und Rückweg blockieren Budget', () => {
    const appt = newItem(
      { title: 'Friseur', kind: 'appointment', date: MON, time: '15:00', durationMin: 240, travelMin: 30 },
      at(MON),
    );
    // 360 - (240 + 60) = 60 Min frei → genau eine 60-Min-Aufgabe
    const items = [appt, task('A'), task('B')];
    const p = planDays(data(items), MON);
    expect(p.days[0].tasks.map((i) => i.title)).toEqual(['A']);
    expect(p.days[0].usedMin).toBe(360);
  });

  it('Routinen zählen zum Budget', () => {
    const r = newItem(
      { title: 'Deep Dive', kind: 'routine', recurrence: { type: 'daily' }, durationMin: 300, window: { type: 'block', block: 'morning' } },
      at(MON),
    );
    const p = planDays(data([r, task('A'), task('B')]), MON);
    expect(p.days[0].tasks.map((i) => i.title)).toEqual(['A']);
  });

  it('Routinen werden nie gestrichen, auch wenn der Tag voll ist; Aufgaben weichen aus', () => {
    const appt = newItem({ title: 'Klausur', kind: 'appointment', date: MON, time: '09:00', durationMin: 300 }, at(MON));
    const mk = (title: string, priority: Item['priority']) =>
      newItem({ title, kind: 'routine', recurrence: { type: 'daily' }, durationMin: 45, priority }, at(MON));
    const routines = [mk('Beckenübungen', 'must'), mk('Laufen', 'should'), mk('Lesen', 'could')];
    const t = task('Aufgabe');
    const p = planDays(data([appt, ...routines, t]), MON);
    expect(p.days[0].routines.every((s) => !s.dropped)).toBe(true);
    expect(p.days[0].routines).toHaveLength(3);
    expect(p.placement[t.id]).not.toBe(MON);
  });

  it('Wochenende hat eigenes Budget', () => {
    const sat = '2027-01-09';
    const items = ['A', 'B', 'C', 'D'].map((t) => task(t));
    const p = planDays(data(items), sat);
    // 180 Min: 3 × 60
    expect(p.days[0].tasks).toHaveLength(3);
    expect(p.days[0].budget).toBe(180);
  });

  it('warnt, wenn Routinen nicht in den Tag passen', () => {
    const r = newItem({ title: 'Viel', kind: 'routine', recurrence: { type: 'daily' }, durationMin: 400 }, at(MON));
    expect(routineFitWarnings([r], DEFAULT_SETTINGS, MON).length).toBeGreaterThan(0);
  });

  it('heute Erledigtes zählt weiter für den Tag (füllt sich nicht nach)', () => {
    const items = ['A', 'B', 'C', 'D'].map((t, i) => task(t, {}, addDays(MON, -5 + i)));
    let d = data(items);
    const comps = [];
    for (const t of items.slice(0, 3)) {
      const r = completeItem(t, at(MON, '12:00:00'));
      d = { ...d, items: d.items.map((i) => (i.id === t.id ? r.item : i)) };
      comps.push(r.completion);
    }
    d = { ...d, completions: comps };
    const p = planDays(d, MON);
    expect(p.days[0].tasks).toHaveLength(0);
    expect(p.days[0].doneTasks).toHaveLength(3);
    expect(p.placement[items[3].id]).toBe(addDays(MON, 1));
  });
});

describe('Deadlines', () => {
  it('werden nie überschritten – bei vollen Tagen wird überbucht und gewarnt', () => {
    const musts = Array.from({ length: 9 }, (_, i) => task(`M${i}`, { priority: 'must', deadline: addDays(MON, 1) }));
    const p = planDays(data(musts), MON);
    for (const t of musts) expect(p.placement[t.id] <= addDays(MON, 1)).toBe(true);
    expect(p.warnings.length).toBeGreaterThan(0);
  });

  it('überschrittene Deadline: heute eingeplant, mit Hinweis', () => {
    const t = task('Vergessen', { deadline: addDays(MON, -2) });
    const p = planDays(data([t]), MON);
    expect(p.placement[t.id]).toBe(MON);
    expect(p.warnings[0].text).toMatch(/Deadline war/);
  });

  it('Deadline bleibt beim Tageswechsel unverändert', () => {
    const t = task('Abgabe', { deadline: addDays(MON, 3) });
    let d = openApp(data([t]), MON).data;
    d = openApp(d, addDays(MON, 1)).data;
    expect(d.items[0].deadline).toBe(addDays(MON, 3));
  });
});

describe('Selbstpflege beim Öffnen', () => {
  it('offene Aufgaben von gestern werden automatisch neu eingeplant', () => {
    const t = task('Uni 13b');
    let d = openApp(data([t]), MON).data;
    expect(d.items[0].plannedDate).toBe(MON);
    const res = openApp(d, addDays(MON, 1));
    expect(res.postponed).toBe(1);
    expect(res.data.items[0].plannedDate).toBe(addDays(MON, 1));
    expect(res.data.items[0].postponeCount).toBe(1);
  });

  it('mehrere Tage nicht geöffnet: nur einmal gezählt, nichts geht verloren', () => {
    const items = ['A', 'B', 'C', 'D', 'E', 'F'].map((t) => task(t));
    let d = openApp(data(items), MON).data;
    const res = openApp(d, addDays(MON, 5));
    expect(res.data.items.every((i) => i.status === 'open')).toBe(true);
    expect(res.data.items.every((i) => i.plannedDate! >= addDays(MON, 5))).toBe(true);
    // Nur die, die vor dem neuen Tag geplant waren, zählen – jeweils +1
    expect(Math.max(...res.data.items.map((i) => i.postponeCount ?? 0))).toBe(1);
    d = res.data;
    expect(d.items).toHaveLength(6);
  });

  it('nach dem dritten Verschieben wird gefragt', async () => {
    const { needsPostponeQuestion } = await import('./ops');
    let d = openApp(data([task('Zäh')]), MON).data;
    for (let i = 1; i <= 3; i++) d = openApp(d, addDays(MON, i)).data;
    expect(d.items[0].postponeCount).toBe(3);
    expect(needsPostponeQuestion(d.items[0])).toBe(true);
  });

  it('Wochenwechsel: Sonntag → Montag plant mit Wochentagsbudget', () => {
    const sun = '2027-01-10';
    const items = ['A', 'B', 'C', 'D', 'E'].map((t) => task(t, { durationMin: 60 }));
    const d = openApp(data(items), sun).data;
    const res = openApp(d, '2027-01-11');
    const p = planDays(res.data, '2027-01-11');
    expect(p.days[0].budget).toBe(360);
    expect(p.days[0].tasks).toHaveLength(3);
  });

  it('vergangene Termine wandern ins Archiv, werden aber nie verschoben', () => {
    const appt = newItem({ title: 'Friseur', kind: 'appointment', date: MON, time: '15:00' }, at(MON));
    const res = openApp(data([appt]), addDays(MON, 2));
    expect(res.data.items[0].status).toBe('done');
    expect(res.data.items[0].date).toBe(MON);
    expect(res.data.completions[0].date).toBe(MON);
  });

  it('Rollover ist idempotent (zweimal öffnen am selben Tag)', () => {
    const d = openApp(data([task('A')]), MON).data;
    const r1 = openApp(d, addDays(MON, 1));
    const r2 = openApp(r1.data, addDays(MON, 1));
    expect(r2.postponed).toBe(0);
    expect(r2.data.items[0].postponeCount).toBe(1);
  });
});

describe('Routinen', () => {
  const routine = (extra: Partial<Item>) =>
    newItem({ title: 'Laufen', kind: 'routine', durationMin: 30, recurrence: { type: 'daily' }, ...extra }, at(MON));

  it('täglich', () => {
    const r = routine({});
    expect(habitDueOn(r, MON, MON)).toBe(true);
    expect(habitDueOn(r, addDays(MON, 5), MON)).toBe(true);
  });

  it('feste Wochentage', () => {
    const r = routine({ recurrence: { type: 'weekdays', days: [1, 3, 5] } });
    expect(habitDueOn(r, MON, MON)).toBe(true);
    expect(habitDueOn(r, addDays(MON, 1), MON)).toBe(false);
    expect(habitDueOn(r, addDays(MON, 2), MON)).toBe(true);
  });

  it('alle X Tage rechnet ab dem letzten Erledigen', () => {
    const r = routine({ recurrence: { type: 'interval', days: 3 } });
    expect(habitDueOn(r, MON, MON)).toBe(true);
    expect(habitDueOn(r, addDays(MON, 1), MON)).toBe(false);
    expect(habitDueOn(r, addDays(MON, 3), MON)).toBe(true);
    // Erst am Mittwoch erledigt → nächste Fälligkeit Samstag
    const done = completeItem(r, at(addDays(MON, 2))).item;
    expect(done.lastDoneDate).toBe(addDays(MON, 2));
    expect(habitDueOn(done, addDays(MON, 3), addDays(MON, 3))).toBe(false);
    expect(habitDueOn(done, addDays(MON, 5), addDays(MON, 3))).toBe(true);
  });

  it('alle X Tage verpasst: heute fällig, aber nur einmal (kein Stapeln)', () => {
    const r = { ...routine({ recurrence: { type: 'interval', days: 2 } }), lastDoneDate: addDays(MON, -10) };
    expect(habitDueOn(r, MON, MON)).toBe(true);
    expect(habitDueOn(r, addDays(MON, 1), MON)).toBe(false);
    expect(habitDueOn(r, addDays(MON, 2), MON)).toBe(true);
    const p = planDays(data([r]), MON);
    expect(p.days[0].routines).toHaveLength(1);
  });

  it('verpasste tägliche Gewohnheiten verfallen (werden nicht nachgeholt)', () => {
    const r = routine({});
    expect(habitDueOn(r, addDays(MON, -1), MON)).toBe(false);
    const p = planDays(data([r]), addDays(MON, 3));
    expect(p.days[0].routines).toHaveLength(1);
  });

  it('Pflichten bleiben offen, bis sie erledigt sind, und stapeln sich nicht', () => {
    const muell = task('Müll', { recurrence: { type: 'interval', days: 7 }, area: 'haushalt', durationMin: 10 });
    expect(muell.dueFrom).toBe(MON);
    let d = openApp(data([muell]), MON).data;
    // 3 Tage nicht erledigt
    d = openApp(d, addDays(MON, 3)).data;
    expect(d.items.filter((i) => i.title === 'Müll')).toHaveLength(1);
    expect(d.items[0].plannedDate).toBe(addDays(MON, 3));
    expect(d.items[0].postponeCount).toBe(0);
    // Erledigt am Donnerstag → nächste Woche Donnerstag wieder fällig
    const r = completeItem(d.items[0], at(addDays(MON, 3)));
    expect(r.item.status).toBe('open');
    expect(r.item.dueFrom).toBe(addDays(MON, 10));
    const p = planDays({ ...d, items: [r.item], completions: [r.completion] }, addDays(MON, 4));
    expect(p.placement[muell.id]).toBe(addDays(MON, 10));
  });

  it('Deep-Dive: wechselnde Themen', () => {
    const r = routine({ title: 'Deep Dive', topics: ['Altersvorsorge', 'Rust', 'Statistik'] });
    const p = planDays(data([r]), MON);
    expect(p.days[0].routines[0].topic).toBe('Altersvorsorge');
    const next = completeItem(r, at(MON)).item;
    expect(planDays(data([next]), addDays(MON, 1)).days[0].routines[0].topic).toBe('Rust');
  });
});

describe('Abhaken umkehren', () => {
  it('Aufgabe: wieder offen, wieder Fokus', async () => {
    const { uncompleteItem } = await import('./ops');
    const t = task('A');
    const r = completeItem(t, at(MON, '10:00:00'));
    expect(r.item.status).toBe('done');
    const back = uncompleteItem(r.item, r.completion, [r.completion], at(MON, '10:01:00'));
    expect(back.status).toBe('open');
    expect(back.doneAt).toBeUndefined();
    expect(planDays(data([back]), MON).days[0].tasks).toHaveLength(1);
  });

  it('Routine: Thema und „alle X Tage“ wieder wie vorher', async () => {
    const { uncompleteItem } = await import('./ops');
    const r0 = newItem({ title: 'Deep Dive', kind: 'routine', recurrence: { type: 'interval', days: 3 }, topics: ['A', 'B'] }, at(MON));
    const first = completeItem(r0, at(addDays(MON, -3)));
    const second = completeItem(first.item, at(MON));
    const back = uncompleteItem(second.item, second.completion, [first.completion, second.completion], at(MON));
    expect(back.topicIndex).toBe(1);
    expect(back.lastDoneDate).toBe(addDays(MON, -3));
    expect(habitDueOn(back, MON, MON)).toBe(true);
  });

  it('Pflicht: wieder heute fällig', async () => {
    const { uncompleteItem } = await import('./ops');
    const d = task('Müll', { recurrence: { type: 'interval', days: 7 }, area: 'haushalt', durationMin: 10 });
    const r = completeItem(d, at(MON));
    expect(r.item.dueFrom).toBe(addDays(MON, 7));
    const back = uncompleteItem(r.item, r.completion, [r.completion], at(MON));
    expect(back.dueFrom).toBe(MON);
    expect(planDays(data([back]), MON).placement[d.id]).toBe(MON);
  });
});

describe('Uhrzeit bei Aufgaben', () => {
  it('bleibt beim automatischen Verschieben erhalten', () => {
    const t = task('Uni-Aufgaben', { time: '18:00' });
    let d = openApp(data([t]), MON).data;
    d = openApp(d, addDays(MON, 1)).data;
    expect(d.items[0].plannedDate).toBe(addDays(MON, 1));
    expect(d.items[0].time).toBe('18:00');
  });
});

describe('Tag abschließen', () => {
  it('verschiebt Offenes sofort auf morgen, zählt einmal, nicht doppelt beim Tageswechsel', async () => {
    const { closeDay } = await import('./ops');
    const a = task('A');
    const b = task('B', { day: MON });
    let d = openApp(data([a, b]), MON).data;
    expect(planDays(d, MON).days[0].tasks).toHaveLength(2);
    const changed = closeDay(planDays(d, MON).days[0].tasks, MON, at(MON, '21:00:00'));
    const map = new Map(d.items.map((i) => [i.id, i]));
    changed.forEach((c) => map.set(c.id, c));
    d = { ...d, items: [...map.values()], settings: { ...d.settings, closedDay: MON } };
    const p = planDays(d, MON);
    expect(p.days[0].tasks).toHaveLength(0);
    expect(p.placement[a.id]).toBe(addDays(MON, 1));
    expect(p.placement[b.id]).toBe(addDays(MON, 1));
    // Neue Aufgaben am abgeschlossenen Tag kommen auch erst morgen
    const c = task('Neu');
    expect(planDays({ ...d, items: [...d.items, c] }, MON).placement[c.id]).toBe(addDays(MON, 1));
    // Deadline heute bleibt heute
    const e = task('Abgabe', { deadline: MON });
    expect(planDays({ ...d, items: [...d.items, e] }, MON).placement[e.id]).toBe(MON);
    // Tageswechsel: kein zweites Mal gezählt
    d = { ...d, items: d.items.map((i) => ({ ...i, plannedDate: p.placement[i.id] })) };
    const next = openApp(d, addDays(MON, 1));
    expect(next.postponed).toBe(0);
    expect(next.data.items.find((i) => i.id === a.id)!.postponeCount).toBe(1);
  });
});

describe('Abgehaktes bleibt an seinem Tag stehen', () => {
  it('eine Aufgabe von übermorgen, heute erledigt, steht durchgestrichen bei übermorgen (egal welche Priorität)', () => {
    const a = task('Heute A');
    const spaeter = { ...task('Später', { priority: 'could' }), plannedDate: addDays(MON, 2) };
    const r = completeItem(spaeter, at(MON, '10:00:00'));
    const p = planDays(data([a, r.item], [r.completion]), MON);
    expect(p.days[0].doneTasks.map((i) => i.title)).toEqual([]);
    expect(p.days[2].doneTasks.map((i) => i.title)).toEqual(['Später']);
  });

  it('eine heutige Aufgabe mit mittlerer Priorität bleibt heute durchgestrichen stehen', () => {
    const t = { ...task('Mittel', { priority: 'should' }), plannedDate: MON };
    const r = completeItem(t, at(MON, '10:00:00'));
    const p = planDays(data([r.item], [r.completion]), MON);
    expect(p.days[0].doneTasks.map((i) => i.title)).toEqual(['Mittel']);
  });
});
