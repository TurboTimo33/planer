import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { stamp, toISODate } from '../core/dates';
import { completeItem, rollover, uid, uncompleteItem } from '../core/ops';
import { planDays, type PlanResult } from '../core/planner';
import { DEFAULT_SETTINGS, type AppData, type Completion, type Goal, type HistoryEntry, type ISODate, type Item, type Settings, type Snapshot } from '../core/types';
import { IndexedDbRepository, type Changes, type Repository } from '../data/repository';
import { fetchSyncState, pushBackup, pushSyncState } from '../data/cloud';
import { applyState, asNewTruth, fingerprint, mergeStates, SHARED_SETTINGS, stateOf, type SyncState } from '../data/sync';
import { fetchSiriEntries } from '../data/siri';

export interface Mutation {
  items?: Item[];
  goals?: Goal[];
  completions?: Completion[];
  deleteItems?: string[];
  deleteGoals?: string[];
  deleteCompletions?: string[];
}

export interface CloudStatus {
  /** Letzte erfolgreiche Online-Sicherung (lokaler Zeitstempel) */
  lastOk?: string;
  error?: string;
}

export interface Toast {
  id: string;
  text: string;
  undoId?: string;
}

interface Store {
  ready: boolean;
  data: AppData;
  history: HistoryEntry[];
  now: Date;
  today: ISODate;
  plan: PlanResult;
  toast: Toast | null;
  commit: (label: string, m: Mutation, opts?: { auto?: boolean; toast?: string | false; silent?: boolean }) => Promise<string>;
  complete: (item: Item, label?: string) => Promise<void>;
  /** Heute Abgehaktes wieder öffnen */
  uncomplete: (item: Item) => Promise<void>;
  undo: (historyId: string) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  replaceAll: (data: AppData) => Promise<void>;
  showToast: (text: string, undoId?: string) => void;
  dismissToast: () => void;
  stampNow: () => string;
  refreshSiri: () => Promise<number>;
  cloudStatus: CloudStatus;
  /** Sofort online sichern. false, wenn nicht eingerichtet, leer oder fehlgeschlagen. */
  backupNow: () => Promise<boolean>;
  /** Mit dem gemeinsamen Online-Stand abgleichen (Laptop und iPhone) */
  syncNow: () => Promise<boolean>;
}

const Ctx = createContext<Store | null>(null);

const MAX_HISTORY = 60;
const CLOUD_OK_KEY = 'planer.cloudLastOk';
const EMPTY: AppData = { items: [], goals: [], completions: [], settings: DEFAULT_SETTINGS };

/** Planer-Ergebnis in den Einträgen festhalten (für den Tageswechsel) */
function syncPlanned(data: AppData, today: ISODate): { data: AppData; changed: Item[]; plan: PlanResult } {
  const plan = planDays(data, today);
  const changed: Item[] = [];
  const items = data.items.map((i) => {
    const p = plan.placement[i.id];
    if (p && i.plannedDate !== p) {
      const n = { ...i, plannedDate: p };
      changed.push(n);
      return n;
    }
    return i;
  });
  return { data: changed.length ? { ...data, items } : data, changed, plan };
}

function applyMutation(data: AppData, m: Mutation): AppData {
  const upsert = <T extends { id: string }>(list: T[], put?: T[], del?: string[]) => {
    if (!put?.length && !del?.length) return list;
    const map = new Map(list.map((x) => [x.id, x]));
    put?.forEach((x) => map.set(x.id, x));
    del?.forEach((id) => map.delete(id));
    return [...map.values()];
  };
  return {
    ...data,
    items: upsert(data.items, m.items, m.deleteItems),
    goals: upsert(data.goals, m.goals, m.deleteGoals),
    completions: upsert(data.completions, m.completions, m.deleteCompletions),
  };
}

