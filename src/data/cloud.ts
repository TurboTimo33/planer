import type { AppData, CloudSettings } from '../core/types';

/**
 * Online-Anbindung über Supabase: verschlüsseltes Backup und Siri-Eingang.
 *
 * Aus einem geheimen Schlüssel (nur auf dem Gerät und im „Sicherungscode“) werden zwei
 * Werte abgeleitet:
 * - authToken: geht an den Server und öffnet das Schließfach (auch für den Siri-Kurzbefehl).
 * - Verschlüsselungs-Schlüssel: verlässt nie das Gerät. Der Server sieht nur Zeichensalat.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function toB64(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}

function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export async function authToken(secret: string): Promise<string> {
  return hex(await sha256(`planer-auth:${secret}`));
}

async function aesKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', await sha256(`planer-enc:${secret}`), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptText(plain: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(plain)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return toB64(out);
}

export async function decryptText(payload: string, secret: string): Promise<string> {
  const bytes = fromB64(payload);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await aesKey(secret), bytes.slice(12));
  return dec.decode(pt);
}

export function generateSecret(): string {
  return hex(crypto.getRandomValues(new Uint8Array(24)));
}

export async function rpc<T>(c: CloudSettings, fn: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${c.url.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: c.anonKey,
      // Ältere „anon“-Schlüssel sind JWTs und dürfen zusätzlich als Bearer mit; neue „publishable“-Schlüssel nicht.
      ...(c.anonKey.startsWith('eyJ') ? { Authorization: `Bearer ${c.anonKey}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      msg = JSON.parse(text).message ?? text;
    } catch {
      /* Text lassen */
    }
    throw new Error(msg.includes('unauthorized') ? 'Der Schlüssel passt nicht zu diesem Supabase-Projekt.' : `${res.status}: ${msg.slice(0, 200)}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

// ---------- Backup ----------

/** Was gesichert wird: alles außer den Zugangsdaten selbst */
export function backupPayload(data: AppData): string {
  const { cloud: _cloud, ...settings } = data.settings;
  void _cloud;
  return JSON.stringify({ app: 'planer', version: 1, items: data.items, goals: data.goals, completions: data.completions, settings });
}

/** Jedes Gerät hat eine eigene Sicherung, damit sich Laptop und iPhone nie gegenseitig überschreiben */
export interface Device {
  id: string;
  name: string;
}

export function thisDevice(): Device {
  const ua = navigator.userAgent;
  const name = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(ua) ? 'Android' : 'Computer';
  let id = '';
  try {
    id = localStorage.getItem('planer.deviceId') ?? '';
    if (!id) {
      id = generateSecret().slice(0, 16);
      localStorage.setItem('planer.deviceId', id);
    }
  } catch {
    id = `${name}-unbekannt`;
  }
  return { id, name };
}

async function putEncrypted(c: CloudSettings, device: Device, json: string): Promise<void> {
  const payload = await encryptText(json, c.secret);
  await rpc(c, 'backup_put', { token: await authToken(c.secret), device_id: device.id, device_name: device.name, content: payload });
}

export async function pushBackup(c: CloudSettings, data: AppData, device: Device = thisDevice()): Promise<void> {
  await putEncrypted(c, device, backupPayload(data));
}

/** Gemeinsamer Stand für den Sync: eigene Ablage in derselben Tabelle (kein zusätzliches SQL nötig) */
const SYNC_DEVICE: Device = { id: 'sync', name: 'Sync' };

export async function pushSyncState(c: CloudSettings, json: string): Promise<void> {
  await putEncrypted(c, SYNC_DEVICE, json);
}

export async function fetchSyncState(c: CloudSettings): Promise<string | null> {
  return fetchBackup(c, { device_id: SYNC_DEVICE.id, day: '' });
}

export interface BackupVersion {
  device_id: string;
  device_name: string;
  day: string;
  updated_at: string;
}

/** Sicherungen der Geräte (ohne die Sync-Ablage) */
export async function listBackups(c: CloudSettings): Promise<BackupVersion[]> {
  const rows = (await rpc<BackupVersion[]>(c, 'backup_list', { token: await authToken(c.secret) })) ?? [];
  return rows.filter((r) => r.device_id !== SYNC_DEVICE.id);
}

/** Lädt eine Sicherung (ohne Angaben: die neueste aller Geräte) und entschlüsselt sie zu Backup-JSON */
export async function fetchBackup(c: CloudSettings, v?: Pick<BackupVersion, 'device_id' | 'day'>): Promise<string | null> {
  const rows = await rpc<{ payload: string }[]>(c, 'backup_get', {
    token: await authToken(c.secret),
    wanted_device: v?.device_id ?? null,
    wanted: v?.day || null,
  });
  if (!rows?.length) return null;
  return decryptText(rows[0].payload, c.secret);
}

// ---------- Sicherungscode: alles, was zum Wiederherstellen nötig ist ----------

const CODE_PREFIX = 'PLANER1-';

export function encodeRecoveryCode(c: CloudSettings): string {
  return CODE_PREFIX + toB64(enc.encode(JSON.stringify({ u: c.url, k: c.anonKey, s: c.secret }))).replace(/=+$/, '');
}

export function decodeRecoveryCode(code: string): CloudSettings {
  const raw = code.trim().replace(/\s+/g, '');
  if (!raw.startsWith(CODE_PREFIX)) throw new Error('Das ist kein Planer-Sicherungscode.');
  let b64 = raw.slice(CODE_PREFIX.length);
  while (b64.length % 4) b64 += '=';
  const obj = JSON.parse(dec.decode(fromB64(b64)));
  if (!obj.u || !obj.k || !obj.s) throw new Error('Der Sicherungscode ist unvollständig.');
  return { url: obj.u, anonKey: obj.k, secret: obj.s };
}

// ---------- Einrichtung in Supabase ----------

/** SQL für den Supabase „SQL Editor“. Enthält nur den Hash des Auth-Tokens, nie den Schlüssel. */
export async function setupSql(secret: string): Promise<string> {
  const tokenHash = hex(await sha256(await authToken(secret)));
  return `-- Planer: Online-Sicherung und Siri. Einmal im Supabase "SQL Editor" ausführen (Run).
create extension if not exists pgcrypto with schema extensions;

-- Schlüssel (nur als Hash gespeichert)
create table if not exists public.planer_key (id int primary key default 1, token_hash text not null);
alter table public.planer_key enable row level security;
insert into public.planer_key (id, token_hash) values (1, '${tokenHash}')
on conflict (id) do update set token_hash = excluded.token_hash;

-- Verschlüsselte Sicherungen: eine pro Gerät und Tag, die letzten 30 Tage
create table if not exists public.planer_backup (
  device_id text not null,
  device_name text,
  day date not null,
  updated_at timestamptz not null default now(),
  payload text not null,
  primary key (device_id, day)
);
alter table public.planer_backup enable row level security;

-- Siri-Eingang: neue Einträge, bis die App sie abholt
create table if not exists public.siri_inbox (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  title text not null,
  kind text,
  when_text text,
  priority text
);
alter table public.siri_inbox enable row level security;
-- Keine Policies: Niemand kommt direkt an die Tabellen, nur über die Funktionen unten.

create or replace function public.planer_check(token text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from public.planer_key
                 where token_hash = encode(extensions.digest(token, 'sha256'), 'hex')) then
    raise exception 'unauthorized';
  end if;
end $$;

create or replace function public.backup_put(token text, device_id text, device_name text, content text) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.planer_check(token);
  if length(content) > 10000000 then raise exception 'too large'; end if;
  insert into public.planer_backup (device_id, device_name, day, updated_at, payload)
  values (left(backup_put.device_id, 40), left(backup_put.device_name, 40), current_date, now(), content)
  on conflict on constraint planer_backup_pkey do update set updated_at = now(), payload = excluded.payload, device_name = excluded.device_name;
  delete from public.planer_backup b where b.day < current_date - 30;
  return 'ok';
end $$;

create or replace function public.backup_list(token text)
returns table (device_id text, device_name text, day date, updated_at timestamptz)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.planer_check(token);
  return query select b.device_id, b.device_name, b.day, b.updated_at from public.planer_backup b
    order by b.updated_at desc;
end $$;

create or replace function public.backup_get(token text, wanted_device text default null, wanted date default null)
returns table (day date, payload text)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.planer_check(token);
  return query select b.day, b.payload from public.planer_backup b
    where (wanted_device is null or b.device_id = wanted_device) and (wanted is null or b.day = wanted)
    order by b.updated_at desc limit 1;
end $$;

create or replace function public.siri_add(secret text, title text, kind text default null,
                                           when_text text default null, priority text default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.planer_check(secret);
  insert into public.siri_inbox (title, kind, when_text, priority)
  values (left(title, 500), left(kind, 50), left(when_text, 200), left(priority, 20));
  return 'ok';
end $$;

create or replace function public.siri_fetch(secret text)
returns setof public.siri_inbox language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.planer_check(secret);
  return query select * from public.siri_inbox order by id;
end $$;

create or replace function public.siri_ack(secret text, ids bigint[]) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.planer_check(secret);
  delete from public.siri_inbox where id = any(ids);
end $$;

revoke all on function public.planer_check(text) from public, anon, authenticated;
grant execute on function public.backup_put(text, text, text, text) to anon;
grant execute on function public.backup_list(text) to anon;
grant execute on function public.backup_get(text, text, date) to anon;
grant execute on function public.siri_add(text, text, text, text, text) to anon;
grant execute on function public.siri_fetch(text) to anon;
grant execute on function public.siri_ack(text, bigint[]) to anon;
`;
}
