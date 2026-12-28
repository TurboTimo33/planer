import { DEFAULT_SETTINGS, type AppData } from '../core/types';

export const BACKUP_VERSION = 1;

export function toBackupJson(data: AppData, exportedAt: string): string {
  return JSON.stringify({ app: 'planer', version: BACKUP_VERSION, exportedAt, ...data }, null, 2);
}

export function parseBackup(text: string): AppData {
  const raw = JSON.parse(text);
  if (!raw || raw.app !== 'planer' || !Array.isArray(raw.items)) {
    throw new Error('Das ist keine Planer-Sicherung.');
  }
  return {
    items: raw.items,
    goals: Array.isArray(raw.goals) ? raw.goals : [],
    completions: Array.isArray(raw.completions) ? raw.completions : [],
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings ?? {}) },
  };
}

/** Datei speichern: auf dem iPhone über das Teilen-Menü, sonst als Download. */
export async function saveFile(filename: string, content: string, mime: string): Promise<void> {
  const blob = new Blob([content], { type: mime });
  const file = new File([blob], filename, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches;
  if (isTouch && nav.canShare?.({ files: [file] }) && mime !== 'text/calendar') {
    try {
      await nav.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
