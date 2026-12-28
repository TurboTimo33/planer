import { newItem } from '../core/ops';
import { parseQuick } from '../core/parse';
import type { ISODate, Item, Priority, SiriSettings } from '../core/types';

/**
 * Siri-Anbindung: Ein Apple-Kurzbefehl schreibt in eine kleine Supabase-Tabelle,
 * die App holt die Einträge beim Öffnen ab. Zugriff nur über Funktionen,
 * die einen geheimen Schlüssel prüfen (siehe `setupSql` unten und SIRI-ANLEITUNG.md).
 */
interface SiriRow {
  id: number;
  created_at: string;
  title: string;
  kind: string | null;
  when_text: string | null;
  priority: string | null;
}

function endpoint(s: SiriSettings, fn: string): string {
  return `${s.url.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`;
}

async function rpc<T>(s: SiriSettings, fn: string, body: unknown): Promise<T> {
  const res = await fetch(endpoint(s, fn), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: s.anonKey,
      // Ältere „anon“-Schlüssel sind JWTs und dürfen zusätzlich als Bearer mit; neue „publishable“-Schlüssel nicht.
      ...(s.anonKey.startsWith('eyJ') ? { Authorization: `Bearer ${s.anonKey}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${fn}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

function normPriority(p: string | null): Priority | undefined {
  const s = (p ?? '').toLowerCase();
  if (s.startsWith('hoch') || s.startsWith('mus')) return 'must';
  if (s.startsWith('mitt') || s.startsWith('sol')) return 'should';
  if (s.startsWith('ger') || s.startsWith('nied') || s.startsWith('kan')) return 'could';
  return undefined;
}

export function rowToItem(row: SiriRow, today: ISODate, nowStamp: string): Item {
  const kind = (row.kind ?? '').toLowerCase();
  const priority = normPriority(row.priority);
  const title = row.title.trim() || 'Ohne Titel';
  if (kind.startsWith('termin') && row.when_text) {
    const p = parseQuick(`x ${row.when_text}`, today);
    if (p.time && p.date) {
      return newItem(
        { title, kind: 'appointment', date: p.date, time: p.time, durationMin: 60, source: 'siri', suggestCalendar: true },
        nowStamp,
      );
    }
    // Uhrzeit nicht erkannt: als Aufgabe einplanen, Originaltext in den Notizen
    return newItem({ title, list: 'plan', source: 'siri', notes: `Per Siri als Termin: „${row.when_text}“ (Uhrzeit nicht erkannt)` }, nowStamp);
  }
  if (kind.startsWith('irgend') || kind.startsWith('idee')) {
    return newItem({ title, list: 'someday', source: 'siri' }, nowStamp);
  }
  return newItem({ title, priority, list: 'plan', source: 'siri' }, nowStamp);
}

export async function fetchSiriEntries(s: SiriSettings, today: ISODate, nowStamp: string) {
  const rows = (await rpc<SiriRow[]>(s, 'siri_fetch', { secret: s.secret })) ?? [];
  const items = rows.map((r) => rowToItem(r, today, nowStamp));
  const ack = async () => {
    if (rows.length) await rpc(s, 'siri_ack', { secret: s.secret, ids: rows.map((r) => r.id) });
  };
  return { items, ack };
}

/** Testeintrag senden (wie der Kurzbefehl), um die Einrichtung zu prüfen */
export async function sendSiriTest(s: SiriSettings): Promise<void> {
  await rpc(s, 'siri_add', { secret: s.secret, title: 'Test vom Planer', kind: 'Aufgabe', when_text: null, priority: null });
}

export function generateSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function setupSql(secret: string): string {
  return `-- Planer: Siri-Anbindung. Einmal im Supabase "SQL Editor" ausführen.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.siri_inbox (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  title text not null,
  kind text,
  when_text text,
  priority text
);
alter table public.siri_inbox enable row level security;

create table if not exists public.siri_secret (
  id int primary key default 1,
  secret_hash text not null
);
alter table public.siri_secret enable row level security;
-- Keine Policies: Niemand kommt direkt an die Tabellen, nur über die Funktionen unten.

insert into public.siri_secret (id, secret_hash)
values (1, encode(extensions.digest('${secret}', 'sha256'), 'hex'))
on conflict (id) do update set secret_hash = excluded.secret_hash;

create or replace function public.siri_check(secret text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from public.siri_secret
                 where secret_hash = encode(extensions.digest(secret, 'sha256'), 'hex')) then
    raise exception 'unauthorized';
  end if;
end $$;

create or replace function public.siri_add(secret text, title text, kind text default null,
                                           when_text text default null, priority text default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.siri_check(secret);
  insert into public.siri_inbox (title, kind, when_text, priority)
  values (left(title, 500), left(kind, 50), left(when_text, 200), left(priority, 20));
  return 'ok';
end $$;

create or replace function public.siri_fetch(secret text)
returns setof public.siri_inbox language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.siri_check(secret);
  return query select * from public.siri_inbox order by id;
end $$;

create or replace function public.siri_ack(secret text, ids bigint[]) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.siri_check(secret);
  delete from public.siri_inbox where id = any(ids);
end $$;

revoke all on function public.siri_check(text) from public, anon, authenticated;
grant execute on function public.siri_add(text, text, text, text, text) to anon;
grant execute on function public.siri_fetch(text) to anon;
grant execute on function public.siri_ack(text, bigint[]) to anon;
`;
}
