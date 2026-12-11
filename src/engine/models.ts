// Physical behaviour of every component kind.
// Each model stamps conductances/current sources into the netlist, may iterate
// (diodes, converters), reports readings, exposes "time-to-failure" hazards and
// integrates its state over time.

import { Netlist } from './mna';
import type { BreakerState, Comp, CompReading, CompState, Env, Flows, Hazard, PartDef, Schedule } from './types';

export interface SimEvent {
  kind: 'fire' | 'damage' | 'trip' | 'blow' | 'info' | 'warn' | 'explosion' | 'bms';
  severity: 'info' | 'warn' | 'bad' | 'critical';
  title: string;
  msg: string;
  compId?: string;
  wireId?: string;
  concept?: string;
  code?: string;
}

export interface Signals {
  genRequest: boolean;
  genRequestNext: boolean;
}

export interface StampCtx {
  net: Netlist;
  comp: Comp;
  part: PartDef;
  env: Env;
  it: Scratch;
  n(term: string): number;
  internal(key: string): number;
  source(domain: 'dc' | 'ac', node: number): void;
}

export interface ReadCtx {
  comp: Comp;
  part: PartDef;
  env: Env;
  it: Scratch;
  v(term: string): number;
  vi(key: string): number;
  /** domains present on the network a terminal belongs to */
  domains(term: string): Set<'dc' | 'ac'>;
  /** true if two terminals are conductively connected (same network) */
  joined(a: string, b: string): boolean;
}

export interface StepCtx extends ReadCtx {
  r: CompReading;
  dt: number;
  signals: Signals;
  emit(e: Omit<SimEvent, 'compId'> & { compId?: string }): void;
}

export type Scratch = Record<string, number | boolean | undefined>;

export interface Model {
  stamp(c: StampCtx): void;
  iterate?(c: ReadCtx): boolean;
  read(c: ReadCtx): CompReading;
  hazards?(c: StepCtx, out: Hazard[]): void;
  step?(c: StepCtx): void;
  flows?(r: CompReading, c: ReadCtx, f: Flows): void;
}

const num = (p: PartDef, k: string) => p.params[k] as number;
const str = (p: PartDef, k: string) => p.params[k] as string;

export function reading(partial: Partial<CompReading> = {}): CompReading {
  return { v: 0, i: 0, p: 0, status: '', ok: false, demand: false, level: 0, extra: {}, ...partial };
}

// ───────────────────────── schedules ─────────────────────────
export function scheduleOn(s: Schedule, env: Env, phase = 0): boolean {
  const h = env.hour;
  const m = env.t;
  switch (s) {
    case 'always':
      return true;
    case 'work':
      return h >= 8 && h < 18;
    case 'night':
      return (h >= 17.5 && h < 23) || (h >= 5.5 && h < 7.5);
    case 'evening':
      return h >= 17 && h < 23;
    case 'fridge': {
      const duty = env.ambientC > 30 ? 30 : 24;
      return (m + phase * 60) % 60 < duty;
    }
    case 'pump':
      return h >= 6 && h < 22 && (m + phase * 120) % 120 < 8;
    case 'meals':
      return (h >= 7 && h < 7 + 10 / 60) || (h >= 12 && h < 12 + 8 / 60) || (h >= 18 && h < 18.25);
    case 'house':
      return true;
  }
}

const bump = (h: number, c: number, w: number) => Math.exp(-(((h - c) / w) ** 2));
export function houseFraction(h: number) {
  return 0.08 + 0.22 * bump(h, 7.5, 1.2) + 0.14 * bump(h, 12.5, 2) + 0.6 * bump(h, 19.2, 2.0) + 0.6 * bump(h + 24, 19.2, 2.0);
}

// ───────────────────────── protection helpers ─────────────────────────
/** Inverse-time trip: rate of heat accumulation per minute (trip at 1). */
export function tripRate(amps: number, rating: number, kind: 'fuse' | 'breaker'): number {
  const ratio = Math.abs(amps) / rating;
  if (ratio < 1.1) return -0.5; // cools
  // Fuses (UL 248) open much faster than thermal-magnetic breakers (UL 489) on overload.
  return (ratio * ratio - 1.21) * (kind === 'fuse' ? 6 : 0.35);
}
function breakerHazard(out: Hazard[], b: BreakerState, amps: number, onTrip: () => void, kind: 'breaker' | 'fuse' = 'breaker') {
  if (!b.closed) return;
  const ratio = Math.abs(amps) / b.rating;
  if ((kind === 'breaker' && ratio >= 8) || (kind === 'fuse' && ratio >= 6)) {
    out.push({ t: 0.0005, kind: 'trip', apply: onTrip });
    return;
  }
  const rate = tripRate(amps, b.rating, kind);
  if (rate > 0) out.push({ t: Math.max(0, (1 - b.heat) / rate), kind: 'trip', apply: onTrip });
}
function breakerStep(b: BreakerState, amps: number, dt: number) {
  const rate = tripRate(amps, b.rating, 'breaker');
  b.heat = Math.min(1, Math.max(0, b.heat + rate * dt));
}

// ───────────────────────── battery ─────────────────────────
function ocv(chem: string, soc: number): number {
  if (chem === 'lfp') {
    if (soc >= 1) return 13.6 + (soc - 1) * 10;
    if (soc > 0.95) return 13.35 + (soc - 0.95) * 5;
    if (soc > 0.1) return 12.9 + (soc - 0.1) * 0.53;
    return 11.0 + Math.max(soc, -0.05) * 19;
  }
  // Past full, lead-acid voltage levels off around 15.9 V (12 V class) while it gasses.
  if (soc >= 1) return Math.min(15.9, 14.155 + (soc - 1) * 20);
  if (soc >= 0.95) return 12.655 + (soc - 0.95) * 30;
  if (soc >= 0.05) return 11.8 + 0.9 * soc;
  return 11.845 - (0.05 - soc) * 40;
}
export function batteryScale(p: PartDef) {
  return num(p, 'vNom') / (str(p, 'chem') === 'lfp' ? 12.8 : 12);
}
export function batteryVoc(p: PartDef, st: CompState) {
  return ocv(str(p, 'chem'), st.soc ?? 0.8) * batteryScale(p);
}
function batteryR(p: PartDef, st: CompState) {
  return num(p, 'rint') * (1 + 2.5 * (1 - (st.health ?? 1)));
}

