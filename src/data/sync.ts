import type { AppData, Completion, Goal, Item, Settings } from '../core/types';

/**
 * Synchronisation Laptop ↔ iPhone.
 *
 * Jedes Gerät behält seinen vollständigen Stand. Beim Sync wird der gemeinsame Online-Stand
 * geholt, mit dem eigenen zusammengeführt und (falls sich etwas geändert hat) wieder hochgeladen.
 * Weil Zusammenführen immer dasselbe Ergebnis liefert, egal in welcher Reihenfolge, gehen auch
 * bei gleichzeitigen Änderungen keine Einträge verloren: spätestens beim nächsten Sync holt
 * jedes Gerät nach, was fehlt.
 *
 * Regeln:
 * - Einträge und Ziele: die jüngste Änderung (updatedAt) gewinnt.
 * - Abgehakt-Einträge (Archiv) ändern sich nie, sie werden vereinigt.
 * - Endgültig Entferntes (z. B. „wieder öffnen“ nimmt ein Abhaken zurück) wird als Grabstein
 *   (tombstone) gemerkt, damit es nicht vom anderen Gerät zurückkommt.
 * - Gemeinsame Einstellungen: die jüngste Änderung gewinnt.
 */

/** Einstellungen, die auf allen Geräten gleich sein sollen */
export const SHARED_SETTINGS = [
  'budgetWeekday',
  'budgetWeekend',
  'blocks',
  'maxTasks',
  'lastWeeklyReviewAt',
  'lastBacklogReviewAt',
  'lastSomedayReviewAt',
  'closedDay',
  'thoughts',
] as const;

type SharedKey = (typeof SHARED_SETTINGS)[number];
export type SharedSettings = Partial<Pick<Settings, SharedKey>> & { updatedAt?: string };

export interface SyncState {
  items: Item[];
  goals: Goal[];
  completions: Completion[];
  tombstones: Record<string, string>;
  shared: SharedSettings;
}

/** Grabsteine älter als so viele Tage werden vergessen */
const TOMBSTONE_DAYS = 90;

export function sharedOf(settings: Settings): SharedSettings {
  const out: SharedSettings = { updatedAt: settings.sharedUpdatedAt };
  for (const k of SHARED_SETTINGS) (out as Record<string, unknown>)[k] = settings[k];
  return out;
}

export function stateOf(data: AppData): SyncState {
  return {
    items: data.items,
    goals: data.goals,
    completions: data.completions,
    tombstones: data.settings.tombstones ?? {},
    shared: sharedOf(data.settings),
  };
}

const newer = (a?: string, b?: string) => (a ?? '') >= (b ?? '');

function mergeById<T extends { id: string }>(a: T[], b: T[], time: (x: T) => string | undefined, tomb: Record<string, string>): T[] {
  const map = new Map<string, T>();
  for (const x of [...a, ...b]) {
    const cur = map.get(x.id);
    if (!cur || !newer(time(cur), time(x))) map.set(x.id, x);
    else if (time(cur) === time(x) && JSON.stringify(x) > JSON.stringify(cur)) map.set(x.id, x); // gleich alt: feste Wahl
  }
  // Grabstein jünger als der Eintrag → endgültig entfernt
  return [...map.values()].filter((x) => !tomb[x.id] || (time(x) ?? '') > tomb[x.id]).sort((x, y) => (x.id < y.id ? -1 : 1));
}

export function mergeStates(a: SyncState, b: SyncState, today: string): SyncState {
  const tombstones: Record<string, string> = {};
  const cutoff = new Date(Date.parse(today) - TOMBSTONE_DAYS * 86400000).toISOString().slice(0, 10);
  for (const [id, at] of [...Object.entries(a.tombstones), ...Object.entries(b.tombstones)]) {
    if (at.slice(0, 10) < cutoff) continue;
    if (!tombstones[id] || at > tombstones[id]) tombstones[id] = at;
  }
  return {
    items: mergeById(a.items, b.items, (i) => i.updatedAt, tombstones),
    goals: mergeById(a.goals, b.goals, (g) => g.updatedAt ?? g.createdAt, tombstones),
    completions: mergeById(a.completions, b.completions, (c) => c.at, tombstones),
    tombstones,
    shared: newer(a.shared.updatedAt, b.shared.updatedAt) ? a.shared : b.shared,
  };
}

/** Vergleichbare Form (ohne den vom Planer berechneten Tag, der auf jedem Gerät neu entsteht) */
export function fingerprint(s: SyncState): string {
  const items = [...s.items].map(({ plannedDate: _p, ...rest }) => rest).sort((x, y) => (x.id < y.id ? -1 : 1));
  const goals = [...s.goals].sort((x, y) => (x.id < y.id ? -1 : 1));
  const completions = [...s.completions].sort((x, y) => (x.id < y.id ? -1 : 1));
  const tomb = Object.keys(s.tombstones).sort().map((k) => [k, s.tombstones[k]]);
  return JSON.stringify({ items, goals, completions, tomb, shared: s.shared });
}

/** Zusammengeführten Stand in die lokalen Daten übernehmen (gerätespezifische Einstellungen bleiben) */
export function applyState(data: AppData, s: SyncState): AppData {
  const settings: Settings = { ...data.settings, tombstones: s.tombstones };
  if (!newer(data.settings.sharedUpdatedAt, s.shared.updatedAt) || data.settings.sharedUpdatedAt === undefined) {
    for (const k of SHARED_SETTINGS) {
      const v = s.shared[k];
      if (v !== undefined) (settings as unknown as Record<string, unknown>)[k] = v;
      else if (k === 'closedDay' || k.startsWith('last')) delete (settings as unknown as Record<string, unknown>)[k];
    }
    settings.sharedUpdatedAt = s.shared.updatedAt;
  }
  // plannedDate lokal behalten (wird vom Planer ohnehin neu berechnet)
  const planned = new Map(data.items.map((i) => [i.id, i.plannedDate]));
  const items = s.items.map((i) => (planned.has(i.id) ? { ...i, plannedDate: planned.get(i.id) } : i));
  return { ...data, items, goals: s.goals, completions: s.completions, settings };
}

/**
 * Eine Sicherung laden soll der neue gemeinsame Stand werden, auch auf dem anderen Gerät.
 * Dafür bekommen alle geladenen Einträge einen frischen Zeitstempel, und was im geladenen
 * Stand fehlt, bekommt einen Grabstein.
 */
export function asNewTruth(current: AppData, restored: AppData, now: string): AppData {
  const keep = new Set([...restored.items.map((i) => i.id), ...restored.goals.map((g) => g.id), ...restored.completions.map((c) => c.id)]);
  const tombstones: Record<string, string> = { ...(current.settings.tombstones ?? {}) };
  for (const x of [...current.items, ...current.goals, ...current.completions]) if (!keep.has(x.id)) tombstones[x.id] = now;
  for (const id of keep) delete tombstones[id];
  return {
    items: restored.items.map((i) => ({ ...i, updatedAt: now })),
    goals: restored.goals.map((g) => ({ ...g, updatedAt: now })),
    // Abgehakt-Einträge behalten ihren Zeitpunkt; gegen Grabsteine schützt das Entfernen oben
    completions: restored.completions,
    settings: { ...restored.settings, tombstones, sharedUpdatedAt: now },
  };
}
