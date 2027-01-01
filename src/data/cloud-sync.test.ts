import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completeItem, newItem } from '../core/ops';
import { DEFAULT_SETTINGS, type AppData } from '../core/types';
import { authToken, fetchSyncState, generateSecret, listBackups, pushBackup, pushSyncState } from './cloud';
import { applyState, fingerprint, mergeStates, stateOf, type SyncState } from './sync';

/**
 * Simuliertes Supabase: dieselben Funktionen und Parameternamen wie im SQL (cloud.ts → setupSql).
 * So fällt auf, wenn App und Datenbank nicht zusammenpassen.
 */
function fakeSupabase(secret: string) {
  const rows = new Map<string, { device_id: string; device_name: string; day: string; updated_at: string; payload: string }>();
  let clock = 0;
  const DAY = '2027-01-01';
  const handler = async (url: string, init: RequestInit) => {
    const fn = url.split('/rpc/')[1];
    const body = JSON.parse(String(init.body));
    const headers = init.headers as Record<string, string>;
    if (headers.apikey !== 'sb_publishable_test') return new Response('{"message":"Invalid API key"}', { status: 401 });
    if (body.token !== (await authToken(secret))) return new Response('{"message":"unauthorized"}', { status: 400 });
    if (fn === 'backup_put') {
      expect(Object.keys(body).sort()).toEqual(['content', 'device_id', 'device_name', 'token']);
      rows.set(`${body.device_id}|${DAY}`, { device_id: body.device_id, device_name: body.device_name, day: DAY, updated_at: String(++clock).padStart(6, '0'), payload: body.content });
      return new Response('"ok"');
    }
    if (fn === 'backup_list') {
      const list = [...rows.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(({ payload: _p, ...r }) => r);
      return new Response(JSON.stringify(list));
    }
    if (fn === 'backup_get') {
      expect(Object.keys(body).sort()).toEqual(['token', 'wanted', 'wanted_device']);
      const hit = [...rows.values()]
        .filter((r) => (body.wanted_device == null || r.device_id === body.wanted_device) && (body.wanted == null || r.day === body.wanted))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      return new Response(JSON.stringify(hit ? [{ day: hit.day, payload: hit.payload }] : []));
    }
    return new Response('{"message":"unknown"}', { status: 404 });
  };
  return { rows, handler };
}

/** Ein Abgleich, genau wie im App-Zustand (store.tsx → syncNow) */
async function syncOnce(local: AppData, c: { url: string; anonKey: string; secret: string }): Promise<AppData> {
  const json = await fetchSyncState(c);
  const remote: SyncState | null = json ? JSON.parse(json) : null;
  const merged = remote ? mergeStates(stateOf(local), remote, '2027-01-01') : stateOf(local);
  const next = fingerprint(merged) !== fingerprint(stateOf(local)) ? applyState(local, merged) : local;
  if (!remote || fingerprint(merged) !== fingerprint(remote)) await pushSyncState(c, JSON.stringify(merged));
  return next;
}

const blank = (): AppData => ({ items: [], goals: [], completions: [], settings: { ...DEFAULT_SETTINGS } });

describe('Sync über (simuliertes) Supabase', () => {
  const secret = generateSecret();
  const c = { url: 'https://test.supabase.co', anonKey: 'sb_publishable_test', secret };
  let server: ReturnType<typeof fakeSupabase>;

  beforeEach(() => {
    server = fakeSupabase(secret);
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => server.handler(url, init));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('Laptop und iPhone haben nach dem Abgleich denselben Stand', async () => {
    let laptop = blank();
    let iphone = blank();
    laptop.items.push(newItem({ title: 'Vom Laptop' }, '2027-01-01T08:00:00'));
    iphone.items.push(newItem({ title: 'Vom iPhone' }, '2027-01-01T09:00:00'));

    laptop = await syncOnce(laptop, c);
    iphone = await syncOnce(iphone, c);
    laptop = await syncOnce(laptop, c);

    expect(laptop.items.map((i) => i.title).sort()).toEqual(['Vom Laptop', 'Vom iPhone'].sort());
    expect(fingerprint(stateOf(laptop))).toBe(fingerprint(stateOf(iphone)));
  });

  it('Abhaken auf dem iPhone kommt am Laptop an', async () => {
    const task = newItem({ title: 'Laufen', kind: 'routine', recurrence: { type: 'daily' } }, '2027-01-01T07:00:00');
    let laptop: AppData = { ...blank(), items: [task] };
    let iphone = blank();
    laptop = await syncOnce(laptop, c);
    iphone = await syncOnce(iphone, c);
    const done = completeItem(iphone.items[0], '2027-01-01T18:00:00');
    iphone = { ...iphone, items: [done.item], completions: [done.completion] };
    iphone = await syncOnce(iphone, c);
    laptop = await syncOnce(laptop, c);
    expect(laptop.completions).toHaveLength(1);
  });

  it('online liegt nur Zeichensalat, Sync-Ablage erscheint nicht in der Sicherungsliste', async () => {
    let laptop = blank();
    laptop.items.push(newItem({ title: 'Geheime Aufgabe' }, '2027-01-01T08:00:00'));
    laptop = await syncOnce(laptop, c);
    await pushBackup(c, laptop, { id: 'laptop1', name: 'Computer' });
    for (const r of server.rows.values()) expect(r.payload).not.toContain('Geheime Aufgabe');
    const list = await listBackups(c);
    expect(list.map((v) => v.device_id)).toEqual(['laptop1']);
  });

  it('falscher API-Schlüssel gibt eine verständliche Fehlermeldung', async () => {
    await expect(listBackups({ ...c, anonKey: 'falsch' })).rejects.toThrow(/Invalid API key/);
  });
});
