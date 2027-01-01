import { useEffect, useState, type ReactNode } from 'react';
import { fmtDuration, fmtRelative, toISODate } from '../core/dates';
import { isDuty } from '../core/ops';
import { effectivePriority, PRIO_LABEL } from '../core/priority';
import { recurrenceLabel } from '../core/recurrence';
import type { Area, Block, ISODate, Item, Priority, Settings } from '../core/types';
import { useStore } from '../state/store';
import { saveFile } from '../data/backup';

export const AREA_LABEL: Record<Area, string> = { uni: 'Uni', sport: 'Sport', haushalt: 'Haushalt', privat: 'Privat' };
export const BLOCK_LABEL: Record<Block, string> = { morning: 'Morgens', afternoon: 'Nachmittags', evening: 'Abends' };

const ico = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);
export const Icons = {
  menu: ico(<path d="M4 7h16M4 12h16M4 17h10" />),
  back: ico(<path d="M15 18l-6-6 6-6" />),
  close: ico(<path d="M6 6l12 12M18 6L6 18" />),
  check: ico(<path d="M5 12.5l4.5 4.5L19 7.5" />),
  plus: ico(<path d="M12 5v14M5 12h14" />),
  trash: ico(<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5.5M14 11v5.5" />),
  calendar: ico(
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>,
  ),
};

/**
 * Löschen mit kurzer Bestätigung: erster Tipp fragt „Wirklich löschen?“, erst der zweite löscht.
 * Nach ein paar Sekunden ohne Antwort klappt die Frage von selbst wieder zu.
 */
export function DeleteButton({ label = 'Löschen', onConfirm, small, block, className = '' }: { label?: string; onConfirm: () => void; small?: boolean; block?: boolean; className?: string }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = window.setTimeout(() => setAsking(false), 6000);
    return () => window.clearTimeout(t);
  }, [asking]);
  const size = small ? ' small' : '';
  if (!asking) {
    return (
      <button type="button" className={`btn delete${size}${block ? ' block' : ''} ${className}`} onClick={() => setAsking(true)}>
        {Icons.trash} {label}
      </button>
    );
  }
  return (
    <div className={`confirm-delete${block ? ' block' : ''}`} role="group" aria-label="Löschen bestätigen">
      <span className="confirm-q">Wirklich löschen?</span>
      <button type="button" className={`btn delete${size}`} onClick={onConfirm}>
        Ja, löschen
      </button>
      <button type="button" className={`btn${size}`} onClick={() => setAsking(false)}>
        Abbrechen
      </button>
    </div>
  );
}