const battery: Model = {
  stamp(c) {
    const { comp, part } = c;
    const st = comp.st;
    // Disconnected for service (− lead lifted): it is no longer part of the circuit.
    if (st.damaged || st.bms === 'tripped' || st.on === false) return;
    const pos = c.n('pos');
    const neg = c.n('neg');
    // A BMS-blocked battery still shows its voltage (high impedance) so chargers can find it.
    c.net.vsrc(pos, neg, batteryVoc(part, st), c.it.block ? 2000 : batteryR(part, st));
    c.source('dc', pos);
  },
  iterate(c) {
    const st = c.comp.st;
    if (st.damaged || st.bms === 'tripped' || st.on === false) return false;
    const voc = batteryVoc(c.part, st);
    const vt = c.v('pos') - c.v('neg');
    const i = (voc - vt) / batteryR(c.part, st);
    if (st.bms === 'noDischarge' || st.bms === 'noCharge') {
      // Limit how often the BMS may flip within one solve: otherwise it chatters against a
      // current-limited charger and the solver never settles.
      if (c.it.flipT !== c.env.t) { c.it.flipT = c.env.t; c.it.flips = 0; }
      const flips = (c.it.flips as number) ?? 0;
      if (flips >= 6) return false;
      if (!c.it.block) {
        if ((st.bms === 'noDischarge' && i > 0.02) || (st.bms === 'noCharge' && i < -0.02)) {
          c.it.block = true;
          c.it.flips = flips + 1;
          return true;
        }
      } else if ((st.bms === 'noDischarge' && vt > voc + 0.05) || (st.bms === 'noCharge' && vt < voc - 0.05)) {
        c.it.block = false;
        c.it.flips = flips + 1;
        return true;
      }
    }
    return false;
  },
  read(c) {
    const st = c.comp.st;
    const vt = c.v('pos') - c.v('neg');
    const blocked = st.damaged || st.bms === 'tripped' || c.it.block || st.on === false;
    const i = blocked ? 0 : (batteryVoc(c.part, st) - vt) / batteryR(c.part, st);
    const soc = st.soc ?? 0;
    let status = i > 0.05 ? 'Discharging' : i < -0.05 ? 'Charging' : 'Idle';
    if (st.damaged) status = 'DAMAGED: ' + st.damaged;
    else if (st.on === false) status = 'Disconnected for service (− lead lifted)';
    else if (st.bms === 'tripped') status = 'BMS tripped (over-current)';
    else if (st.bms === 'noDischarge') status = 'BMS: empty — discharge blocked';
    else if (st.bms === 'noCharge' && i >= -0.05) status = 'BMS: full — charge blocked';
    let warn: string | undefined;
    if (str(c.part, 'chem') === 'la') {
      if (soc < 0.5 && soc >= 0.2) warn = 'Below 50% — lead-acid ages faster';
      if (soc < 0.2) warn = 'Deeply discharged — damaging the plates';
      if (soc > 1.025 && i < -0.05) warn = 'Over-charging! Gassing and losing water';
    }
    if ((st.tempC ?? 25) > 50) warn = `Battery hot: ${(st.tempC ?? 0).toFixed(0)}°C`;
    return reading({
      v: vt, i, p: vt * i, status, ok: !st.damaged, level: Math.max(0, Math.min(1, soc)), warn,
      extra: { soc: Math.round(soc * 100), wh: Math.round(Math.max(0, Math.min(1, soc)) * num(c.part, 'ah') * num(c.part, 'vNom') * (st.health ?? 1)), temp: Math.round(st.tempC ?? 25), health: Math.round((st.health ?? 1) * 100) },
    });
  },
  hazards(c, out) {
    const st = c.comp.st;
    if (st.damaged) return;
    const i = c.r.i;
    const ah = num(c.part, 'ah');
    const scale = batteryScale(c.part);
    if (str(c.part, 'chem') === 'lfp' && st.bms !== 'tripped') {
      const maxA = num(c.part, 'bmsMaxA');
      if (Math.abs(i) > maxA) {
        out.push({
          t: Math.abs(i) > maxA * 3 ? 0.0002 : 0.05, kind: 'bms', compId: c.comp.id,
          apply: () => {
            st.bms = 'tripped';
            st.bmsUntil = c.env.t + 2;
            c.emit({ kind: 'bms', severity: 'warn', title: 'Battery BMS tripped', msg: `The LiFePO4 battery's management system saw ${Math.abs(i).toFixed(0)} A (limit ${maxA} A) and disconnected itself. It retries in 2 minutes.`, compId: c.comp.id, concept: 'short-circuit' });
          },
        });
      }
    }
    // Thermal: I²R heating of a battery into thermal runaway / venting.
    const R = batteryR(c.part, st);
    const W = i * i * R;
    const k = 0.4 * ah * scale;
    const Tss = c.env.ambientC + W / k;
    const T0 = st.tempC ?? c.env.ambientC;
    const LIMIT = 80;
    if (Tss > LIMIT && T0 < LIMIT) {
      const tau = (300 * ah * scale) / k / 60;
      const t = tau * Math.log((Tss - T0) / (Tss - LIMIT));
      out.push({
        t, kind: 'battery-runaway', compId: c.comp.id,
        apply: () => {
          st.damaged = 'Overheated and ruptured';
          c.emit({ kind: 'explosion', severity: 'critical', title: 'Battery ruptured!', msg: `About ${Math.abs(i).toFixed(0)} A poured out of the battery with nothing to stop it. It overheated to 80°C, boiled its electrolyte and burst. A fuse right at the battery would have opened in milliseconds.`, compId: c.comp.id, concept: 'short-circuit' });
        },
      });
    }
  },
  step(c) {
    const st = c.comp.st;
    const { dt } = c;
    const ah = num(c.part, 'ah');
    const scale = batteryScale(c.part);
    const chem = str(c.part, 'chem');
    const i = st.damaged ? 0 : c.r.i;
    const ahEff = ah * (st.health ?? 1) * (c.env.ambientC < 0 ? 0.8 : 1);
    let soc = st.soc ?? 0.8;
    if (i > 0) soc -= (i * dt) / 60 / ahEff;
    else {
      const eta = chem === 'lfp' ? 0.99 : soc < 0.85 ? 0.88 : 0.65;
      soc += (-i * eta * dt) / 60 / ahEff;
    }
    // A lithium BMS never lets the cells go past full; lead-acid can be over-charged.
    st.soc = Math.max(0, Math.min(chem === 'lfp' ? 1 : 1.1, soc));
    // temperature
    const R = batteryR(c.part, st);
    const k = 0.4 * ah * scale;
    const Tss = c.env.ambientC + (i * i * R) / k;
    const tau = (300 * ah * scale) / k / 60;
    const T0 = st.tempC ?? c.env.ambientC;
    st.tempC = Tss + (T0 - Tss) * Math.exp(-dt / tau);

    if (chem === 'la') {
      if (st.soc > 1.025 && i < -0.1) {
        st.gas = (st.gas ?? 0) + dt * (-i / ah) * 0.5;
        st.health = Math.max(0.2, (st.health ?? 1) - dt * 0.0002 * (-i / ah) * 10); // C/5 for 2 h ≈ −5 %
        if ((st.gas ?? 0) > 0.6 && !c.it.gasWarned) {
          c.it.gasWarned = true;
          st.gas = 0;
          c.emit({ kind: 'warn', severity: 'bad', title: 'Battery over-charging', msg: 'The battery is full but current keeps flowing in. It is bubbling hydrogen and losing water — permanent damage. A charge controller would have stopped at 14.4 V.', compId: c.comp.id, concept: 'battery-overcharge', code: 'overcharge' });
        }
      }
      if (st.soc < 0.2 && i > 0) st.health = Math.max(0.2, (st.health ?? 1) - dt * 0.00003);
    } else {
      if (st.bms === 'tripped' && c.env.t >= (st.bmsUntil ?? 0)) st.bms = 'ok';
      if (st.bms !== 'tripped') {
        if (st.soc <= 0.0) {
          if (st.bms !== 'noDischarge') c.emit({ kind: 'bms', severity: 'warn', title: 'Battery empty', msg: 'The BMS disconnected the battery to protect it from over-discharge. Everything on it just went dark.', compId: c.comp.id, concept: 'depth-of-discharge', code: 'bms-empty' });
          st.bms = 'noDischarge';
        } else if (st.soc >= 1.0) st.bms = 'noCharge';
        else if (st.bms === 'noDischarge' && st.soc > 0.05) st.bms = 'ok';
        else if (st.bms === 'noCharge' && st.soc < 0.97) st.bms = 'ok';
      }
    }
  },
  flows(r, c, f) {
    f.batteryNet += r.v * r.i;
    f.batteryLoss += r.i * r.i * batteryR(c.part, c.comp.st);
  },
};

// ───────────────────────── resistive / motor loads ─────────────────────────
/** 12/24 V DC gear is built for charging voltages (~14.4 V); 120 V gear for ANSI ±5–10%. */
export function loadHi(p: PartDef) {
  return num(p, 'vNom') <= 48 ? 1.25 : 1.1;
}
/** How long a motor's starting surge lasts, in game minutes (~0.6 s). */
const INRUSH_MIN = 0.01;
const load: Model = {
  stamp(c) {
    const { comp, part } = c;
    const st = comp.st;
    if (st.chassisFault && part.terminals.some((t) => t.id === 'L')) c.net.r(c.n('L'), c.n('G'), 1.5);
    if (st.damaged || st.on === false) return;
    const demand = scheduleOn(str(part, 'sched') as Schedule, c.env, st.phase ?? 0);
    if (!demand) return;
    if (c.it.rev) return;
    const vNom = num(part, 'vNom');
    let R = (vNom * vNom) / num(part, 'p') / (c.env.loadScale || 1);
    const inrush = num(part, 'inrush');
    if (inrush && !st.wasRunning) R /= inrush;
    const isAc = part.terminals.some((t) => t.id === 'L');
    const a = isAc ? c.n('L') : c.n(part.terminals[0].id);
    const b = isAc ? c.n('N') : c.n(part.terminals[1].id);
    c.net.r(a, b, R);
  },
  iterate(c) {
    if (str(c.part, 'polar') !== 'protect') return false;
    const vd = c.v('pos') - c.v('neg');
    if (!c.it.rev && vd < -0.3) {
      c.it.rev = true;
      return true;
    }
    if (c.it.rev && vd > 0.3) {
      c.it.rev = false;
      return true;
    }
    return false;
  },
  read(c) {
    const { part, comp } = c;
    const st = comp.st;
    const isAc = part.terminals.some((t) => t.id === 'L');
    const vd = isAc ? c.v('L') - c.v('N') : c.v(part.terminals[0].id) - c.v(part.terminals[1].id);
    const vNom = num(part, 'vNom');
    const demand = scheduleOn(str(part, 'sched') as Schedule, c.env, st.phase ?? 0) && st.on !== false;
    const domain = str(part, 'domain');
    const doms = c.domains(isAc ? 'L' : part.terminals[0].id);
    const drawing = demand && !st.damaged && !c.it.rev;
    let R = (vNom * vNom) / num(part, 'p') / (c.env.loadScale || 1);
    const inrush = num(part, 'inrush');
    if (inrush && !st.wasRunning) R /= inrush;
    const i = drawing ? vd / R : 0;
    const frac = Math.abs(vd) / vNom;
    const p = Math.abs(vd * i);
    const hiOk = loadHi(part);
    let status = 'Running';
    let ok = drawing && frac >= 0.9 && frac <= hiOk;
    let warn: string | undefined;
    const wrongDomain = (domain === 'ac' && doms.has('dc') && !doms.has('ac')) || (domain === 'dc' && doms.has('ac'));
    if (st.damaged) status = 'BROKEN: ' + st.damaged;
    else if (st.on === false) status = 'Switched off';
    else if (!demand) status = 'Idle (not needed now)';
    else if (c.it.rev) { status = 'Reverse polarity — will not run'; ok = false; }
    else if (frac < 0.05) status = 'No power';
    else if (wrongDomain) { status = domain === 'ac' ? 'Needs AC — this is DC!' : 'DC device on AC!'; ok = false; }
    else if (str(part, 'polar') === 'reverse' && vd < 0) { status = 'Spinning BACKWARDS (polarity reversed)'; ok = false; }
    else if (frac < 0.5) status = `Barely running (${Math.round(frac * 100)}% voltage)`;
    else if (frac < 0.9) { status = `Brownout — ${Math.round(frac * 100)}% voltage`; warn = 'Under-voltage (below 90%)'; }
    else if (frac > hiOk) { status = `OVER-VOLTAGE ${Math.round(frac * 100)}%`; warn = 'Over-voltage!'; }
    if (str(part, 'kind') === 'motor' && demand && frac > 0.3 && frac < 0.85 && !st.damaged) warn = 'Motor overheating from low voltage';
    return reading({ v: vd, i, p, status, ok, demand, level: drawing ? Math.min(1.6, frac * frac) : 0, warn, extra: { pct: Math.round(frac * 100) } });
  },
  hazards(c, out) {
    c.it.dmgRate = 0;
    const st = c.comp.st;
    if (st.damaged || !c.r.demand) return;
    const vNom = num(c.part, 'vNom');
    const frac = Math.abs(c.r.v) / vNom;
    // A motor's starting surge lasts well under a second. End it at a fixed time (not "after one
    // sim step") so it is the same at every game speed. A stalled motor (low voltage) keeps it.
    if (num(c.part, 'inrush') && !st.wasRunning && frac > 0.5) out.push({ t: INRUSH_MIN, kind: 'inrush-end', compId: c.comp.id, apply: () => { st.wasRunning = true; } });
    const kind = str(c.part, 'kind');
    const name = c.part.short;
    const hiOk = loadHi(c.part);
    if (frac > hiOk + 0.2) {
      out.push({
        t: kind === 'bulb' ? 0.01 : 0.05, kind: 'burnout', compId: c.comp.id,
        apply: () => {
          st.damaged = 'Burned out (over-voltage)';
          c.emit({ kind: 'damage', severity: 'bad', title: `${name} burned out`, msg: `It was rated for ${vNom} V but saw ${Math.abs(c.r.v).toFixed(0)} V. Power rises with the SQUARE of voltage (P = V²/R), so ${Math.round(frac * 100)}% voltage meant ${Math.round(frac * frac * 100)}% power.`, compId: c.comp.id, concept: 'power' });
        },
      });
      return;
    }
    let rate = 0;
    let why = '';
    if (frac > hiOk) { rate = (frac - hiOk) * 2; why = 'Sustained over-voltage cooked its electronics.'; }
    else if (kind === 'motor' && st.wasRunning && frac > 0.3 && frac < 0.85) { rate = 0.015; why = 'A motor on low voltage draws extra current trying to turn, and overheats its windings.'; }
    if (rate > 0) {
      out.push({
        t: (1 - (st.dmg ?? 0)) / rate, kind: 'wearout', compId: c.comp.id,
        apply: () => {
          st.damaged = frac > 1 ? 'Failed (over-voltage)' : 'Motor burned out (low voltage)';
          c.emit({ kind: 'damage', severity: 'bad', title: `${name} failed`, msg: why, compId: c.comp.id, concept: frac > 1 ? 'power' : 'voltage-drop' });
        },
      });
      c.it.dmgRate = rate;
    }
  },
  step(c) {
    const st = c.comp.st;
    const rate = (c.it.dmgRate as number) || 0;
    if (rate) st.dmg = Math.min(1, (st.dmg ?? 0) + rate * c.dt);
    st.wasRunning = c.r.demand && Math.abs(c.r.v) > num(c.part, 'vNom') * 0.5 && !st.damaged;
  },
  flows(r, _c, f) {
    f.delivered += r.p;
  },
};

