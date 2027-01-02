import { dateOfISO, diffDays } from './dates';
import { newItem, uid } from './ops';
import type { AppData, Goal, Item, Settings } from './types';

/**
 * „Vorlage hinzufügen“: Einträge aus einer Datei ergänzen, ohne etwas zu überschreiben.
 * Einträge mit gleichem Namen und gleicher Art werden nicht doppelt angelegt, sondern angepasst
 * (Rhythmus, Zeitfenster, Ziel …). Ziele mit gleichem Namen werden wiederverwendet.
 */
export interface TemplateGoal {
  key: string;
  title: string;
  notes?: string;
}

export type TemplateItem = Partial<Omit<Item, 'id' | 'goalId'>> & { title: string; goal?: string };

export interface Template {
  app: 'planer-vorlage';
  version: 1;
  goals?: TemplateGoal[];
  items?: TemplateItem[];
  /** Nur diese Einstellungen dürfen gesetzt werden */
  settings?: Partial<Pick<Settings, 'budgetWeekday' | 'budgetWeekend' | 'thoughts'>>;
}

export interface TemplateResult {
  newItems: Item[];
  updatedItems: Item[];
  newGoals: Goal[];
  settings?: Template['settings'];
}

export function parseTemplate(text: string): Template {
  const raw = JSON.parse(text);
  if (!raw || raw.app !== 'planer-vorlage') throw new Error('Das ist keine Planer-Vorlage.');
  return raw as Template;
}

const norm = (s: string) => s.trim().toLowerCase();

export function applyTemplate(data: AppData, t: Template, nowStamp: string): TemplateResult {
  const newGoals: Goal[] = [];
  const goalIds = new Map<string, string>();
  for (const g of t.goals ?? []) {
    const existing = data.goals.find((x) => x.status === 'active' && norm(x.title) === norm(g.title));
    if (existing) goalIds.set(g.key, existing.id);
    else {
      const goal: Goal = { id: uid(), title: g.title.trim(), notes: g.notes, createdAt: nowStamp, updatedAt: nowStamp, status: 'active' };
      newGoals.push(goal);
      goalIds.set(g.key, goal.id);
    }
  }

  const newItems: Item[] = [];
  const updatedItems: Item[] = [];
  for (const { goal, ...fields } of t.items ?? []) {
    const kind = fields.kind ?? 'task';
    const goalId = goal ? goalIds.get(goal) : undefined;
    const existing = data.items.find((i) => i.status === 'open' && i.kind === kind && norm(i.title) === norm(fields.title));
    if (existing) {
      updatedItems.push({ ...existing, ...fields, title: existing.title, goalId: goalId ?? existing.goalId, updatedAt: nowStamp });
    } else {
      newItems.push(newItem({ ...fields, kind, goalId }, nowStamp));
    }
  }
  return { newItems, updatedItems, newGoals, settings: t.settings };
}

/** Gedanke des Tages: jeden Tag der nächste Satz, reihum */
export function thoughtOfDay(thoughts: string[] | undefined, today: string): string | undefined {
  const list = (thoughts ?? []).map((s) => s.trim()).filter(Boolean);
  if (!list.length) return undefined;
  const n = diffDays('2020-01-01', dateOfISO(today));
  return list[((n % list.length) + list.length) % list.length];
}
