import { useState } from 'react';
import { fmtShort } from '../core/dates';
import { goalProgress } from '../core/goals';
import { uid } from '../core/ops';
import type { Goal } from '../core/types';
import { useStore } from '../state/store';
import { itemSubtitle, kindLabel, Screen } from './common';
import { useNav } from './nav';

export function GoalsView() {
  const { data, commit, stampNow } = useStore();
  const nav = useNav();
  const [text, setText] = useState('');
  const goals = data.goals.filter((g) => g.status === 'active');
  const archived = data.goals.filter((g) => g.status === 'archived');
  const add = async () => {
    if (!text.trim()) return;
    const g: Goal = { id: uid(), title: text.trim(), createdAt: stampNow(), status: 'active' };
    await commit(`Neues Ziel: ${g.title}`, { goals: [g] }, { toast: 'Ziel angelegt.' });
    setText('');
  };
  return (
    <Screen title="Ziele" onBack={() => nav.go('now')} backLabel="Plan">
      <p className="subtle">Langfristige Ziele. Verknüpfe beim Anlegen einer Aufgabe oder Routine ein Ziel, dann zählt jedes Abhaken automatisch mit.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        style={{ display: 'flex', gap: 8, margin: '12px 0' }}
      >
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="z. B. Fit bleiben, Masterarbeit, Altersvorsorge" />
        <button className="btn primary" type="submit" disabled={!text.trim()}>
          Dazu
        </button>
      </form>
      {goals.length === 0 && <div className="empty">Noch keine Ziele.</div>}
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
      {archived.length > 0 && (
        <div className="section">
          <div className="section-title">Abgeschlossen</div>
          <div className="list">
            {archived.map((g) => (
              <div className="row-item dim" key={g.id}>
                <button className="main" onClick={() => nav.openGoal(g.id)}>
                  <div className="t">{g.title}</div>
                  <GoalLines g={g} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Screen>
  );
}

export function GoalDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, today, commit } = useStore();
  const nav = useNav();
  const goal = data.goals.find((g) => g.id === id);
  const [notes, setNotes] = useState(goal?.notes ?? '');
  const [title, setTitle] = useState(goal?.title ?? '');
  if (!goal) return <Screen onBack={onClose}><div className="empty">Ziel nicht gefunden.</div></Screen>;
  const progress = goalProgress(goal, data, today);
  const linked = data.items.filter((i) => i.goalId === goal.id && i.status === 'open');
  const recent = data.completions.filter((c) => c.goalId === goal.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
  const save = (patch: Partial<Goal>, label: string, toast?: string | false) => commit(label, { goals: [{ ...goal, ...patch }] }, { toast });
  return (
    <Screen onBack={onClose}>
      <input
        className="title-input"
        style={{ fontSize: 26, margin: '12px 0 4px' }}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => title.trim() && title !== goal.title && save({ title: title.trim() }, `Ziel umbenannt: ${title.trim()}`, false)}
      />
      <p className="progress-text" style={{ fontSize: 16, margin: '0 0 2px' }}>{progress.headline}</p>
      {progress.recent && <p className="progress-text" style={{ margin: '0 0 2px' }}>{progress.recent}</p>}
      {progress.pendingText && <p className="progress-text" style={{ marginTop: 0 }}>{progress.pendingText}</p>}
      <div className="field">
        <label htmlFor="g-notes">Notizen</label>
        <textarea id="g-notes" className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (goal.notes ?? '') && save({ notes }, 'Ziel-Notiz geändert', false)} placeholder="Warum ist dir das wichtig? Woran merkst du Fortschritt?" />
      </div>
      <div className="section">
        <div className="section-title">Verknüpft</div>
        {linked.length === 0 ? (
          <p className="subtle">Noch nichts verknüpft. Wähle das Ziel beim Anlegen oder Bearbeiten einer Aufgabe oder Routine (unter „Tag, Deadline, Bereich, Ziel …“).</p>
        ) : (
          <div className="list">
            {linked.map((i) => (
              <div className="row-item" key={i.id}>
                <button className="main" onClick={() => nav.openDetail(i.id)}>
                  <div className="t">{i.title}</div>
                  <div className="s">{kindLabel(i)} · {itemSubtitle(i, today, data.settings, { showDay: true })}</div>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      {recent.length > 0 && (
        <div className="section">
          <div className="section-title">Zuletzt erledigt</div>
          <div className="list">
            {recent.map((c) => (
              <div className="row-item done" key={c.id}>
                <div className="main">
                  <div className="t">{c.title}{c.topic ? `: ${c.topic}` : ''}</div>
                  <div className="s">{fmtShort(c.date)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <hr className="sep" />
      {goal.status === 'active' ? (
        <button className="btn block" onClick={() => { save({ status: 'archived' }, `Ziel abgeschlossen: ${goal.title}`, 'Ziel abgeschlossen.'); onClose(); }}>
          Ziel abschließen
        </button>
      ) : (
        <button className="btn block" onClick={() => save({ status: 'active' }, `Ziel wieder aktiv: ${goal.title}`, 'Wieder aktiv.')}>
          Wieder aktivieren
        </button>
      )}
    </Screen>
  );
}

/** Zwei ruhige Zeilen Fortschritt unter dem Zielnamen */
export function GoalLines({ g }: { g: Goal }) {
  const { data, today } = useStore();
  const p = goalProgress(g, data, today);
  return (
    <>
      <div className="s">{p.headline}</div>
      {p.recent && <div className="s">{p.recent}</div>}
      {p.pendingText && <div className="s">{p.pendingText}</div>}
    </>
  );
}