// ───────────────────────── plain resistor ─────────────────────────
const resistor: Model = {
  stamp(c) {
    if (c.comp.st.damaged) return;
    c.net.r(c.n('a'), c.n('b'), num(c.part, 'r'));
  },
  read(c) {
    const vd = c.v('a') - c.v('b');
    const i = c.comp.st.damaged ? 0 : vd / num(c.part, 'r');
    const p = Math.abs(vd * i);
    const pMax = num(c.part, 'pMax');
    return reading({
      v: vd, i, p, ok: !c.comp.st.damaged, status: c.comp.st.damaged ? 'BURNED OPEN' : p > pMax ? `SMOKING — ${p.toFixed(2)} W (rated ${pMax} W)` : `${(p * 1000).toFixed(0)} mW`,
      warn: p > pMax ? 'Exceeding power rating' : undefined, extra: {},
    });
  },
  hazards(c, out) {
    const pMax = num(c.part, 'pMax');
    if (c.comp.st.damaged || c.r.p <= pMax) return;
    out.push({
      t: 1.5 / (c.r.p / pMax), kind: 'burnout', compId: c.comp.id,
      apply: () => {
        c.comp.st.damaged = 'Burned open';
        c.emit({ kind: 'damage', severity: 'warn', title: 'Resistor burned up', msg: `It was dissipating ${c.r.p.toFixed(2)} W but is only rated ${pMax} W. P = V²/R: a low resistance across 12 V makes a lot of heat.`, compId: c.comp.id, concept: 'power-rating' });
      },
    });
  },
  flows(r, _c, f) {
    f.delivered += r.p;
  },
};

// ───────────────────────── LED ─────────────────────────
const led: Model = {
  stamp(c) {
    if (c.comp.st.damaged) return;
    if (c.it.on) c.net.diodeOn(c.n('a'), c.n('k'), num(c.part, 'vf'), num(c.part, 'ron'));
  },
  iterate(c) {
    if (c.comp.st.damaged) return false;
    const vd = c.v('a') - c.v('k');
    const vf = num(c.part, 'vf');
    if (!c.it.on && vd > vf + 1e-4) {
      c.it.on = true;
      return true;
    }
    if (c.it.on && vd < vf - 1e-4) {
      c.it.on = false;
      return true;
    }
    return false;
  },
  read(c) {
    const vd = c.v('a') - c.v('k');
    const vf = num(c.part, 'vf');
    const i = c.it.on && !c.comp.st.damaged ? (vd - vf) / num(c.part, 'ron') : 0;
    const iRated = num(c.part, 'iRated');
    let status = i > 0.0005 ? `Glowing — ${(i * 1000).toFixed(1)} mA` : 'Dark';
    if (c.comp.st.damaged) status = 'DEAD: ' + c.comp.st.damaged;
    else if (vd < -1) status = 'Dark — reverse biased (backwards)';
    return reading({ v: vd, i, p: vd * i, ok: i > iRated * 0.4 && i <= num(c.part, 'iMax'), status, level: Math.min(2, i / iRated), extra: { mA: Math.round(i * 1000) } });
  },
  hazards(c, out) {
    const iMax = num(c.part, 'iMax');
    if (c.comp.st.damaged || c.r.i <= iMax) return;
    out.push({
      t: 0.002, kind: 'burnout', compId: c.comp.id,
      apply: () => {
        c.comp.st.damaged = 'Burned out (too much current)';
        c.emit({ kind: 'damage', severity: 'warn', title: 'LED popped', msg: `It drew ${(c.r.i * 1000).toFixed(0)} mA — max is ${iMax * 1000} mA. An LED has almost no resistance once it turns on, so it needs a series resistor: R = (12 V − 2 V) ÷ 0.02 A = 500 Ω.`, compId: c.comp.id, concept: 'current-limiting' });
      },
    });
  },
  flows(r, _c, f) {
    f.delivered += Math.max(0, r.p);
  },
};

// ───────────────────────── switches, fuses, breakers ─────────────────────────
const SW_R = 0.002;
const switchModel: Model = {
  stamp(c) {
    if (c.comp.st.on !== false && !c.comp.st.damaged) c.net.r(c.n('a'), c.n('b'), SW_R);
  },
  read(c) {
    const st = c.comp.st;
    const closed = st.on !== false && !st.damaged;
    const vd = c.v('a') - c.v('b');
    const i = closed ? vd / SW_R : 0;
    return reading({ v: vd, i, p: 0, ok: true, status: st.damaged ? 'BROKEN: ' + st.damaged : closed ? 'Closed (ON)' : st.locked ? 'OPEN — locked out 🔒' : 'Open (OFF)', level: closed ? 1 : 0, extra: {} });
  },
  hazards(c, out) {
    const iMax = num(c.part, 'iMax');
    if (c.comp.st.damaged || Math.abs(c.r.i) < iMax * 1.5) return;
    out.push({
      t: 3 / (Math.abs(c.r.i) / iMax), kind: 'switch-burn', compId: c.comp.id,
      apply: () => {
        c.comp.st.damaged = 'Contacts burned (overloaded)';
        c.emit({ kind: 'damage', severity: 'bad', title: 'Switch burned', msg: `${Math.abs(c.r.i).toFixed(0)} A through a ${iMax} A switch overheated its contacts.`, compId: c.comp.id, concept: 'power-rating' });
      },
    });
  },
};

const fuseModel: Model = {
  stamp(c) {
    const st = c.comp.st;
    if (!st.blown && !st.pulled) c.net.r(c.n('a'), c.n('b'), 0.05 / (st.rating ?? 10));
  },
  read(c) {
    const st = c.comp.st;
    const vd = c.v('a') - c.v('b');
    const intact = !st.blown && !st.pulled;
    const i = intact ? vd / (0.05 / (st.rating ?? 10)) : 0;
    return reading({ v: vd, i, p: 0, ok: intact, status: st.blown ? `BLOWN (${st.rating} A)` : st.pulled ? 'Fuse pulled (isolated) 🔒' : `${st.rating} A — ${Math.abs(i).toFixed(1)} A flowing`, level: Math.abs(i) / (st.rating ?? 10), extra: {} });
  },
  hazards(c, out) {
    const st = c.comp.st;
    if (st.blown || st.pulled) return;
    const b = { rating: st.rating ?? 10, closed: true, heat: st.heat ?? 0 };
    breakerHazard(out, b, c.r.i, () => {
      st.blown = true;
      st.heat = 0;
      c.emit({ kind: 'blow', severity: 'warn', title: `${st.rating} A fuse blew`, msg: `${Math.abs(c.r.i).toFixed(1)} A flowed through a ${st.rating} A fuse. It melted and stopped the current before the wire could overheat. Find the cause, then replace the fuse.`, compId: c.comp.id, concept: 'fuses', code: 'fuse-blown' });
    }, 'fuse');
  },
  step(c) {
    const st = c.comp.st;
    if (st.blown || st.pulled) return;
    st.heat = Math.min(1, Math.max(0, (st.heat ?? 0) + tripRate(c.r.i, st.rating ?? 10, 'fuse') * c.dt));
  },
};

const breakerModel: Model = {
  stamp(c) {
    const st = c.comp.st;
    if (st.on !== false && !st.blown) c.net.r(c.n('a'), c.n('b'), 0.003);
  },
  read(c) {
    const st = c.comp.st;
    const vd = c.v('a') - c.v('b');
    const closed = st.on !== false && !st.blown;
    const i = closed ? vd / 0.003 : 0;
    return reading({ v: vd, i, p: 0, ok: closed, status: st.blown ? `TRIPPED (${st.rating} A)` : closed ? `${st.rating} A — ${Math.abs(i).toFixed(1)} A` : st.locked ? 'OFF — locked out 🔒' : 'OFF', level: closed ? 1 : 0, extra: {} });
  },
  hazards(c, out) {
    const st = c.comp.st;
    if (st.on === false || st.blown) return;
    breakerHazard(out, { rating: st.rating ?? 60, closed: true, heat: st.heat ?? 0 }, c.r.i, () => {
      st.blown = true;
      st.heat = 0;
      c.emit({ kind: 'trip', severity: 'warn', title: `${st.rating} A breaker tripped`, msg: `${Math.abs(c.r.i).toFixed(0)} A exceeded the ${st.rating} A rating. Fix the cause, then reset it.`, compId: c.comp.id, concept: 'breakers-panels', code: 'breaker-trip' });
    });
  },
  step(c) {
    const st = c.comp.st;
    if (st.on === false || st.blown) return;
    st.heat = Math.min(1, Math.max(0, (st.heat ?? 0) + tripRate(c.r.i, st.rating ?? 60, 'breaker') * c.dt));
  },
};