function snapshotOf(data: AppData, m: Mutation): Snapshot {
  const snap: Snapshot = { items: {}, goals: {}, completions: {} };
  const items = new Map(data.items.map((x) => [x.id, x]));
  const goals = new Map(data.goals.map((x) => [x.id, x]));
  const comps = new Map(data.completions.map((x) => [x.id, x]));
  [...(m.items ?? []).map((x) => x.id), ...(m.deleteItems ?? [])].forEach((id) => (snap.items[id] = items.get(id) ?? null));
  [...(m.goals ?? []).map((x) => x.id), ...(m.deleteGoals ?? [])].forEach((id) => (snap.goals[id] = goals.get(id) ?? null));
  [...(m.completions ?? []).map((x) => x.id), ...(m.deleteCompletions ?? [])].forEach(
    (id) => (snap.completions[id] = comps.get(id) ?? null),
  );
  return snap;
}

function toChanges(m: Mutation): Changes {
  return {
    items: m.items,
    deleteItems: m.deleteItems,
    goals: m.goals,
    deleteGoals: m.deleteGoals,
    completions: m.completions,
    deleteCompletions: m.deleteCompletions,
  };
}

/**
 * Für den Sync: Jede Änderung bekommt einen Zeitstempel, endgültig Entferntes einen Grabstein,
 * damit das andere Gerät weiß, was neuer ist und was nicht zurückkommen darf.
 */
function stampForSync(m: Mutation, now: string, settings: Settings): { m: Mutation; settings: Settings } {
  const deletes = [...(m.deleteItems ?? []), ...(m.deleteGoals ?? []), ...(m.deleteCompletions ?? [])];
  const revived = [...(m.items ?? []), ...(m.goals ?? []), ...(m.completions ?? [])].map((x) => x.id);
  let tombstones = settings.tombstones;
  if (deletes.length || revived.some((id) => tombstones?.[id])) {
    tombstones = { ...(tombstones ?? {}) };
    for (const id of deletes) tombstones[id] = now;
    for (const id of revived) delete tombstones[id];
  }
  return {
    m: {
      ...m,
      items: m.items?.map((i) => ({ ...i, updatedAt: now })),
      goals: m.goals?.map((g) => ({ ...g, updatedAt: now })),
    },
    settings: tombstones === settings.tombstones ? settings : { ...settings, tombstones },
  };
}

