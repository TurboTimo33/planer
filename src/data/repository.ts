import { openDB, type IDBPDatabase } from 'idb';
import { DEFAULT_SETTINGS, type AppData, type Completion, type Goal, type HistoryEntry, type Item, type Settings } from '../core/types';

/**
 * Die gesamte Datenhaltung läuft über diese Schnittstelle. Eine spätere Synchronisation
 * (z. B. Supabase) kann eine zweite Implementierung bekommen, ohne dass sich die App ändert.
 */
export interface Repository {
  load(): Promise<AppData & { history: HistoryEntry[] }>;
  save(changes: Changes): Promise<void>;
  replaceAll(data: AppData & { history?: HistoryEntry[] }): Promise<void>;
}

export interface Changes {
  items?: Item[];
  deleteItems?: string[];
  goals?: Goal[];
  deleteGoals?: string[];
  completions?: Completion[];
  deleteCompletions?: string[];
  settings?: Settings;
  history?: HistoryEntry;
  trimHistoryTo?: number;
  deleteHistory?: string[];
}

const DB_NAME = 'planer';
const STORES = ['items', 'goals', 'completions', 'history', 'meta'] as const;

export class IndexedDbRepository implements Repository {
  private dbp: Promise<IDBPDatabase>;

  constructor() {
    this.dbp = openDB(DB_NAME, 1, {
      upgrade(db) {
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: s === 'meta' ? 'key' : 'id' });
      },
      // Braucht ein anderes Fenster die Datenbank (z. B. App-Update), gibt dieses sie frei und lädt neu.
      blocking: () => {
        this.dbp.then((db) => db.close());
        setTimeout(() => location.reload(), 300);
      },
    });
    // Browser bitten, die Daten nicht bei Speicherknappheit zu löschen
    navigator.storage?.persist?.().catch(() => undefined);
  }

  async load() {
    const db = await this.dbp;
    const [items, goals, completions, history, meta] = await Promise.all([
      db.getAll('items'),
      db.getAll('goals'),
      db.getAll('completions'),
      db.getAll('history'),
      db.get('meta', 'settings'),
    ]);
    const settings: Settings = { ...DEFAULT_SETTINGS, ...(meta?.value ?? {}) };
    settings.blocks = { ...DEFAULT_SETTINGS.blocks, ...(meta?.value?.blocks ?? {}) };
    history.sort((a: HistoryEntry, b: HistoryEntry) => a.at.localeCompare(b.at));
    return { items, goals, completions, history, settings };
  }

  async save(c: Changes) {
    const db = await this.dbp;
    const tx = db.transaction([...STORES], 'readwrite');
    const ops: Promise<unknown>[] = [];
    c.items?.forEach((i) => ops.push(tx.objectStore('items').put(i)));
    c.deleteItems?.forEach((id) => ops.push(tx.objectStore('items').delete(id)));
    c.goals?.forEach((g) => ops.push(tx.objectStore('goals').put(g)));
    c.deleteGoals?.forEach((id) => ops.push(tx.objectStore('goals').delete(id)));
    c.completions?.forEach((x) => ops.push(tx.objectStore('completions').put(x)));
    c.deleteCompletions?.forEach((id) => ops.push(tx.objectStore('completions').delete(id)));
    if (c.settings) ops.push(tx.objectStore('meta').put({ key: 'settings', value: c.settings }));
    if (c.history) ops.push(tx.objectStore('history').put(c.history));
    c.deleteHistory?.forEach((id) => ops.push(tx.objectStore('history').delete(id)));
    if (c.trimHistoryTo) {
      const keys = (await tx.objectStore('history').getAll()) as HistoryEntry[];
      keys
        .sort((a, b) => a.at.localeCompare(b.at))
        .slice(0, Math.max(0, keys.length - c.trimHistoryTo))
        .forEach((h) => ops.push(tx.objectStore('history').delete(h.id)));
    }
    ops.push(tx.done);
    await Promise.all(ops);
  }

  async replaceAll(data: AppData & { history?: HistoryEntry[] }) {
    const db = await this.dbp;
    const tx = db.transaction([...STORES], 'readwrite');
    await Promise.all(STORES.map((s) => tx.objectStore(s).clear()));
    const ops: Promise<unknown>[] = [];
    data.items.forEach((i) => ops.push(tx.objectStore('items').put(i)));
    data.goals.forEach((g) => ops.push(tx.objectStore('goals').put(g)));
    data.completions.forEach((x) => ops.push(tx.objectStore('completions').put(x)));
    (data.history ?? []).forEach((h) => ops.push(tx.objectStore('history').put(h)));
    ops.push(tx.objectStore('meta').put({ key: 'settings', value: data.settings }));
    ops.push(tx.done);
    await Promise.all(ops);
  }
}
