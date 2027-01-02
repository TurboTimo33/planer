/** Datum ohne Uhrzeit, lokal: "YYYY-MM-DD" */
export type ISODate = string;

export type Kind = 'task' | 'routine' | 'appointment';
export type Priority = 'must' | 'should' | 'could';
export type Area = 'uni' | 'sport' | 'haushalt' | 'privat';
/** 'plan' = wird eingeplant, 'someday' = Backlog */
export type ListName = 'plan' | 'someday';
export type Status = 'open' | 'done' | 'deleted';
export type Block = 'morning' | 'afternoon' | 'evening';

/** Wochentage nach ISO: 1 = Montag … 7 = Sonntag */
export type Recurrence =
  | { type: 'daily' }
  | { type: 'interval'; days: number }
  | { type: 'weekdays'; days: number[] };

export type TimeWindow = { type: 'time'; time: string } | { type: 'block'; block: Block };

/**
 * Ein Eintrag. Drei Arten:
 * - task: Aufgabe. Mit `recurrence` ist es eine Pflicht (bleibt offen, bis erledigt).
 * - routine: Gewohnheit mit Rhythmus und Zeitfenster (verfällt, wenn verpasst).
 * - appointment: Termin mit Datum und Uhrzeit (wird nie verschoben).
 */
export interface Item {
  id: string;
  kind: Kind;
  title: string;
  notes?: string;
  status: Status;
  list: ListName;
  createdAt: string;
  updatedAt: string;
  priority?: Priority;
  /** Wann die Priorität zuletzt gesetzt wurde (für das Aufsteigen von „gering“) */
  priorityAt?: string;
  area?: Area;
  durationMin?: number;
  goalId?: string;
  source?: 'siri' | 'import';

  // Aufgaben
  /** Von Hand festgelegter Tag (Ausnahme) */
  day?: ISODate;
  deadline?: ISODate;
  /** Zuletzt vom Planer berechneter Tag */
  plannedDate?: ISODate;
  postponeCount?: number;
  nextStep?: string;
  /** "YYYY-MM-DDTHH:mm" oder "YYYY-MM-DD" */
  nextStepAt?: string;
  recurrence?: Recurrence;
  /** Pflicht: frühestens fällig ab */
  dueFrom?: ISODate;
  doneAt?: string;

  // Routinen
  window?: TimeWindow;
  topics?: string[];
  topicIndex?: number;
  lastDoneDate?: ISODate;
  startDate?: ISODate;

  // Termine (und optional Aufgaben: feste Uhrzeit im Tagesplan)
  date?: ISODate;
  time?: string;
  location?: string;
  travelMin?: number;
  /** Nach Anlage über Siri: Hinweis auf Kalender-Export zeigen */
  suggestCalendar?: boolean;

  // Backlog (intern: list = 'someday')
  lastViewedAt?: string;
  resurfaceAt?: ISODate;
}

export interface Completion {
  id: string;
  itemId: string;
  title: string;
  kind: Kind;
  date: ISODate;
  at: string;
  goalId?: string;
  durationMin?: number;
  topic?: string;
}

export interface Goal {
  id: string;
  title: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  status: 'active' | 'archived';
}

export interface BlockTimes {
  morning: [string, string];
  lunch: [string, string];
  afternoon: [string, string];
  evening: [string, string];
}

/** Supabase-Verbindung für Online-Sicherung und Siri. `secret` verlässt nie das Gerät (außer im Sicherungscode). */
export interface CloudSettings {
  url: string;
  anonKey: string;
  secret: string;
}

export interface Settings {
  /** Minuten pro Tag für Aufgaben, Routinen und Termine */
  budgetWeekday: number;
  budgetWeekend: number;
  blocks: BlockTimes;
  /** Höchstens so viele Aufgaben pro Tag (0 = nur das Zeitbudget zählt) */
  maxTasks: number;
  lastOpenedDate?: ISODate;
  lastBackupAt?: string;
  lastWeeklyReviewAt?: string;
  lastSomedayReviewAt?: string;
  lastRollover?: { date: ISODate; historyId: string; count: number; dismissed?: boolean };
  /** „Tag abschließen“: an diesem Tag wird nichts Flexibles mehr eingeplant */
  closedDay?: ISODate;
  closedHistoryId?: string;
  lastBacklogReviewAt?: string;
  /** Sync: Zeitpunkt der letzten Änderung an gemeinsamen Einstellungen */
  sharedUpdatedAt?: string;
  /** Gedanke des Tages: eigene Leitsätze, täglich wechselnd auf dem Dashboard */
  thoughts?: string[];
  /** Sync: endgültig entfernte Einträge (id → Zeitpunkt), damit sie nicht zurückkommen */
  tombstones?: Record<string, string>;
  cloud?: CloudSettings;
}

export interface Snapshot {
  items: Record<string, Item | null>;
  goals: Record<string, Goal | null>;
  completions: Record<string, Completion | null>;
}

export interface HistoryEntry {
  id: string;
  at: string;
  label: string;
  auto: boolean;
  before: Snapshot;
}

export interface AppData {
  items: Item[];
  goals: Goal[];
  completions: Completion[];
  settings: Settings;
}

export const DEFAULT_SETTINGS: Settings = {
  budgetWeekday: 600,
  budgetWeekend: 360,
  blocks: {
    morning: ['08:00', '12:00'],
    lunch: ['12:00', '13:00'],
    afternoon: ['13:00', '18:00'],
    evening: ['18:00', '22:00'],
  },
  maxTasks: 5,
};

export const DEFAULT_DURATION = 30;
