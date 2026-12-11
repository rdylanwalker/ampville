// The game: time, workers & work orders, customers & money, fires, incidents,
// objectives. Wraps the physics Simulator.

import { liveVoltage, resetScratch, solveWorld, tkey, type Solution } from '../engine/circuit';
import { advise, inspect, type Violation } from '../engine/code';
import { initState, type SimEvent } from '../engine/models';
import { compPart, footprint, part, termDef, termOffset } from '../engine/parts';
import { Simulator } from '../engine/sim';
import type { Comp, Env, TermRef, Wire, World } from '../engine/types';
import { gauge, wireCost } from '../engine/wire';
import { concept } from './concepts';
import { netOf } from './ledger';
import { CHAPTERS, type ChapterDef } from './chapters';
import { rollEvent, lightningStrike, tickScheduled } from './events';
import type { Customer, GameState, Job, JobKind, Level, Popup, Worker } from './types';

export const SPEEDS = [0, 1, 5, 20, 60];
const WALK_FT_PER_MIN = 40;
const LEVEL_SPEED: Record<Level, number> = { apprentice: 1.4, journeyman: 1, master: 0.8 };
export const LEVEL_WAGE: Record<Level, number> = { apprentice: 18, journeyman: 32, master: 50 };
export const LEVEL_HIRE: Record<Level, number> = { apprentice: 0, journeyman: 250, master: 600 };
const LOOSE_CHANCE: Record<Level, number> = { apprentice: 0.1, journeyman: 0.04, master: 0.01 };
const LIVE_RISK: Record<Level, number> = { apprentice: 0.5, journeyman: 0.3, master: 0.15 };
const TAG_BY_ID: Record<string, string> = { 'bus-pos': 'P', 'bus-neg': 'N', 'bus-gnd': 'G', disconnect: 'DS', led: 'LED' };
const TAG_BY_MODEL: Record<string, string> = {
  battery: 'BAT', load: 'L', switch: 'SW', fuse: 'F', breaker: 'CB', bus: 'BUS', rod: 'ROD', pv: 'PV', cc: 'CC',
  charger: 'CHG', inverter: 'INV', genset: 'GEN', ats: 'ATS', panel120: 'PNL', dist240: 'PNL', spd: 'SPD', resistor: 'R', led: 'LED', house: 'H',
};
function tagPrefix(partId: string) {
  return TAG_BY_ID[partId] ?? TAG_BY_MODEL[part(partId).model] ?? part(partId).model.slice(0, 3).toUpperCase();
}
/** Penalties (injuries, fires, fines) scale with the size of the business in each chapter. */
const PENALTY_SCALE = [0.3, 0.5, 0.8, 1, 1];
/** Bank credit line per chapter (before reputation adjustment). */
const CREDIT_LIMIT = [400, 1500, 4000, 15000, 50000];
export const LOAN_RATE = 0.01; // simple interest per game day
export const CONTRACT_PAY: Record<Level, number> = { apprentice: 90, journeyman: 170, master: 280 };
export const CONTRACT_MIN = 240;
const SHORE_TARIFF = 0.18; // $/kWh for shore/grid power bought through a charger
const BROKE_HELP = 'Ways to dig out: sell equipment you do not need (select it → Sell), take a bank loan (Money tab), or send an idle worker on a paid service call (Crew tab).';
const NAMES = ['Sam Ortiz', 'Priya Natarajan', 'Dev Okafor', 'Lena Kowalski', 'Marcus Bell', 'Aiko Tanaka', 'Rosa Jimenez', 'Tom Haddad', 'Grace Mbeki', 'Jonah Weiss', 'Ines Duarte', 'Kofi Mensah', 'Hana Novak', 'Eli Brooks'];

export function wirePos(world: World, ref: TermRef) {
  const c = world.comps.find((x) => x.id === ref.c);
  const t = c ? termOffset(c, ref.t) : undefined;
  if (!c || !t) return { x: 0, y: 0 };
  return { x: c.x + t.dx, y: c.y + t.dy };
}

export function newState(chapterIdx: number): GameState {
  const ch = CHAPTERS[chapterIdx];
  const s: GameState = {
    version: 1,
    chapter: chapterIdx,
    world: { comps: [], wires: [], nextId: 1 },
    cash: ch.startCash,
    t: ch.startHour * 60,
    workers: [],
    jobs: [],
    customers: [],
    unlocked: [...(ch.unlocked ?? [])],
    objectiveIdx: 0,
    objectivesDone: [],
    conceptsSeen: [],
    log: [],
    weather: { kind: 'clear', until: 0 },
    loadBoost: { scale: 1, until: 0 },
    fuelPrice: 4,
    reputation: 60,
    stats: { injuries: 0, fires: 0, outages: 0, shocksAvoided: 0, inspectionsPassed: 0, dispatches: 0 },
    ledger: [{ day: 0, items: {} }],
    flags: {},
    nextEventAt: ch.startHour * 60 + 60 * 14,
    fires: [],
    completed: false,
    pendingPopups: [],
    seenCodes: [],
    candidates: [],
    sandbox: !!ch.sandbox,
  };
  return s;
}

export class Game {
  sim: Simulator;
  ch: ChapterDef;
  speedIdx = 1;
  sol: Solution | null = null;
  private objTimer = 0;
  listeners: (() => void)[] = [];
  lastViolations: Violation[] = [];

  constructor(public s: GameState, fresh = false) {
    this.ch = CHAPTERS[s.chapter];
    // performance.now() timestamps are only meaningful within one page session.
    delete s.flags.flash;
    delete s.flags.toast;
    delete s.flags.toastAt;
    for (const w of s.world.wires) if (w.paid === undefined && !w.built) w.paid = wireCost(w.gauge, w.length);
    this.sim = new Simulator(s.world);
    if (fresh) {
      this.ch.setup(this);
      this.rollCandidates();
      this.popup({ kind: 'chapter', title: `Chapter ${this.ch.num}: ${this.ch.title}`, body: this.ch.intro });
    }
    // Tag pre-built chapter parts and parts from saves made before tags existed.
    for (const c of s.world.comps) if (!c.tag) this.assignTag(c, s.world.comps);
    this.sol = this.sim.solve(this.env());
  }

  // ───────── basic accessors ─────────
  get world() { return this.s.world; }
  get day() { return Math.floor(this.s.t / 1440); }
  get hour() { return (this.s.t % 1440) / 60; }
  get objective() { return this.ch.objectives[this.s.objectiveIdx]; }
  comp(id: string) { return this.world.comps.find((c) => c.id === id); }
  wire(id: string) { return this.world.wires.find((w) => w.id === id); }
  reading(id: string) { return this.sol?.comp.get(id); }
  built(partId?: string) { return this.world.comps.filter((c) => c.built && (!partId || c.part === partId)); }
  ofModel(model: string) { return this.world.comps.filter((c) => c.built && part(c.part).model === model); }
  zone(id: string) { return this.ch.zones.find((z) => z.id === id); }
  inZone(c: { x: number; y: number }, zoneId: string) {
    const z = this.zone(zoneId);
    return !!z && c.x >= z.x && c.x <= z.x + z.w && c.y >= z.y && c.y <= z.y + z.h;
  }
  isIndoor(x: number, y: number) {
    return this.ch.zones.some((z) => z.kind === 'building' && x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h);
  }
  onChange(fn: () => void) { this.listeners.push(fn); }
  changed() { this.listeners.forEach((f) => f()); }

  env(): Env {
    const h = this.hour;
    const clear = h > 6 && h < 18 ? Math.pow(Math.sin((Math.PI * (h - 6)) / 12), 1.2) : 0;
    const wk = this.s.weather.kind;
    const wf = wk === 'cloudy' ? 0.3 : wk === 'storm' ? 0.08 : 1;
    let amb = (this.ch.baseTemp ?? 22) + 7 * Math.sin((Math.PI * (h - 9)) / 12);
    if (wk === 'heatwave') amb += 13;
    if (wk === 'cold') amb -= 28;
    if (wk === 'storm') amb -= 4;
    const boost = this.s.t < this.s.loadBoost.until ? this.s.loadBoost.scale : 1;
    return {
      t: this.s.t,
      hour: h,
      sun: clear * wf,
      ambientC: amb,
      sunAt: (x, y) => this.sunAt(x, y),
      loadScale: boost,
      heatLoad: wk === 'heatwave' ? 1.9 : wk === 'cold' ? 1.4 : 1,
    };
  }
  sunAt(x: number, y: number) {
    if (this.isIndoor(x, y)) return 0;
    for (const t of this.ch.trees ?? []) {
      const dx = x - t.x;
      const dy = y - (t.y + t.r * 0.8);
      if (dx * dx + dy * dy < (t.r * 1.5) ** 2) return 0.25;
    }
    return 1;
  }

  // ───────── money ─────────
  book(cat: string, amount: number, day?: number) {
    this.s.cash += amount;
    const l = (day !== undefined && this.s.ledger.find((x) => x.day === day)) || this.s.ledger[this.s.ledger.length - 1];
    l.items[cat] = (l.items[cat] ?? 0) + amount;
  }
  /** True if the player can pay `cost` now; otherwise explains how to raise cash. */
  afford(cost: number): boolean {
    if (this.s.sandbox || this.s.cash >= cost) return true;
    this.toast(`Not enough cash ($${Math.round(cost)} needed). ${BROKE_HELP}`);
    return false;
  }
  penalty(x: number) {
    return Math.round(x * (PENALTY_SCALE[this.s.chapter] ?? 1));
  }