// ───────────────────────── solar module ─────────────────────────
export function pvIrradiance(c: { comp: Comp; env: Env }) {
  const st = c.comp.st;
  if (st.damaged) return 0;
  return c.env.sun * c.env.sunAt(c.comp.x, c.comp.y) * (1 - (st.dirt ?? 0));
}
function pvParams(c: { comp: Comp; part: PartDef; env: Env }) {
  const voc = num(c.part, 'voc');
  const vmp = num(c.part, 'vmp');
  const imp = num(c.part, 'imp');
  const isc = num(c.part, 'isc');
  const g = pvIrradiance(c);
  const tCell = c.env.ambientC + 25 * g;
  const kv = 1 - 0.003 * (tCell - 25);
  const ron = (voc - vmp) / imp;
  const vk = (voc - isc * ron) * kv;
  return { g, iph: isc * g, ron: ron / Math.max(g, 0.08), vk, vocNow: g > 0.002 ? vk + isc * ron : 0, kv };
}
const PV_RSH = 400;
const pv: Model = {
  stamp(c) {
    if (c.comp.st.damaged) return;
    const { iph, ron, vk } = pvParams(c);
    const pos = c.n('pos');
    const neg = c.n('neg');
    // Cell shunt resistance: makes series modules share voltage at dawn/dusk.
    c.net.r(pos, neg, PV_RSH);
    if (iph > 0) c.net.i(neg, pos, iph);
    if (c.it.d) c.net.diodeOn(pos, neg, vk, ron);
    if (c.it.b) c.net.diodeOn(neg, pos, 0.8, 0.02);
    c.source('dc', pos);
  },
  iterate(c) {
    if (c.comp.st.damaged) return false;
    const { vk } = pvParams(c);
    const vd = c.v('pos') - c.v('neg');
    let ch = false;
    const d = vd > vk;
    const b = vd < -0.8;
    if (!!c.it.d !== d) { c.it.d = d; ch = true; }
    if (!!c.it.b !== b) { c.it.b = b; ch = true; }
    return ch;
  },
  read(c) {
    const { iph, ron, vk, g, vocNow } = pvParams(c);
    const vd = c.v('pos') - c.v('neg');
    const id = c.it.d ? (vd - vk) / ron : 0;
    const ib = c.it.b ? (-vd - 0.8) / 0.02 : 0;
    const i = c.comp.st.damaged ? 0 : iph - id + ib - vd / PV_RSH;
    const p = vd * i;
    const pmax = num(c.part, 'vmp') * num(c.part, 'imp');
    let status = g < 0.01 ? (c.env.sunAt(c.comp.x, c.comp.y) < 0.05 ? 'No sun here (indoors / shaded)' : 'Night — no output') : `${Math.max(0, p).toFixed(0)} W (${Math.round(g * 100)}% sun)`;
    if (c.comp.st.damaged) status = 'DAMAGED: ' + c.comp.st.damaged;
    if (ib > 0.5) status = `Reverse current ${ib.toFixed(0)} A through bypass diodes!`;
    return reading({ v: vd, i, p, ok: p > 0, status, level: g, extra: { irr: Math.round(g * 100), voc: +vocNow.toFixed(1), pmax: Math.round(pmax * g), dirt: Math.round((c.comp.st.dirt ?? 0) * 100) } });
  },
  hazards(c, out) {
    if (c.comp.st.damaged) return;
    const isc = num(c.part, 'isc');
    const vd = c.r.v;
    // Normal operation never exceeds Isc. Only an external source can force more.
    const backfed = c.r.i < -(isc + 5) && vd > 0;
    const reversed = c.r.i > isc * 2 + 5 && vd < -0.5;
    if (!backfed && !reversed) return;
    out.push({
      t: 0.2, kind: 'pv-reverse', compId: c.comp.id,
      apply: () => {
        c.comp.st.damaged = reversed ? 'Bypass diodes burned (reverse polarity)' : 'Cells damaged (back-fed by a battery)';
        c.emit({
          kind: 'damage', severity: 'bad', title: 'Solar panel damaged', compId: c.comp.id, concept: 'polarity',
          msg: reversed
            ? `About ${c.r.i.toFixed(0)} A was forced through the panel backwards, through its bypass diodes, until they failed. Something with + and − swapped was connected across it.`
            : `About ${(-c.r.i).toFixed(0)} A was pushed INTO the panel by a battery or another source. Panels must connect to a battery only through a charge controller, which blocks backflow.`,
        });
      },
    });
  },
  step(c) {
    c.comp.st.dirt = Math.min(0.35, (c.comp.st.dirt ?? 0) + (c.dt / 1440) * 0.012);
  },
  flows(r, _c, f) {
    if (r.p > 0) f.generated += r.p;
  },
};

// ───────────────────────── CC/CV charging output ─────────────────────────
// Real chargers push a constant current (bulk) until the battery reaches the
// absorption voltage, then hold that voltage (absorb) while current tapers.
const CV_R = 0.05;
function cccvStamp(net: Netlist, pos: number, neg: number, it: Scratch, iLim: number, vAbs: number) {
  if (iLim <= 0.001) return;
  const mode = (it.mode as number) ?? 0;
  if (mode === 0) net.i(neg, pos, iLim);
  else if (mode === 1) net.diodeOn(neg, pos, -vAbs, CV_R);
}
function cccvIterate(v: number, it: Scratch, iLim: number, vAbs: number): boolean {
  const mode = (it.mode as number) ?? 0;
  if (iLim <= 0.001) return false;
  if (mode === 0 && v > vAbs + 0.005) { it.mode = 1; return true; }
  if (mode === 1) {
    const i = (vAbs - v) / CV_R;
    if (i > iLim + 0.005) { it.mode = 0; return true; }
    if (i < -0.005) { it.mode = 2; return true; }
  }
  if (mode === 2 && v < vAbs - 0.01) { it.mode = 1; return true; }
  return false;
}
function cccvCurrent(v: number, it: Scratch, iLim: number, vAbs: number) {
  if (iLim <= 0.001) return 0;
  const mode = (it.mode as number) ?? 0;
  if (mode === 0) return iLim;
  if (mode === 1) return Math.max(0, (vAbs - v) / CV_R);
  return 0;
}

