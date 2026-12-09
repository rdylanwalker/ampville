import type { World } from '../engine/types';

export type Level = 'apprentice' | 'journeyman' | 'master';

export interface Worker {
  id: string;
  name: string;
  level: Level;
  wage: number;
  x: number;
  y: number;
  status: 'idle' | 'walking' | 'working' | 'injured' | 'training' | 'contract';
  jobId?: string;
  until?: number;
  hue: number;
  jobsDone: number;
  incidents: number;
  /** labour minutes accrued today */
  onClock: boolean;
}

export type JobKind =
  | 'install'
  | 'remove'
  | 'wire'
  | 'unwire'
  | 'replace'
  | 'repair-wire'
  | 'replace-fuse'
  | 'retorque'
  | 'clean'
  | 'service'
  | 'refuel';

export interface Job {
  id: string;
  kind: JobKind;
  compId?: string;
  wireId?: string;
  minutes: number;
  progress: number;
  workerId?: string;
  status: 'planned' | 'queued' | 'active';
  label: string;
  /** hazard check already done for this attempt */
  checked?: boolean;
  /** Device whose lock made this job safe — it cannot be unlocked until the job is done. */
  lockedBy?: string;
  /** Something changed mid-job (a switch was flipped): re-test before continuing. */
  recheck?: boolean;
  /** Paid when ordered: refunded if the job is cancelled before work starts. */
  paid?: { cat: string; amount: number; day: number };
  /** Pending-change key on the component's state (e.g. nextRating), undone on cancel. */
  stKey?: string;
}

export interface CustomerDef {
  id: string;
  name: string;
  rate: number;
  /** House component id, or a zone whose loads must be served. */
  houseId?: string;
  zone?: string;
  expects?: { part: string; count: number }[];
  outagePenalty: number;
  activeFrom?: string; // objective id that activates billing
}

export interface Customer extends CustomerDef {
  active: boolean;
  satisfaction: number;
  quality: number;
  outage: boolean;
  outageCount: number;
  pausedUntil?: number;
  servedMin: number;
  totalMin: number;
  earnedToday: number;
  /** Time of the last outage credit (credits are not paid twice within 30 min). */
  lastCredit?: number;
}

export interface Zone {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'building' | 'yard' | 'road' | 'sunny' | 'bench';
  color?: string;
}

export type WeatherKind = 'clear' | 'cloudy' | 'storm' | 'heatwave' | 'cold';

export interface Fire {
  id: string;
  x: number;
  y: number;
  until: number;
  started: number;
  big: boolean;
}

export interface Popup {
  id: string;
  kind: 'incident' | 'lesson' | 'info' | 'inspection' | 'chapter' | 'event' | 'finance';
  /** Buttons that call Game.popupAction(id) and close the popup. */
  actions?: { id: string; label: string; primary?: boolean }[];
  title: string;
  body: string[];
  concept?: string;
  cost?: number;
  severity?: 'info' | 'warn' | 'bad' | 'critical';
  list?: { title: string; detail: string; ref?: string; fine?: number }[];
}

export interface LogEntry {
  t: number;
  text: string;
  severity: 'info' | 'good' | 'warn' | 'bad' | 'critical';
  compId?: string;
  wireId?: string;
}

export interface Ledger {
  day: number;
  items: Record<string, number>;
}

export interface GameState {
  version: number;
  chapter: number;
  world: World;
  cash: number;
  t: number; // minutes since start of day 0 at midnight
  workers: Worker[];
  jobs: Job[];
  customers: Customer[];
  unlocked: string[];
  objectiveIdx: number;
  objectivesDone: string[];
  objectiveNote?: string;
  conceptsSeen: string[];
  log: LogEntry[];
  weather: { kind: WeatherKind; until: number };
  loadBoost: { scale: number; until: number };
  fuelPrice: number;
  reputation: number;
  stats: { injuries: number; fires: number; outages: number; shocksAvoided: number; inspectionsPassed: number; dispatches: number };
  ledger: Ledger[];
  flags: Record<string, number | boolean | string>;
  nextEventAt: number;
  fires: Fire[];
  completed: boolean;
  pendingPopups: Popup[];
  seenCodes: string[];
  candidates: { name: string; level: Level }[];
  sandbox?: boolean;
  /** Bank loan: outstanding balance (owed) and simple daily interest. */
  loan?: { balance: number; taken: number };
  /** Consecutive day-ends spent insolvent (cash < 0 with no credit left). */
  insolventDays?: number;
  /** Took a debt restructuring this chapter (caps stars at 1). */
  restructured?: boolean;
}