  // ───────── finance: loans, resale, insolvency ─────────
  creditLimit() {
    if (this.s.restructured) return 0; // the bank closed the credit line
    const base = CREDIT_LIMIT[this.s.chapter] ?? 5000;
    return Math.round((base * (0.5 + this.s.reputation / 100)) / 50) * 50;
  }
  loanRoom() {
    return Math.max(0, this.creditLimit() - (this.s.loan?.balance ?? 0));
  }
  borrow(amount: number) {
    const a = Math.min(Math.round(amount), this.loanRoom());
    if (a <= 0) return this.toast('The bank will not lend you more right now. Improve your reputation, or repay part of the loan.');
    this.s.loan = { balance: (this.s.loan?.balance ?? 0) + a, taken: (this.s.loan?.taken ?? 0) + a };
    this.book('Loan', a);
    this.log(`Borrowed $${a} from the bank at ${(LOAN_RATE * 100).toFixed(0)}% per day.`, 'info');
    this.changed();
  }
  repay(amount: number) {
    const owed = this.s.loan?.balance ?? 0;
    const a = Math.min(Math.round(amount * 100) / 100, owed, Math.floor(this.s.cash));
    if (a <= 0) return;
    this.s.loan!.balance = owed - a;
    this.book('Loan repayment', -a);
    this.log(`Repaid $${Math.round(a)}. Still owed: $${Math.round(owed - a)}.`, 'good');
    this.changed();
  }
  /** What a buyer pays for used equipment. */
  resaleValue(c: Comp) {
    const p = compPart(c);
    if (c.fixed) return 0;
    if (c.st.damaged) return Math.round(p.cost * 0.05);
    const health = p.model === 'battery' ? (c.st.health ?? 1) : 1;
    return Math.round(p.cost * 0.5 * health);
  }
  scrapValue(w: Wire) {
    return Math.round((w.paid ?? wireCost(w.gauge, w.length)) * (w.damaged ? 0.05 : 0.2) * 100) / 100;
  }
  /** Other customers only call so often: a few service calls a day, more with a better reputation. */
  callsLeft() {
    const max = 2 + Math.floor(this.s.reputation / 40);
    const used = this.s.flags.callsDay === this.day ? ((this.s.flags.callsUsed as number) || 0) : 0;
    return Math.max(0, max - used);
  }
  sendOnContract(id: string) {
    const w = this.s.workers.find((x) => x.id === id);
    if (!w || w.status !== 'idle') return this.toast('Only an idle worker at the truck can take a service call.');
    if (!this.callsLeft()) return this.toast('No more service calls today: the phone rings again tomorrow. (A better reputation brings more calls.)');
    if (this.s.flags.callsDay !== this.day) { this.s.flags.callsDay = this.day; this.s.flags.callsUsed = 0; }
    this.s.flags.callsUsed = ((this.s.flags.callsUsed as number) || 0) + 1;
    w.status = 'contract';
    w.until = this.s.t + CONTRACT_MIN;
    w.onClock = true;
    this.log(`${w.name} left on a ${CONTRACT_MIN / 60}-hour service call for another customer (+$${CONTRACT_PAY[w.level]} on return).`, 'info');
    this.changed();
  }
  popupAction(id: string) {
    if (id === 'restructure') {
      const over = Math.max(0, -this.s.cash);
      this.book('Debt restructuring', over);
      this.s.reputation = Math.max(0, this.s.reputation - 30);
      this.s.restructured = true;
      this.s.insolventDays = 0;
      const loan = this.s.loan?.balance ?? 0;
      this.log(`Overdraft of $${Math.round(over)} written off. Reputation −30; this chapter can now earn at most 1 star.${loan > 0 ? ` The bank loan ($${Math.round(loan)}) is frozen without interest, but must still be repaid; no new credit.` : ''}`, 'warn');
    } else if (id === 'loan') {
      this.borrow(Math.max(100, -this.s.cash + 100));
    }
    this.changed();
  }
  log(text: string, severity: GameState['log'][number]['severity'] = 'info', ref: { compId?: string; wireId?: string } = {}) {
    this.s.log.push({ t: this.s.t, text, severity, ...ref });
    if (this.s.log.length > 300) this.s.log.splice(0, this.s.log.length - 300);
  }
  popup(p: Omit<Popup, 'id'>) {
    this.s.pendingPopups.push({ ...p, id: `p${Math.random().toString(36).slice(2)}` });
    if (p.concept && !this.s.conceptsSeen.includes(p.concept)) this.s.conceptsSeen.push(p.concept);
  }
  learn(id: string) {
    if (!this.s.conceptsSeen.includes(id)) this.s.conceptsSeen.push(id);
  }

  // ───────── building ─────────
  canUse(partId: string) {
    if (this.s.sandbox) return true;
    const p = part(partId);
    if (!this.ch.parts.includes(partId)) return false;
    return !p.unlockCost || this.s.unlocked.includes(partId);
  }
  newId(prefix: string) {
    return `${prefix}${this.world.nextId++}`;
  }
  placeCheck(partId: string, x: number, y: number, ignoreId?: string, rot = 0): string | null {
    const p = { ...part(partId), ...footprint({ part: partId, rot }) };
    const W = this.ch.world;
    if (x - p.w / 2 < 0 || y - p.h / 2 < 0 || x + p.w / 2 > W.w || y + p.h / 2 > W.h) return 'Outside the property';
    if (p.outdoor === 'required' && this.isIndoor(x, y)) return `${p.short} must be outdoors`;
    for (const c of this.world.comps) {
      if (c.id === ignoreId) continue;
      const q = footprint(c);
      if (Math.abs(c.x - x) < (p.w + q.w) / 2 + 0.1 && Math.abs(c.y - y) < (p.h + q.h) / 2 + 0.1) return 'Overlaps another component';
    }
    return null;
  }
  place(partId: string, x: number, y: number, rot = 0): Comp | string {
    const p = part(partId);
    if (!this.canUse(partId)) return 'Not available';
    if (this.s.cash < p.cost && !this.s.sandbox) return 'Not enough cash';
    const err = this.placeCheck(partId, x, y, undefined, rot);
    if (err) return err;
    const c: Comp = { id: this.newId('c'), part: partId, x, y, built: false, paidDay: this.day, st: initState(p) };
    if (rot % 4) c.rot = rot % 4;
    this.assignTag(c, this.world.comps);
    this.world.comps.push(c);
    this.book('Materials', -p.cost);
    this.s.jobs.push({ id: this.newId('j'), kind: 'install', compId: c.id, minutes: p.jobMin, progress: 0, status: 'planned', label: `Install ${p.short}` });
    this.changed();
    return c;
  }
  /** Turn a planned part a quarter turn clockwise: its leads move with it. */
  rotate(id: string): string | null {
    const c = this.comp(id);
    if (!c) return null;
    if (c.built) return 'Built parts cannot be turned in place. Rotate parts while they are still planned (blue), or remove and re-plan this one.';
    return this.movePlanned(id, c.x, c.y, ((c.rot ?? 0) + 1) % 4);
  }
  movePlanned(id: string, x: number, y: number, rot?: number): string | null {
    const c = this.comp(id);
    if (!c || c.built) return 'Only planned (not yet built) parts can be moved';
    const nrot = rot ?? c.rot ?? 0;
    const err = this.placeCheck(c.part, x, y, id, nrot);
    if (err) return err;
    // A longer (or shorter) planned wire costs more (or less): settle the difference.
    const ox = c.x, oy = c.y, orot = c.rot;
    c.x = x;
    c.y = y;
    if (nrot) c.rot = nrot; else delete c.rot;
    const ws = this.world.wires.filter((w) => !w.built && (w.a.c === id || w.b.c === id));
    const diff = ws.reduce((a, w) => a + wireCost(w.gauge, this.wireLength(w.a, w.b)) - (w.paid ?? wireCost(w.gauge, w.length)), 0);
    if (diff > 0 && this.s.cash < diff && !this.s.sandbox) { c.x = ox; c.y = oy; c.rot = orot; return 'Not enough cash for the longer wires'; }
    for (const w of this.world.wires) if (w.a.c === id || w.b.c === id) {
      w.length = this.wireLength(w.a, w.b);
      if (!w.built) w.paid = wireCost(w.gauge, w.length);
    }
    if (Math.abs(diff) > 0.001) this.book('Materials', -diff);
    this.changed();
    return null;
  }
  wireLength(a: TermRef, b: TermRef) {
    const pa = wirePos(this.world, a);
    const pb = wirePos(this.world, b);
    const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
    return Math.max(1, Math.round((d * 1.15 + 0.5) * 2) / 2);
  }
  addWire(a: TermRef, b: TermRef, g: string): Wire | string {
    if (a.c === b.c && a.t === b.t) return 'Same terminal';
    if (!this.comp(a.c) || !this.comp(b.c) || !termDef(this.comp(a.c)!.part, a.t) || !termDef(this.comp(b.c)!.part, b.t)) return 'No such terminal';
    if (this.world.wires.some((w) => !w.removing && ((w.a.c === a.c && w.a.t === a.t && w.b.c === b.c && w.b.t === b.t) || (w.a.c === b.c && w.a.t === b.t && w.b.c === a.c && w.b.t === a.t)))) return 'Already connected';
    if (!this.ch.gauges.includes(g) && !this.s.sandbox) return 'Gauge not stocked';
    const length = this.wireLength(a, b);
    const cost = wireCost(g, length);
    if (this.s.cash < cost && !this.s.sandbox) return 'Not enough cash';
    const w: Wire = { id: this.newId('w'), a, b, gauge: g, length, built: false, tempC: this.env().ambientC, paid: cost, paidDay: this.day };
    this.world.wires.push(w);
    this.book('Materials', -cost);
    this.s.jobs.push({ id: this.newId('j'), kind: 'wire', wireId: w.id, minutes: 6 + length * 0.12, progress: 0, status: 'planned', label: `Run ${gauge(g).label} ${part(this.comp(a.c)!.part).short} ${termDef(this.comp(a.c)!.part, a.t)?.label} → ${part(this.comp(b.c)!.part).short} ${termDef(this.comp(b.c)!.part, b.t)?.label}` });
    this.changed();
    return w;
  }
  /** Delete a planned item (refund) or order removal of a built one. */
  remove(sel: { compId?: string; wireId?: string }) {
    if (sel.wireId) {
      const w = this.wire(sel.wireId);
      if (!w) return;
      if (!w.built) {
        this.book('Materials', w.paid ?? wireCost(w.gauge, w.length), w.paidDay);
        this.world.wires = this.s.world.wires = this.world.wires.filter((x) => x !== w);
        this.s.jobs = this.s.jobs.filter((j) => j.wireId !== w.id);
      } else if (!w.removing) {
        w.removing = true;
        this.addJob('unwire', { wireId: w.id }, 5, `Remove ${gauge(w.gauge).label} wire`);
      }
    } else if (sel.compId) {
      const c = this.comp(sel.compId);
      if (!c || c.fixed) return;
      const p = part(c.part);
      if (!c.built) {
        this.book('Materials', compPart(c).cost, c.paidDay);
        const ws = this.world.wires.filter((w) => w.a.c === c.id || w.b.c === c.id);
        for (const w of ws) this.remove({ wireId: w.id });
        this.world.comps.splice(this.world.comps.indexOf(c), 1);
        this.s.jobs = this.s.jobs.filter((j) => j.compId !== c.id);
      } else if (!c.removing) {
        c.removing = true;
        this.addJob('remove', { compId: c.id }, Math.max(5, p.jobMin * 0.5), `Remove and sell ${p.short} (≈ $${this.resaleValue(c)})`);
      }
    }
    this.sim.world = this.world;
    this.changed();
  }
  addJob(kind: JobKind, ref: { compId?: string; wireId?: string }, minutes: number, label: string, extra: { cat?: string; cost?: number; stKey?: string } = {}) {
    const job: Job = { id: this.newId('j'), kind, ...ref, minutes, progress: 0, status: 'planned', label };
    if (extra.cost) {
      this.book(extra.cat ?? 'Repairs', -extra.cost);
      job.paid = { cat: extra.cat ?? 'Repairs', amount: extra.cost, day: this.day };
    }
    if (extra.stKey) job.stKey = extra.stKey;
    this.s.jobs.push(job);
    this.changed();
    return job;
  }
  // ───────── labels and tags ─────────
  /** Give a part a short unique tag (BAT1, SW2 ...) so players can tell identical parts apart. */
  assignTag(c: Comp, comps: Comp[]) {
    const pre = tagPrefix(c.part);
    const used = new Set(comps.map((x) => x.tag));
    let n = 1;
    while (used.has(`${pre}${n}`)) n++;
    c.tag = `${pre}${n}`;
  }
  /** What the player calls this part: their own label, else its tag. */
  compLabel(c: Comp | undefined) {
    if (!c) return '?';
    return c.name ?? c.tag ?? part(c.part).short;
  }
  termText(r: TermRef) {
    const t = termDef(this.comp(r.c)?.part ?? '', r.t);
    return !t ? r.t : t.label === '•' ? r.t.toUpperCase() : t.label;
  }
  endText(r: TermRef) {
    return `${this.compLabel(this.comp(r.c))} ${this.termText(r)}`;
  }
  wireText(w: Wire) {
    return `${gauge(w.gauge).label}: ${this.endText(w.a)} → ${this.endText(w.b)}`;
  }
  /** Rename a part. An empty name goes back to the automatic tag. */
  setLabel(id: string, text: string) {
    const c = this.comp(id);
    if (!c) return;
    const t = text.replace(/[<>]/g, '').trim().slice(0, 24);
    if (!t || t === c.tag) delete c.name;
    else c.name = t;
    this.changed();
  }
  /** Job description built from current tags and labels, so renames show up everywhere. */
  describeJob(j: Job): { verb: string; text: string } {
    const c = j.compId ? this.comp(j.compId) : undefined;
    const w = j.wireId ? this.wire(j.wireId) : undefined;
    const cname = c ? `${part(c.part).short} ${this.compLabel(c)}` : '';
    switch (j.kind) {
      case 'install': return { verb: 'INSTALL', text: cname || j.label };
      case 'wire': return { verb: 'WIRE', text: w ? this.wireText(w) : j.label };
      case 'unwire': return { verb: 'REMOVE', text: w ? `wire ${this.wireText(w)}` : j.label };
      case 'remove': return { verb: 'REMOVE', text: c ? `${cname} (sell ≈ $${this.resaleValue(c)})` : j.label };
      case 'repair-wire': return { verb: 'REPAIR', text: w ? `wire ${this.wireText(w)}` : j.label };
      case 'retorque': return { verb: 'FIX', text: w ? `Re-torque ${this.wireText(w)}` : j.label };
      default: return { verb: j.kind === 'refuel' ? 'FUEL' : j.kind === 'service' || j.kind === 'clean' ? 'SERVICE' : 'SWAP', text: c ? `${j.label} — ${this.compLabel(c)}` : j.label };
    }
  }
  /** A job can be changed until a worker has started on it. */
  jobEditable(j: Job) {
    return j.status === 'planned' || (j.status === 'queued' && !j.workerId && j.progress === 0);
  }
  /** Cancel a planned (or not-yet-started) job and undo the plan change behind it, with refunds. */
  cancelJob(id: string) {
    const j = this.s.jobs.find((x) => x.id === id);
    if (!j) return;
    if (!this.jobEditable(j)) return this.toast('A worker has already started this job. It can no longer be cancelled.');
    switch (j.kind) {
      case 'install':
        // Cancelling an unbuilt part also cancels the wires planned to it (all refunded).
        if (j.compId) return this.remove({ compId: j.compId });
        break;
      case 'wire':
        if (j.wireId) return this.remove({ wireId: j.wireId });
        break;
      case 'unwire': {
        const w = j.wireId ? this.wire(j.wireId) : undefined;
        if (w) w.removing = false;
        break;
      }
      case 'remove': {
        const c = j.compId ? this.comp(j.compId) : undefined;
        if (c) c.removing = false;
        break;
      }
      case 'repair-wire': {
        const w = j.wireId ? this.wire(j.wireId) : undefined;
        if (w) w.repairing = false;
        break;
      }
    }
    const c = j.compId ? this.comp(j.compId) : undefined;
    if (c && j.stKey) {
      if (j.stKey === 'replacing') c.replacing = false;
      else delete (c.st as Record<string, unknown>)[j.stKey];
    }
    if (j.paid) this.book(j.paid.cat, j.paid.amount, j.paid.day);
    this.s.jobs = this.s.jobs.filter((x) => x !== j);
    this.log(`Cancelled: ${j.label}${j.paid ? ` (refunded $${j.paid.amount.toFixed(0)})` : ''}`, 'info');
    this.changed();
  }
  /** Move a job earlier (-1) or later (+1) among the jobs that have not started. Crews take jobs in list order. */
  moveJob(id: string, dir: -1 | 1) {
    const list = this.s.jobs;
    const i = list.findIndex((x) => x.id === id);
    if (i < 0 || !this.jobEditable(list[i])) return;
    let k = i + dir;
    while (k >= 0 && k < list.length && (!this.jobEditable(list[k]) || list[k].status !== list[i].status)) k += dir;
    if (k < 0 || k >= list.length) return;
    [list[i], list[k]] = [list[k], list[i]];
    this.changed();
  }

