import { addDays, dateOfISO, diffDays, fmtDuration, fmtRelative, isWeekend, minutesOf } from './dates';
import {
  compareTasks,
  duration,
  effectivePriority,
  hasUrgentDeadline,
  PRIO_LABEL,
  PRIO_RANK,
} from './priority';
import { currentTopic, habitDueOn } from './recurrence';
import type { Block, Completion, ISODate, Item, Settings } from './types';

export interface RoutineSlot {
  item: Item;
  done: boolean;
  /** Entfällt, weil der Tag voll ist (niedrige Priorität zuerst) */
  dropped: boolean;
  topic?: string;
}

export interface DayPlan {
  date: ISODate;
  budget: number;
  appointments: Item[];
  routines: RoutineSlot[];
  /** Offene Aufgaben dieses Tages, in Planungs-Reihenfolge */
  tasks: Item[];
  /** Nur heute: heute schon erledigte Aufgaben (bleiben sichtbar) */
  doneTasks: Item[];
  usedMin: number;
  overbooked: boolean;
}

export interface PlanWarning {
  itemId: string;
  text: string;
}

export interface PlanResult {
  today: ISODate;
  days: DayPlan[];
  /** Tag je offener Aufgabe (auch jenseits des Horizonts) */
  placement: Record<string, ISODate>;
  /** Erklärung je Aufgabe: warum heute oder später */
  reasons: Record<string, string>;
  warnings: PlanWarning[];
  /** Aufgaben, die erst nach dem Horizont Platz finden */
  later: Item[];
}

export interface PlanInput {
  items: Item[];
  completions: Completion[];
  settings: Settings;
}

export const DEFAULT_HORIZON = 60;

export function dayBudget(date: ISODate, settings: Settings): number {
  return isWeekend(date) ? settings.budgetWeekend : settings.budgetWeekday;
}

export function appointmentMinutes(a: Item): number {
  return (a.durationMin ?? 60) + 2 * (a.travelMin ?? 0);
}

/** Zu welchem Block gehört eine Routine oder Uhrzeit? */
export function blockOfTime(time: string, settings: Settings): Block | 'lunch' {
  const m = minutesOf(time);
  const b = settings.blocks;
  if (m < minutesOf(b.morning[1])) return 'morning';
  if (m < minutesOf(b.lunch[1])) return m >= minutesOf(b.lunch[0]) ? 'lunch' : 'morning';
  if (m < minutesOf(b.afternoon[1])) return 'afternoon';
  return 'evening';
}

/** Feste Tage: von Hand gewählt, oder der Tag des nächsten Schritts */
export function fixedDayOf(item: Item, today: ISODate): ISODate | undefined {
  if (item.day) return item.day < today ? today : item.day;
  if (item.nextStepAt) {
    const d = dateOfISO(item.nextStepAt);
    if (d >= today) return d;
  }
  return undefined;
}

/** Offene Aufgaben, die der Planer verteilt */
export function plannableTasks(items: Item[]): Item[] {
  return items.filter((i) => i.kind === 'task' && i.status === 'open' && i.list === 'plan');
}

function rankReason(item: Item, today: ISODate): string {
  if (item.day) return 'Du hast diesen Tag selbst festgelegt.';
  if (item.nextStepAt && dateOfISO(item.nextStepAt) >= today)
    return 'Dein nächster Schritt ist für diesen Tag geplant.';
  if (hasUrgentDeadline(item, today)) {
    const rel = fmtRelative(item.deadline!, today);
    return item.deadline! < today
      ? `Die Deadline (${rel}) ist schon vorbei, deshalb steht sie ganz vorne.`
      : `Deadline ${rel}. Nahe Deadlines (bis 7 Tage) kommen vor allem anderen.`;
  }
  const { prio, aged } = effectivePriority(item, today);
  if (aged) return 'Hatte Priorität „gering“, ist aber seit über 2 Wochen offen und zählt jetzt wie „mittel“.';
  const age = diffDays(dateOfISO(item.createdAt), today);
  const prioText =
    prio === 'must'
      ? 'Priorität „hoch“ kommt vor „mittel“ und „gering“.'
      : `Priorität „${PRIO_LABEL[prio]}“.`;
  const ageText = age >= 2 ? ` Bei gleicher Priorität zählt das Alter (offen seit ${age} Tagen).` : '';
  return prioText + ageText;
}

