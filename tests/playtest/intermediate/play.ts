// Intermediate-player harness: builds, then operates a system for days,
// reacting to problems like an attentive hobbyist (checks ~every 30 game-min).
import { Game, newState } from '../../../src/game/game';
import { part } from '../../../src/engine/parts';
import type { Comp } from '../../../src/engine/types';

export interface Report {
  label: string;
  cash: { t: number; day: number; cash: number }[];
  popups: { day: number; hr: number; title: string; cost?: number }[];
  low: number;
  objectives: { id: string; day: number; hr: number }[];
  notes: string[];
}

export function mk(ch: number) {
  const g = new Game(newState(ch), true);
  g.s.pendingPopups = [];
  return g;
}
export function newReport(label: string): Report {
  return { label, cash: [], popups: [], low: Infinity, objectives: [], notes: [] };
}

export function place(g: Game, p: string, x: number, y: number): Comp {
  let c = g.place(p, x, y);
  if (c === 'Not enough cash' && g.loanRoom() > 0) {
    // what a real player does: take a bank loan and keep building
    g.borrow(Math.min(g.loanRoom(), part(p).cost - g.s.cash + 500));
    console.log(`BORROWED for ${p}: loan now $${Math.round(g.s.loan?.balance ?? 0)}`);
    c = g.place(p, x, y);
  }
  if (typeof c === 'string') throw new Error(`${p} @${x},${y}: ${c}`);
  return c;
}
export function wire(g: Game, a: Comp, at: string, b: Comp, bt: string, gauge = '14') {
  let w = g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, gauge);
  if (w === 'Not enough cash' && g.loanRoom() > 0) {
    g.borrow(Math.min(g.loanRoom(), 500 - g.s.cash));
    console.log(`BORROWED for wire: loan now $${Math.round(g.s.loan?.balance ?? 0)}`);
    w = g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, gauge);
  }
  if (typeof w === 'string') throw new Error(`wire ${a.part}.${at}->${b.part}.${bt}: ${w}`);
  return w;
}

export const allPopups: { day: number; hr: number; title: string; cost?: number }[] = [];
export function drain(g: Game, r: Report) {
  for (const p of g.s.pendingPopups) allPopups.push({ day: g.day, hr: +g.hour.toFixed(1), title: p.title + (/shocked/.test(p.title) ? " :: " + p.body.join(" ").slice(0, 160) : ""), cost: p.cost });
  for (const p of g.s.pendingPopups) r.popups.push({ day: g.day, hr: +g.hour.toFixed(1), title: p.title, cost: p.cost });
  g.s.pendingPopups = [];
}

export const opts = { patchMotorBug: false, patchPvDawn: false, pvDawnHits: 0 };
function patchMotor(g: Game) {
  if (opts.patchPvDawn) for (const c of g.world.comps) if (c.st.damaged === 'Bypass diodes burned (reverse current)' && g.env().sun < 0.05) { c.st.damaged = null; opts.pvDawnHits++; }
  for (const c of g.world.comps) if (c.st.damaged === 'PV over-voltage' && !(c as any)._seen) {
    (c as any)._seen = true;
    const rd = g.reading(c.id);
    const pv = g.world.comps.filter((x) => x.part.startsWith('pv')).map((x) => `${g.reading(x.id)?.v.toFixed(1)}V${x.st.damaged ? 'D' : ''}`).join(',');
    if (process.env.CCPROBE) {
      const saved = JSON.stringify(c.st);
      c.st.damaged = null;
      const sol = g.sim.solve(g.env());
      const rr = sol.comp.get(c.id);
      console.log('PROBE fresh cc: vpv', rr?.extra.vpv, 'vb', rr?.v, 'status', rr?.status, 'iters', sol.iterations, 'st', saved.slice(0, 200));
      for (const w of g.world.wires.filter((w) => w.a.c === c.id || w.b.c === c.id)) console.log('  wire', w.a.t, w.b.t, w.gauge, 'dmg', w.damaged, 'built', w.built);
      c.st = JSON.parse(saved);
    }
    console.log(`CCDEAD d${g.day}h${g.hour.toFixed(2)} sun=${g.env().sun.toFixed(3)} amb=${g.env().ambientC.toFixed(0)} weather=${g.s.weather.kind} vb=${rd?.v.toFixed(1)} vpv=${rd?.extra.vpv} pv=${pv} bats=${g.ofModel('battery').map((b) => (b.st.soc ?? 0).toFixed(2)).join(',')}`);
  }
  if (!opts.patchMotorBug || !g.sol) return;
  for (const c of g.world.comps) {
    if (!c.built || part(c.part).model !== 'load') continue;
    const it = g.sol.its.get(c.id) as Record<string, unknown> | undefined;
    const r = g.reading(c.id);
    const frac = r ? Math.abs(r.v) / (part(c.part).params.vNom as number) : 1;
    if (it && it.dmgRate && !(r?.demand && frac > 0.3 && frac < 0.85)) it.dmgRate = 0;
  }
}

