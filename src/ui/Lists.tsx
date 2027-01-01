import { useMemo, useState } from 'react';
import { fmtShort, isoWeekday } from '../core/dates';
import { backupSuggested, firstItemDate, weeklyReviewSuggested } from '../core/goals';
import { isDuty } from '../core/ops';
import { compareTasks } from '../core/priority';
import type { Item } from '../core/types';
import { useStore } from '../state/store';
import { itemSubtitle, kindLabel, Screen, Sheet } from './common';
import { useNav, type View } from './nav';
import { TaskRow } from './PlanView';

export function Menu({ onClose }: { onClose: () => void }) {
  const { data, today, cloudStatus } = useStore();
  const nav = useNav();
  const review = weeklyReviewSuggested(data.settings.lastWeeklyReviewAt, today, isoWeekday(today), firstItemDate(data.items));
  const backup = backupSuggested(data.settings.lastBackupAt, today, data.items, data.settings.cloud?.anonKey ? cloudStatus.lastOk : undefined);
  const go = (v: View) => {
    onClose();
    nav.go(v);
  };
  const entry = (v: View, label: string, sub?: string) => (
    <button className="menu-item" onClick={() => go(v)}>
      <span>{label}</span>
      {sub && <span className="s">{sub}</span>}
    </button>
  );
  return (
    <Sheet onClose={onClose}>
      <div className="menu-grid">
        {entry('someday', 'Backlog')}
        {entry('goals', 'Ziele')}
        <div className="menu-sep" />
        {entry('open', 'Übersicht', 'alles Offene')}
        {entry('search', 'Suche und Archiv')}
        <div className="menu-sep" />
        {entry('review', 'Wochenreview', review ? 'empfohlen' : 'unter 10 Min')}
        {entry('settings', 'Einstellungen und Backup', backup ? 'Backup empfohlen' : undefined)}
      </div>
    </Sheet>
  );
}

/** Beweis, dass nichts verloren ist: alles Offene auf einen Blick */
export function OpenView() {
  const { data, plan, today } = useStore();
  const nav = useNav();
  const open = data.items.filter((i) => i.status === 'open');
  const tasks = open.filter((i) => i.kind === 'task' && i.list === 'plan').sort((a, b) => (plan.placement[a.id] ?? '').localeCompare(plan.placement[b.id] ?? '') || compareTasks(a, b, today));
  const appts = open.filter((i) => i.kind === 'appointment').sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  const routines = open.filter((i) => i.kind === 'routine');
  const someday = open.filter((i) => i.list === 'someday');
  const group = (title: string, items: Item[], render: (i: Item) => JSX.Element) =>
    items.length > 0 && (
      <div className="section">
        <div className="section-title">
          <span>{title}</span>
          <span>{items.length}</span>
        </div>
        <div className="list">{items.map(render)}</div>
      </div>
    );
  const plain = (i: Item) => (
    <div className="row-item" key={i.id}>
      <button className="main" onClick={() => nav.openDetail(i.id)}>
        <div className="t">{i.title}</div>
        <div className="s">{itemSubtitle(i, today, data.settings, { showDay: true }) || kindLabel(i)}</div>
      </button>
    </div>
  );
  return (
    <Screen title="Übersicht" onBack={() => nav.go('now')} backLabel="Plan">
      <p className="subtle">Alles, was offen ist. Nichts wird automatisch gelöscht oder versteckt.</p>
      {open.length === 0 && <div className="empty">Nichts offen.</div>}
      {group('Aufgaben (eingeplant)', tasks, (i) => <TaskRow key={i.id} item={i} showDay />)}
      {group('Termine', appts, plain)}
      {group('Routinen', routines, plain)}
      {group('Backlog', someday, plain)}
    </Screen>
  );
}

/** Suche über alles + Archiv (Dokumentation des Erledigten) */
export function SearchView() {
  const { data, today, commit, stampNow } = useStore();
  const nav = useNav();
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const match = (s?: string) => !!s && s.toLowerCase().includes(needle);

  const results = useMemo(() => {
    if (!needle) return null;
    const items = data.items.filter((i) => match(i.title) || match(i.notes) || match(i.nextStep) || match(i.location));
    const comps = data.completions.filter((c) => match(c.title) || match(c.topic));
    return { open: items.filter((i) => i.status === 'open'), deleted: items.filter((i) => i.status === 'deleted'), comps };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needle, data]);

  const archive = useMemo(() => [...data.completions].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200), [data.completions]);
  const byDay = new Map<string, typeof archive>();
  for (const c of results ? results.comps.sort((a, b) => b.at.localeCompare(a.at)) : archive) byDay.set(c.date, [...(byDay.get(c.date) ?? []), c]);

  return (
    <Screen title="Suche und Archiv" onBack={() => nav.go('now')} backLabel="Plan">
      <input className="input" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen in Aufgaben, Notizen, Archiv …" style={{ marginTop: 8 }} />
      {results && (
        <>
          {results.open.length > 0 && (
            <div className="section">
              <div className="section-title">Offen</div>
              <div className="list">
                {results.open.map((i) => (
                  <div className="row-item" key={i.id}>
                    <button className="main" onClick={() => nav.openDetail(i.id)}>
                      <div className="t">{i.title}</div>
                      <div className="s">{kindLabel(i)}{itemSubtitle(i, today, data.settings, { showDay: true }) ? ` · ${itemSubtitle(i, today, data.settings, { showDay: true })}` : ''}</div>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {results.deleted.length > 0 && (
            <div className="section">
              <div className="section-title">Gelöscht</div>
              <div className="list">
                {results.deleted.map((i) => (
                  <div className="row-item dim" key={i.id}>
                    <button className="main" onClick={() => nav.openDetail(i.id)}>
                      <div className="t">{i.title}</div>
                    </button>
                    <button className="btn small" onClick={() => commit(`Wiederhergestellt: ${i.title}`, { items: [{ ...i, status: 'open', updatedAt: stampNow() }] }, { toast: 'Wiederhergestellt.' })}>
                      Wiederherstellen
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {results.open.length + results.deleted.length + results.comps.length === 0 && <div className="empty">Nichts gefunden.</div>}
        </>
      )}
      {byDay.size > 0 && (
        <div className="section">
          <div className="section-title">{results ? 'Erledigt' : 'Archiv: Erledigtes'}</div>
          {[...byDay.entries()].map(([day, comps]) => (
            <div key={day} style={{ marginBottom: 12 }}>
              <h3 className="block-label">{fmtShort(day)}</h3>
              <div className="list">
                {comps.map((c) => {
                  const item = data.items.find((i) => i.id === c.itemId);
                  return (
                    <div className="row-item done" key={c.id}>
                      <button className="main" onClick={() => item && nav.openDetail(item.id)}>
                        <div className="t">{c.title}{c.topic ? `: ${c.topic}` : ''}</div>
                        <div className="s">{c.kind === 'routine' ? 'Routine' : c.kind === 'appointment' ? 'Termin' : item && isDuty(item) ? 'Pflicht' : 'Aufgabe'} · {c.at.slice(11, 16)}</div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {!results && archive.length === 0 && <div className="empty">Hier landet alles, was du abhakst. Deine Dokumentation.</div>}
    </Screen>
  );
}