/**
 * Der Planer: verteilt alle offenen Aufgaben auf die nächsten Tage.
 *
 * Regeln (fest und nachvollziehbar):
 * 1. Termine blockieren ihre Zeit inkl. Hin- und Rückweg und werden nie verschoben.
 * 2. Routinen zählen zum Tagesbudget, werden aber nie gestrichen. Für Aufgaben bleibt die restliche Zeit.
 * 3. Von Hand festgelegte Tage werden respektiert (Ausnahme, dürfen den Tag überbuchen).
 * 4. Alle anderen Aufgaben in der Reihenfolge: nahe Deadline → Priorität → Deadline → Alter.
 *    Jede kommt auf den frühesten Tag mit freiem Budget (und unter der Höchstzahl pro Tag).
 * 5. Deadlines werden nie überschritten: Passt eine Aufgabe nicht mehr davor, wird der Tag
 *    überbucht und es gibt eine Warnung.
 */
export function planDays(input: PlanInput, today: ISODate, horizon = DEFAULT_HORIZON): PlanResult {
  const { items, completions, settings } = input;
  const byId = new Map(items.map((i) => [i.id, i]));
  const dates = Array.from({ length: horizon }, (_, i) => addDays(today, i));
  const last = dates[dates.length - 1];

  const days: DayPlan[] = [];
  const remaining: number[] = [];
  const taskCount: number[] = [];

  const completionsToday = completions.filter((c) => c.date === today);

  for (const date of dates) {
    const budget = dayBudget(date, settings);
    const appointments = items
      .filter((i) => i.kind === 'appointment' && i.status !== 'deleted' && i.date === date)
      .sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
    const apptMin = appointments.reduce((s, a) => s + appointmentMinutes(a), 0);

    const candidates = items
      .filter((i) => i.kind === 'routine' && i.status === 'open')
      .map((r) => {
        const done = date === today && completionsToday.some((c) => c.itemId === r.id);
        return { r, done, due: habitDueOn(r, date, today) };
      })
      .filter((x) => x.due || x.done)
      .sort((a, b) => {
        if (a.done !== b.done) return a.done ? -1 : 1;
        return PRIO_RANK[a.r.priority ?? 'should'] - PRIO_RANK[b.r.priority ?? 'should'];
      });

    let used = apptMin;
    const routines: RoutineSlot[] = [];
    for (const { r, done } of candidates) {
      const dur = duration(r);
      // Routinen werden nie gestrichen: Das Budget begrenzt nur, wie viele Aufgaben dazukommen.
      const keep = true;
      void done;
      if (keep) used += dur;
      routines.push({ item: r, done, dropped: !keep, topic: currentTopic(r) });
    }

    const day: DayPlan = {
      date,
      budget,
      appointments,
      routines,
      tasks: [],
      doneTasks: [],
      usedMin: used,
      overbooked: false,
    };

    let tc = 0;
    // Heute Abgehaktes bleibt durchgestrichen an seinem Tag stehen: Wer eine Aufgabe von
    // Donnerstag schon heute erledigt, sieht sie weiter bei Donnerstag (und sie belegt dort Platz).
    for (const c of completionsToday) {
      if (c.kind !== 'task') continue;
      const item = byId.get(c.itemId) ?? ({ id: c.itemId, title: c.title, durationMin: c.durationMin } as Item);
      const shownOn = item.plannedDate && item.plannedDate > today && item.plannedDate <= last ? item.plannedDate : today;
      if (shownOn !== date) continue;
      used += duration(item);
      tc++;
      day.doneTasks.push(item);
    }

    days.push(day);
    remaining.push(budget - used);
    taskCount.push(tc);
  }

  const placement: Record<string, ISODate> = {};
  const reasons: Record<string, string> = {};
  const warnings: PlanWarning[] = [];
  const later: Item[] = [];

  const put = (item: Item, idx: number) => {
    remaining[idx] -= duration(item);
    taskCount[idx]++;
    days[idx].tasks.push(item);
    placement[item.id] = dates[idx];
  };
  const maxTasks = settings.maxTasks > 0 ? settings.maxTasks : Infinity;

  const tasks = plannableTasks(items).sort((a, b) => compareTasks(a, b, today));
  const fixed = tasks.filter((t) => fixedDayOf(t, today));
  const flexible = tasks.filter((t) => !fixedDayOf(t, today));

  for (const t of fixed) {
    const d = fixedDayOf(t, today)!;
    const idx = diffDays(today, d);
    if (idx < horizon) put(t, idx);
    else {
      placement[t.id] = d;
      later.push(t);
    }
    reasons[t.id] = rankReason(t, today);
  }

  for (const t of flexible) {
    const dur = duration(t);
    const notBefore = t.dueFrom && t.dueFrom > today ? t.dueFrom : today;
    const deadline = t.deadline;
    // Abgeschlossener Tag: frühestens morgen (außer die Deadline ist heute)
    const closedToday = settings.closedDay === today && !(deadline && deadline <= today);
    const startIdx = Math.max(diffDays(today, notBefore), closedToday ? 1 : 0);

    const fits = (i: number) => remaining[i] >= dur && taskCount[i] < maxTasks;

    let placedIdx = -1;
    for (let i = startIdx; i < horizon; i++) {
      if (deadline && dates[i] > deadline) break;
      if (fits(i)) {
        placedIdx = i;
        break;
      }
    }

    let forced = false;
    if (placedIdx < 0 && deadline) {
      // Deadline lässt keinen späteren Tag zu: auf den freiesten Tag davor legen (überbucht).
      const endIdx = Math.min(Math.max(diffDays(today, deadline), startIdx), horizon - 1);
      let best = Math.min(startIdx, horizon - 1);
      for (let i = best; i <= endIdx; i++) if (remaining[i] > remaining[best]) best = i;
      placedIdx = best;
      forced = true;
    }

    const rank = rankReason(t, today);
    if (placedIdx < 0) {
      placement[t.id] = addDays(last, 1);
      later.push(t);
      reasons[t.id] = `${rank} In den nächsten ${horizon} Tagen ist kein Platz mehr frei, deshalb später.`;
      continue;
    }

    put(t, placedIdx);
    const d = dates[placedIdx];
    let where: string;
    if (forced) {
      where = 'Eigentlich ist kein Platz mehr frei, aber die Deadline lässt keinen späteren Tag zu.';
    } else if (placedIdx === 0) {
      where = 'Deshalb ist sie heute dran.';
    } else if (closedToday && placedIdx === 1) {
      where = 'Du hast den heutigen Tag abgeschlossen, deshalb morgen.';
    } else if (placedIdx === startIdx && startIdx > 0) {
      where = `Erst ab ${fmtRelative(d, today)} wieder fällig.`;
    } else {
      where = `Davor ist kein Platz mehr frei (Tagesbudget voll${maxTasks < Infinity ? ` oder schon ${maxTasks} Aufgaben` : ''}), deshalb ${fmtRelative(d, today)}.`;
    }
    reasons[t.id] = `${rank} ${where}`;

    if (deadline && deadline < today) {
      warnings.push({
        itemId: t.id,
        text: `„${t.title}“: Die Deadline war ${fmtRelative(deadline, today)}. Sie ist heute eingeplant.`,
      });
    } else if (forced) {
      warnings.push({
        itemId: t.id,
        text: `Wird eng: „${t.title}“ soll bis ${fmtRelative(deadline!, today)} fertig sein, die Tage davor sind schon voll. Vielleicht etwas anderes in den Backlog schieben?`,
      });
    }
  }

  days.forEach((day, i) => {
    day.usedMin = day.budget - remaining[i];
    day.overbooked = remaining[i] < 0;
  });

  return { today, days, placement, reasons, warnings, later };
}