export function Sheet({ onClose, children, tall }: { onClose: () => void; children: ReactNode; tall?: boolean }) {
  useEffect(() => {
    // Esc schließt nur das oberste Fenster, nicht auch die Ansicht dahinter
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className={`sheet${tall ? ' tall' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog">
        <div className="sheet-handle" />
        {children}
      </div>
    </div>
  );
}

export function Screen({ title, onBack, backLabel = 'Zurück', right, children }: { title?: string; onBack: () => void; backLabel?: string; right?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onBack();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);
  return (
    <div className="fullscreen">
      <div className="inner">
        <div className="topbar">
          <button className="icon-btn" onClick={onBack} style={{ marginLeft: -10 }}>
            {Icons.back}
            {backLabel}
          </button>
          {title && <h1>{title}</h1>}
          <div style={{ minWidth: 44, display: 'flex', justifyContent: 'flex-end' }}>{right}</div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function CheckButton({ on, onClick, label }: { on?: boolean; onClick: () => void; label: string }) {
  return (
    <button className={`check${on ? ' on' : ''}`} onClick={onClick} aria-label={label} title={label}>
      {on && Icons.check}
    </button>
  );
}

export function Chips<T extends string | number>({
  options,
  value,
  onChange,
  dim,
}: {
  options: [T, string][];
  value: T | undefined;
  onChange: (v: T) => void;
  dim?: boolean;
}) {
  return (
    <div className="chips">
      {options.map(([v, label]) => (
        <button type="button" key={String(v)} className={`chip${value === v ? ' on' : ''}${dim && value !== v ? ' dim' : ''}`} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

const NEXT_PRIO: Record<Priority, Priority> = { must: 'should', should: 'could', could: 'must' };

/** Priorität als ruhige Markierung: hoch / mittel / gering. Antippen schaltet weiter. */
export function PrioBadge({ item }: { item: Item }) {
  const { commit, stampNow } = useStore();
  if (item.kind !== 'task' || item.list !== 'plan') return null;
  const today = toISODate(new Date());
  const { prio, aged } = effectivePriority(item, today);
  const cycle = () => {
    const next = NEXT_PRIO[item.priority ?? 'should'];
    commit(`Priorität ${PRIO_LABEL[next]}: ${item.title}`, { items: [{ ...item, priority: next, priorityAt: stampNow(), updatedAt: stampNow() }] }, { toast: `Priorität ${PRIO_LABEL[next]}.` });
  };
  return (
    <button
      type="button"
      className={`prio prio-${prio}`}
      onClick={cycle}
      title={aged ? 'War „gering“, ist aber seit über 2 Wochen offen. Antippen zum Ändern.' : `Priorität ${PRIO_LABEL[prio]}. Antippen zum Ändern.`}
      aria-label={`Priorität ${PRIO_LABEL[prio]}, antippen zum Ändern`}
    >
      {PRIO_LABEL[prio]}
    </button>
  );
}

export function kindLabel(item: Item): string {
  if (item.kind === 'appointment') return 'Termin';
  if (item.kind === 'routine') return 'Routine';
  if (isDuty(item)) return 'Pflicht';
  if (item.list === 'someday') return 'Backlog';
  return 'Aufgabe';
}

/** Kurze Zeile unter einem Eintrag */
export function itemSubtitle(item: Item, today: ISODate, _settings: Settings, opts: { showDay?: boolean } = {}): string {
  const parts: string[] = [];
  if (item.kind === 'appointment') {
    if (item.date) parts.push(`${fmtRelative(item.date, today)}${item.time ? `, ${item.time}` : ''}`);
    if (item.location) parts.push(item.location);
    if (item.travelMin) parts.push(`${item.travelMin} Min Weg`);
    return parts.join(' · ');
  }
  if (item.kind === 'routine') {
    parts.push(recurrenceLabel(item.recurrence));
    if (item.window) parts.push(item.window.type === 'time' ? item.window.time : BLOCK_LABEL[item.window.block].toLowerCase());
    parts.push(fmtDuration(item.durationMin ?? 30));
    return parts.join(' · ');
  }
  if (opts.showDay && item.plannedDate) parts.push(`${fmtRelative(item.plannedDate, today)}${whenLabel(item) ? `, ${whenLabel(item)}` : ''}`);
  if (isDuty(item)) parts.push(recurrenceLabel(item.recurrence));
  if (item.deadline) parts.push(`Deadline ${fmtRelative(item.deadline, today)}`);
  if (item.durationMin && item.durationMin !== 30) parts.push(fmtDuration(item.durationMin));
  if (item.area) parts.push(AREA_LABEL[item.area]);
  if (item.nextStep) parts.push(`→ ${item.nextStep}`);
  return parts.join(' · ');
}

/** Wann am Tag: „15:00“, „morgens“ … oder leer (flexibel). Für Aufgaben. */
export function whenLabel(item: Item): string {
  if (item.time) return item.time;
  if (item.window?.type === 'block') return BLOCK_LABEL[item.window.block].toLowerCase();
  return '';
}

/** .ics-Datei: auf dem iPhone direkt den Kalender-Dialog öffnen, sonst herunterladen */
export function exportIcs(filename: string, ics: string) {
  const nav = navigator as Navigator & { standalone?: boolean };
  const iOS = /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  if (iOS) {
    window.location.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
    return;
  }
  saveFile(filename, ics, 'text/calendar');
}

export function safeName(s: string): string {
  return s.replace(/[^\p{L}\p{N}\- ]/gu, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'eintrag';
}