// ───────────────────────── charge controller ─────────────────────────
function ccSys(c: { comp: Comp; part: PartDef }) {
  return num(c.part, 'vSys') || c.comp.st.vSys || 0;
}
function ccValid(c: { comp: Comp; part: PartDef }, vb: number) {
  const sys = ccSys(c) || (vb > 9 ? (vb > 18 ? 24 : 12) : 0);
  // "LFP wake": a controller that already knows its battery keeps charging even when the
  // battery's BMS has cut off discharge and loads drag the bus voltage down.
  const wake = !!c.comp.st.ccSeen && sys > 0 && vb > 1 && vb <= sys * 0.75;
  // Once locked onto a battery, a transient spike inside the solver (a current source
  // briefly feeding a BMS-blocked battery) must not make the controller drop out: that
  // oscillates. Real over-voltage is handled in hazards().
  const latched = !!c.comp.st.ccSeen && sys > 0 && vb >= sys * 1.35;
  return { sys, valid: wake || latched || (sys > 0 && vb > sys * 0.75 && vb < sys * 1.35) };
}
const cc: Model = {
  stamp(c) {
    const st = c.comp.st;
    if (st.damaged) return;
    const vb = (c.it.vb as number | undefined) ?? 0;
    const { sys, valid } = ccValid(c, vb);
    c.it.valid = valid;
    const pvp = c.n('pvp');
    const pvn = c.n('pvn');
    const bp = c.n('bp');
    const bn = c.n('bn');
    c.source('dc', bp);
    if (!valid) return;
    const vAbs = (14.4 * sys) / 12;
    if (str(c.part, 'type') === 'pwm') {
      if (!c.it.block) {
        const d = st.duty ?? 1;
        c.net.g(pvp, bp, d * 50);
        c.net.g(pvn, bn, 50);
      }
    } else {
      const vset = Math.max(st.vset ?? 0, Math.min(vb, vAbs * 1.1) + 1);
      c.it.vsetEff = vset;
      if (c.it.sink) c.net.diodeOn(pvp, pvn, vset, 0.05);
      cccvStamp(c.net, bp, bn, c.it, (c.it.iout as number) ?? 0, vAbs);
    }
  },
  iterate(c) {
    const st = c.comp.st;
    if (st.damaged) return false;
    const vb = c.joined('bp', 'bn') ? c.v('bp') - c.v('bn') : 0;
    let ch = false;
    const before = c.it.valid;
    c.it.vb = vb;
    const { sys, valid } = ccValid(c, vb);
    if (valid !== before) ch = true;
    if (!valid) return ch;
    const vAbs = (14.4 * sys) / 12;
    if (str(c.part, 'type') === 'pwm') {
      const d = st.duty ?? 1;
      const isw = (c.v('pvp') - c.v('bp')) * d * 50;
      if (!c.it.block && (isw < -0.05 || vb > vAbs + 0.4)) { c.it.block = true; ch = true; }
      else if (c.it.block && c.v('pvp') - c.v('pvn') > vb + 0.3 && vb < vAbs) { c.it.block = false; ch = true; }
      return ch;
    }
    const vpv = c.v('pvp') - c.v('pvn');
    const vset = (c.it.vsetEff as number) ?? 0;
    const sink = vpv > vset;
    if (!!c.it.sink !== sink) { c.it.sink = sink; ch = true; }
    const iin = sink ? (vpv - vset) / 0.05 : 0;
    const pin = vpv * iin;
    const target = Math.min(num(c.part, 'iMax'), (num(c.part, 'eff') * pin) / Math.max(vb, 1));
    const prev = (c.it.iout as number) ?? 0;
    const next = 0.5 * prev + 0.5 * target;
    c.it.iout = next;
    if (Math.abs(next - prev) > 0.01) ch = true;
    if (cccvIterate(vb, c.it, next, vAbs)) ch = true;
    return ch;
  },
  read(c) {
    const st = c.comp.st;
    const vb = c.v('bp') - c.v('bn');
    const vpv = c.v('pvp') - c.v('pvn');
    const sys = ccSys(c);
    const vAbs = (14.4 * (sys || 12)) / 12;
    let ipv = 0;
    let ibat = 0;
    if (!st.damaged && c.it.valid) {
      if (str(c.part, 'type') === 'pwm') {
        ipv = c.it.block ? 0 : (c.v('pvp') - c.v('bp')) * (st.duty ?? 1) * 50;
        ibat = ipv;
      } else {
        ipv = c.it.sink ? (vpv - ((c.it.vsetEff as number) ?? 0)) / 0.05 : 0;
        ibat = cccvCurrent(vb, c.it, (c.it.iout as number) ?? 0, vAbs);
      }
    }
    const ppv = vpv * ipv;
    const absorbing = str(c.part, 'type') === 'pwm' ? (st.duty ?? 1) < 0.95 || !!c.it.block : ((c.it.mode as number) ?? 0) > 0;
    let status: string;
    if (st.damaged) status = 'DESTROYED: ' + st.damaged;
    else if (vb < -1) status = 'BATTERY REVERSED!';
    else if (!c.it.valid && st.vSysFromPv && vb > 1) status = `Powered up from PV and detected a ${ccSys(c)} V system, so it rejects this ${vb.toFixed(1)} V battery. Disconnect PV and battery, then connect the battery first.`;
    else if (!c.it.valid) status = vb > 1 ? `Battery voltage ${vb.toFixed(1)} V not valid for this controller` : 'No battery detected — controller asleep';
    else if (vpv < -1) status = 'PV wired backwards — no charging';
    else if (ppv < 0.5 && !absorbing) status = 'Waiting for sun';
    else if (absorbing && vb >= vAbs - 0.3) status = `Absorb — battery full, holding ${vAbs.toFixed(1)} V (${ibat.toFixed(1)} A)`;
    else status = `Bulk charging ${ibat.toFixed(1)} A (${Math.max(0, ppv).toFixed(0)} W from PV)`;
    return reading({ v: vb, i: ibat, p: ppv, ok: !st.damaged && !!c.it.valid, status, level: ppv / Math.max(1, num(c.part, 'iMax') * (sys || 12) * 1.2), extra: { vpv: +vpv.toFixed(1), ipv: +ipv.toFixed(2), ppv: Math.round(ppv), ichg: +ibat.toFixed(2), sys } });
  },
  hazards(c, out) {
    const st = c.comp.st;
    if (st.damaged) return;
    const vb = c.r.v;
    const vpv = c.r.extra.vpv as number;
    const sys = ccSys(c) || (vb > 18 ? 24 : 12);
    const kill = (why: string, msg: string, concept: string) =>
      out.push({ t: 0, kind: 'cc-dead', compId: c.comp.id, apply: () => { st.damaged = why; c.emit({ kind: 'damage', severity: 'bad', title: 'Charge controller destroyed', msg, compId: c.comp.id, concept }); } });
    if (vb < -1) kill('Battery connected backwards', 'The battery was connected to the controller with + and − swapped. Its input capacitors and transistors took the full reverse current.', 'polarity');
    else if (vpv > num(c.part, 'vPvMax')) kill('PV over-voltage', `The panels delivered ${vpv.toFixed(0)} V but this controller is rated for ${num(c.part, 'vPvMax')} V max. Too many panels in series (or a cold morning raised the voltage).`, 'pv-cold-voltage');
    else if (vb > sys * 1.6 && sys > 0) kill('Wrong battery voltage', `A ${vb.toFixed(0)} V battery bank on a ${sys} V controller.`, 'series-parallel-batteries');
  },
  step(c) {
    const st = c.comp.st;
    if (st.damaged) return;
    const vb = c.r.v;
    if (!num(c.part, 'vSys') && !st.vSys && c.it.valid) st.vSys = vb > 18 ? 24 : 12;
    if (c.it.valid && vb > ccSys(c) * 0.75) st.ccSeen = true;
    if (vb < 1) st.ccSeen = false;
    if (!c.it.valid) {
      // A voltage guessed from PV sticks until the controller is fully de-energised.
      const dead = vb < 1 && Math.abs((c.r.extra.vpv as number) ?? 0) < 1;
      if (st.vSysFromPv ? dead : vb < 1 && !num(c.part, 'vSys')) { st.vSys = 0; st.vSysFromPv = false; }
      return;
    }
    const sys = ccSys(c);
    const vAbs = (14.4 * sys) / 12;
    const dt = c.dt;
    if (str(c.part, 'type') === 'pwm') {
      st.duty = vb > vAbs ? Math.max(0, (st.duty ?? 1) - Math.min(1, dt * 3) * 0.4) : Math.min(1, (st.duty ?? 1) + Math.min(1, dt * 2) * 0.3);
      return;
    }
    // Perturb & observe MPPT. When the output can't use it all (absorb mode, or the current
    // limit in bulk), back the panels off toward open-circuit so input matches output.
    // A real controller curtails like this; it doesn't burn the surplus as heat.
    const p = c.r.p;
    const vpv = c.r.extra.vpv as number;
    const stepV = Math.max(0.15, Math.abs(vpv) * 0.015);
    const eff = num(c.part, 'eff');
    const out = c.r.i * vb;
    const excess = p * eff - out;
    const cv = ((c.it.mode as number) ?? 0) > 0;
    const atLimit = !cv && ((c.it.iout as number) ?? 0) >= num(c.part, 'iMax') * 0.995;
    let vset = Math.max(st.vset ?? 0, vb + 1);
    if (p < 0.5) vset -= stepV * 2;
    // Bulk at the current limit: settle where input = output ÷ efficiency.
    else if (atLimit) vset += excess > out * 0.01 + 1 ? stepV * Math.min(1, excess / (0.1 * p + 1)) : -stepV * 0.1;
    else if (cv && excess > out * 0.05 + 2) vset += stepV;
    else {
      if (p < (st.lastP ?? 0) - 0.05) st.dir = -(st.dir ?? 1);
      vset += (st.dir ?? 1) * stepV;
    }
    st.vset = Math.min(num(c.part, 'vPvMax'), Math.max(vb + 1, vset));
    st.lastP = p;
  },
  flows(r, c, f) {
    if (str(c.part, 'type') === 'mppt' && r.p > 0) f.convLoss += Math.max(0, r.p - r.i * r.v);
  },
};