export function StoreProvider({ children, repo: repoProp }: { children: ReactNode; repo?: Repository }) {
  const repo = useMemo(() => repoProp ?? new IndexedDbRepository(), [repoProp]);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<AppData>(EMPTY);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [now, setNow] = useState(() => new Date());
  const [toast, setToast] = useState<Toast | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const historyRef = useRef(history);
  historyRef.current = history;
  const today = toISODate(now);
  const lastDayRef = useRef<string | null>(null);

  const stampNow = useCallback(() => stamp(new Date()), []);

  const showToast = useCallback((text: string, undoId?: string) => setToast({ id: uid(), text, undoId }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  /** Kern aller Änderungen: Schnappschuss für „Rückgängig“, anwenden, neu planen, speichern. */
  const commit = useCallback<Store['commit']>(
    async (label, m, opts = {}) => {
      const before = dataRef.current;
      const entry: HistoryEntry = { id: uid(), at: stamp(new Date()), label, auto: !!opts.auto, before: snapshotOf(before, m) };
      const stamped = stampForSync(m, entry.at, before.settings);
      const applied = { ...applyMutation(before, stamped.m), settings: stamped.settings };
      const synced = syncPlanned(applied, toISODate(new Date()));
      dataRef.current = synced.data;
      setData(synced.data);
      const ch = toChanges(stamped.m);
      ch.items = [...(stamped.m.items ?? []).filter((i) => !synced.changed.some((c) => c.id === i.id)), ...synced.changed];
      if (stamped.settings !== before.settings) ch.settings = synced.data.settings;
      if (!opts.silent) {
        const nextHistory = [...historyRef.current, entry].slice(-MAX_HISTORY);
        historyRef.current = nextHistory;
        setHistory(nextHistory);
        ch.history = entry;
        ch.trimHistoryTo = MAX_HISTORY;
      }
      await repo.save(ch);
      if (opts.toast !== false) showToast(opts.toast ?? label, opts.silent ? undefined : entry.id);
      return entry.id;
    },
    [repo, showToast],
  );

  const undo = useCallback<Store['undo']>(
    async (historyId) => {
      const entry = historyRef.current.find((h) => h.id === historyId);
      if (!entry) return;
      const m: Mutation = { items: [], goals: [], completions: [], deleteItems: [], deleteGoals: [], deleteCompletions: [] };
      for (const [id, v] of Object.entries(entry.before.items)) v ? m.items!.push(v) : m.deleteItems!.push(id);
      for (const [id, v] of Object.entries(entry.before.goals)) v ? m.goals!.push(v) : m.deleteGoals!.push(id);
      for (const [id, v] of Object.entries(entry.before.completions)) v ? m.completions!.push(v) : m.deleteCompletions!.push(id);
      let settings = dataRef.current.settings;
      if (settings.lastRollover?.historyId === historyId) settings = { ...settings, lastRollover: { ...settings.lastRollover, dismissed: true } };
      if (settings.closedHistoryId === historyId) settings = { ...settings, closedDay: undefined, closedHistoryId: undefined };
      const stamped = stampForSync(m, stamp(new Date()), settings);
      const applied = { ...applyMutation(dataRef.current, stamped.m), settings: stamped.settings };
      const synced = syncPlanned(applied, toISODate(new Date()));
      const nextData = synced.data;
      dataRef.current = nextData;
      setData(nextData);
      const nextHistory = historyRef.current.filter((h) => h.id !== historyId);
      historyRef.current = nextHistory;
      setHistory(nextHistory);
      const ch = toChanges(stamped.m);
      ch.items = [...(stamped.m.items ?? []), ...synced.changed];
      ch.deleteHistory = [historyId];
      ch.settings = nextData.settings;
      await repo.save(ch);
      setToast({ id: uid(), text: `Rückgängig gemacht: ${entry.label}` });
    },
    [repo],
  );

  const updateSettings = useCallback<Store['updateSettings']>(
    async (patch) => {
      const settings = { ...dataRef.current.settings, ...patch };
      // Gemeinsame Einstellungen (Budget, Zeitfenster, Tag abgeschlossen ...) bekommen einen Zeitstempel für den Sync
      if (Object.keys(patch).some((k) => (SHARED_SETTINGS as readonly string[]).includes(k))) settings.sharedUpdatedAt = stamp(new Date());
      const synced = syncPlanned({ ...dataRef.current, settings }, toISODate(new Date()));
      dataRef.current = synced.data;
      setData(synced.data);
      await repo.save({ settings, items: synced.changed });
    },
    [repo],
  );

  const complete = useCallback<Store['complete']>(
    async (item, label) => {
      const res = completeItem(item, stamp(new Date()));
      await commit(label ?? `Erledigt: ${item.title}`, { items: [res.item], completions: [res.completion] }, { toast: 'Erledigt.' });
    },
    [commit],
  );

  const uncomplete = useCallback<Store['uncomplete']>(
    async (item) => {
      const day = toISODate(new Date());
      const mine = dataRef.current.completions.filter((c) => c.itemId === item.id);
      const c = mine.filter((x) => x.date === day).sort((a, b) => a.at.localeCompare(b.at)).pop();
      const current = dataRef.current.items.find((i) => i.id === item.id) ?? item;
      if (!c) {
        if (current.status === 'done') await commit(`Wieder offen: ${current.title}`, { items: [{ ...current, status: 'open', doneAt: undefined }] }, { toast: 'Wieder offen.' });
        return;
      }
      const next = uncompleteItem(current, c, mine, stamp(new Date()));
      await commit(`Wieder offen: ${current.title}`, { items: [next], deleteCompletions: [c.id] }, { toast: 'Wieder offen.' });
    },
    [commit],
  );

  const refreshSiri = useCallback(async () => {
    const s = dataRef.current.settings.cloud;
    if (!s?.url || !s.anonKey || !s.secret) return 0;
    try {
      const { items, ack } = await fetchSiriEntries(s, toISODate(new Date()), stamp(new Date()));
      if (items.length === 0) return 0;
      await commit(`Von Siri übernommen: ${items.length}`, { items }, { toast: items.length === 1 ? `Von Siri: „${items[0].title}“` : `${items.length} Einträge von Siri übernommen` });
      await ack();
      return items.length;
    } catch (e) {
      console.warn('Siri-Anbindung nicht erreichbar', e);
      return -1;
    }
  }, [commit]);

  /** Tageswechsel: automatisch neu einplanen, ohne dass man etwas anklicken muss. */
  const runDayStart = useCallback(
    async (day: ISODate) => {
      const d = dataRef.current;
      const res = rollover(d, day, stamp(new Date()));
      let settings: Settings = { ...dataRef.current.settings, lastOpenedDate: day };
      if (res.changed.length) {
        const label = res.postponed
          ? `Neu eingeplant: ${res.postponed} offene ${res.postponed === 1 ? 'Aufgabe' : 'Aufgaben'} von früher`
          : 'Vergangene Termine archiviert';
        const hid = await commit(label, { items: res.changed, completions: res.completions }, { auto: true, toast: false });
        if (res.postponed) settings = { ...dataRef.current.settings, lastOpenedDate: day, lastRollover: { date: day, historyId: hid, count: res.postponed } };
      } else {
        const synced = syncPlanned(dataRef.current, day);
        if (synced.changed.length) {
          dataRef.current = synced.data;
          setData(synced.data);
          await repo.save({ items: synced.changed });
        }
      }
      dataRef.current = { ...dataRef.current, settings };
      setData(dataRef.current);
      await repo.save({ settings });
    },
    [commit, repo],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const loaded = await repo.load();
      if (cancelled) return;
      const { history: h, ...rest } = loaded;
      // Früherer „Eingang“ wurde abgeschafft: alte Einträge werden normale Aufgaben
      const migrated = rest.items.filter((i) => (i.list as string) === 'inbox').map((i) => ({ ...i, list: 'plan' as const }));
      if (migrated.length) {
        const map = new Map(rest.items.map((i) => [i.id, i]));
        migrated.forEach((i) => map.set(i.id, i));
        rest.items = [...map.values()];
        await repo.save({ items: migrated });
      }
      dataRef.current = rest;
      historyRef.current = h;
      setData(rest);
      setHistory(h);
      const day = toISODate(new Date());
      lastDayRef.current = day;
      await runDayStart(day);
      setReady(true);
      refreshSiri();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo]);

  // Uhr: alle 30 Sekunden, und beim Zurückkehren in die App
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 30000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        tick();
        refreshSiri();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refreshSiri]);

  useEffect(() => {
    if (!ready) return;
    if (lastDayRef.current && lastDayRef.current !== today) {
      lastDayRef.current = today;
      runDayStart(today);
    }
  }, [today, ready, runDayStart]);

  const plan = useMemo(() => planDays(data, today), [data, today]);

  // ---------- Automatische Online-Sicherung ----------
  const [cloudStatus, setCloudStatus] = useState<CloudStatus>(() => {
    try {
      return { lastOk: localStorage.getItem(CLOUD_OK_KEY) ?? undefined };
    } catch {
      return {};
    }
  });
  const backupTimer = useRef<number | undefined>(undefined);

  const backupNow = useCallback(async () => {
    const d = dataRef.current;
    const c = d.settings.cloud;
    if (!c?.url || !c.anonKey || !c.secret) return false;
    // Schutz: Eine leere App überschreibt nie eine vorhandene Sicherung
    if (d.items.length === 0 && d.goals.length === 0 && d.completions.length === 0) return false;
    try {
      await pushBackup(c, d);
      const t = stamp(new Date());
      try {
        localStorage.setItem(CLOUD_OK_KEY, t);
      } catch {
        /* egal */
      }
      setCloudStatus({ lastOk: t });
      return true;
    } catch (e) {
      setCloudStatus((s) => ({ ...s, error: navigator.onLine === false ? 'Gerade offline' : (e as Error).message }));
      return false;
    }
  }, []);

  // ---------- Sync Laptop und iPhone ----------
  const syncing = useRef(false);
  const syncNow = useCallback(async () => {
    const c = dataRef.current.settings.cloud;
    if (!c?.url || !c.anonKey || !c.secret || syncing.current) return false;
    syncing.current = true;
    try {
      const json = await fetchSyncState(c);
      const remote: SyncState | null = json ? JSON.parse(json) : null;
      const day = toISODate(new Date());
      // Mit dem aktuellen lokalen Stand zusammenführen (falls während des Abrufs etwas geändert wurde)
      const cur = dataRef.current;
      const local = stateOf(cur);
      const merged = remote ? mergeStates(local, remote, day) : local;
      const fp = fingerprint(merged);
      if (fp !== fingerprint(local)) {
        const synced = syncPlanned(applyState(cur, merged), day);
        const ids = (list: { id: string }[]) => new Set(list.map((x) => x.id));
        const itemIds = ids(synced.data.items);
        const goalIds = ids(synced.data.goals);
        const compIds = ids(synced.data.completions);
        dataRef.current = synced.data;
        setData(synced.data);
        await repo.save({
          items: synced.data.items,
          deleteItems: cur.items.filter((i) => !itemIds.has(i.id)).map((i) => i.id),
          goals: synced.data.goals,
          deleteGoals: cur.goals.filter((g) => !goalIds.has(g.id)).map((g) => g.id),
          completions: synced.data.completions,
          deleteCompletions: cur.completions.filter((x) => !compIds.has(x.id)).map((x) => x.id),
          settings: synced.data.settings,
        });
      }
      const empty = merged.items.length + merged.goals.length + merged.completions.length === 0;
      if (!empty && (!remote || fp !== fingerprint(remote))) await pushSyncState(c, JSON.stringify(merged));
      const t = stamp(new Date());
      try {
        localStorage.setItem(CLOUD_OK_KEY, t);
      } catch {
        /* egal */
      }
      setCloudStatus({ lastOk: t });
      return true;
    } catch (e) {
      setCloudStatus((s) => ({ ...s, error: navigator.onLine === false ? 'Gerade offline' : (e as Error).message }));
      return false;
    } finally {
      syncing.current = false;
    }
  }, [repo]);

  /** Abgleichen und zusätzlich die Tages-Sicherung dieses Geräts aktualisieren */
  const runCloud = useCallback(async () => {
    await syncNow();
    await backupNow();
  }, [syncNow, backupNow]);

  // Nach Änderungen (kurz gewartet, damit mehrere Änderungen zusammen gehen)
  useEffect(() => {
    if (!ready || !data.settings.cloud?.anonKey) return;
    window.clearTimeout(backupTimer.current);
    backupTimer.current = window.setTimeout(runCloud, 3000);
    return () => window.clearTimeout(backupTimer.current);
  }, [data, ready, runCloud]);

  // Beim Öffnen, beim Zurückkehren in die App, wenn wieder online, und jede Minute
  useEffect(() => {
    if (!ready) return;
    syncNow();
    const onVisible = () => document.visibilityState === 'visible' && syncNow();
    const onOnline = () => runCloud();
    const id = window.setInterval(() => document.visibilityState === 'visible' && syncNow(), 60000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [ready, syncNow, runCloud]);

  const replaceAll = useCallback<Store['replaceAll']>(
    async (restored) => {
      // Eine geladene Sicherung wird der neue gemeinsame Stand (auch für das andere Gerät beim Sync).
      // Geräte-Einstellungen (Online-Verbindung usw.) bleiben erhalten.
      const cur = dataRef.current;
      const truth = asNewTruth(cur, restored, stamp(new Date()));
      const next: AppData = {
        ...truth,
        settings: { ...truth.settings, cloud: cur.settings.cloud ?? restored.settings.cloud, lastBackupAt: cur.settings.lastBackupAt },
      };
      await repo.replaceAll({ ...next, history: [] });
      dataRef.current = next;
      historyRef.current = [];
      setData(next);
      setHistory([]);
      await runDayStart(toISODate(new Date()));
    },
    [repo, runDayStart],
  );

  const value: Store = {
    ready,
    data,
    history,
    now,
    today,
    plan,
    toast,
    commit,
    complete,
    uncomplete,
    undo,
    updateSettings,
    replaceAll,
    showToast,
    dismissToast,
    stampNow,
    refreshSiri,
    cloudStatus,
    backupNow,
    syncNow,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider fehlt');
  return s;
}