  // ───────── operating the system (instant, the owner does it) ─────────
  toggle(id: string) {
    const c = this.comp(id);
    if (!c || !c.built) return;
    const m = part(c.part).model;
    if (c.st.locked) return this.toast('It is locked out. Remove your lock first.');
    if (m === 'breaker' && c.st.blown) {
      c.st.blown = false;
      c.st.on = true;
      c.st.heat = 0;
      this.log(`Reset ${part(c.part).short}`);
    } else if (m === 'genset') {
      c.st.mode = c.st.mode === 'auto' ? 'off' : c.st.mode === 'off' ? 'on' : 'auto';
      if (c.st.mode !== 'off' && c.st.fault && /breaker/i.test(c.st.fault)) c.st.fault = null;
    } else {
      c.st.on = c.st.on === false;
      if (m === 'inverter' && c.st.on && c.st.fault === 'overload') c.st.fault = null;
      if (m === 'battery') this.log(c.st.on ? `Reconnected the ${part(c.part).short} (− lead back on).` : `Lifted the ${part(c.part).short}'s − lead: the circuit is now dead. Lock it so nobody reconnects it while the crew works.`, 'info', { compId: c.id });
    }
    if (part(c.part).id === 'switch') this.s.flags.switchToggles = ((this.s.flags.switchToggles as number) || 0) + 1;
    this.recheckJobs();
    this.changed();
  }
  /** Something was switched while crews are working: they re-test before touching anything. */
  recheckJobs() {
    for (const j of this.s.jobs) if (j.status === 'active' && j.checked) { j.checked = false; j.recheck = true; }
  }
  toggleLock(id: string) {
    const c = this.comp(id);
    if (!c) return;
    const m = part(c.part).model;
    if (!['switch', 'breaker', 'inverter', 'panel120', 'dist240', 'genset', 'battery'].includes(m)) return this.toast(`A ${part(c.part).short} cannot be locked out. Lock the switch, breaker or disconnect that feeds it, or the battery.`);
    if (m === 'battery' && !c.st.locked && c.st.on !== false) return this.toast('A battery has no OFF switch. Select it and click "Disconnect" first (the crew lifts its − lead), then apply your lock.');
    const open = c.st.on === false || (m === 'panel120' || m === 'dist240' ? c.st.main?.closed === false : false) || (m === 'genset' && c.st.mode === 'off');
    if (!c.st.locked && !open) return this.toast(`Switch the ${part(c.part).short} OFF first, then apply your lock.`);
    const holder = c.st.locked && this.s.jobs.find((j) => j.lockedBy === id);
    if (holder) {
      const w = this.s.workers.find((x) => x.id === holder.workerId);
      return this.toast(`${w?.name ?? 'Your crew'} is working on the circuit this lock protects. Their lock stays on until the job is done.`);
    }
    c.st.locked = !c.st.locked;
    if (!c.st.locked) this.recheckJobs();
    this.log(c.st.locked ? `🔒 Locked out ${part(c.part).short}` : `Removed lock from ${part(c.part).short}`, 'info', { compId: id });
    if (c.st.locked) this.learn('lockout-tagout');
    this.changed();
  }
  setRating(id: string, r: number) {
    const c = this.comp(id);
    if (!c) return;
    if (c.built && r === c.st.rating) {
      if (c.st.blown) this.orderReplace(id);
      return;
    }
    if (c.built) {
      if (part(c.part).model === 'fuse') {
        const cost = c.part === 'fuse-t' ? 30 : 3;
        if (!this.afford(cost)) return;
        this.s.jobs.filter((j) => j.compId === id && j.stKey === 'nextRating' && this.jobEditable(j)).forEach((j) => this.cancelJob(j.id));
        this.addJob('replace-fuse', { compId: id }, 5, `Swap fuse to ${r} A`, { cat: 'Materials', cost, stKey: 'nextRating' });
        (c.st as Record<string, unknown>).nextRating = r;
        return;
      }
      if (!this.afford(part(c.part).cost)) return;
      this.s.jobs.filter((j) => j.compId === id && j.stKey === 'nextRating' && this.jobEditable(j)).forEach((j) => this.cancelJob(j.id));
      (c.st as Record<string, unknown>).nextRating = r;
      this.addJob('replace', { compId: id }, 10, `Swap breaker to ${r} A`, { cat: 'Materials', cost: part(c.part).cost, stKey: 'nextRating' });
      return;
    }
    c.st.rating = r;
    this.changed();
  }
  setBranch(id: string, idx: number, patch: { rating?: number; closed?: boolean }) {
    const c = this.comp(id);
    if (!c || !c.st.breakers) return;
    if (c.st.locked && patch.closed !== undefined) return this.toast('Panel is locked out.');
    const b = c.st.breakers[idx];
    if (patch.closed !== undefined) {
      b.closed = patch.closed;
      if (patch.closed) { b.tripped = false; b.heat = 0; }
      this.recheckJobs();
    }
    if (patch.rating !== undefined) {
      if (c.built) {
        this.s.jobs.filter((j) => j.compId === id && j.stKey === `nextBr${idx}` && this.jobEditable(j)).forEach((j) => this.cancelJob(j.id));
        (c.st as Record<string, unknown>)[`nextBr${idx}`] = patch.rating;
        this.addJob('replace', { compId: id }, 15, `Swap breaker #${idx + 1} to ${patch.rating} A`, { stKey: `nextBr${idx}` });
      } else b.rating = patch.rating;
    }
    this.changed();
  }
  /** Choose a value for one of a part's options (resistance, wattage ...). Same rules as a fuse rating:
   *  free to change while planned (price difference settled); a paid swap job once built. */
  setOption(id: string, key: string, v: number) {
    const c = this.comp(id);
    if (!c) return;
    const opt = part(c.part).options?.find((o) => o.key === key);
    if (!opt || !opt.values.includes(v)) return;
    const cur = { ...(c.st.opts ?? {}) };
    if ((cur[key] ?? part(c.part).params[key]) === v && !c.st.nextOpts) return;
    const next = { ...cur, [key]: v };
    const newCost = compPart({ part: c.part, st: { opts: next } }).cost;
    if (!c.built) {
      const diff = newCost - compPart(c).cost;
      if (diff > 0 && !this.afford(diff)) return;
      if (diff) this.book('Materials', -diff, c.paidDay);
      c.st.opts = next;
      this.changed();
      return;
    }
    // Built: one pending swap at a time; a new choice replaces the old order.
    this.s.jobs.filter((j) => j.compId === id && j.stKey === 'nextOpts' && this.jobEditable(j)).forEach((j) => this.cancelJob(j.id));
    if ((c.st.opts?.[key] ?? part(c.part).params[key]) === v) return; // back to what is installed: nothing to do
    if (!this.afford(newCost)) return;
    c.st.nextOpts = next;
    this.addJob('replace', { compId: id }, Math.max(5, part(c.part).jobMin), `Swap to ${compPart({ part: c.part, st: { opts: next } }).short}`, { cat: 'Materials', cost: newCost, stKey: 'nextOpts' });
  }
  setMain(id: string, closed: boolean) {
    const c = this.comp(id);
    if (!c?.st.main) return;
    if (c.st.locked) return this.toast('Panel is locked out.');
    c.st.main.closed = closed;
    if (closed) { c.st.main.tripped = false; c.st.main.heat = 0; }
    this.recheckJobs();
    this.changed();
  }
  setBonded(id: string, v: boolean) {
    const c = this.comp(id);
    if (!c) return;
    if (c.built) {
      this.s.jobs.filter((j) => j.compId === id && j.stKey === 'nextBond' && this.jobEditable(j)).forEach((j) => this.cancelJob(j.id));
      (c.st as Record<string, unknown>).nextBond = v;
      this.addJob('replace', { compId: id }, 10, v ? 'Install bonding jumper' : 'Remove bonding jumper', { stKey: 'nextBond' });
    } else c.st.bonded = v;
    this.changed();
  }
  pullFuse(id: string) {
    const c = this.comp(id);
    if (!c || !c.built) return;
    c.st.pulled = !c.st.pulled;
    this.log(c.st.pulled ? 'Fuse pulled — circuit isolated (keep it in your pocket!)' : 'Fuse reinserted', 'info', { compId: id });
    this.changed();
  }
  toast(msg: string) {
    this.s.flags.toast = msg;
    this.s.flags.toastAt = performance.now();
    this.changed();
  }