export function run(g: Game, r: Report, minutes: number, stepMin = 0.5, react?: (g: Game) => void) {
  let lastReact = g.s.t;
  let lastCash = g.s.t;
  const nDone = () => g.s.objectivesDone.length;
  for (let t = 0; t < minutes; t += stepMin) {
    const before = nDone();
    const socB = g.ofModel('battery').map((b) => b.st.soc ?? 0);
    g.step(stepMin);
    if (process.env.SOCDBG) g.ofModel('battery').forEach((b, k) => {
      const s1 = b.st.soc ?? 0;
      if ((socB[k] <= 1.0 && s1 > 1.0) || Math.abs(s1 - socB[k]) > 0.02) {
        const rd = (id: string) => { const x = g.reading(id); return `${x?.status} v=${x?.v.toFixed(1)} i=${x?.i.toFixed(1)}`; };
        console.log(`SOC d${g.day}h${g.hour.toFixed(2)} ${socB[k].toFixed(4)}->${s1.toFixed(4)} bms=${b.st.bms} bat[${rd(b.id)}] cc[${g.ofModel('cc').map((c) => rd(c.id)).join('|')}] inv[${g.ofModel('inverter').map((c) => rd(c.id)).join('|')}] gen[${g.ofModel('genset').map((c) => rd(c.id)).join('|')}] chg[${g.ofModel('charger').map((c) => rd(c.id)).join('|')}] conv=${g.sol?.converged}`);
      }
    });
    if (process.env.DUMPNC && g.sol && !g.sol.converged && !(globalThis as Record<string, unknown>).__dumped) {
      (globalThis as Record<string, unknown>).__dumped = true;
      require('fs').writeFileSync(process.env.DUMPNC, JSON.stringify(g.s));
      console.log(`DUMPED nonconverged state d${g.day}h${g.hour.toFixed(2)}`);
    }
    patchMotor(g);
    g.checkObjective();
    if (nDone() > before) r.objectives.push({ id: g.s.objectivesDone[nDone() - 1], day: g.day, hr: +g.hour.toFixed(1) });
    drain(g, r);
    r.low = Math.min(r.low, g.s.cash);
    if (g.s.t - lastCash >= 360) {
      lastCash = g.s.t;
      r.cash.push({ t: g.s.t, day: g.day, cash: Math.round(g.s.cash) });
    }
    if (react && g.s.t - lastReact >= 30) {
      lastReact = g.s.t;
      react(g);
    }
  }
}

/** Dispatch and run until all jobs done (or timeout). */
export function build(g: Game, r: Report, maxMin = 900, react?: (g: Game) => void) {
  g.dispatch();
  let t = 0;
  for (; t < maxMin && g.s.jobs.length; t += 1) run(g, r, 1, 0.5, react);
  return t;
}