// ───────────────────────── inverter ─────────────────────────
function invAcTerms(p: PartDef) {
  return p.params.split ? ['L1', 'L2'] : ['L'];
}
function invPac(c: ReadCtx): { pac: number; legs: number[] } {
  const split = !!c.part.params.split;
  const R = split ? 0.06 : 0.08;
  if (!c.it.acOn) return { pac: 0, legs: [] };
  if (split) {
    const v1 = c.v('L1') - c.v('N');
    const v2 = c.v('N') - c.v('L2');
    const p1 = v1 * ((120 - v1) / R);
    const p2 = v2 * ((120 - v2) / R);
    return { pac: p1 + p2, legs: [v1, v2] };
  }
  const v = c.v('L') - c.v('N');
  return { pac: v * ((120 - v) / R), legs: [v] };
}
const inverter: Model = {
  stamp(c) {
    const st = c.comp.st;
    const split = !!c.part.params.split;
    if (st.bonded) c.net.r(c.n('N'), c.n('G'), 0.001);
    if (st.chassisFault) c.net.r(c.n(split ? 'L1' : 'L'), c.n('G'), 1.5);
    if (st.damaged || st.on === false) { c.it.acOn = false; return; }
    const vDc = num(c.part, 'vDc');
    const vdc = (c.it.vdc as number) ?? 0;
    const hasDc = vdc > vDc * 0.6;
    c.it.acOn = hasDc && !st.fault;
    if (c.it.acOn) {
      if (split) {
        c.net.vsrc(c.n('L1'), c.n('N'), 120, 0.06);
        c.net.vsrc(c.n('N'), c.n('L2'), 120, 0.06);
        c.source('ac', c.n('L1'));
      } else {
        c.net.vsrc(c.n('L'), c.n('N'), 120, 0.08);
        c.source('ac', c.n('L'));
      }
    }
    const idc = (c.it.idc as number) ?? 0;
    if (idc > 0) c.net.i(c.n('dcp'), c.n('dcn'), idc);
    // input capacitors: a small load so the DC side is never floating
    c.net.r(c.n('dcp'), c.n('dcn'), 2000);
  },
  iterate(c) {
    const st = c.comp.st;
    if (st.damaged || st.on === false) return false;
    const vDc = num(c.part, 'vDc');
    const vdc = c.v('dcp') - c.v('dcn');
    let ch = false;
    const prevV = (c.it.vdc as number) ?? 0;
    const wasDc = prevV > vDc * 0.6;
    c.it.vdc = vdc;
    if (wasDc !== vdc > vDc * 0.6) ch = true;
    const { pac } = invPac(c);
    const eff = num(c.part, 'eff');
    const want = vdc > vDc * 0.6 ? (Math.max(0, pac) / eff + num(c.part, 'idle')) / Math.max(vdc, vDc * 0.7) : 0;
    const capped = Math.min(want, (num(c.part, 'pRated') * 3) / vDc);
    const prev = (c.it.idc as number) ?? 0;
    const next = vdc > vDc * 0.6 ? 0.4 * prev + 0.6 * capped : 0;
    c.it.idc = next;
    if (Math.abs(next - prev) > 0.02) ch = true;
    return ch;
  },
  read(c) {
    const st = c.comp.st;
    const vdc = c.v('dcp') - c.v('dcn');
    const { pac, legs } = invPac(c);
    const idc = (c.it.idc as number) ?? 0;
    let status: string;
    if (st.damaged) status = 'DESTROYED: ' + st.damaged;
    else if (st.on === false) status = 'Switched off';
    else if (st.fault === 'lvd') status = `Low-battery shutdown (${vdc.toFixed(1)} V)`;
    else if (st.fault === 'overload') status = 'OVERLOAD shutdown — restarting soon';
    else if (st.fault === 'hvd') status = 'Input over-voltage shutdown';
    else if (st.fault) status = 'Fault: ' + st.fault;
    else if (vdc < -1) status = 'DC INPUT REVERSED!';
    else if (!c.it.acOn) status = 'No DC input';
    else status = `${Math.max(0, pac).toFixed(0)} W out (${Math.round((Math.max(0, pac) / num(c.part, 'pRated')) * 100)}% load)`;
    const extra: Record<string, number | string> = { vdc: +vdc.toFixed(2), idc: +idc.toFixed(1), pac: Math.round(pac) };
    legs.forEach((v, k) => (extra[`vac${k + 1}`] = +v.toFixed(1)));
    return reading({ v: vdc, i: idc, p: pac, ok: !!c.it.acOn, status, level: Math.max(0, pac) / num(c.part, 'pRated'), extra, warn: pac > num(c.part, 'pRated') ? 'Overloaded!' : undefined });
  },
  hazards(c, out) {
    const st = c.comp.st;
    if (st.damaged || st.on === false) return;
    const vDc = num(c.part, 'vDc');
    const vdc = c.r.v;
    const pac = c.r.p;
    const pr = num(c.part, 'pRated');
    const at = (t: number, fn: () => void) => out.push({ t, kind: 'inverter', compId: c.comp.id, apply: fn });
    if (vdc < -1) {
      at(0, () => { st.damaged = 'Reverse polarity on DC input'; c.emit({ kind: 'damage', severity: 'bad', title: 'Inverter destroyed — reverse polarity', msg: 'DC+ and DC− were swapped. The current went straight through the transistors\' internal diodes and blew the inverter\'s internal fuses. Red to +, black to −, always — and check with a meter before connecting.', compId: c.comp.id, concept: 'polarity' }); });
      return;
    }
    if (vdc > vDc * 1.6) {
      at(0, () => { st.damaged = 'Over-voltage on DC input'; c.emit({ kind: 'damage', severity: 'bad', title: 'Inverter destroyed — over-voltage', msg: `A ${vDc} V inverter saw ${vdc.toFixed(0)} V. Batteries in SERIES add their voltages.`, compId: c.comp.id, concept: 'series-parallel-batteries' }); });
      return;
    }
    if (st.fault) return;
    if (c.it.acOn && vdc > vDc * 1.3) at(0, () => { st.fault = 'hvd'; c.emit({ kind: 'trip', severity: 'warn', title: 'Inverter: input voltage too high', msg: 'Shut down to protect itself.', compId: c.comp.id }); });
    if (c.it.acOn && vdc < vDc * 0.875) at(vdc < vDc * 0.75 ? 0 : 0.3, () => { st.fault = 'lvd'; c.emit({ kind: 'trip', severity: 'warn', title: 'Inverter low-voltage shutdown', msg: `The battery sagged to ${vdc.toFixed(1)} V under load. The inverter shut off to protect it. It restarts once the battery recovers above ${(vDc * 1.04).toFixed(1)} V.`, compId: c.comp.id, concept: 'battery-capacity', code: 'lvd' }); });
    if (pac > pr * 2) at(0, () => { st.fault = 'overload'; st.faultUntil = c.env.t + 5; c.emit({ kind: 'trip', severity: 'warn', title: 'Inverter surge overload', msg: `Demand hit ${pac.toFixed(0)} W — more than its ${pr * 2} W surge rating — a short circuit, or a big motor starting. It shut down and will retry in 5 minutes. (Inverters limit their own output current, so they often shut down before a breaker can trip.)`, compId: c.comp.id, concept: 'motor-inrush', code: 'inv-overload' }); });
    else if (pac > pr) at(Math.max(0, (2 - (st.overloadT ?? 0)) / ((pac / pr) * 2)), () => { st.fault = 'overload'; st.faultUntil = c.env.t + 5; st.overloadT = 0; c.emit({ kind: 'trip', severity: 'warn', title: 'Inverter overloaded', msg: `${pac.toFixed(0)} W continuous on a ${pr} W inverter. It overheated and shut down; it will retry in 5 minutes.`, compId: c.comp.id, concept: 'peak-demand', code: 'inv-overload' }); });
  },
  step(c) {
    const st = c.comp.st;
    const pr = num(c.part, 'pRated');
    const vDc = num(c.part, 'vDc');
    if (c.r.p > pr) st.overloadT = (st.overloadT ?? 0) + c.dt * (c.r.p / pr) * 2;
    else st.overloadT = Math.max(0, (st.overloadT ?? 0) - c.dt);
    if (st.fault === 'overload' && c.env.t >= (st.faultUntil ?? 0)) st.fault = null;
    if (st.fault === 'lvd' && c.r.v > vDc * 1.04) st.fault = null;
    if (st.fault === 'hvd' && c.r.v < vDc * 1.25) st.fault = null;
  },
  flows(r, c, f) {
    const st = c.comp.st;
    if (st.damaged || st.on === false || !c.it.acOn) return;
    const eff = num(c.part, 'eff');
    f.convLoss += Math.max(0, r.p) * (1 / eff - 1);
    f.idleLoss += num(c.part, 'idle');
  },
};

// ───────────────────────── panels ─────────────────────────
const P_MAIN = 0.002;
const P_BR = 0.003;
const panel120: Model = {
  stamp(c) {
    const st = c.comp.st;
    const bus = c.internal('bus');
    if (st.main?.closed) c.net.r(c.n('L'), bus, P_MAIN);
    (st.breakers ?? []).forEach((b, k) => b.closed && c.net.r(bus, c.n(`b${k + 1}`), P_BR));
    if (st.bonded) c.net.r(c.n('N'), c.n('G'), 0.001);
  },
  read(c) {
    const st = c.comp.st;
    const bus = c.vi('bus');
    const imain = st.main?.closed ? (c.v('L') - bus) / P_MAIN : 0;
    const extra: Record<string, number | string> = { imain: +imain.toFixed(1), vbus: +(bus - c.v('N')).toFixed(1) };
    (st.breakers ?? []).forEach((b, k) => (extra[`i${k + 1}`] = b.closed ? +((bus - c.v(`b${k + 1}`)) / P_BR).toFixed(2) : 0));
    const tripped = (st.breakers ?? []).filter((b) => b.tripped).length + (st.main?.tripped ? 1 : 0);
    return reading({ v: bus - c.v('N'), i: imain, p: 0, ok: tripped === 0, status: tripped ? `${tripped} breaker(s) TRIPPED` : `Bus ${(bus - c.v('N')).toFixed(0)} V, main ${Math.abs(imain).toFixed(1)} A`, level: 0, extra });
  },
  hazards(c, out) {
    const st = c.comp.st;
    if (st.main) breakerHazard(out, st.main, c.r.extra.imain as number, () => { st.main!.closed = false; st.main!.tripped = true; st.main!.heat = 0; c.emit({ kind: 'trip', severity: 'warn', title: 'Main breaker tripped', msg: `The panel's ${st.main!.rating} A main breaker tripped — total load too high, or a fault.`, compId: c.comp.id, concept: 'breakers-panels', code: 'breaker-trip' }); });
    (st.breakers ?? []).forEach((b, k) =>
      breakerHazard(out, b, c.r.extra[`i${k + 1}`] as number, () => {
        b.closed = false; b.tripped = true; b.heat = 0;
        const amps = Math.abs(c.r.extra[`i${k + 1}`] as number);
        c.emit({ kind: 'trip', severity: 'warn', title: `Breaker #${k + 1} tripped`, msg: amps > b.rating * 8 ? `${amps.toFixed(0)} A — that is a short circuit or ground fault, not an overload. The magnetic trip opened instantly.` : `${amps.toFixed(1)} A on a ${b.rating} A breaker. Too much load on one circuit.`, compId: c.comp.id, concept: amps > b.rating * 8 ? 'ground-fault' : 'breakers-panels', code: 'breaker-trip' });
      }),
    );
  },
  step(c) {
    const st = c.comp.st;
    if (st.main?.closed) breakerStep(st.main, c.r.extra.imain as number, c.dt);
    (st.breakers ?? []).forEach((b, k) => b.closed && breakerStep(b, c.r.extra[`i${k + 1}`] as number, c.dt));
  },
};