  orderReplace(id: string) {
    const c = this.comp(id);
    if (!c) return;
    const p = part(c.part);
    if (part(c.part).model === 'fuse' && c.st.blown) {
      if (this.s.jobs.some((j) => j.compId === id && j.kind === 'replace-fuse')) return this.toast('A fuse replacement is already ordered.');
      if (!this.afford(p.id === 'fuse-t' ? 30 : 3)) return;
      this.addJob('replace-fuse', { compId: id }, 5, `Replace blown fuse`, { cost: p.id === 'fuse-t' ? 30 : 3 });
      return;
    }
    if (c.replacing) return this.toast('A replacement is already ordered.');
    if (!this.afford(p.cost)) return;
    c.replacing = true;
    this.addJob('replace', { compId: id }, p.jobMin, `Replace ${p.short}`, { cost: p.cost, stKey: 'replacing' });
  }
  orderRepair(wireId: string) {
    const w = this.wire(wireId);
    if (!w || w.repairing) return;
    if (!this.afford(wireCost(w.gauge, w.length))) return;
    w.repairing = true;
    this.addJob('repair-wire', { wireId }, 10 + w.length * 0.1, `Replace damaged ${gauge(w.gauge).label} wire`, { cost: wireCost(w.gauge, w.length) });
  }
  orderRetorque(wireId: string) {
    this.addJob('retorque', { wireId }, 12, 'Re-torque connections');
  }
  orderClean() {
    for (const c of this.built().filter((c) => part(c.part).model === 'pv' && (c.st.dirt ?? 0) > 0.02)) this.addJob('clean', { compId: c.id }, 15, `Clean ${part(c.part).short}`);
  }
  orderService(id: string) {
    if (!this.afford(180)) return;
    this.addJob('service', { compId: id }, 120, 'Generator 100-hour service', { cost: 180 });
  }
  orderRefuel(id: string) {
    const c = this.comp(id);
    if (!c) return;
    if (this.s.jobs.some((j) => j.compId === id && j.kind === 'refuel')) return this.toast('A fuel delivery is already ordered.');
    const gal = 30 - (c.st.fuel ?? 0);
    if (gal < 1) return this.toast('The tank is already full.');
    if (!this.afford(gal * this.s.fuelPrice)) return;
    // Billed on delivery, for what actually goes in the tank.
    this.addJob('refuel', { compId: id }, 20, `Deliver diesel (top up the tank)`);
  }

