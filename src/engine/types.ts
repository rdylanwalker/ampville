// Core data types shared by the engine, game logic and UI.

export type Role = 'pos' | 'neg' | 'line' | 'line2' | 'neutral' | 'ground' | 'pass';
export type Domain = 'dc' | 'ac' | 'any';

export interface TerminalDef {
  id: string;
  label: string;
  role: Role;
  /** Offset from component centre in feet. */
  dx: number;
  dy: number;
  /** Bus bars / panel bars accept any number of conductors (NEC 110.14(A)). */
  multi?: boolean;
  hint?: string;
}

export type PartCategory =
  | 'Storage'
  | 'Sources'
  | 'Conversion'
  | 'Protection'
  | 'Grounding'
  | 'Loads'
  | 'Customers';

export type ModelKind =
  | 'battery'
  | 'load'
  | 'led'
  | 'resistor'
  | 'switch'
  | 'fuse'
  | 'breaker'
  | 'pv'
  | 'cc'
  | 'inverter'
  | 'panel120'
  | 'dist240'
  | 'rod'
  | 'bus'
  | 'charger'
  | 'genset'
  | 'ats'
  | 'spd'
  | 'house';

export type Schedule = 'always' | 'work' | 'night' | 'evening' | 'fridge' | 'pump' | 'meals' | 'house';

export interface PartDef {
  id: string;
  name: string;
  short: string;
  category: PartCategory;
  cost: number;
  w: number;
  h: number;
  terminals: TerminalDef[];
  desc: string;
  model: ModelKind;
  params: Record<string, number | string | boolean>;
  icon: string;
  color?: string;
  outdoor?: 'required' | 'forbidden';
  /** Metal enclosure that must be connected to the equipment grounding system. */
  chassis?: boolean;
  ratings?: number[];
  defaultRating?: number;
  /** Values the player can choose for this part, like a fuse rating (resistance, wattage ...). */
  options?: PartOption[];
  /** Name and short label for the chosen option values. */
  variant?: (params: Record<string, number | string | boolean>) => { name: string; short: string; specs?: [string, string][] };
  specs: [string, string][];
  jobMin: number;
  /** Cost to unlock in the parts catalog (paid once). */
  unlockCost?: number;
  concept?: string;
  hidden?: boolean;
}

export interface PartOption {
  /** params key it overrides */
  key: string;
  label: string;
  values: number[];
  fmt: (v: number) => string;
  /** Part price for each value (same order as values), when the choice changes the price. */
  costs?: number[];
  help?: string;
}

export interface TermRef {
  c: string;
  t: string;
}

export interface BreakerState {
  rating: number;
  closed: boolean;
  heat: number;
  tripped?: boolean;
}

export interface CompState {
  /** Chosen values for a part's options (e.g. a resistor's ohms and watts). */
  opts?: Record<string, number>;
  /** Option values a pending swap job will install. */
  nextOpts?: Record<string, number>;
  on?: boolean;
  locked?: boolean;
  rating?: number;
  blown?: boolean;
  pulled?: boolean;
  heat?: number;
  soc?: number;
  health?: number;
  tempC?: number;
  damaged?: string | null;
  dmg?: number;
  breakers?: BreakerState[];
  main?: BreakerState;
  bonded?: boolean;
  vset?: number;
  dir?: number;
  lastP?: number;
  iLim?: number;
  duty?: number;
  vSys?: number;
  /** Auto-detect controller guessed its system voltage from PV at power-up (no battery yet). */
  vSysFromPv?: boolean;
  /** Charge controller has seen a valid battery: it may wake a BMS-locked one from PV. */
  ccSeen?: boolean;
  fault?: string | null;
  faultUntil?: number;
  overloadT?: number;
  running?: boolean;
  mode?: 'auto' | 'on' | 'off';
  fuel?: number;
  runHours?: number;
  sinceService?: number;
  startAt?: number;
  pos?: 'normal' | 'emergency';
  xferAt?: number;
  dirt?: number;
  chassisFault?: boolean;
  bms?: 'ok' | 'noCharge' | 'noDischarge' | 'tripped';
  bmsUntil?: number;
  phase?: number;
  inrush?: number;
  wasRunning?: boolean;
  gas?: number;
  water?: number;
  wear?: number;
  spdUsed?: number;
}

export interface Comp {
  id: string;
  part: string;
  x: number;
  y: number;
  /** Quarter turns clockwise (0-3). Rotating moves where the leads are. */
  rot?: number;
  built: boolean;
  /** A removal work order is pending. */
  removing?: boolean;
  /** Replacement work order pending (damaged part swap). */
  replacing?: boolean;
  /** Pre-placed scenery the player cannot remove (houses). */
  fixed?: boolean;
  /** Player-chosen label (e.g. "House bank"); shown instead of the tag. */
  name?: string;
  /** Short unique tag shown on the map and in job lists, e.g. BAT2, SW1. */
  tag?: string;
  /** Ledger day the purchase was booked on (refunds go back to that day). */
  paidDay?: number;
  st: CompState;
}

export interface Wire {
  id: string;
  a: TermRef;
  b: TermRef;
  gauge: string;
  length: number;
  built: boolean;
  removing?: boolean;
  repairing?: boolean;
  tempC: number;
  damaged?: string | null;
  /** Extra contact resistance from a loose termination (ohms). */
  loose?: number;
  /** Insulation damage 0..1 from overheating. */
  ins?: number;
  /** What the player paid for this conductor (refunds use this, not the current length). */
  paid?: number;
  /** Ledger day the purchase was booked on. */
  paidDay?: number;
}

export interface World {
  comps: Comp[];
  wires: Wire[];
  nextId: number;
}

export interface Env {
  t: number; // minutes since game start
  hour: number;
  sun: number; // 0..1 clear-sky irradiance × weather
  ambientC: number;
  /** 1 = full sun at this location, 0 = indoors / full shade. */
  sunAt(x: number, y: number): number;
  loadScale: number;
  heatLoad: number; // extra A/C demand multiplier for houses
}

export interface CompReading {
  v: number;
  i: number;
  p: number;
  status: string;
  /** Load is doing its job (lit, running, charging...). */
  ok: boolean;
  /** Load is supposed to be running right now (schedule). */
  demand: boolean;
  level: number;
  warn?: string;
  extra: Record<string, number | string>;
}

export interface WireReading {
  i: number;
  vDrop: number;
  pLoss: number;
}

export interface GroupInfo {
  minV: number;
  maxV: number;
  domains: Set<'dc' | 'ac'>;
  acSources: Set<string>;
  dcSources: Set<string>;
}

export interface Flows {
  /** Watts at this instant by category. */
  generated: number; // pv + genset + purchased charger power
  delivered: number; // useful load power
  wireLoss: number;
  convLoss: number; // inverter / controller / charger conversion
  idleLoss: number;
  batteryLoss: number;
  batteryNet: number; // + discharging, − charging
  fuelGph: number;
  purchasedW: number;
}

export interface Hazard {
  /** minutes until it happens at present currents */
  t: number;
  kind: string;
  compId?: string;
  wireId?: string;
  apply: () => void;
}