const dist240: Model = {
  stamp(c) {
    const st = c.comp.st;
    const a = c.internal('busA');
    const b = c.internal('busB');
    if (st.main?.closed) {
      c.net.r(c.n('L1'), a, P_MAIN);
      c.net.r(c.n('L2'), b, P_MAIN);
    }
    (st.breakers ?? []).forEach((br, k) => {
      if (!br.closed) return;
      c.net.r(a, c.n(`f${k + 1}a`), P_BR);
      c.net.r(b, c.n(`f${k + 1}b`), P_BR);
    });
    if (st.bonded) c.net.r(c.n('N'), c.n('G'), 0.001);
  },
  read(c) {
    const st = c.comp.st;
    const a = c.vi('busA');
    const b = c.vi('busB');
    const n = c.v('N');
    const extra: Record<string, number | string> = {
      v1: +(a - n).toFixed(1), v2: +(n - b).toFixed(1), v12: +(a - b).toFixed(1),
      imA: st.main?.closed ? +((c.v('L1') - a) / P_MAIN).toFixed(1) : 0,
      imB: st.main?.closed ? +((c.v('L2') - b) / P_MAIN).toFixed(1) : 0,
    };
    (st.breakers ?? []).forEach((br, k) => {
      extra[`i${k + 1}a`] = br.closed ? +((a - c.v(`f${k + 1}a`)) / P_BR).toFixed(1) : 0;
      extra[`i${k + 1}b`] = br.closed ? +((b - c.v(`f${k + 1}b`)) / P_BR).toFixed(1) : 0;
    });
    const tripped = (st.breakers ?? []).filter((x) => x.tripped).length + (st.main?.tripped ? 1 : 0);
    return reading({ v: a - b, i: 0, p: 0, ok: tripped === 0, status: tripped ? `${tripped} breaker(s) TRIPPED` : `L1 ${(a - n).toFixed(0)} V / L2 ${(n - b).toFixed(0)} V / 240: ${(a - b).toFixed(0)} V`, level: 0, extra });
  },
  hazards(c, out) {
    const st = c.comp.st;
    const e = c.r.extra;
    if (st.main) {
      const imax = Math.max(Math.abs(e.imA as number), Math.abs(e.imB as number));
      breakerHazard(out, st.main, imax, () => { st.main!.closed = false; st.main!.tripped = true; st.main!.heat = 0; c.emit({ kind: 'trip', severity: 'bad', title: 'Distribution main tripped', msg: `${imax.toFixed(0)} A on the 200 A main. The whole street is dark.`, compId: c.comp.id, concept: 'peak-demand', code: 'breaker-trip' }); });
    }
    (st.breakers ?? []).forEach((br, k) => {
      const imax = Math.max(Math.abs(e[`i${k + 1}a`] as number), Math.abs(e[`i${k + 1}b`] as number));
      breakerHazard(out, br, imax, () => { br.closed = false; br.tripped = true; br.heat = 0; c.emit({ kind: 'trip', severity: 'warn', title: `Feeder ${k + 1} tripped`, msg: imax > br.rating * 8 ? `${imax.toFixed(0)} A — a fault on the feeder (line down? short?).` : `${imax.toFixed(0)} A on a ${br.rating} A feeder breaker.`, compId: c.comp.id, concept: 'breakers-panels', code: 'breaker-trip' }); });
    });
  },
  step(c) {
    const st = c.comp.st;
    const e = c.r.extra;
    if (st.main?.closed) breakerStep(st.main, Math.max(Math.abs(e.imA as number), Math.abs(e.imB as number)), c.dt);
    (st.breakers ?? []).forEach((br, k) => br.closed && breakerStep(br, Math.max(Math.abs(e[`i${k + 1}a`] as number), Math.abs(e[`i${k + 1}b`] as number)), c.dt));
  },
};

// ───────────────────────── grounding & misc ─────────────────────────
const rod: Model = {
  stamp(c) {
    c.net.r(c.n('G'), 0, num(c.part, 'ohms'));
  },
  read(c) {
    const v = c.v('G');
    const i = v / num(c.part, 'ohms');
    return reading({ v, i, p: v * i, ok: true, status: Math.abs(i) > 0.05 ? `${Math.abs(i).toFixed(2)} A flowing into the earth` : 'Bonded to earth', extra: {} });
  },
};
const bus: Model = {
  stamp() {},
  read(c) {
    return reading({ v: c.v('j'), ok: true, status: 'Bus bar', extra: {} });
  },
};
const spd: Model = {
  stamp() {},
  read(c) {
    const used = c.comp.st.spdUsed ?? 0;
    return reading({ ok: !c.comp.st.damaged, status: c.comp.st.damaged ? 'SPENT — replace it' : `Armed (${Math.round((1 - used) * 100)}% life)`, extra: {} });
  },
};

// ───────────────────────── shore charger ─────────────────────────
const charger: Model = {
  stamp(c) {
    const st = c.comp.st;
    c.source('dc', c.n('pos'));
    if (st.damaged || st.on === false) return;
    const vb = (c.it.vb as number) ?? 0;
    const sys = num(c.part, 'vSys');
    if (vb > sys * 0.75 && vb < sys * 1.3) cccvStamp(c.net, c.n('pos'), c.n('neg'), c.it, num(c.part, 'iMax'), (14.4 * sys) / 12);
  },
  iterate(c) {
    const vb = c.joined('pos', 'neg') ? c.v('pos') - c.v('neg') : 0;
    const sys = num(c.part, 'vSys');
    const prev = (c.it.vb as number) ?? 0;
    c.it.vb = vb;
    const okPrev = prev > sys * 0.75 && prev < sys * 1.3;
    const okNow = vb > sys * 0.75 && vb < sys * 1.3;
    let ch = okPrev !== okNow;
    if (okNow && cccvIterate(vb, c.it, num(c.part, 'iMax'), (14.4 * sys) / 12)) ch = true;
    return ch;
  },
  read(c) {
    const st = c.comp.st;
    const vb = c.v('pos') - c.v('neg');
    const sys = num(c.part, 'vSys');
    const active = !st.damaged && st.on !== false && vb > sys * 0.75 && vb < sys * 1.3;
    const i = active ? cccvCurrent(vb, c.it, num(c.part, 'iMax'), (14.4 * sys) / 12) : 0;
    let status = active ? `Charging ${i.toFixed(1)} A` : vb < -1 ? 'Reversed — protection blocking output' : st.on === false ? 'Unplugged' : 'No battery detected';
    if (active && ((c.it.mode as number) ?? 0) > 0) status = i < 0.5 ? 'Float — battery full' : `Absorb ${i.toFixed(1)} A (holding 14.4 V)`;
    return reading({ v: vb, i, p: vb * i, ok: active, status, level: i / num(c.part, 'iMax'), extra: { w: Math.round(vb * i) } });
  },
  flows(r, c, f) {
    if (r.p <= 0) return;
    const eff = num(c.part, 'eff');
    f.purchasedW += r.p / eff;
    f.generated += r.p / eff;
    f.convLoss += r.p * (1 / eff - 1);
  },
};

// ───────────────────────── generator ─────────────────────────
export function gensetOutput(st: CompState, env: Env) {
  return !!st.running && env.t >= (st.startAt ?? 0) + 1 && !st.fault && !st.damaged && (st.fuel ?? 0) > 0;
}
const genset: Model = {
  stamp(c) {
    const st = c.comp.st;
    if (st.bonded) c.net.r(c.n('N'), c.n('G'), 0.001);
    if (!gensetOutput(st, c.env)) return;
    c.net.vsrc(c.n('L1'), c.n('N'), 120, 0.12);
    c.net.vsrc(c.n('N'), c.n('L2'), 120, 0.12);
    c.source('ac', c.n('L1'));
  },
  read(c) {
    const st = c.comp.st;
    const on = gensetOutput(st, c.env);
    const v1 = c.v('L1') - c.v('N');
    const v2 = c.v('N') - c.v('L2');
    const p = on ? v1 * ((120 - v1) / 0.12) + v2 * ((120 - v2) / 0.12) : 0;
    let status: string;
    if (st.damaged) status = 'BROKEN: ' + st.damaged;
    else if (st.fault) status = 'FAULT: ' + st.fault;
    else if (!st.running) status = st.mode === 'off' ? 'Off' : 'Standby (auto)';
    else if (!on) status = 'Cranking / warming up…';
    else status = `Running ${(p / 1000).toFixed(1)} kW`;
    return reading({ v: v1 + v2, i: 0, p, ok: on, status, level: p / num(c.part, 'pRated'), extra: { kw: +(p / 1000).toFixed(2), fuel: +(st.fuel ?? 0).toFixed(1), hours: +(st.sinceService ?? 0).toFixed(1), v1: +v1.toFixed(1), v2: +v2.toFixed(1) } });
  },
  hazards(c, out) {
    const st = c.comp.st;
    if (!gensetOutput(st, c.env)) return;
    const pr = num(c.part, 'pRated');
    const p = c.r.p;
    if (p > pr * 1.1) {
      out.push({
        t: p > pr * 2 ? 0 : Math.max(0, 1 - (st.overloadT ?? 0)), kind: 'gen-trip', compId: c.comp.id,
        apply: () => { st.fault = 'Output breaker tripped (overload)'; st.overloadT = 0; c.emit({ kind: 'trip', severity: 'bad', title: 'Generator breaker tripped', msg: `${(p / 1000).toFixed(1)} kW demanded from a ${pr / 1000} kW generator. Reset it from the inspector once load is reduced.`, compId: c.comp.id, concept: 'load-shedding', code: 'gen-trip' }); },
      });
    }
  },
  step(c) {
    const st = c.comp.st;
    const dt = c.dt;
    const want = st.mode === 'on' || (st.mode !== 'off' && c.signals.genRequest);
    if (want && !st.running && !st.fault && !st.damaged && (st.fuel ?? 0) > 0) {
      st.running = true;
      st.startAt = c.env.t;
      c.emit({ kind: 'info', severity: 'info', title: 'Generator starting', msg: 'Cranking the engine — power in about a minute.', compId: c.comp.id, code: 'gen-start' });
    }
    if (!want && st.running) st.running = false;
    if (st.running) {
      const kw = Math.max(0, c.r.p) / 1000;
      st.fuel = Math.max(0, (st.fuel ?? 0) - (dt / 60) * (0.15 + 0.06 * kw));
      st.runHours = (st.runHours ?? 0) + dt / 60;
      st.sinceService = (st.sinceService ?? 0) + dt / 60;
      if ((st.fuel ?? 0) <= 0 && !st.fault) {
        st.fault = 'Out of fuel';
        c.emit({ kind: 'warn', severity: 'bad', title: 'Generator out of fuel', msg: 'Order a fuel delivery from the inspector panel.', compId: c.comp.id, code: 'gen-fuel' });
      }
      if ((st.sinceService ?? 0) > 100 && Math.random() < (dt / 60) * 0.06 && !st.fault) {
        st.fault = 'Engine failure (service overdue)';
        c.emit({ kind: 'damage', severity: 'bad', title: 'Generator engine failed', msg: 'Oil and filters were long overdue. Schedule maintenance before it breaks — not after.', compId: c.comp.id, concept: 'generator-alternator', code: 'gen-fail' });
      }
    }
    const pr = num(c.part, 'pRated');
    if (c.r.p > pr * 1.1) st.overloadT = (st.overloadT ?? 0) + dt;
    else st.overloadT = Math.max(0, (st.overloadT ?? 0) - dt);
  },
  flows(r, c, f) {
    if (r.p > 0) f.generated += r.p;
    if (c.comp.st.running) f.fuelGph += 0.15 + 0.06 * Math.max(0, r.p / 1000);
  },
};