/** Lock out an isolating device, dispatch, build, then restore. */
export function lotoBuild(g: Game, r: Report, dev: Comp | undefined, maxMin = 900) {
  if (dev) {
    const m = part(dev.part).model;
    if (m === 'genset') { dev.st.mode = 'off'; }
    else if (dev.st.on !== false) g.toggle(dev.id);
    g.toggleLock(dev.id);
  }
  const t = build(g, r, maxMin);
  if (dev) {
    g.toggleLock(dev.id);
    const m = part(dev.part).model;
    if (m === 'genset') dev.st.mode = 'auto';
    else g.toggle(dev.id);
  }
  return t;
}

/** Generic attentive maintenance (the "intermediate" player's checklist). */
export function maintain(g: Game, opts: { isolate?: () => Comp | undefined; loto?: () => void; log?: string[] } = {}) {
  const busy = new Set(g.s.jobs.map((j) => j.wireId ?? j.compId));
  let ordered = false;
  // hot spots (thermal view / advisor)
  for (const a of g.advice()) {
    if (/loose/i.test(a.title)) for (const w of a.wires ?? []) if (!busy.has(w)) { g.orderRetorque(w); ordered = true; opts.log?.push(`d${g.day} retorque`); }
    if (/Dirty/.test(a.title) && !g.s.jobs.some((j) => j.kind === 'clean')) { g.orderClean(); ordered = true; }
  }
  for (const w of g.world.wires) if (w.built && w.damaged && !w.repairing && !busy.has(w.id)) { g.orderRepair(w.id); ordered = true; opts.log?.push(`d${g.day} repair wire (${w.damaged})`); }
  for (const c of g.world.comps) {
    if (!c.built || busy.has(c.id)) continue;
    const m = part(c.part).model;
    if (c.st.damaged && !c.replacing && !c.fixed) { g.orderReplace(c.id); ordered = true; opts.log?.push(`d${g.day} replace ${c.part} (${c.st.damaged})`); }
    else if (c.st.chassisFault && !c.replacing) { g.orderReplace(c.id); ordered = true; opts.log?.push(`d${g.day} replace chassis-fault ${c.part}`); }
    else if (m === 'fuse' && c.st.blown) { g.orderReplace(c.id); ordered = true; opts.log?.push(`d${g.day} replace fuse`); }
    else if (m === 'breaker' && c.st.blown) g.toggle(c.id);
    else if (m === 'inverter' && c.st.on === false && !c.st.locked) g.toggle(c.id);
    else if (m === 'genset') {
      if ((c.st.fuel ?? 0) < 10) { g.orderRefuel(c.id); ordered = true; }
      if (c.st.fault && /breaker/i.test(c.st.fault)) { g.toggle(c.id); g.toggle(c.id); g.toggle(c.id); }
    }
    if (c.st.breakers) c.st.breakers.forEach((b, k) => { if (b.tripped) g.setBranch(c.id, k, { closed: true }); });
    if (c.st.main && c.st.main.tripped && m !== 'house') g.setMain(c.id, true);
  }
  if (ordered) {
    const live = g.briefing().some((b) => b.live >= 50);
    if (live && opts.loto) opts.loto();
    else if (live && opts.isolate) lotoBuild(g, newReport('x'), opts.isolate(), 300);
    else g.dispatch();
  }
}

export function summary(r: Report) {
  const first = r.cash[0]?.cash;
  const last = r.cash[r.cash.length - 1]?.cash;
  const perDay: Record<number, number> = {};
  for (const c of r.cash) perDay[c.day] = c.cash;
  return {
    label: r.label,
    low: Math.round(r.low),
    first, last,
    endOfDay: perDay,
    objectives: r.objectives.map((o) => `${o.id}@d${o.day}h${o.hr}`).join(', '),
    popups: r.popups.map((p) => `d${p.day}h${p.hr} ${p.title}${p.cost ? ` ($${p.cost})` : ''}`),
    notes: r.notes,
  };
}
