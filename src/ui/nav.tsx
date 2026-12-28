import { createContext, useContext } from 'react';
import type { QuickParse } from '../core/parse';
import type { Item } from '../core/types';

export type View = 'now' | 'someday' | 'goals' | 'open' | 'search' | 'close' | 'review' | 'settings';

export interface CaptureDraft {
  title: string;
  parse?: QuickParse;
  /** Bestehender Eintrag zum Bearbeiten oder Einordnen */
  item?: Item;
  /** Voreinstellung für neue Einträge */
  preset?: Partial<Item>;
}

export interface Nav {
  view: View;
  go: (v: View) => void;
  openDetail: (id: string) => void;
  openCapture: (d: CaptureDraft) => void;
  openGoal: (id: string) => void;
  openMenu: () => void;
}

export const NavCtx = createContext<Nav | null>(null);

export function useNav(): Nav {
  const n = useContext(NavCtx);
  if (!n) throw new Error('NavCtx fehlt');
  return n;
}
