import { useState } from 'react';
import { fmtShort } from '../core/dates';
import { laterDate, somedayResurface } from '../core/goals';
import { newItem } from '../core/ops';
import type { Item } from '../core/types';
import { useStore } from '../state/store';
import { Chips, Screen, Sheet } from './common';
import { useNav } from './nav';

/** Backlog: Vorhaben, Ideen, Bücher, langfristige Themen ohne Datum. Intern: list = 'someday'. */
export function BacklogView() {
  const { data, commit, stampNow, today } = useStore();
  const nav = useNav();
  const [text, setText] = useState('');
  const [remind, setRemind] = useState<0 | 1 | 3 | 6>(0);
  const items = data.items.filter((i) => i.status === 'open' && i.list === 'someday').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const add = async () => {
    if (!text.trim()) return;
    const item = newItem({ title: text, list: 'someday', resurfaceAt: remind ? laterDate(today, remind) : undefined }, stampNow());
    await commit(`Backlog: ${item.title}`, { items: [item] }, { toast: remind ? `Im Backlog. Erinnerung in ${remind} ${remind === 1 ? 'Monat' : 'Monaten'}.` : 'Im Backlog.' });
    setText('');
    setRemind(0);
  };
  return (
    <Screen title="Backlog" onBack={() => nav.go('now')} backLabel="Plan">
      <p className="subtle">
        Vorhaben und Ideen für später: Themen wie Altersvorsorge, Bücher, Projekte. Die App fragt dich regelmäßig, ob du etwas davon als Aufgabe oder Routine einplanen willst (spätestens alle 4 Wochen, oder zu dem Zeitpunkt, den du wählst).
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        className="panel stack"
        style={{ margin: '12px 0' }}
      >
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Vorhaben, Idee, Buch …" />
        <div className="field" style={{ margin: 0 }}>
          <span className="label">Wann erinnern?</span>
          <Chips<number>
            options={[
              [0, 'beim nächsten Check'],
              [1, 'in 1 Monat'],
              [3, 'in 3 Monaten'],
              [6, 'in 6 Monaten'],
            ]}
            value={remind}
            onChange={(v) => setRemind(v as 0 | 1 | 3 | 6)}
          />
        </div>
        <button className="btn primary" type="submit" disabled={!text.trim()}>
          In den Backlog
        </button>
      </form>
      {items.length === 0 ? (
        <div className="empty">Der Backlog ist leer.</div>
      ) : (
        <div className="list">
          {items.map((i) => (
            <div className="row-item" key={i.id}>
              <button className="main" onClick={() => nav.openDetail(i.id)}>
                <div className="t">{i.title}</div>
                <div className="s">
                  {i.resurfaceAt ? `Erinnerung ab ${fmtShort(i.resurfaceAt)}` : 'beim nächsten Check'}
                  {i.notes ? ` · ${i.notes.slice(0, 60)}` : ''}
                </div>
              </button>
            </div>
          ))}
        </div>
      )}
    </Screen>
  );
}

/** Die Fragen des Backlog-Checks: einplanen als Aufgabe oder Routine, später erinnern, löschen. */
export function BacklogCheckList({ items, handled, onHandled }: { items: Item[]; handled: string[]; onHandled: (id: string) => void }) {
  const { data, commit, stampNow, today } = useStore();
  const nav = useNav();
  const put = (i: Item, patch: Partial<Item>, label: string, toast: string) => {
    onHandled(i.id);
    return commit(label, { items: [{ ...i, ...patch, updatedAt: stampNow() }] }, { toast });
  };
  return (
    <div className="list">
      {items.map((c) => {
        const i = data.items.find((x) => x.id === c.id) ?? c;
        const done = handled.includes(i.id);
        return (
          <div className={`row-item${done ? ' dim' : ''}`} key={i.id} style={{ flexWrap: 'wrap' }}>
            <button className="main" onClick={() => nav.openDetail(i.id)} style={{ flexBasis: '100%' }}>
              <div className="t">{i.title}</div>
              <div className="s">{done ? 'entschieden' : i.notes ? i.notes.slice(0, 80) : `im Backlog seit ${fmtShort(i.createdAt.slice(0, 10))}`}</div>
            </button>
            {!done && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="btn small primary" onClick={() => put(i, { list: 'plan', resurfaceAt: undefined }, `Eingeplant: ${i.title}`, 'Als Aufgabe eingeplant.')}>
                  Als Aufgabe
                </button>
                <button
                  className="btn small"
                  onClick={() => {
                    onHandled(i.id);
                    nav.openCapture({ title: i.title, item: i, preset: { kind: 'routine', list: 'plan', resurfaceAt: undefined } });
                  }}
                >
                  Als Routine
                </button>
                {([1, 3, 6] as const).map((mo) => (
                  <button key={mo} className="btn small" onClick={() => put(i, { resurfaceAt: laterDate(today, mo), lastViewedAt: stampNow() }, `Später: ${i.title}`, `Erinnerung in ${mo} ${mo === 1 ? 'Monat' : 'Monaten'}.`)}>
                    {mo} Mon.
                  </button>
                ))}
                <button className="btn small ghost" onClick={() => put(i, { status: 'deleted' }, `Gelöscht: ${i.title}`, 'Gelöscht.')}>
                  Löschen
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Backlog-Check als Fenster vom Dashboard aus */
export function BacklogCheckSheet({ onClose }: { onClose: () => void }) {
  const { data, today, commit, updateSettings, stampNow } = useStore();
  const [items] = useState(() => somedayResurface(data.items, today));
  const [handled, setHandled] = useState<string[]>([]);
  const finish = async () => {
    const now = stampNow();
    const viewed = items
      .map((c) => data.items.find((i) => i.id === c.id))
      .filter((i): i is Item => !!i && i.status === 'open' && i.list === 'someday' && !handled.includes(i.id))
      .map((i) => ({ ...i, lastViewedAt: now, resurfaceAt: i.resurfaceAt && i.resurfaceAt <= today ? undefined : i.resurfaceAt }));
    if (viewed.length) await commit('Backlog angeschaut', { items: viewed }, { toast: false, silent: true });
    await updateSettings({ lastBacklogReviewAt: now });
    onClose();
  };
  return (
    <Sheet onClose={onClose}>
      <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>Backlog-Check</h2>
      <p className="subtle" style={{ marginTop: 0 }}>Willst du davon etwas angehen? Was du nicht entscheidest, bleibt im Backlog und kommt beim nächsten Check wieder.</p>
      <BacklogCheckList items={items} handled={handled} onHandled={(id) => setHandled((h) => [...h, id])} />
      <button className="btn primary block" style={{ marginTop: 16 }} onClick={finish}>
        Fertig
      </button>
    </Sheet>
  );
}
