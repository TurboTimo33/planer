import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from './state/store';
import { CaptureBar } from './ui/Capture';
import { CaptureForm } from './ui/CaptureForm';
import { GoalDetail, GoalsView } from './ui/Goals';
import { ItemDetail } from './ui/ItemDetail';
import { Menu, OpenView, SearchView } from './ui/Lists';
import { NavCtx, type CaptureDraft, type Nav, type View } from './ui/nav';
import { fmtLong } from './core/dates';
import { Icons } from './ui/common';
import { DashboardActions, FocusPanel, ThoughtOfDay } from './ui/FocusPanel';
import { BacklogView } from './ui/Backlog';
import { PlanContent } from './ui/PlanView';
import { CloseDayView, WeeklyReview } from './ui/Rituals';
import { SettingsView } from './ui/SettingsView';

export function App() {
  const { ready, toast, dismissToast, undo, today } = useStore();
  const [view, setView] = useState<View>('now');
  const [detail, setDetail] = useState<string | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [capture, setCapture] = useState<CaptureDraft | null>(null);
  const [menu, setMenu] = useState(false);

  const go = useCallback((v: View) => {
    setDetail(null);
    setGoal(null);
    setView(v);
    window.scrollTo(0, 0);
  }, []);

  const nav: Nav = useMemo(
    () => ({
      view,
      go,
      openDetail: (id) => setDetail(id),
      openCapture: (d) => setCapture(d),
      openGoal: (id) => setGoal(id),
      openMenu: () => setMenu(true),
    }),
    [view, go],
  );

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(dismissToast, toast.undoId ? 6000 : 3000);
    return () => window.clearTimeout(t);
  }, [toast, dismissToast]);

  if (!ready) return <div className="app" />;

  return (
    <NavCtx.Provider value={nav}>
      <div className="app home">
        <div className="topbar">
          <span className="date">{fmtLong(today)}</span>
          <button className="icon-btn" onClick={nav.openMenu} aria-label="Menü öffnen">
            {Icons.menu}
          </button>
        </div>
        <div className="home-grid">
          <aside className="side-col">
            <ThoughtOfDay />
            <section className="now-card" aria-label="Fokus">
              <FocusPanel />
            </section>
            <DashboardActions />
          </aside>
          <main className="plan-col">
            <PlanContent />
          </main>
        </div>
      </div>
      {view === 'someday' && <BacklogView />}
      {view === 'goals' && <GoalsView />}
      {view === 'open' && <OpenView />}
      {view === 'search' && <SearchView />}
      {view === 'close' && <CloseDayView />}
      {view === 'review' && <WeeklyReview />}
      {view === 'settings' && <SettingsView />}
      {goal && <GoalDetail key={`goal-${goal}`} id={goal} onClose={() => setGoal(null)} />}
      {detail && <ItemDetail key={`detail-${detail}`} id={detail} onClose={() => setDetail(null)} />}
      <CaptureBar />
      {menu && <Menu onClose={() => setMenu(false)} />}
      {capture && <CaptureForm key={`capture-${capture.item?.id ?? capture.title}`} draft={capture} onClose={() => setCapture(null)} />}
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          <span>{toast.text}</span>
          {toast.undoId && (
            <button
              className="btn small ghost"
              onClick={() => {
                undo(toast.undoId!);
                dismissToast();
              }}
            >
              Rückgängig
            </button>
          )}
        </div>
      )}
    </NavCtx.Provider>
  );
}
