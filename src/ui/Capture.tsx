import { useEffect, useRef, useState } from 'react';
import { newItem } from '../core/ops';
import { parseQuick, splitPastedLines } from '../core/parse';
import { useStore } from '../state/store';
import { Icons, Sheet } from './common';
import { useNav } from './nav';

/** Immer sichtbares Eingabefeld unten */
export function CaptureBar() {
  const { today } = useStore();
  const nav = useNav();
  const [text, setText] = useState('');
  const [lines, setLines] = useState<string[] | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      el.style.height = '';
      if (!el.value) return;
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [text]);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    const parts = splitPastedLines(t);
    if (parts.length > 1) {
      setLines(parts);
      return;
    }
    nav.openCapture({ title: parts[0] ?? t, parse: parseQuick(parts[0] ?? t, today) });
    setText('');
    ref.current?.blur();
  };

  return (
    <>
      <div className="capture">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            ref={ref}
            rows={1}
            value={text}
            placeholder="Neuer Eintrag …"
            aria-label="Neuer Eintrag"
            enterKeyHint="done"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <button className="btn primary add" type="submit" aria-label="Hinzufügen" disabled={!text.trim()}>
            {Icons.plus}
          </button>
        </form>
      </div>
      {lines && (
        <MultiPasteSheet
          lines={lines}
          onClose={() => setLines(null)}
          onDone={() => {
            setLines(null);
            setText('');
          }}
        />
      )}
    </>
  );
}

/** Mehrere Zeilen eingefügt (Umzug aus Apple Notizen): mehrere Einträge auf einmal */
function MultiPasteSheet({ lines, onClose, onDone }: { lines: string[]; onClose: () => void; onDone: () => void }) {
  const { commit, stampNow } = useStore();
  const [selected, setSelected] = useState<boolean[]>(() => lines.map(() => true));
  const count = selected.filter(Boolean).length;
  const save = async (list: 'plan' | 'someday') => {
    const now = stampNow();
    const items = lines.filter((_, i) => selected[i]).map((title) => newItem({ title, list, source: 'import' }, now));
    await commit(`${items.length} Einträge erfasst`, { items }, { toast: list === 'plan' ? `${items.length} Aufgaben eingeplant` : `${items.length} Einträge im Backlog` });
    onDone();
  };
  return (
    <Sheet onClose={onClose}>
      <h2 style={{ margin: '0 0 4px', fontSize: 20 }}>{lines.length} Einträge erkannt</h2>
      <p className="hint" style={{ marginBottom: 12 }}>
        Jede Zeile wird ein eigener Eintrag. „Einplanen“ macht Aufgaben daraus (mittel, 30 Min, flexibel), die App verteilt sie auf die nächsten Tage. Ändern kannst du alles später per Tipp.
      </p>
      <div className="checklist" style={{ marginBottom: 16 }}>
        {lines.map((l, i) => (
          <label key={i}>
            <input
              type="checkbox"
              checked={selected[i]}
              onChange={(e) => setSelected((s) => s.map((v, j) => (j === i ? e.target.checked : v)))}
              style={{ width: 20, height: 20 }}
            />
            <span>{l}</span>
          </label>
        ))}
      </div>
      <div className="row2">
        <button className="btn" onClick={() => save('someday')} disabled={count === 0}>
          In den Backlog
        </button>
        <button className="btn primary" onClick={() => save('plan')} disabled={count === 0}>
          {count} einplanen
        </button>
      </div>
    </Sheet>
  );
}
