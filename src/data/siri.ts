import { newItem } from '../core/ops';
import { parseQuick } from '../core/parse';
import type { CloudSettings, ISODate, Item, Priority } from '../core/types';
import { authToken, rpc } from './cloud';

/**
 * Siri-Anbindung: Ein Apple-Kurzbefehl schreibt in eine kleine Supabase-Tabelle,
 * die App holt die Einträge beim Öffnen ab. Zugriff nur über Funktionen,
 * die einen geheimen Schlüssel prüfen (siehe `setupSql` in cloud.ts und SIRI-ANLEITUNG.md).
 */
interface SiriRow {
  id: number;
  created_at: string;
  title: string;
  kind: string | null;
  when_text: string | null;
  priority: string | null;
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

export async function fetchSiriEntries(c: CloudSettings, today: ISODate, nowStamp: string) {
  const token = await authToken(c.secret);
  const rows = (await rpc<SiriRow[]>(c, 'siri_fetch', { secret: token })) ?? [];
  const items = rows.map((r) => rowToItem(r, today, nowStamp));
  const ack = async () => {
    if (rows.length) await rpc(c, 'siri_ack', { secret: token, ids: rows.map((r) => r.id) });
  };
  return { items, ack };
}

/** Testeintrag senden (wie der Kurzbefehl), um die Siri-Anbindung zu prüfen */
export async function sendSiriTest(c: CloudSettings): Promise<void> {
  await rpc(c, 'siri_add', { secret: await authToken(c.secret), title: 'Test vom Planer', kind: 'Aufgabe', when_text: null, priority: null });
}