// ───────────────────────── transfer switch ─────────────────────────
const ats: Model = {
  stamp(c) {
    const st = c.comp.st;
    if (st.damaged) return;
    const side = st.pos === 'emergency' ? 'e' : 'n';
    c.net.r(c.n(`${side}L1`), c.n('oL1'), 0.001);
    c.net.r(c.n(`${side}L2`), c.n('oL2'), 0.001);
  },
  read(c) {
    const st = c.comp.st;
    const vn = Math.abs(c.v('nL1') - c.v('nL2'));
    const ve = Math.abs(c.v('eL1') - c.v('eL2'));
    return reading({ v: Math.abs(c.v('oL1') - c.v('oL2')), ok: true, status: `${st.pos === 'emergency' ? 'On GENERATOR' : 'On NORMAL'} — normal ${vn.toFixed(0)} V, gen ${ve.toFixed(0)} V`, extra: { vn: +vn.toFixed(0), ve: +ve.toFixed(0) } });
  },
  step(c) {
    const st = c.comp.st;
    if (st.damaged) return;
    const ok = (v: number) => v > 216 && v < 264;
    const nOk = ok(c.r.extra.vn as number);
    const eOk = ok(c.r.extra.ve as number);
    if (st.locked) return;
    if (st.pos !== 'emergency') {
      if (!nOk) {
        c.signals.genRequestNext = true;
        if (eOk) {
          if (st.xferAt === undefined) st.xferAt = c.env.t + 0.5;
          if (c.env.t >= st.xferAt) {
            st.pos = 'emergency';
            st.xferAt = undefined;
            c.emit({ kind: 'info', severity: 'info', title: 'Transferred to generator', msg: 'Normal power was lost; the ATS moved the loads onto the generator.', compId: c.comp.id, concept: 'transfer-switch', code: 'ats-emergency' });
          }
        }
      } else st.xferAt = undefined;
    } else {
      if (!nOk) {
        c.signals.genRequestNext = true;
        st.xferAt = undefined;
        if (!eOk) {
          // generator died: nothing to do but wait for normal
        }
      } else {
        if (st.xferAt === undefined) st.xferAt = c.env.t + 5;
        c.signals.genRequestNext = true; // keep running until retransfer + cooldown
        if (c.env.t >= st.xferAt) {
          st.pos = 'normal';
          st.xferAt = undefined;
          c.emit({ kind: 'info', severity: 'info', title: 'Back on normal power', msg: 'Normal source stable for 5 minutes — the ATS transferred back and the generator is cooling down.', compId: c.comp.id, code: 'ats-normal' });
        }
      }
    }
  },
};

// ───────────────────────── customer house ─────────────────────────
function housePowers(c: { comp: Comp; part: PartDef; env: Env }) {
  const peak = num(c.part, 'peak');
  const f = houseFraction(c.env.hour) * (c.env.loadScale || 1);
  const ph = c.comp.st.phase ?? 0;
  const wobble = 1 + 0.15 * Math.sin(c.env.t / 37 + ph * 6);
  const pa = f * peak * 0.32 * wobble;
  const pb = f * peak * 0.2 * (2 - wobble);
  const pc = f * peak * 0.48 * (c.env.heatLoad || 1);
  return { pa, pb, pc };
}
const house: Model = {
  stamp(c) {
    const st = c.comp.st;
    const a = c.internal('a');
    const b = c.internal('b');
    c.net.r(c.n('N'), 0, 25); // service grounding electrode
    if (!st.main?.closed) return;
    c.net.r(c.n('L1'), a, 0.002);
    c.net.r(c.n('L2'), b, 0.002);
    const { pa, pb, pc } = housePowers(c);
    c.net.r(a, c.n('N'), (120 * 120) / Math.max(pa, 1));
    c.net.r(b, c.n('N'), (120 * 120) / Math.max(pb, 1));
    c.net.r(a, b, (240 * 240) / Math.max(pc, 1));
  },
  read(c) {
    const st = c.comp.st;
    const closed = !!st.main?.closed;
    const va = closed ? c.vi('a') - c.v('N') : 0;
    const vb = closed ? c.v('N') - c.vi('b') : 0;
    const { pa, pb, pc } = housePowers(c);
    const ia = closed ? (c.v('L1') - c.vi('a')) / 0.002 : 0;
    const ib = closed ? (c.vi('b') - c.v('L2')) / 0.002 : 0;
    const p = closed ? (va * va * pa) / 14400 + (vb * vb * pb) / 14400 + ((va + vb) ** 2 * pc) / 57600 : 0;
    // Judge each leg by its size, and the 240 V circuits by the leg-to-leg voltage.
    const worst = Math.min(Math.abs(va), Math.abs(vb)) / 120;
    const best = Math.max(Math.abs(va), Math.abs(vb)) / 120;
    const v240 = Math.abs(va + vb) / 240;
    let status: string;
    let ok = false;
    const doms = c.domains('L1');
    if (!closed) status = st.main?.tripped ? 'MAIN BREAKER TRIPPED — no power' : 'Main breaker off';
    else if (doms.has('dc') && !doms.has('ac')) status = 'Fed with DC — a home needs 60 Hz AC (motors, transformers and timers will not run)';
    else if (best > 1.1) status = `Over-voltage ${Math.round(best * 120)} V on one leg! (check its neutral and that each leg lands on L1 / L2)`;
    else if (best < 0.05) status = 'POWER OUT';
    else if (worst < 0.05) status = `Half the house is dark: leg ${Math.abs(va) < Math.abs(vb) ? 'L1' : 'L2'} has no power`;
    else if (v240 < 0.5 && worst > 0.9) status = '240 V appliances dead: both legs are on the same phase (L1–L2 ≈ 0 V)';
    else if (worst < 0.9) status = `Brownout — ${Math.round(worst * 120)} V`;
    else { status = `Powered — ${(p / 1000).toFixed(1)} kW`; ok = true; }
    return reading({ v: va + vb, i: Math.max(Math.abs(ia), Math.abs(ib)), p, ok, demand: true, status, level: ok ? 1 : worst, extra: { va: +va.toFixed(1), vb: +vb.toFixed(1), ia: +ia.toFixed(1), ib: +ib.toFixed(1), in: +Math.abs(ia - ib).toFixed(1), kw: +(p / 1000).toFixed(2), demandKw: +((pa + pb + pc) / 1000).toFixed(2) } });
  },
  hazards(c, out) {
    const st = c.comp.st;
    if (!st.main) return;
    breakerHazard(out, st.main, c.r.i, () => { st.main!.closed = false; st.main!.tripped = true; st.main!.heat = 0; c.emit({ kind: 'trip', severity: 'bad', title: `${c.comp.name ?? 'House'} main tripped`, msg: `${c.r.i.toFixed(0)} A on their 100 A main. Fault on the service drop?`, compId: c.comp.id, code: 'breaker-trip' }); });
  },
  step(c) {
    const st = c.comp.st;
    if (st.main?.closed) breakerStep(st.main, c.r.i, c.dt);
    // homeowner resets a tripped main after a while
    if (st.main?.tripped && c.r.extra && Math.random() < c.dt / 45) {
      st.main.tripped = false;
      st.main.closed = true;
    }
  },
  flows(r, _c, f) {
    f.delivered += r.p;
  },
};

export const MODELS: Record<string, Model> = {
  battery, load, resistor, led, switch: switchModel, fuse: fuseModel, breaker: breakerModel, pv, cc, inverter, panel120, dist240, rod, bus, spd, charger, genset, ats, house,
};

export function initState(p: PartDef): CompState {
  const st: CompState = {};
  switch (p.model) {
    case 'battery':
      st.soc = 0.85; st.health = 1; st.tempC = 22; st.bms = 'ok';
      break;
    case 'fuse':
      st.rating = p.defaultRating ?? 10; st.heat = 0;
      break;
    case 'breaker':
      st.rating = p.defaultRating ?? 60; st.heat = 0; st.on = true;
      break;
    case 'switch':
      st.on = true;
      break;
    case 'load':
      st.on = true; st.phase = Math.random(); st.dmg = 0;
      break;
    case 'cc':
      st.iLim = p.params.iMax as number; st.duty = 1; st.vset = 0; st.dir = 1; st.lastP = 0;
      break;
    case 'inverter':
      st.on = false; st.bonded = false; st.fault = null; st.overloadT = 0;
      break;
    case 'charger':
      st.on = true; st.iLim = p.params.iMax as number;
      break;
    case 'panel120':
      st.main = { rating: 60, closed: true, heat: 0 };
      st.breakers = [15, 15, 20, 20].map((r) => ({ rating: r, closed: true, heat: 0 }));
      st.bonded = false;
      break;
    case 'dist240':
      st.main = { rating: 200, closed: true, heat: 0 };
      st.breakers = [60, 60, 60].map((r) => ({ rating: r, closed: true, heat: 0 }));
      st.bonded = false;
      break;
    case 'genset':
      st.mode = 'off'; st.fuel = 30; st.runHours = 0; st.sinceService = 0; st.running = false; st.bonded = false; st.fault = null;
      break;
    case 'ats':
      st.pos = 'normal';
      break;
    case 'house':
      st.main = { rating: 100, closed: true, heat: 0 }; st.phase = Math.random();
      break;
    case 'pv':
      st.dirt = 0;
      break;
    case 'spd':
      st.spdUsed = 0;
      break;
  }
  return st;
}