  // ───────── work orders ─────────
  plannedJobs() {
    return this.s.jobs.filter((j) => j.status === 'planned');
  }
  touchedTerms(j: Job): TermRef[] {
    const out: TermRef[] = [];
    if (j.wireId) {
      const w = this.wire(j.wireId);
      if (w) for (const r of [w.a, w.b]) if (this.comp(r.c)?.built) out.push(r);
    } else if (j.compId && ['remove', 'replace', 'replace-fuse'].includes(j.kind)) {
      const c = this.comp(j.compId);
      if (c) for (const t of part(c.part).terminals) if (this.world.wires.some((w) => w.built && ((w.a.c === c.id && w.a.t === t.id) || (w.b.c === c.id && w.b.t === t.id)))) out.push({ c: c.id, t: t.id });
    }
    return out;
  }
  jobLive(j: Job, sol = this.sol): number {
    if (!sol) return 0;
    let v = 0;
    // A battery's own posts can never be de-energized: crews use insulated tools there.
    const terms = this.touchedTerms(j).filter((r) => part(this.comp(r.c)!.part).model !== 'battery');
    for (const r of terms) v = Math.max(v, liveVoltage(sol, r.c, r.t));
    for (let i = 0; i < terms.length; i++)
      for (let k = i + 1; k < terms.length; k++) {
        const a = sol.nodeOf.get(tkey(terms[i].c, terms[i].t));
        const b = sol.nodeOf.get(tkey(terms[k].c, terms[k].t));
        if (a !== undefined && b !== undefined && sol.group[a] === sol.group[b]) v = Math.max(v, Math.abs(sol.v[a] - sol.v[b]));
      }
    return v;
  }
  briefing() {
    const shorts = this.predictedShorts();
    return this.plannedJobs().map((j) => ({ job: j, live: this.jobLive(j), short: !!j.wireId && shorts.has(j.wireId) }));
  }
  /** Simulate the plan as if built; return wires that would carry short-circuit current. */
  predictedShorts(): Set<string> {
    const clone: World = JSON.parse(JSON.stringify(this.world));
    for (const c of clone.comps) c.built = true;
    for (const w of clone.wires) w.built = !w.removing;
    const sol = solveWorld(clone, this.env());
    const out = new Set<string>();
    for (const w of clone.wires) {
      const i = Math.abs(sol.wire.get(w.id)?.i ?? 0);
      if (i > Math.max(80, gauge(w.gauge).ampacity * 4)) out.add(w.id);
    }
    return out;
  }
  dispatch() {
    const p = this.plannedJobs();
    if (!p.length) return;
    for (const j of p) j.status = 'queued';
    this.s.stats.dispatches++;
    if (!this.s.workers.some((w) => w.status !== 'injured')) this.toast('You have no available workers — hire someone in the Crew tab.');
    this.changed();
  }
  jobPos(j: Job) {
    if (j.compId) {
      const c = this.comp(j.compId);
      if (c) return { x: c.x, y: c.y + part(c.part).h / 2 + 0.8 };
    }
    if (j.wireId) {
      const w = this.wire(j.wireId);
      if (w) {
        const a = wirePos(this.world, w.a);
        const b = wirePos(this.world, w.b);
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 0.6 };
      }
    }
    return { ...this.ch.depot };
  }
  jobReady(j: Job) {
    if (j.kind === 'wire') {
      const w = this.wire(j.wireId!);
      if (!w) return false;
      return !!this.comp(w.a.c)?.built && !!this.comp(w.b.c)?.built;
    }
    if (j.kind === 'remove') {
      // wait for other jobs on attached wires first
      return !this.s.jobs.some((o) => o !== j && o.status !== 'planned' && o.kind === 'wire' && (() => { const w = this.wire(o.wireId!); return w && (w.a.c === j.compId || w.b.c === j.compId); })());
    }
    return true;
  }

  // ───────── crew ─────────
  rollCandidates() {
    const used = new Set(this.s.workers.map((w) => w.name));
    const pool = NAMES.filter((n) => !used.has(n));
    const lv: Level[] = ['apprentice', 'journeyman', 'master'];
    this.s.candidates = lv.map((level, k) => ({ name: pool[(k * 3 + this.s.workers.length * 5 + this.day) % pool.length], level }));
  }
  hire(idx: number, free = false) {
    const c = this.s.candidates[idx];
    if (!c) return;
    const fee = free ? 0 : LEVEL_HIRE[c.level];
    if (this.s.cash < fee && !this.s.sandbox) return this.toast('Not enough cash for the hiring bonus.');
    if (fee) this.book('Hiring', -fee);
    const w: Worker = { id: this.newId('k'), name: c.name, level: c.level, wage: LEVEL_WAGE[c.level], x: this.ch.depot.x, y: this.ch.depot.y, status: 'idle', hue: (this.s.workers.length * 97 + 30) % 360, jobsDone: 0, incidents: 0, onClock: false };
    this.s.workers.push(w);
    this.s.flags.hired = ((this.s.flags.hired as number) || 0) + 1;
    this.log(`Hired ${w.name} (${w.level}, $${w.wage}/h)`, 'good');
    this.rollCandidates();
    this.changed();
  }
  dismiss(id: string) {
    const w = this.s.workers.find((x) => x.id === id);
    if (!w || w.status === 'walking' || w.status === 'working') return this.toast('Wait until they finish the current job.');
    this.s.workers = this.s.workers.filter((x) => x !== w);
    this.changed();
  }
  train(id: string) {
    const w = this.s.workers.find((x) => x.id === id);
    if (!w || w.level === 'master' || w.status !== 'idle') return;
    const cost = w.level === 'apprentice' ? 600 : 1500;
    if (this.s.cash < cost && !this.s.sandbox) return this.toast('Not enough cash for training.');
    this.book('Training', -cost);
    w.status = 'training';
    w.until = this.s.t + 1440;
    w.level = w.level === 'apprentice' ? 'journeyman' : 'master';
    w.wage = LEVEL_WAGE[w.level];
    this.log(`${w.name} is at training for a day — will return as a ${w.level}.`, 'good');
    this.changed();
  }

  unlock(partId: string) {
    const p = part(partId);
    if (!p.unlockCost || this.s.unlocked.includes(partId)) return;
    if (this.s.cash < p.unlockCost) return this.toast('Not enough cash to unlock.');
    this.book('Unlocks', -p.unlockCost);
    this.s.unlocked.push(partId);
    this.log(`Unlocked ${p.name}`, 'good');
    this.changed();
  }

  // ───────── inspection & review ─────────
  inspectNow(): Violation[] {
    const v = inspect(this.world, this.sol, { chapter: this.ch.num });
    this.lastViolations = v;
    return v;
  }
  requestInspection() {
    const fee = this.ch.num <= 2 ? 0 : 75;
    if (fee && !this.afford(fee)) return;
    if (fee) this.book('Inspection fees', -fee);
    this.s.flags.lastInspectionT = this.s.t;
    const v = this.inspectNow();
    const hasSystem = this.built().some((c) => part(c.part).model !== 'house') && this.world.wires.some((w) => w.built);
    if (!v.length && hasSystem) {
      this.s.flags.inspectionPassed = true;
      this.s.stats.inspectionsPassed++;
      // Reputation for a clean inspection: once a day (re-inspecting the same work is not news).
      const repUp = this.s.flags.repInspDay !== this.day;
      if (repUp) { this.s.reputation = Math.min(100, this.s.reputation + 5); this.s.flags.repInspDay = this.day; }
      this.popup({ kind: 'inspection', title: '✅ Inspection passed', body: ['The inspector signs the permit card. Every rule they check exists because someone, somewhere, got hurt or lost a building.', repUp ? 'Reputation +5.' : 'Reputation already rose for an inspection today.'], concept: 'code-inspection' });
    } else {
      this.popup({
        kind: 'inspection', title: v.length ? `❌ Inspection: ${v.length} violation${v.length > 1 ? 's' : ''}` : 'Nothing to inspect yet',
        body: v.length ? ['Requested inspections are advisory — no fines this time. A surprise inspection will fine each violation.'] : ['Build something first.'],
        list: v.map((x) => ({ title: x.title, detail: x.detail, ref: x.ref, fine: x.fine })), concept: 'code-inspection',
      });
    }
    this.changed();
  }
  surpriseInspection() {
    const last = (this.s.flags.lastInspectionT as number) ?? -1e9;
    if (this.s.t - last < 1440) return; // inspectors come at most once a day
    this.s.flags.lastInspectionT = this.s.t;
    const v = this.inspectNow();
    // Fines are capped at about two days of revenue so one visit cannot sink the business.
    const rates = this.s.customers.filter((c) => c.active).reduce((a, c) => a + c.rate, 0);
    const raw = v.reduce((a, b) => a + b.fine, 0);
    const fines = Math.min(raw, Math.max(150, rates * 48));
    if (fines) this.book('Fines', -fines);
    if (!v.length) {
      this.book('Rewards', 100);
      this.s.reputation = Math.min(100, this.s.reputation + 4);
    } else this.s.reputation = Math.max(0, this.s.reputation - v.length * 2);
    this.popup({ kind: 'inspection', title: v.length ? `🧾 Surprise inspection — fined $${fines}` : '🧾 Surprise inspection — clean! +$100', body: [v.length ? `The inspector showed up unannounced and wrote you up${raw > fines ? ` (fines capped at $${fines} for a business your size)` : ''}. They will be back within a few days — fix these before then.` : 'Not a single violation. The inspector leaves a good word with your customers.'], list: v.map((x) => ({ title: x.title, detail: x.detail, ref: x.ref, fine: x.fine })), concept: 'code-inspection', severity: v.length ? 'bad' : 'info' });
  }
  /** Engineer review of the PLANNED design: simulate as if built, report predictions. */
  engineerReview() {
    const fee = 25;
    if (this.s.cash < fee && !this.s.sandbox) return this.toast('Not enough cash.');
    this.book('Engineering', -fee);
    const clone: World = JSON.parse(JSON.stringify(this.world));
    for (const c of clone.comps) if (!c.removing) c.built = true;
    clone.comps = clone.comps.filter((c) => !c.removing);
    for (const w of clone.wires) w.built = !w.removing;
    clone.wires = clone.wires.filter((w) => !w.removing);
    const env = this.env();
    const sol = solveWorld(clone, env);
    const items: { title: string; detail: string; ref?: string }[] = [];
    for (const w of clone.wires) {
      const r = sol.wire.get(w.id);
      if (!r) continue;
      const amp = gauge(w.gauge).ampacity;
      if (Math.abs(r.i) > amp) items.push({ title: `Overloaded wire: ${Math.abs(r.i).toFixed(0)} A on ${gauge(w.gauge).label}`, detail: Math.abs(r.i) > 200 ? 'That is a SHORT CIRCUIT — a + and − (or hot and neutral) are connected with nothing in between.' : `Rated ${amp} A. It will overheat.` });
    }
    for (const c of clone.comps) {
      const r = sol.comp.get(c.id);
      if (!r) continue;
      const p = part(c.part);
      if (/rever|BACKWARDS|REVERSED/i.test(r.status)) items.push({ title: `${p.short}: reverse polarity`, detail: r.status });
      if (p.model === 'inverter' && r.v < -1) items.push({ title: 'Inverter DC input reversed — it would be destroyed', detail: 'Swap DC+ and DC−.' });
      if (p.model === 'cc' && r.v < -1) items.push({ title: 'Charge controller battery reversed — it would be destroyed', detail: 'Swap B+ and B−.' });
      if (p.model === 'load' && /OVER-VOLTAGE/.test(r.status)) items.push({ title: `${p.short} would see over-voltage`, detail: r.status });
      if (p.model === 'led' && r.i > 0.05) items.push({ title: 'LED would burn out', detail: `${(r.i * 1000).toFixed(0)} mA — add a series resistor.` });
      if (p.model === 'resistor' && r.p > 0.5) items.push({ title: `${p.short} would overheat`, detail: `${r.p.toFixed(2)} W on a ½ W part.` });
    }
    if (sol.dcOnAc.length) items.push({ title: 'DC source connected to the AC side', detail: 'An inverter output would be back-fed with DC.' });
    if (sol.acParallel.length) items.push({ title: 'Two AC sources tied together', detail: 'Their hot wires are joined. Use a transfer switch.' });
    const v = inspect(clone, sol, { chapter: this.ch.num });
    for (const x of v) items.push({ title: x.title, detail: x.detail, ref: x.ref });
    this.popup({ kind: 'inspection', title: items.length ? `📐 Engineer's review: ${items.length} concern${items.length > 1 ? 's' : ''}` : '📐 Engineer\'s review: design looks good', body: ['The engineer simulated your planned design as if it were built right now (current time of day and weather).'], list: items.slice(0, 14) });
  }
  advice() {
    return this.sol ? advise(this.world, this.sol) : [];
  }

  // ───────── metering (for objectives) ─────────
  meterVoltage(a: TermRef, b: TermRef): number | null {
    if (!this.sol) return null;
    const na = this.sol.nodeOf.get(tkey(a.c, a.t));
    const nb = this.sol.nodeOf.get(tkey(b.c, b.t));
    if (na === undefined || nb === undefined) return null;
    const v = this.sol.v[na] - this.sol.v[nb];
    if (Math.abs(v) > 1) this.s.flags.meterV = true;
    this.learn('multimeter');
    return v;
  }
  meterCurrent(wireId: string): number | null {
    const r = this.sol?.wire.get(wireId);
    if (!r) return null;
    if (Math.abs(r.i) > 0.05) this.s.flags.meterI = true;
    this.learn('multimeter');
    return r.i;
  }

  // ───────── main loop ─────────
  get speed() { return SPEEDS[this.speedIdx]; }
  tick(realDt: number) {
    const blocking = this.s.pendingPopups.length > 0;
    if (!this.speed || blocking) {
      this.sol = this.sim.solve(this.env());
    } else {
      let dt = Math.min(realDt, 0.1) * this.speed;
      while (dt > 1e-9) {
        const h = Math.min(dt, 1.5);
        this.step(h);
        dt -= h;
      }
    }
    // Objectives are checked even while paused or reading a popup: things the player does
    // with the clock stopped (an inspection, a meter reading, flipping a switch) still count.
    this.objTimer += realDt;
    if (this.objTimer > 0.25) {
      this.objTimer = 0;
      this.checkObjective();
    }
  }

  step(h: number) {
    const env = this.env();
    const dayBefore = this.day;
    this.sol = this.sim.advance(env, h);
    this.s.t += h;
    if (this.day !== dayBefore) this.newDay();
    const kwh = (this.sol.flows.purchasedW * h) / 60000;
    if (kwh > 0) this.book('Shore power', -kwh * SHORE_TARIFF);
    this.handleSimEvents();
    this.updateWorkers(h);
    this.updateCustomers(h);
    this.updateFires(h);
    this.ch.objectives[this.s.objectiveIdx]?.track?.(this, h);
    tickScheduled(this);
    if (this.s.t >= this.s.nextEventAt) {
      this.s.nextEventAt = this.s.t + (8 + Math.random() * 16) * 60 / (this.ch.eventRate || 1);
      if (this.ch.events.length && this.s.objectiveIdx >= (this.ch.eventsFrom ?? 0)) rollEvent(this);
    }
    if (this.s.weather.kind !== 'clear' && this.s.t > this.s.weather.until) {
      this.log(`Weather cleared.`, 'info');
      this.s.weather = { kind: 'clear', until: 0 };
    }
    if (this.s.weather.kind === 'storm' && Math.random() < (h / 60) * 0.35) lightningStrike(this);
    if (this.s.cash < 0 && !this.s.flags.brokeWarned && !this.s.sandbox) {
      this.s.flags.brokeWarned = true;
      const room = this.loanRoom();
      this.popup({ kind: 'finance', severity: 'warn', title: 'You are in the red', body: ['Your cash balance is below zero. The system keeps running and wages are still paid, but you cannot buy parts or order repairs until you are back above zero.', BROKE_HELP, room > 0 ? `The bank will lend you up to $${room} right now at ${(LOAN_RATE * 100).toFixed(0)}% interest per day.` : 'The bank will not lend you more right now.'], actions: room > 0 ? [{ id: 'loan', label: `Borrow $${Math.min(room, Math.round(-this.s.cash + 100))}`, primary: true }] : [] });
    }
    if (this.s.cash >= 0) this.s.flags.brokeWarned = false;
    this.checkChassis(h);
  }

  newDay() {
    const prev = this.s.ledger[this.s.ledger.length - 1];
    const net = netOf(prev.items);
    this.log(`── Day ${this.day + 1} begins. Yesterday: ${net >= 0 ? '+' : ''}$${net.toFixed(0)} ──`, net >= 0 ? 'good' : 'warn');
    this.s.flags[`dayNet${prev.day}`] = net;
    this.s.ledger.push({ day: this.day, items: {} });
    if (this.s.ledger.length > 30) this.s.ledger.shift();
    for (const c of this.s.customers) c.earnedToday = 0;
    if (this.day % 2 === 0) this.rollCandidates();
    // Bank interest, and the insolvency check.
    if (this.s.loan && this.s.loan.balance > 0 && !this.s.restructured) {
      const interest = Math.round(this.s.loan.balance * LOAN_RATE * 100) / 100;
      this.s.loan.balance += interest;
      this.log(`Loan interest: $${interest.toFixed(2)} added (owed $${Math.round(this.s.loan.balance)}).`, 'info');
    }
    if (this.s.sandbox) return;
    if (this.s.cash < 0 && this.loanRoom() < -this.s.cash) this.s.insolventDays = (this.s.insolventDays ?? 0) + 1;
    else this.s.insolventDays = 0;
    if ((this.s.insolventDays ?? 0) >= 2) {
      this.s.insolventDays = 0;
      this.popup({
        kind: 'finance', severity: 'critical', title: 'Insolvent',
        body: [`You have been in the red for two days with no credit left (cash $${Math.round(this.s.cash)}, loan $${Math.round(this.s.loan?.balance ?? 0)}).`, 'Options: keep going and sell equipment or run service calls to climb out; restructure (the overdraft is written off and loan interest stops, but the loan must still be repaid, the bank closes your credit line, reputation drops by 30 and this chapter can earn at most one star); or restart the chapter from the menu.'],
        actions: [{ id: 'restructure', label: 'Restructure debt' }, { id: 'menu', label: 'Chapters menu' }],
      });
    }
  }

  handleSimEvents() {
    const evs = this.sim.events.splice(0);
    for (const e of evs) this.onSimEvent(e);
  }
  onSimEvent(e: SimEvent) {
    const sev = e.severity === 'critical' ? 'critical' : e.severity === 'bad' ? 'bad' : e.severity === 'warn' ? 'warn' : 'info';
    this.log(`${e.title}`, sev, { compId: e.compId, wireId: e.wireId });
    const key = e.code ?? e.title;
    const firstTime = !this.s.seenCodes.includes(key);
    if (firstTime) this.s.seenCodes.push(key);
    if (e.code === 'fire' || e.kind === 'explosion') {
      const pos = e.wireId ? (() => { const w = this.wire(e.wireId!)!; const a = wirePos(this.world, w.a); const b = wirePos(this.world, w.b); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; })() : (() => { const c = this.comp(e.compId!)!; return { x: c.x, y: c.y }; })();
      this.startFire(pos.x, pos.y, e.kind === 'fire');
      const cost = this.penalty(e.kind === 'fire' ? 2500 : 1500);
      this.book('Fire & damage', -cost);
      this.s.reputation = Math.max(0, this.s.reputation - 12);
      this.s.stats.fires++;
      this.popup({ kind: 'incident', severity: 'critical', title: '🔥 ' + e.title, body: [e.msg, `Fire department call-out and damage: −$${cost}. Reputation −12.`], concept: e.concept, cost });
      if (this.speedIdx > 1) this.speedIdx = 1;
      return;
    }
    if (e.kind === 'damage' && e.severity !== 'info') {
      this.popup({ kind: 'incident', severity: e.severity, title: '⚠️ ' + e.title, body: [e.msg, 'Order a replacement from the inspector panel once the cause is fixed.'], concept: e.concept });
      return;
    }
    if (firstTime && e.concept && (e.kind === 'trip' || e.kind === 'blow' || e.kind === 'warn' || e.kind === 'bms')) {
      this.popup({ kind: 'lesson', severity: e.severity, title: e.title, body: [e.msg], concept: e.concept });
    }
  }

  startFire(x: number, y: number, big: boolean) {
    const f = { id: this.newId('f'), x, y, started: this.s.t, until: this.s.t + (big ? 20 : 10), big };
    this.s.fires.push(f);
    const R = big ? 4 : 2.5;
    for (const c of this.world.comps) {
      if (!c.built || c.fixed) continue;
      if (Math.hypot(c.x - x, c.y - y) < R + part(c.part).w / 2 && part(c.part).model !== 'rod') {
        if (!c.st.damaged) c.st.damaged = 'Fire damage';
      }
    }
    for (const w of this.world.wires) {
      if (!w.built || w.damaged) continue;
      const a = wirePos(this.world, w.a);
      const b = wirePos(this.world, w.b);
      if (Math.hypot((a.x + b.x) / 2 - x, (a.y + b.y) / 2 - y) < R) w.damaged = 'Burned';
    }
    for (const k of this.s.workers) {
      if ((k.status === 'working' || k.status === 'walking') && Math.hypot(k.x - x, k.y - y) < 7) this.injure(k, 'burn', 0);
    }
    for (const c of this.s.customers) {
      if (c.zone && this.inZone({ x, y }, c.zone)) c.satisfaction = Math.max(0, c.satisfaction - 40);
      if (c.houseId) {
        const h = this.comp(c.houseId);
        if (h && Math.hypot(h.x - x, h.y - y) < 20) c.satisfaction = Math.max(0, c.satisfaction - 40);
      }
    }
  }
  updateFires(_h: number) {
    this.s.fires = this.s.fires.filter((f) => f.until > this.s.t);
  }

  /** Energised metal cases shock occupants after a while. */
  checkChassis(h: number) {
    if (!this.sol) return;
    for (const c of this.world.comps) {
      if (!c.built || !part(c.part).chassis) continue;
      const n = this.sol.nodeOf.get(`${c.id}.G`);
      if (n === undefined) continue;
      const v = Math.abs(this.sol.v[n]);
      if (v < 50) continue;
      if (!this.s.flags[`chassisWarn${c.id}`]) {
        this.s.flags[`chassisWarn${c.id}`] = true;
        this.log(`⚡ ${part(c.part).short}: the metal case is at ${v.toFixed(0)} V!`, 'critical', { compId: c.id });
      }
      if (Math.random() < (h / 60) * 0.25) {
        const cost = this.penalty(6000);
        this.book('Liability', -cost);
        this.s.reputation = Math.max(0, this.s.reputation - 20);
        for (const cu of this.s.customers) cu.satisfaction = Math.max(0, cu.satisfaction - 30);
        c.st.chassisFault = false;
        c.st.damaged = 'Pulled from service after shock';
        this.popup({ kind: 'incident', severity: 'critical', title: '⚡ A customer was shocked', body: [`Someone touched the ${part(c.part).short} and got a ${v.toFixed(0)} V shock. Its hot wire had faulted to the metal case, and nothing carried that fault current away to trip the breaker.`, 'An equipment-grounding conductor from the case back to the bonded neutral would have turned this into an instant breaker trip instead of a shock.', `Liability claim: −$${cost}. Reputation −20.`], concept: 'ground-fault', cost });
        this.speedIdx = Math.min(this.speedIdx, 1);
      }
    }
  }

  // ───────── workers ─────────
  updateWorkers(h: number) {
    for (const w of this.s.workers) {
      if (w.status === 'contract') {
        this.book('Labor', -(w.wage * h) / 60);
        if (this.s.t >= (w.until ?? 0)) {
          w.status = 'idle';
          w.x = this.ch.depot.x;
          w.y = this.ch.depot.y;
          this.book('Contract work', CONTRACT_PAY[w.level]);
          this.log(`${w.name} is back from the service call: +$${CONTRACT_PAY[w.level]}.`, 'good');
        }
        continue;
      }
      if (w.status === 'injured' || w.status === 'training') {
        if (this.s.t >= (w.until ?? 0)) {
          w.status = 'idle';
          w.x = this.ch.depot.x;
          w.y = this.ch.depot.y;
          this.log(`${w.name} is back at work.`, 'good');
        }
        continue;
      }
      let job = w.jobId ? this.s.jobs.find((j) => j.id === w.jobId) : undefined;
      if (w.jobId && !job) w.jobId = undefined;
      if (!job) {
        job = this.s.jobs.find((j) => j.status === 'queued' && !j.workerId && this.jobReady(j));
        if (job) {
          job.status = 'active';
          job.workerId = w.id;
          job.checked = false;
          w.jobId = job.id;
          w.status = 'walking';
        }
      }
      const target = job ? this.jobPos(job) : this.ch.depot;
      const dx = target.x - w.x;
      const dy = target.y - w.y;
      const d = Math.hypot(dx, dy);
      const stepFt = WALK_FT_PER_MIN * h;
      let left = h;
      if (d > 0.3) {
        w.status = 'walking';
        const k = Math.min(1, stepFt / d);
        w.x += dx * k;
        w.y += dy * k;
        left = h * Math.max(0, 1 - d / Math.max(stepFt, 1e-9));
        w.onClock = true;
      } else if (!job) {
        w.status = 'idle';
        w.onClock = false;
      }
      if (w.onClock) this.book('Labor', -(w.wage * h) / 60);
      if (!job || d > 0.3) continue;
      w.status = 'working';
      if (!job.checked) {
        job.checked = true;
        const re = !!job.recheck;
        job.recheck = false;
        if (!this.hazardCheck(w, job, re)) continue;
      }
      job.progress += left / (job.minutes * LEVEL_SPEED[w.level]);
      if (job.progress >= 1) {
        this.completeJob(job, w);
        w.jobId = undefined;
        w.jobsDone++;
      }
    }
  }

  /** Returns false if the worker was hurt. */
  hazardCheck(w: Worker, job: Job, recheck = false): boolean {
    if (job.kind === 'service') {
      const g = this.comp(job.compId!);
      if (g?.st.running) {
        if (Math.random() < 0.4) {
          this.injure(w, 'mechanical', 0, 'The generator was running (auto mode started it). Shut it OFF and lock it before servicing.');
          return false;
        }
      }
      return true;
    }
    const terms = this.touchedTerms(job);
    if (!terms.length || !this.sol) return true;
    let live = this.jobLive(job);
    let hasBattery = false;
    const groupHasBattery = () => {
      for (const r of terms) {
        const n = this.sol!.nodeOf.get(tkey(r.c, r.t));
        if (n === undefined) continue;
        const g = this.sol!.groupInfo[this.sol!.group[n]];
        if (g) for (const id of g.dcSources) if (part(this.comp(id)!.part).model === 'battery') hasBattery = true;
      }
    };
    groupHasBattery();
    if (live < 6) {
      // Was it isolated by an open device? Is that device locked?
      const env = this.env();
      const opened = this.world.comps.filter((c) => {
        if (!c.built || c.st.damaged) return false;
        const m = part(c.part).model;
        return (['switch', 'breaker', 'battery'].includes(m) && c.st.on === false) || (m === 'inverter' && c.st.on === false) || ((m === 'panel120' || m === 'dist240') && (c.st.main?.closed === false || c.st.breakers?.some((b) => !b.closed))) || (m === 'genset' && c.st.mode === 'off');
      });
      for (const dev of opened) {
        const snap = JSON.stringify(dev.st);
        const m = part(dev.part).model;
        if (m === 'panel120' || m === 'dist240') { dev.st.main!.closed = true; dev.st.breakers!.forEach((b) => (b.closed = true)); }
        else if (m === 'genset') dev.st.mode = 'on';
        else dev.st.on = true;
        const hyp = solveWorld(this.world, env, { includePlanned: false });
        const v = this.jobLive(job, hyp);
        dev.st = JSON.parse(snap);
        if (v < 6) continue;
        if (dev.st.locked) {
          job.lockedBy = dev.id;
          this.s.flags.lotoSafe = true;
          this.s.stats.shocksAvoided++;
          if (!this.s.flags.lotoPraised) {
            this.s.flags.lotoPraised = true;
            this.popup({ kind: 'lesson', title: '🔒 Proper lockout/tagout', body: [`${w.name} tested before touching: 0 V. The ${part(dev.part).short} is open AND carries your padlock, so nobody can switch it back on while the work is in progress.`, 'That is how electricians go home every night.'], concept: 'lockout-tagout' });
          }
          continue;
        }
        if (!recheck && Math.random() < 0.18) {
          if (m === 'panel120' || m === 'dist240') { dev.st.main!.closed = true; dev.st.breakers!.forEach((b) => { b.closed = true; b.tripped = false; }); }
          else if (m === 'genset') dev.st.mode = 'auto';
          else dev.st.on = true;
          this.sol = this.sim.solve(env);
          live = this.jobLive(job);
          this.log(`Someone switched the ${part(dev.part).short} ON while ${w.name} was working on its circuit!`, 'critical', { compId: dev.id });
          groupHasBattery();
          if (live >= 50) return this.liveWork(w, job, live, hasBattery, `The ${part(dev.part).short} was OFF, but not LOCKED. Someone saw it off, assumed it should be on, and switched it on, energizing the circuit under ${w.name}'s hands. Anything that can feed the circuit gets locked off, even if it has never been on.`);
          return true;
        } else if (!this.s.flags[`unlockWarn`]) {
          this.s.flags.unlockWarn = true;
          this.log(`${part(dev.part).short} is off but NOT locked. Anyone could turn it back on. Use the 🔒 Lock tool.`, 'warn', { compId: dev.id });
        }
      }
      return true;
    }
    if (recheck && live >= 50) this.log(`Something was switched on while ${w.name} was working — the circuit is LIVE now!`, 'critical');
    if (live >= 50) return this.liveWork(w, job, live, hasBattery);
    if (!this.s.seenCodes.includes('lowvlive')) {
      this.s.seenCodes.push('lowvlive');
      this.log(`ℹ ${w.name} is working on a live ${live.toFixed(0)} V circuit. Below 50 V there is no shock hazard — but if a connection creates a SHORT, the arc happens right at their hands.`, 'warn');
    }
    return true;
  }

  liveWork(w: Worker, job: Job, live: number, hasBattery: boolean, why?: string): boolean {
    this.s.flags.liveWork = ((this.s.flags.liveWork as number) || 0) + 1;
    let acLive = false;
    for (const r of this.touchedTerms(job)) {
      const n = this.sol?.nodeOf.get(tkey(r.c, r.t));
      const g = n === undefined ? undefined : this.sol!.groupInfo[this.sol!.group[n]];
      if (g?.acSources.size) acLive = true;
    }
    const risk = LIVE_RISK[w.level] * (live >= 50 ? (!acLive && live < 100 ? 0.3 : 1) : hasBattery ? 0.6 : 0.1);
    this.log(`⚠ ${w.name} is working on an ENERGIZED circuit (${live.toFixed(0)} V)`, 'warn');
    if (Math.random() < risk) {
      this.injure(w, live >= 50 ? 'shock' : 'arc', live, why);
      return false;
    }
    if (!this.s.seenCodes.includes('livework')) {
      this.s.seenCodes.push('livework');
      this.popup({ kind: 'lesson', severity: 'warn', title: '⚠ Worked live — and got lucky', body: [`${w.name} connected to a circuit carrying ${live.toFixed(0)} V. ${live >= 50 ? 'At 50 V and above, current can pass through a body.' : 'At 12 V there is no shock hazard, but a dropped wrench or a ring across battery terminals carries hundreds of amps — instant burns.'}`, 'Next time: open the disconnect (or pull the fuse), LOCK it with the 🔒 tool, then dispatch. The briefing screen shows which jobs are live.'], concept: live >= 50 ? 'shock-thresholds' : 'arc-flash' });
    }
    return true;
  }

  injure(w: Worker, kind: 'shock' | 'arc' | 'burn' | 'mechanical', v: number, why?: string) {
    const costs = { shock: v >= 200 ? 7000 : 4000, arc: 1200, burn: 2000, mechanical: 1500 };
    const days = { shock: v >= 200 ? 7 : 4, arc: 1, burn: 3, mechanical: 2 };
    const cost = this.penalty(costs[kind]);
    w.status = 'injured';
    w.until = this.s.t + days[kind] * 1440;
    w.incidents++;
    w.x = this.ch.depot.x;
    w.y = this.ch.depot.y;
    const job = this.s.jobs.find((j) => j.id === w.jobId);
    if (job) { job.status = 'queued'; job.workerId = undefined; job.checked = false; job.lockedBy = undefined; }
    w.jobId = undefined;
    this.book("Workers' comp", -cost);
    this.s.reputation = Math.max(0, this.s.reputation - 10);
    this.s.stats.injuries++;
    const titles = { shock: `⚡ ${w.name} was shocked`, arc: `💥 ${w.name} burned by a battery short`, burn: `🔥 ${w.name} burned in a fire`, mechanical: `🩹 ${w.name} hurt servicing a running engine` };
    const body: string[] = [];
    if (why) body.push(why);
    if (kind === 'shock') body.push(`They touched a conductor at ${v.toFixed(0)} V. Current flowed through their body. They will recover, but they are out for ${days.shock} days.`);
    if (kind === 'arc') body.push(`Low voltage cannot shock you, but a short circuit releases hundreds of amps in a flash of molten metal. Burns to the hands and face. Out for 1 day.`);
    if (kind === 'burn') body.push(`They were working within a few feet when the fire started. Out for 3 days.`);
    body.push(`Workers' compensation claim: −$${cost.toLocaleString()}. Reputation −10.`);
    body.push('Lockout/tagout: switch OFF → LOCK it → verify 0 V with a meter → then work.');
    this.popup({ kind: 'incident', severity: 'critical', title: titles[kind], body, concept: kind === 'shock' ? 'shock-thresholds' : kind === 'arc' ? 'arc-flash' : 'lockout-tagout', cost });
    this.speedIdx = Math.min(this.speedIdx, 1);
  }

  completeJob(job: Job, w: Worker) {
    this.s.jobs = this.s.jobs.filter((j) => j !== job);
    const env = this.env();
    switch (job.kind) {
      case 'install': {
        const c = this.comp(job.compId!);
        if (c) { c.built = true; resetScratch(this.world, c.id); }
        break;
      }
      case 'wire': {
        const wr = this.wire(job.wireId!);
        if (!wr) break;
        wr.built = true;
        wr.tempC = env.ambientC;
        if (Math.random() < LOOSE_CHANCE[w.level]) wr.loose = 0.03 + Math.random() * 0.12;
        this.installOrderCheck(wr);
        this.shortCheck(wr, w);
        break;
      }
      case 'unwire': {
        const wr = this.wire(job.wireId!);
        if (wr) this.book('Equipment sales', this.scrapValue(wr));
        this.world.wires.splice(this.world.wires.findIndex((x) => x.id === job.wireId), 1);
        break;
      }
      case 'remove': {
        const c = this.comp(job.compId!);
        if (!c) break;
        this.world.wires = this.s.world.wires = this.world.wires.filter((x) => x.a.c !== c.id && x.b.c !== c.id);
        this.s.jobs = this.s.jobs.filter((j) => !(j.wireId && !this.wire(j.wireId)));
        const value = this.resaleValue(c);
        this.world.comps.splice(this.world.comps.indexOf(c), 1);
        if (value) { this.book('Equipment sales', value); this.log(`Sold the used ${part(c.part).short} for $${value}.`, 'good'); }
        break;
      }
      case 'replace': {
        const c = this.comp(job.compId!);
        if (!c) break;
        const st = c.st as Record<string, unknown>;
        if (c.replacing) {
          const keep = { rating: c.st.rating, on: c.st.on, bonded: c.st.bonded, breakers: c.st.breakers, main: c.st.main, mode: c.st.mode, locked: c.st.locked, fuel: c.st.fuel };
          c.st = { ...initState(part(c.part)), ...Object.fromEntries(Object.entries(keep).filter(([, v]) => v !== undefined)) };
          c.replacing = false;
          resetScratch(this.world, c.id);
          if (c.st.breakers) c.st.breakers.forEach((b) => { b.tripped = false; b.heat = 0; });
        }
        if (st.nextRating !== undefined) { c.st.rating = st.nextRating as number; c.st.blown = false; c.st.heat = 0; delete st.nextRating; }
        if (st.nextBond !== undefined) { c.st.bonded = st.nextBond as boolean; delete st.nextBond; }
        if (c.st.nextOpts) { c.st.opts = c.st.nextOpts; delete c.st.nextOpts; c.st.damaged = null; resetScratch(this.world, c.id); }
        for (let k = 0; k < 4; k++) if (st[`nextBr${k}`] !== undefined && c.st.breakers?.[k]) { c.st.breakers[k].rating = st[`nextBr${k}`] as number; delete st[`nextBr${k}`]; }
        break;
      }
      case 'replace-fuse': {
        const c = this.comp(job.compId!);
        if (!c) break;
        const st = c.st as Record<string, unknown>;
        c.st.blown = false;
        c.st.heat = 0;
        if (st.nextRating !== undefined) { c.st.rating = st.nextRating as number; delete st.nextRating; }
        break;
      }
      case 'repair-wire': {
        const wr = this.wire(job.wireId!);
        if (wr) { wr.damaged = null; wr.ins = 0; wr.loose = 0; wr.repairing = false; wr.tempC = env.ambientC; }
        break;
      }
      case 'retorque': {
        const wr = this.wire(job.wireId!);
        if (wr) {
          const was = wr.loose ?? 0;
          wr.loose = 0;
          this.log(was > 0.02 ? `Found and tightened a loose lug (${(was * 1000).toFixed(0)} mΩ extra).` : 'Connections were already tight.', was > 0.02 ? 'good' : 'info', { wireId: wr.id });
        }
        break;
      }
      case 'clean': {
        const c = this.comp(job.compId!);
        if (c) c.st.dirt = 0;
        break;
      }
      case 'service': {
        const c = this.comp(job.compId!);
        if (c) { c.st.sinceService = 0; if (c.st.fault && /Engine/.test(c.st.fault)) c.st.fault = null; }
        break;
      }
      case 'refuel': {
        const c = this.comp(job.compId!);
        if (c) {
          const gal = Math.max(0, 30 - (c.st.fuel ?? 0));
          this.book('Fuel', -gal * this.s.fuelPrice);
          c.st.fuel = 30;
          if (c.st.fault === 'Out of fuel') c.st.fault = null;
        }
        break;
      }
    }
    this.sim.world = this.world;
    this.sol = this.sim.solve(env);
    this.changed();
  }

  /** The worker who lands the conductor that completes a short circuit is standing in the arc. */
  shortCheck(wr: Wire, w: Worker) {
    const sol = this.sim.solve(this.env());
    const i = Math.abs(sol.wire.get(wr.id)?.i ?? 0);
    if (i < Math.max(80, gauge(wr.gauge).ampacity * 4)) return;
    const risk = { apprentice: 0.6, journeyman: 0.4, master: 0.25 }[w.level];
    if (Math.random() < risk) this.injure(w, 'arc', i, `The last connection ${w.name} made completed a SHORT CIRCUIT: about ${i.toFixed(0)} A flashed through the lug as it touched. The plan had + and − (or hot and neutral) joined with no load between them. The Engineer's review would have caught it.`);
    else this.log(`💥 BANG — ${w.name} closed a short circuit (${i.toFixed(0)} A) and jumped back unhurt.`, 'critical', { wireId: wr.id });
  }

  installOrderCheck(w: Wire) {
    for (const ref of [w.a, w.b]) {
      const c = this.comp(ref.c);
      if (!c || part(c.part).model !== 'cc' || !['pvp', 'pvn'].includes(ref.t)) continue;
      const sol = this.sim.solve(this.env());
      const r = sol.comp.get(c.id);
      const vpv = (r?.extra.vpv as number) ?? 0;
      if (r && /No battery/.test(r.status) && Math.abs(vpv) > 5) {
        this.s.flags.orderMistake = true;
        // An auto 12/24 V controller woken by PV guesses the system voltage from it. High PV
        // voltage reads as a 24 V system, and a 12 V battery is then refused until power-cycled.
        if (part(c.part).params.type === 'mppt' && !part(c.part).params.vSys && vpv > 30) {
          c.st.vSys = 24;
          c.st.vSysFromPv = true;
          this.popup({ kind: 'incident', severity: 'warn', title: '⚠️ Controller guessed the wrong system voltage', body: [`The solar panels were connected while the controller had no battery. It woke up on panel power, saw ${vpv.toFixed(0)} V, and decided this is a 24 V system. A 12 V battery connected now will be refused.`, 'To recover: disconnect the PV and the battery, then connect the BATTERY first, then the PV. Following the manual\'s sequence is code (NEC 110.3(B)).'], concept: 'install-sequence' });
        } else {
          this.popup({ kind: 'lesson', severity: 'warn', title: 'Wrong install sequence', body: ['The PV was connected before the battery. This controller survived, but many do not. Battery first, then PV.'], concept: 'install-sequence' });
        }
      }
    }
  }

  // ───────── customers ─────────
  addCustomer(def: Omit<Customer, 'active' | 'satisfaction' | 'quality' | 'outage' | 'outageCount' | 'servedMin' | 'totalMin' | 'earnedToday'> & { active?: boolean }) {
    this.s.customers.push({ active: false, satisfaction: 75, quality: 0, outage: false, outageCount: 0, servedMin: 0, totalMin: 0, earnedToday: 0, ...def });
  }
  customerQuality(c: Customer): number {
    if (c.houseId) {
      const r = this.reading(c.houseId);
      if (!r) return 0;
      return r.ok ? 1 : Math.max(0, Math.min(0.9, r.level));
    }
    let need = 0;
    let got = 0;
    const env = this.env();
    for (const ex of c.expects ?? []) {
      const comps = this.world.comps.filter((x) => x.built && x.part === ex.part && (!c.zone || this.inZone(x, c.zone)));
      const p = part(ex.part);
      for (let k = 0; k < ex.count; k++) {
        const comp = comps[k];
        const sched = p.params.sched as string;
        if (!comp) {
          const phaseOk = sched === 'fridge' ? (env.t % 60) < 24 : true;
          if (scheduleNow(sched, env) && phaseOk) need++;
          continue;
        }
        const r = this.reading(comp.id);
        if (!r || !r.demand) continue;
        need++;
        if (r.ok) got++;
        else if (Math.abs(r.v) > (p.params.vNom as number) * 0.75 && !/BACK|Reverse|BROKEN|Needs/.test(r.status)) got += 0.5;
      }
    }
    return need === 0 ? 1 : got / need;
  }
  updateCustomers(h: number) {
    for (const c of this.s.customers) {
      if (!c.active) {
        if (c.activeFrom && this.s.objectivesDone.includes(c.activeFrom)) {
          c.active = true;
          this.log(`📝 ${c.name} signed a contract: $${c.rate}/h while their power is good.`, 'good');
        } else if (c.houseId && !c.activeFrom && this.reading(c.houseId)?.ok) {
          c.active = true;
          this.log(`📝 ${c.name} is connected and paying $${c.rate}/h.`, 'good');
        }
        if (!c.active) continue;
      }
      const q = this.customerQuality(c);
      c.quality = q;
      c.totalMin += h;
      const paused = !!c.pausedUntil && this.s.t < c.pausedUntil;
      if (q >= 0.95) {
        c.servedMin += h;
        c.satisfaction = Math.min(100, c.satisfaction + h * 0.02);
      } else if (q >= 0.5) c.satisfaction = Math.max(0, c.satisfaction - h * 0.06);
      else c.satisfaction = Math.max(0, c.satisfaction - h * 0.2);
      const pay = (c.rate * q * h) / 60 * (q >= 0.95 ? 1 : 0.5);
      if (pay > 0 && !paused) {
        this.book('Revenue', pay);
        c.earnedToday += pay;
      }
      if (q < 0.5 && !c.outage) {
        c.outage = true;
        c.outageCount++;
        this.s.stats.outages++;
        if (this.s.t - (c.lastCredit ?? -1e9) >= 30) {
          c.lastCredit = this.s.t;
          this.book('Outage credits', -c.outagePenalty);
          this.log(`🔌 OUTAGE at ${c.name} — service credit −$${c.outagePenalty}`, 'bad');
        } else this.log(`🔌 Power dropped again at ${c.name}`, 'bad');
      } else if (q >= 0.8 && c.outage) {
        c.outage = false;
        this.log(`💡 Power restored at ${c.name}`, 'good');
      }
      if (c.satisfaction <= 0 && !paused) {
        c.pausedUntil = this.s.t + 720;
        c.satisfaction = 30;
        this.popup({ kind: 'event', severity: 'bad', title: `${c.name} stopped paying`, body: ['They have had enough of the outages and are withholding payment for 12 hours. Reliability is the product you sell.'], concept: 'peak-demand' });
      }
    }
  }

  // ───────── objectives ─────────
  checkObjective() {
    const o = this.objective;
    if (!o || this.s.completed) return;
    const res = o.check(this);
    if (typeof res === 'object') {
      this.s.objectiveNote = res.note;
      if (!res.done) return;
    } else if (!res) return;
    this.s.objectivesDone.push(o.id);
    this.s.objectiveIdx++;
    this.s.objectiveNote = undefined;
    if (o.reward) this.book('Rewards', o.reward);
    this.log(`✅ Objective complete: ${o.title} (+$${o.reward})`, 'good');
    const cs = o.concepts.map((id) => concept(id)).filter(Boolean);
    this.popup({ kind: 'lesson', title: `✅ ${o.title}`, body: [o.done ?? 'Nice work.', ...(o.reward ? [`Reward: +$${o.reward}`] : [])], concept: cs[0]?.id });
    for (const c of o.concepts) this.learn(c);
    const next = this.objective;
    next?.onStart?.(this);
    if (!next) {
      this.s.completed = true;
      const stars = this.s.restructured ? 1 : 1 + (this.s.stats.injuries === 0 ? 1 : 0) + (this.s.stats.fires === 0 ? 1 : 0);
      this.s.flags.stars = stars;
      saveProgress(this.s.chapter + 1, stars, this.s.chapter);
      this.popup({ kind: 'chapter', title: `🏆 Chapter ${this.ch.num} complete! ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`, body: [...this.ch.outro, `Injuries: ${this.s.stats.injuries} · Fires: ${this.s.stats.fires} · Outages: ${this.s.stats.outages} · Cash: $${Math.round(this.s.cash).toLocaleString()}`, 'You can keep playing this chapter, or start the next one from the menu.'] });
    }
    this.changed();
  }
}

function scheduleNow(s: string, env: Env) {
  const h = env.hour;
  if (s === 'work') return h >= 8 && h < 18;
  if (s === 'night') return (h >= 17.5 && h < 23) || (h >= 5.5 && h < 7.5);
  if (s === 'evening') return h >= 17 && h < 23;
  if (s === 'pump' || s === 'meals') return false;
  return true;
}

export function loadProgress(): { maxChapter: number; stars: Record<number, number> } {
  try {
    return JSON.parse(localStorage.getItem('ampville-progress') || '') ?? { maxChapter: 0, stars: {} };
  } catch {
    return { maxChapter: 0, stars: {} };
  }
}
export function saveProgress(maxChapter: number, stars: number, chapter: number) {
  try {
    const p = loadProgress();
    p.maxChapter = Math.max(p.maxChapter, maxChapter);
    p.stars[chapter] = Math.max(p.stars[chapter] ?? 0, stars);
    localStorage.setItem('ampville-progress', JSON.stringify(p));
  } catch {
    /* ignore */
  }
}
