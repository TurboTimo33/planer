import { useMemo, useState } from 'react';
import { addDays, fmtLong } from '../core/dates';
import { backlogCheckDue, somedayResurface } from '../core/goals';
import { GoalLines } from './Goals';
import { BacklogCheckList } from './Backlog';
import { closeDay } from '../core/ops';
import { planDays } from '../core/planner';
import type { Item } from '../core/types';
import { useStore, type Mutation } from '../state/store';
import { Screen } from './common';
import { useNav } from './nav';

/** Tag abschließen: unter 1 Minute, freiwillig */
export function CloseDayView() {
  const { data, today, commit, stampNow, plan, updateSettings } = useStore();
  const nav = useNav();
  const tomorrow = addDays(today, 1);
  const doneToday = data.completions.filter((c) => c.date === today);
  const openToday = plan.days[0].tasks.length;

  const sim = useMemo(() => planDays(data, tomorrow, 14), [data, tomorrow]);
  const proposal = sim.days[0].tasks;
  const candidates = useMemo(() => {
    const seen = new Set<string>();
    const out: Item[] = [];
    for (const d of sim.days.slice(0, 6)) for (const t of d.tasks) if (!seen.has(t.id)) (seen.add(t.id), out.push(t));
    return out.slice(0, 12);
  }, [sim]);
  const max = data.settings.maxTasks > 0 ? data.settings.maxTasks : 99;
  const [selected, setSelected] = useState<string[]>(() => proposal.slice(0, max).map((t) => t.id));

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < max ? [...s, id] : s));

  const finish = async () => {
    const now = stampNow();
    // Offenes von heute sofort freigeben; der Planer verteilt es auf die nächsten Tage.
    const changed = new Map<string, Item>(closeDay(plan.days[0].tasks, today, now).map((t) => [t.id, t]));
    const get = (id: string) => changed.get(id) ?? data.items.find((i) => i.id === id)!;
    const selectionChanged = selected.join() !== proposal.slice(0, max).map((t) => t.id).join();
    if (selectionChanged) {
      for (const id of selected) {
        const t = get(id);
        if (t.day !== tomorrow) changed.set(id, { ...t, day: tomorrow, updatedAt: now });
      }
      // Abgewählte Vorschläge kommen frühestens übermorgen dran
      for (const t of proposal) {
        if (!selected.includes(t.id)) changed.set(t.id, { ...get(t.id), day: addDays(tomorrow, 1), updatedAt: now });
      }
    }
    const m: Mutation = { items: [...changed.values()] };
    const hid = await commit('Tag abgeschlossen', m, {
      toast: openToday ? 'Tag abgeschlossen. Offenes ist auf die nächsten Tage verteilt.' : 'Tag abgeschlossen. Gute Nacht.',
    });
    await updateSettings({ closedDay: today, closedHistoryId: hid });
    nav.go('now');
  };

  return (
    <Screen title="Tag abschließen" onBack={() => nav.go('now')} backLabel="Plan">
      <div className="section">
        <div className="section-title">Heute erledigt</div>
        {doneToday.length ? (
          <div className="list">
            {doneToday.map((c) => (
              <div className="row-item done" key={c.id}>
                <div className="main">
                  <div className="t">{c.title}{c.topic ? `: ${c.topic}` : ''}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="subtle">Heute nichts abgehakt. Auch solche Tage gehören dazu.</p>
        )}
      </div>

      <div className="section">
        <div className="section-title">Der Rest</div>
        <p className="subtle" style={{ margin: 0 }}>
          {openToday
            ? `${openToday} ${openToday === 1 ? 'offene Aufgabe wird' : 'offene Aufgaben werden'} beim Abschließen sofort auf die nächsten Tage verteilt. Du musst nichts tun.`
            : 'Nichts offen geblieben.'}
        </p>
      </div>

      <div className="section">
        <div className="section-title">
          <span>Morgen dran</span>
          <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>{fmtLong(tomorrow)}</span>
        </div>
        <p className="subtle" style={{ marginTop: 0 }}>So plant die App morgen. Tippe an, um etwas dazu- oder abzuwählen{max < 99 ? ` (höchstens ${max})` : ''}.</p>
        {candidates.length === 0 ? (
          <p className="subtle">Für morgen ist noch nichts geplant.</p>
        ) : (
          <div className="chips">
            {candidates.map((t) => (
              <button key={t.id} className={`chip${selected.includes(t.id) ? ' on' : ''}`} onClick={() => toggle(t.id)}>
                {t.title}
              </button>
            ))}
          </div>
        )}
      </div>

      <button className="btn primary block" style={{ marginTop: 24 }} onClick={finish}>
        Tag abschließen
      </button>
    </Screen>
  );
}

/** Wochenreview: unter 10 Minuten. Backlog und Ziele durchsehen. */
export function WeeklyReview() {
  const { data, today, commit, stampNow, updateSettings } = useStore();
  const nav = useNav();
  const lastBacklog = data.settings.lastBacklogReviewAt ?? data.settings.lastSomedayReviewAt;
  const cardDue = backlogCheckDue(data.items, lastBacklog, today);
  const [card] = useState(() => (cardDue ? somedayResurface(data.items, today) : []));
  const [handled, setHandled] = useState<string[]>([]);
  const goals = data.goals.filter((g) => g.status === 'active');
  const someday = data.items.filter((i) => i.status === 'open' && i.list === 'someday');

  const finish = async () => {
    const now = stampNow();
    // Alle gezeigten Backlog-Einträge gelten als angeschaut
    const viewed = card
      .map((c) => data.items.find((i) => i.id === c.id))
      .filter((i): i is Item => !!i && i.status === 'open' && i.list === 'someday' && !handled.includes(i.id))
      .map((i) => ({ ...i, lastViewedAt: now, resurfaceAt: i.resurfaceAt && i.resurfaceAt <= today ? undefined : i.resurfaceAt }));
    if (viewed.length) await commit('Backlog angeschaut', { items: viewed }, { toast: false, silent: true });
    await updateSettings({ lastWeeklyReviewAt: now, ...(card.length || cardDue ? { lastBacklogReviewAt: now } : {}) });
    nav.go('now');
  };

  return (
    <Screen title="Wochenreview" onBack={() => nav.go('now')} backLabel="Plan">
      <div className="section">
        <div className="section-title">1 · Backlog</div>
        {card.length > 0 ? (
          <>
            <p className="subtle" style={{ marginTop: 0 }}>Willst du davon etwas angehen?</p>
            <BacklogCheckList items={card} handled={handled} onHandled={(id) => setHandled((h) => [...h, id])} />
          </>
        ) : (
          <p className="subtle" style={{ marginTop: 0 }}>
            {someday.length} {someday.length === 1 ? 'Vorhaben' : 'Vorhaben'} im Backlog. Gerade ist keins zur Wiedervorlage dran.{' '}
            <button className="link-btn" onClick={() => nav.go('someday')}>Ansehen</button>
          </p>
        )}
      </div>

      <div className="section">
        <div className="section-title">2 · Ziele</div>
        {goals.length === 0 ? (
          <p className="subtle">
            Keine Ziele angelegt. <button className="link-btn" onClick={() => nav.go('goals')}>Ziel anlegen</button>
          </p>
        ) : (
          <div className="list">
            {goals.map((g) => (
              <div className="row-item" key={g.id}>
                <button className="main" onClick={() => nav.openGoal(g.id)}>
                  <div className="t">{g.title}</div>
                  <GoalLines g={g} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <button className="btn primary block" style={{ marginTop: 24 }} onClick={finish}>
        Review abschließen
      </button>
    </Screen>
  );
}