/** Prüft beim Anlegen einer Routine, ob alle Routinen in die Tage passen. */
export function routineFitWarnings(items: Item[], settings: Settings, today: ISODate): string[] {
  const routines = items.filter((i) => i.kind === 'routine' && i.status === 'open');
  const out: string[] = [];
  for (let i = 0; i < 14; i++) {
    const d = addDays(today, i);
    const sum = routines.filter((r) => habitDueOn(r, d, d)).reduce((s, r) => s + duration(r), 0);
    const budget = dayBudget(d, settings);
    if (sum > budget) {
      out.push(
        `${fmtRelative(d, today)}: Routinen ${fmtDuration(sum)}, Tagesbudget ${fmtDuration(budget)}. Für Aufgaben bleibt dann keine Zeit. Erhöhe das Tagesbudget in den Einstellungen.`,
      );
    }
  }
  // Blocklänge prüfen
  const blockLen = (b: Block) => minutesOf(settings.blocks[b][1]) - minutesOf(settings.blocks[b][0]);
  for (let i = 0; i < 7; i++) {
    const d = addDays(today, i);
    for (const b of ['morning', 'afternoon', 'evening'] as Block[]) {
      const sum = routines
        .filter((r) => r.window?.type === 'block' && r.window.block === b && habitDueOn(r, d, d))
        .reduce((s, r) => s + duration(r), 0);
      if (sum > blockLen(b)) {
        const names = { morning: 'Morgens', afternoon: 'Nachmittags', evening: 'Abends' };
        out.push(`${fmtRelative(d, today)}: Im Block „${names[b]}“ sind ${fmtDuration(sum)} Routinen, der Block ist nur ${fmtDuration(blockLen(b))} lang.`);
      }
    }
  }
  return Array.from(new Set(out)).slice(0, 4);
}
