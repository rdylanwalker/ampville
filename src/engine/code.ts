// The electrical inspector: NEC-based rules checked against the built system,
// plus an efficiency advisor that finds waste.

import { tkey, type Solution } from './circuit';
import { compPart, part } from './parts';
import type { Comp, Role, Wire, World } from './types';
import { gauge } from './wire';

export interface Violation {
  id: string;
  ref: string;
  title: string;
  detail: string;
  fine: number;
  comps?: string[];
  wires?: string[];
  concept?: string;
}

export class Graph {
  byTerm = new Map<string, Wire[]>();
  comps: Map<string, Comp>;
  constructor(public world: World, includePlanned = false) {
    this.comps = new Map(world.comps.filter((c) => includePlanned || c.built).map((c) => [c.id, c]));
    for (const w of world.wires) {
      if (!includePlanned && !w.built) continue;
      if (w.damaged) continue;
      if (!this.comps.has(w.a.c) || !this.comps.has(w.b.c)) continue;
      for (const k of [tkey(w.a.c, w.a.t), tkey(w.b.c, w.b.t)]) {
        let arr = this.byTerm.get(k);
        if (!arr) this.byTerm.set(k, (arr = []));
        arr.push(w);
      }
    }
  }
  wiresAt(c: string, t: string) {
    return this.byTerm.get(tkey(c, t)) ?? [];
  }
  other(w: Wire, c: string, t: string) {
    return w.a.c === c && w.a.t === t ? w.b : w.a;
  }
  /** Breadth-first walk over wires; `through(comp, term)` returns the other terminals a walk may continue to inside a part. */
  walk(start: { c: string; t: string }, through: (c: Comp, t: string) => string[], visit: (c: Comp, t: string, via?: Wire) => boolean | void) {
    const seen = new Set<string>();
    const q: { c: string; t: string; via?: Wire }[] = [start];
    while (q.length) {
      const cur = q.shift()!;
      const k = tkey(cur.c, cur.t);
      if (seen.has(k)) continue;
      seen.add(k);
      const comp = this.comps.get(cur.c);
      if (!comp) continue;
      if (visit(comp, cur.t, cur.via) === false) continue;
      for (const w of this.wiresAt(cur.c, cur.t)) {
        const o = this.other(w, cur.c, cur.t);
        q.push({ ...o, via: w });
      }
      for (const t2 of through(comp, cur.t)) q.push({ c: cur.c, t: t2 });
    }
  }
}

// ───────── conductor tables ─────────

/** NEC 240.6(A) standard fuse / breaker ratings. */
export const STD_OCP = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500, 600, 700, 800];
/** NEC 240.4(D) small conductors keep their fixed caps (no "next size up"). */
const SMALL_CONDUCTORS = new Set(['18', '16', '14', '12', '10']);

/**
 * Largest overcurrent device allowed on a conductor: NEC 240.4 with the 240.4(B) "next size up"
 * allowance (≤ 800 A) for conductors whose 75 °C ampacity is not a standard rating, and the
 * 240.4(D) small-conductor caps for 14/12/10 AWG (and 18/16 AWG fixture wire).
 */
export function maxOcpFor(gaugeId: string): number {
  const gs = gauge(gaugeId);
  if (SMALL_CONDUCTORS.has(gaugeId)) return gs.maxOcp;
  const a = gs.ampacity;
  if (STD_OCP.includes(a)) return a;
  const next = STD_OCP.find((s) => s > a);
  return next !== undefined && next <= 800 ? next : a;
}

/** Copper sizes from small to large, for comparing a conductor with a minimum size. */
const SIZE_ORDER = ['18', '16', '14', '12', '10', '8', '6', '4', '3', '2', '1', '1/0', '2/0', '3/0', '4/0'];
const sizeRank = (id: string) => SIZE_ORDER.indexOf(id);
const awg = (id: string) => `${id} AWG`;

/** NEC Table 250.122: minimum copper equipment-grounding conductor for an OCPD rating. */
export function egcSizeFor(rating: number): string {
  const t: [number, string][] = [[15, '14'], [20, '12'], [60, '10'], [100, '8'], [200, '6'], [300, '4'], [400, '3'], [500, '2'], [600, '1'], [800, '1/0'], [1000, '2/0']];
  for (const [r, g] of t) if (rating <= r) return g;
  return '4/0';
}

/** NEC 690.7(A) Table: Voc correction for a −6…−10 °C record low. */
export const PV_COLD_FACTOR = 1.14;

// ───────── part classification ─────────

const model = (c: Comp) => part(c.part).model;
const roleOf = (c: Comp, t: string): Role | undefined => part(c.part).terminals.find((x) => x.id === t)?.role;
const isOcp = (c: Comp) => ['fuse', 'breaker'].includes(model(c));
const passThrough = (c: Comp, t: string): string[] => {
  const m = model(c);
  if (m === 'switch' || m === 'bus') return part(c.part).terminals.map((x) => x.id).filter((x) => x !== t);
  return [];
};
/** Parts a conductor run passes straight through (series devices and bus bars). */
const IN_LINE = new Set(['fuse', 'breaker', 'switch', 'bus']);
const inLine = (c: Comp, t: string): string[] => (IN_LINE.has(model(c)) ? part(c.part).terminals.map((x) => x.id).filter((x) => x !== t) : []);
/** Consumers: their neutral carries load current home and is never a bonding point. */
const isConsumer = (c: Comp) => ['load', 'house'].includes(model(c));
const isHotRole = (r?: Role) => r === 'pos' || r === 'line' || r === 'line2';
const isReturnRole = (r?: Role) => r === 'neg' || r === 'neutral';
/** A terminal where energy originates: the wire there is on the line side of any fuse. */
const isSourceTerm = (c: Comp, t: string) => {
  const m = model(c);
  if (m === 'battery' || m === 'pv') return true;
  if (m === 'inverter' || m === 'genset') return ['line', 'line2', 'neutral'].includes(roleOf(c, t) ?? '');
  return false;
};
/** Where return current ends its trip home: battery −, PV −, neutral bars, source neutrals. */
const isSourceReturn = (c: Comp, t: string) => {
  const m = model(c);
  if (m === 'battery' || m === 'pv') return true;
  if (['panel120', 'dist240', 'inverter', 'genset'].includes(m)) return roleOf(c, t) === 'neutral';
  return false;
};
/** The conductor(s) that carry a consumer's current back when it is fed at terminal t. */
function returnTerms(c: Comp, t: string): string[] {
  const p = part(c.part);
  const r = roleOf(c, t);
  if (p.model === 'cc') return t === 'bp' ? ['bn'] : t === 'pvp' ? ['pvn'] : [];
  if (p.model === 'inverter') return t === 'dcp' ? ['dcn'] : [];
  if (r === 'pass') return p.terminals.filter((x) => x.role === 'pass' && x.id !== t).map((x) => x.id);
  if (r === 'pos') return p.terminals.filter((x) => x.role === 'neg').map((x) => x.id);
  if (r === 'line' || r === 'line2') return p.terminals.filter((x) => x.role === 'neutral').map((x) => x.id);
  return [];
}

interface Feed {
  rating: number;
  ocpd: string;
  label: string;
}

/** Switches, fuses and breakers whose both sides lead only to return conductors (AC neutral or DC negative). */
function returnBreaks(g: Graph): { c: Comp; neutral: boolean; negative: boolean }[] {
  const sideRoles = (c: Comp, t: string) => {
    const roles = new Set<Role>();
    let any = false;
    g.walk({ c: c.id, t }, (x, tt) => (x.id === c.id ? [] : inLine(x, tt)), (x, tt, via) => {
      if (x.id === c.id) return via ? false : undefined;
      if (via) any = true;
      if (IN_LINE.has(model(x)) && model(x) !== 'bus') return undefined;
      const r = roleOf(x, tt);
      if (r) roles.add(r);
      return model(x) === 'bus' ? undefined : false;
    });
    return { roles, any };
  };
  const found: { c: Comp; neutral: boolean; negative: boolean }[] = [];
  for (const c of [...g.comps.values()].filter((x) => ['switch', 'fuse', 'breaker'].includes(model(x)))) {
    const [a, b] = part(c.part).terminals.map((t) => sideRoles(c, t.id));
    if (!a?.any || !b?.any) continue;
    const all = new Set([...a.roles, ...b.roles]);
    if ([...all].some(isHotRole)) continue;
    const neutral = all.has('neutral');
    const negative = all.has('neg');
    if (neutral || negative) found.push({ c, neutral, negative });
  }
  return found;
}

/** Either side of this part is in a conductive group with a path to earth. */
function dcNegGrounded(sol: Solution, c: Comp) {
  return part(c.part).terminals.some((t) => {
    const n = sol.nodeOf.get(tkey(c.id, t.id));
    return n !== undefined && sol.grounded.has(sol.group[n]);
  });
}

export function inspect(world: World, sol: Solution | null, opts: { chapter?: number } = {}): Violation[] {
  const g = new Graph(world);
  const out: Violation[] = [];
  const comps = [...g.comps.values()];
  const short = (c: Comp) => part(c.part).short;

  // 1. Battery conductors must be protected right at the battery.
  for (const b of comps.filter((c) => model(c) === 'battery')) {
    for (const w of g.wiresAt(b.id, 'pos')) {
      const o = g.other(w, b.id, 'pos');
      const oc = g.comps.get(o.c)!;
      if (model(oc) === 'battery') continue; // bank jumper (checked below)
      if (!isOcp(oc) || w.length > 4) {
        out.push({
          id: 'bat-ocp', ref: 'NEC 240.21(H)', title: 'Unprotected battery conductor',
          detail: !isOcp(oc) ? `The wire from battery + goes to ${short(oc)} with no fuse or breaker. A short anywhere on it would dump the battery's full fault current.` : `The fuse is ${w.length.toFixed(1)} ft from the battery. Put overcurrent protection as close as practicable (≤ 4 ft here).`,
          fine: 250, comps: [b.id, oc.id], wires: [w.id], concept: 'fuses',
        });
      }
    }
  }

  // 2. Every conductor must be rated for the overcurrent device protecting it (NEC 240.4).
  //    Hot/positive conductors are walked out from each fuse/breaker; then each load's return
  //    (neutral / negative) is traced home and must be just as big (NEC 200.4, 210.19, 310.14).
  const ocpDevices: { c: Comp; rating: number; starts: string[]; label: string }[] = [];
  for (const c of comps) {
    const p = part(c.part);
    if (p.model === 'fuse' || p.model === 'breaker') ocpDevices.push({ c, rating: c.st.rating ?? 10, starts: ['a', 'b'], label: `${c.st.rating} A ${p.short}` });
    if (p.model === 'panel120') (c.st.breakers ?? []).forEach((br, k) => ocpDevices.push({ c, rating: br.rating, starts: [`b${k + 1}`], label: `${br.rating} A breaker #${k + 1}` }));
    if (p.model === 'dist240') (c.st.breakers ?? []).forEach((br, k) => ocpDevices.push({ c, rating: br.rating, starts: [`f${k + 1}a`, `f${k + 1}b`], label: `${br.rating} A feeder ${k + 1}` }));
  }
  const flagged = new Set<string>();
  const sizeNote = (gid: string) => (SMALL_CONDUCTORS.has(gid) ? '' : ` (its ${gauge(gid).ampacity} A rating, rounded up to the next standard breaker size as NEC 240.4(B) allows)`);
  /** consumer terminal key → smallest OCPD feeding it */
  const feeds = new Map<string, Feed & { c: Comp; t: string }>();
  for (const d of ocpDevices) {
    const sides = d.starts.map((s) => {
      const reached: { c: Comp; t: string }[] = [];
      const wires: Wire[] = [];
      g.walk({ c: d.c.id, t: s }, (c, t) => (c.id === d.c.id ? [] : passThrough(c, t)), (c, t, via) => {
        if (via) wires.push(via);
        if (c.id === d.c.id) return undefined;
        if (isOcp(c) || !['switch', 'bus'].includes(model(c))) {
          if (via) reached.push({ c, t });
          return false;
        }
        return undefined;
      });
      return { s, reached, wires, line: reached.some((r) => isSourceTerm(r.c, r.t)) };
    });
    for (const side of sides) {
      for (const w of side.wires) {
        if (flagged.has(w.id)) continue;
        const lim = maxOcpFor(w.gauge);
        if (lim < d.rating) {
          flagged.add(w.id);
          out.push({ id: 'ocp-wire', ref: 'NEC 240.4', title: 'Wire too small for its breaker/fuse', detail: `${awg(w.gauge)} wire may be protected at no more than ${lim} A${sizeNote(w.gauge)}, but it is on a ${d.label}. An overload could cook the wire without tripping anything.`, fine: 200, wires: [w.id], comps: [d.c.id], concept: 'wire-gauge-ampacity' });
        }
      }
    }
    // Consumers are what the device feeds: everything on a side that does not lead back to a source.
    const loadSides = sides.filter((x) => !x.line);
    for (const side of loadSides.length ? loadSides : sides) {
      for (const r of side.reached) {
        if (isOcp(r.c) || isSourceTerm(r.c, r.t)) continue;
        const k = tkey(r.c.id, r.t);
        const prev = feeds.get(k);
        if (!prev || prev.rating > d.rating) feeds.set(k, { rating: d.rating, ocpd: d.c.id, label: d.label, c: r.c, t: r.t });
      }
    }
  }

  /** Trace from a terminal through in-line parts to wherever `isTarget` matches; returns the wires on those paths. */
  const tracePaths = (start: { c: string; t: string }, canPass: (c: Comp, t: string) => string[], isTarget: (c: Comp, t: string) => boolean, canEnter: (c: Comp, t: string) => boolean = () => true): Wire[] => {
    const parent = new Map<string, { prev: string; w?: Wire } | null>();
    const sk = tkey(start.c, start.t);
    parent.set(sk, null);
    const q = [start];
    const hits: string[] = [];
    while (q.length) {
      const cur = q.shift()!;
      const ck = tkey(cur.c, cur.t);
      const comp = g.comps.get(cur.c)!;
      if (ck !== sk && isTarget(comp, cur.t)) {
        hits.push(ck);
        continue;
      }
      const next: { c: string; t: string; w?: Wire }[] = g.wiresAt(cur.c, cur.t).map((w) => ({ ...g.other(w, cur.c, cur.t), w }));
      // Only pass *through* a part we arrived at by wire (not the starting part).
      if (cur.c !== start.c) for (const t2 of canPass(comp, cur.t)) next.push({ c: cur.c, t: t2 });
      for (const n of next) {
        const nk = tkey(n.c, n.t);
        if (parent.has(nk) || !canEnter(g.comps.get(n.c)!, n.t)) continue;
        parent.set(nk, { prev: ck, w: n.w });
        q.push({ c: n.c, t: n.t });
      }
    }
    const ws = new Map<string, Wire>();
    for (let h of hits) {
      for (let p = parent.get(h); p; h = p.prev, p = parent.get(h)) if (p.w) ws.set(p.w.id, p.w);
    }
    return [...ws.values()];
  };
  const returnPass = (c: Comp, t: string) => (IN_LINE.has(model(c)) || ['resistor', 'led'].includes(model(c)) ? part(c.part).terminals.map((x) => x.id).filter((x) => x !== t) : []);
  for (const f of feeds.values()) {
    for (const rt of returnTerms(f.c, f.t)) {
      const role = roleOf(f.c, rt);
      const what = role === 'neutral' ? 'neutral (white) wire' : role === 'neg' ? 'negative (return) wire' : 'return wire';
      for (const w of tracePaths({ c: f.c.id, t: rt }, returnPass, isSourceReturn)) {
        if (flagged.has(w.id)) continue;
        const lim = maxOcpFor(w.gauge);
        if (lim < f.rating) {
          flagged.add(w.id);
          out.push({ id: 'neutral-size', ref: 'NEC 240.4 / 310.14 / 200.4', title: 'Return wire too small for its circuit', detail: `The ${what} of the ${short(f.c)} carries exactly the same current as its hot/positive wire, but it is only ${awg(w.gauge)} — good for ${lim} A at most — on a circuit protected by a ${f.label}. The fuse only watches the hot side, so this wire could overheat without anything tripping. Size it like the hot wire.`, fine: 200, wires: [w.id], comps: [f.c.id, f.ocpd], concept: 'wire-gauge-ampacity' });
        }
      }
    }
  }

  // 2b. Battery-bank jumpers carry the whole bank's current: size them for the battery fuse.
  const bankOf = (b: Comp) => {
    const bank = new Set<string>([b.id]);
    const q = [b];
    while (q.length) {
      const x = q.shift()!;
      for (const t of ['pos', 'neg']) for (const w of g.wiresAt(x.id, t)) {
        const o = g.comps.get(g.other(w, x.id, t).c)!;
        if (model(o) === 'battery' && !bank.has(o.id)) { bank.add(o.id); q.push(o); }
      }
    }
    return bank;
  };
  const doneBanks = new Set<string>();
  for (const b of comps.filter((c) => model(c) === 'battery')) {
    if (doneBanks.has(b.id)) continue;
    const bank = bankOf(b);
    bank.forEach((id) => doneBanks.add(id));
    if (bank.size < 2) continue;
    let rating = 0;
    let ocpd = '';
    const jumpers = new Map<string, Wire>();
    for (const id of bank) for (const t of ['pos', 'neg']) for (const w of g.wiresAt(id, t)) {
      const o = g.comps.get(g.other(w, id, t).c)!;
      if (model(o) === 'battery') jumpers.set(w.id, w);
      else if (isOcp(o) && (o.st.rating ?? 0) > rating) { rating = o.st.rating ?? 0; ocpd = o.id; }
    }
    if (!rating) continue;
    for (const w of jumpers.values()) {
      const lim = maxOcpFor(w.gauge);
      if (lim < rating && !flagged.has(w.id)) {
        flagged.add(w.id);
        out.push({ id: 'ocp-wire', ref: 'NEC 240.4 / 480.4', title: 'Battery jumper too small', detail: `This ${awg(w.gauge)} jumper links batteries in the bank, so it can carry the bank's full current — up to the ${rating} A battery fuse. It is only good for ${lim} A. Use jumpers as big as the main battery cable.`, fine: 200, wires: [w.id], comps: [ocpd, ...bank], concept: 'wire-gauge-ampacity' });
      }
    }
  }

  // 2c. Continuous loads (heaters, always-on loads): the breaker must be ≥ 125 % of the load.
  const contDone = new Set<string>();
  for (const f of feeds.values()) {
    const p = compPart(f.c);
    if (p.model !== 'load' || contDone.has(f.c.id)) continue;
    if (!(p.params.kind === 'heater' || p.params.sched === 'always')) continue;
    const amps = (p.params.p as number) / (p.params.vNom as number);
    if (amps * 1.25 > f.rating + 1e-9) {
      contDone.add(f.c.id);
      out.push({ id: 'continuous', ref: 'NEC 210.20(A) / 424.4(B)', title: `${p.short}: breaker too small for a continuous load`, detail: `The ${p.short} draws ${amps.toFixed(1)} A for hours at a time. Continuous loads may only use 80 % of a breaker: it needs at least ${(amps * 1.25).toFixed(1)} A (125 %), but it is on a ${f.label}. Use the next size up — with wire to match.`, fine: 100, comps: [f.c.id, f.ocpd], concept: 'continuous-load' });
    }
  }

  // 2d. Source output conductors carry the source's full output before any breaker sees it, so
  //     they are sized from the source's rating: inverters 125 % of rated output (NEC 690.8(A),
  //     705.28), generators 115 % of nameplate (445.13), PV 125 % × 125 % of Isc (690.8(A)(1), (B)).
  //     Parallel sources add up on a shared conductor; a series string carries one module's current.
  {
    const need = new Map<string, { amps: number; why: string; src: string; group: string }>();
    const addFrom = (c: Comp, t: string, amps: number, why: string, group: string) => {
      const own = new Set(g.wiresAt(c.id, t).map((w) => w.id));
      g.walk({ c: c.id, t }, (cc, tt) => (cc.id === c.id ? [] : passThrough(cc, tt)), (cc, _tt, via) => {
        // A wire ending at another source's terminal is that source's own lead, not ours, unless it
        // comes straight from our terminal (a series link between modules carries our current).
        const other = via && cc.id !== c.id && isSourceTerm(cc, _tt);
        if (other && !own.has(via.id)) return false;
        if (via) {
          const k = `${via.id}|${group}`;
          const prev = need.get(k);
          need.set(k, { amps: (prev?.amps ?? 0) + amps, why, src: c.id, group });
        }
        if (cc.id === c.id || other) return other ? false : undefined;
        return ['switch', 'bus'].includes(model(cc)) ? undefined : false; // carry on through bus bars and switches
      });
    };
    for (const c of comps) {
      const p = compPart(c);
      if (p.model === 'inverter') {
        const split = !!p.params.split;
        const a = (p.params.pRated as number) / (split ? 240 : 120) * 1.25;
        const why = `the ${p.short}'s rated output (${p.params.pRated} W) × 125 %`;
        for (const t of split ? ['L', 'L2', 'N'] : ['L', 'N']) if (p.terminals.some((x) => x.id === t)) addFrom(c, t, a, why, `${c.id}.${t}`);
      } else if (p.model === 'genset') {
        const a = (p.params.pRated as number) / 240 * 1.15;
        for (const t of ['L1', 'L2', 'N']) addFrom(c, t, a, `the generator's ${p.params.pRated} W nameplate × 115 %`, `${c.id}.${t}`);
      } else if (p.model === 'pv') {
        const a = (p.params.isc as number) * 1.5625;
        for (const t of p.terminals.filter((x) => isHotRole(x.role) || isReturnRole(x.role))) addFrom(c, t.id, a, `the panels' short-circuit current × 156 %`, isHotRole(t.role) ? 'pv+' : 'pv-');
      }
    }
    const worst = new Map<string, { amps: number; why: string; src: string }>();
    for (const [k, v] of need) {
      const wid = k.split('|')[0];
      if ((worst.get(wid)?.amps ?? 0) < v.amps) worst.set(wid, v);
    }
    for (const [wid, v] of worst) {
      const w = g.world.wires.find((x) => x.id === wid);
      if (!w || flagged.has(w.id)) continue;
      const amp = gauge(w.gauge).ampacity;
      if (amp + 1e-9 >= v.amps) continue;
      flagged.add(w.id);
      out.push({ id: 'source-wire', ref: 'NEC 690.8 / 705.28 / 445.13', title: 'Wire too small for the source feeding it', detail: `This ${awg(w.gauge)} wire (${amp} A) carries ${v.why} = ${v.amps.toFixed(1)} A before any breaker can protect it. Use a wire rated for at least that.`, fine: 200, wires: [w.id], comps: [v.src], concept: 'wire-gauge-ampacity' });
    }
  }

  // 3. Switches go in the hot / positive conductor; nothing may open an AC neutral.
  //    404.2(B) is about the GROUNDED conductor: a switch in the negative of a floating DC
  //    system is only bad practice, so it goes to the advisor (advise()) instead.
  for (const { c, neutral } of returnBreaks(g)) {
    if (c.part === 'switch') {
      if (!neutral && sol && !dcNegGrounded(sol, c)) continue;
      out.push({ id: 'switch-neg', ref: 'NEC 404.2(B)', title: neutral ? 'Switch in the neutral wire' : 'Switch in the grounded negative wire', detail: neutral ? 'This switch opens the white neutral. With it off, the light is dark but its wiring is still connected to the hot wire — "off" but still live. Switch the hot (black/red) conductor instead.' : 'This negative is grounded, so it may not be switched. With the switch off, the load is still connected to the positive side — it is "off" but still energized. Switch the positive (hot) conductor instead.', fine: 100, comps: [c.id], concept: 'switch-hot-leg' });
    } else if (neutral) {
      out.push({ id: 'neutral-break', ref: model(c) === 'switch' ? 'NEC 404.2(B)' : 'NEC 240.22', title: `${short(c)} in an AC neutral`, detail: `The neutral (white) wire must never be fused, switched or broken by itself. If this ${short(c)} opens, the load stops — but it stays connected to the live hot wire, and other circuits' neutral current can be forced through the load. Protect and switch the hot wire instead${model(c) === 'breaker' || c.part === 'fuse-t' || c.part === 'disconnect' ? ' (and this DC-rated part does not belong in an AC circuit at all)' : ''}.`, fine: 150, comps: [c.id], concept: 'switch-hot-leg' });
    }
  }

  // 4. Metal cases: an equipment-grounding conductor must run, by wire, back to the
  //    neutral-to-ground bond (NEC 250.4(A)(5)) — a ground rod alone is not a fault path.
  //    Ground nets = groups of ground terminals joined by wires.
  const gNet = new Map<string, number>();
  const nets: string[][] = [];
  for (const c of comps) for (const t of part(c.part).terminals) {
    if (t.role !== 'ground') continue;
    const k0 = tkey(c.id, t.id);
    if (gNet.has(k0)) continue;
    const id = nets.length;
    const members: string[] = [];
    nets.push(members);
    const q = [{ c: c.id, t: t.id }];
    gNet.set(k0, id);
    while (q.length) {
      const cur = q.shift()!;
      members.push(tkey(cur.c, cur.t));
      for (const w of g.wiresAt(cur.c, cur.t)) {
        const o = g.other(w, cur.c, cur.t);
        const ok = tkey(o.c, o.t);
        if (gNet.has(ok) || roleOf(g.comps.get(o.c)!, o.t) !== 'ground') continue;
        gNet.set(ok, id);
        q.push(o);
      }
    }
  }
  const isBondNode = (key: string) => {
    const [cid, tid] = key.split('.');
    const c = g.comps.get(cid)!;
    if (c.st.bonded && ['panel120', 'dist240', 'inverter', 'genset'].includes(model(c))) return true;
    return g.wiresAt(cid, tid).some((w) => {
      const o = g.other(w, cid, tid);
      return isReturnRole(roleOf(g.comps.get(o.c)!, o.t));
    });
  };
  const bondNets = new Set<number>();
  const rodNets = new Set<number>();
  nets.forEach((m, id) => {
    if (m.some(isBondNode)) bondNets.add(id);
    if (m.some((k) => model(g.comps.get(k.split('.')[0])!) === 'rod')) rodNets.add(id);
  });
  const acNet = (c: Comp) => part(c.part).terminals.some((t) => t.role === 'line' || t.role === 'line2');
  const gecFlagged = new Set<number>();
  for (const c of comps) {
    const p = part(c.part);
    if (!p.chassis || !p.terminals.some((t) => t.id === 'G')) continue;
    const connected = p.terminals.some((t) => t.id !== 'G' && g.wiresAt(c.id, t.id).length > 0);
    if (!connected) continue;
    if (!(acNet(c) || p.model === 'pv' || p.model === 'genset')) continue;
    const net = gNet.get(tkey(c.id, 'G'))!;
    const ref = p.model === 'pv' ? 'NEC 690.43 / 250.4(A)(5)' : 'NEC 250.110 / 250.4(A)(5)';
    if (bondNets.size === 0) {
      // No neutral/negative-to-ground bond anywhere yet ("no-bond" reports that): just require a ground.
      if (!rodNets.has(net)) out.push({ id: 'egc', ref, title: `${p.short}: metal case not grounded`, detail: 'Its ⏚ terminal must connect by a green equipment-grounding conductor (through the ground bar) to the grounding system. Otherwise a fault puts full voltage on the case — and on whoever touches it.', fine: 300, comps: [c.id], wires: g.wiresAt(c.id, 'G').map((w) => w.id), concept: 'grounding' });
      continue;
    }
    if (!bondNets.has(net)) {
      const viaRod = rodNets.has(net);
      out.push({
        id: 'egc', ref, title: viaRod ? `${p.short}: ground wire goes only to a rod` : `${p.short}: metal case not grounded`,
        detail: viaRod
          ? 'Its green wire runs to a ground rod, but not back to the ground bar where neutral is bonded to ground. The earth is a poor conductor (a rod is ~25 Ω), so a hot-to-case fault cannot push enough current to trip the breaker — the case just sits at a dangerous voltage. Run the green wire to the panel\'s G bar (or a ground bus tied to it).'
          : 'Its ⏚ terminal must connect by a green equipment-grounding conductor to the ground bar where neutral is bonded to ground. Otherwise a fault puts full voltage on the case — and on whoever touches it.',
        fine: 300, comps: [c.id], wires: g.wiresAt(c.id, 'G').map((w) => w.id), concept: 'grounding',
      });
      continue;
    }
    if (!rodNets.has(net) && !gecFlagged.has(net)) {
      gecFlagged.add(net);
      const bars = nets[net].map((k) => k.split('.')[0]).filter((id) => ['panel120', 'dist240', 'bus', 'inverter', 'genset'].includes(model(g.comps.get(id)!)));
      out.push({ id: 'gec', ref: 'NEC 250.50 / 250.64', title: 'No grounding electrode', detail: 'The ground bar is bonded to neutral, but nothing connects it to the earth. Drive a ground rod and run a grounding-electrode conductor (6 AWG copper) from the ground bar to it, so lightning and line surges have a path into the ground.', fine: 200, comps: [...new Set(bars.length ? bars : [c.id])], concept: 'grounding' });
    }
  }

  // 4b. Grounding conductor sizes: EGC per NEC 250.122. A GEC to a rod may be 8 AWG (250.66(A)),
  //     but only inside conduit or armor (250.64(B)); exposed runs, all of ours, need 6 AWG.
  const egcDone = new Set<string>();
  const bondTarget = (c: Comp, t: string) => isBondNode(tkey(c.id, t));
  const groundPass = () => [] as string[];
  for (const f of feeds.values()) {
    if (!part(f.c.part).terminals.some((t) => t.id === 'G')) continue;
    const need = egcSizeFor(f.rating);
    const gk = tkey(f.c.id, 'G');
    if (isBondNode(gk)) continue;
    const path = tracePaths({ c: f.c.id, t: 'G' }, groundPass, bondTarget, (c, t) => roleOf(c, t) === 'ground');
    for (const w of path) {
      if (egcDone.has(w.id) || sizeRank(w.gauge) >= sizeRank(need)) continue;
      egcDone.add(w.id);
      out.push({ id: 'egc-size', ref: 'NEC 250.122', title: 'Ground wire too small', detail: `The green ground wire for the ${short(f.c)} must carry enough fault current to trip its ${f.label} fast. For ${f.rating} A that takes at least ${awg(need)} copper; this one is ${awg(w.gauge)}.`, fine: 150, wires: [w.id], comps: [f.c.id, f.ocpd], concept: 'grounding' });
    }
  }
  for (const w of world.wires) {
    if (!w.built || w.damaged || !g.comps.has(w.a.c) || !g.comps.has(w.b.c)) continue;
    const ca = g.comps.get(w.a.c)!;
    const cb = g.comps.get(w.b.c)!;
    const [rod, other, ot] = model(ca) === 'rod' ? [ca, cb, w.b.t] : model(cb) === 'rod' ? [cb, ca, w.a.t] : [null, null, ''];
    if (!rod || !other || roleOf(other, ot) !== 'ground') continue;
    if (!['panel120', 'dist240', 'bus', 'inverter', 'genset', 'rod'].includes(model(other))) continue; // frame-to-rod wires are EGCs
    if (sizeRank(w.gauge) >= sizeRank('6')) continue;
    out.push({ id: 'gec-size', ref: 'NEC 250.64(B)', title: 'Ground-rod wire too small', detail: `The grounding-electrode conductor from the ${short(other)} to the ground rod runs exposed, so it must be at least 6 AWG copper; this one is ${awg(w.gauge)}. 8 AWG is allowed only inside conduit or armor. It has to survive lightning, fault currents and physical damage.`, fine: 100, wires: [w.id], comps: [rod.id, other.id], concept: 'grounding' });
  }

  // 5. Exactly one neutral-to-ground bond per AC system, at the first panel / source.
  const seenNet = new Set<string>();
  for (const src of comps.filter((c) => ['inverter', 'genset'].includes(model(c)))) {
    if (!g.wiresAt(src.id, 'N').length) continue;
    const members: Comp[] = [];
    const nTerms: string[] = [];
    g.walk({ c: src.id, t: 'N' }, () => [], (c, t) => {
      if (model(c) === 'house') return false;
      // Stop at ground: a bonding jumper is ONE bond, not a doorway into the ground network.
      if (roleOf(c, t) === 'ground') return false;
      members.push(c);
      nTerms.push(tkey(c.id, t));
      return true;
    });
    const key = nTerms.sort()[0];
    if (seenNet.has(key)) continue;
    seenNet.add(key);
    const hasLoad = members.some((m) => ['load', 'house', 'panel120', 'dist240'].includes(model(m)));
    if (!hasLoad) continue;
    let bonds = members.filter((m) => m.st.bonded && ['inverter', 'genset', 'panel120', 'dist240'].includes(model(m))).map((m) => m.id);
    bonds = [...new Set(bonds)];
    let wireBonds = 0;
    for (const k of nTerms) {
      const [cid, tid] = k.split('.');
      if (isConsumer(g.comps.get(cid)!)) continue; // a load's neutral on ground is cited in 8b, not counted as a bond
      for (const w of g.wiresAt(cid, tid)) {
        const o = g.other(w, cid, tid);
        if (roleOf(g.comps.get(o.c)!, o.t) === 'ground') wireBonds++;
      }
    }
    const total = bonds.length + wireBonds;
    if (total === 0) out.push({ id: 'no-bond', ref: 'NEC 250.24 / 250.30', title: 'No neutral-to-ground bond', detail: 'Nothing connects neutral to ground anywhere. If a hot wire touches a metal case, the fault current has no easy path home, so the breaker never trips and the case stays live. Bond once — normally at the main panel.', fine: 300, comps: [src.id], concept: 'ngbond' });
    else if (total > 1) out.push({ id: 'multi-bond', ref: 'NEC 250.6 / 250.24(A)(5)', title: 'More than one neutral-to-ground bond', detail: `Found ${total} bonds. Normal neutral current now splits onto the green ground wires and metal parts ("objectionable current"). Keep only ONE bond.`, fine: 200, comps: bonds, concept: 'ngbond' });
    else if (bonds.length === 1) {
      // A panel fed from another panel's breaker is a subpanel: its neutral and ground must stay separate.
      const bp = g.comps.get(bonds[0])!;
      const inputs = part(bp.part).terminals.filter((t) => ['panel120', 'dist240'].includes(model(bp)) && (t.id === 'L' || t.id === 'L1' || t.id === 'L2'));
      const upstream = inputs.flatMap((t) => g.wiresAt(bp.id, t.id).map((w) => g.comps.get(g.other(w, bp.id, t.id).c)!)).find((o) => o && o.id !== bp.id && ['panel120', 'dist240'].includes(model(o)));
      if (upstream) out.push({ id: 'bond-location', ref: 'NEC 250.24(A)(5) / 250.30(A)(1)', title: 'Neutral-ground bond in a subpanel', detail: `The only bond is in the ${short(bp)}, which is fed from the ${short(upstream)}. The bond belongs at the first panel after the source (the main/service panel). In a subpanel, neutral and ground must stay separate — otherwise normal neutral current flows on the ground wires back to the main panel, and the main panel's metal case has no low-resistance fault path.`, fine: 200, comps: [bp.id, upstream.id], concept: 'ngbond' });
    }
  }

  // 6. Max two conductors per ordinary terminal.
  for (const c of comps) {
    for (const t of part(c.part).terminals) {
      if (t.multi) continue;
      const ws = g.wiresAt(c.id, t.id);
      if (ws.length > 2) out.push({ id: 'multi-lug', ref: 'NEC 110.14(A)', title: 'Too many wires on one terminal', detail: `${ws.length} conductors stacked on ${short(c)} ${t.label}. Terminals are listed for one (sometimes two) conductors — use a bus bar.`, fine: 50, comps: [c.id], wires: ws.map((w) => w.id), concept: 'workmanship-loose' });
    }
  }

  // 7. PV string voltage at the coldest morning vs controller limit (NEC 690.7, Table 690.7(A)).
  /** Series string starting at a panel's + terminal: panels and summed Voc. */
  const pvString = (first: Comp) => {
    const panels: Comp[] = [];
    let voc = 0;
    let cur: Comp | undefined = first;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      const here: Comp = cur;
      seen.add(here.id);
      panels.push(here);
      voc += part(here.part).params.voc as number;
      let nxt: Comp | undefined;
      g.walk({ c: here.id, t: 'neg' }, (x, t) => (x.id === here.id ? [] : inLine(x, t)), (x, t, via) => {
        if (x.id === here.id) return via ? false : undefined;
        if (nxt) return false;
        if (model(x) === 'pv') {
          if (t === 'pos') nxt = x;
          return false;
        }
        return IN_LINE.has(model(x)) ? undefined : false;
      });
      cur = nxt;
    }
    return { panels, voc };
  };
  for (const cc of comps.filter((c) => model(c) === 'cc')) {
    const vmax = part(cc.part).params.vPvMax as number;
    let worst: { panels: Comp[]; voc: number } | null = null;
    g.walk({ c: cc.id, t: 'pvp' }, (x, t) => (x.id === cc.id ? [] : inLine(x, t)), (x, t, via) => {
      if (x.id === cc.id) return via ? false : undefined;
      if (model(x) === 'pv') {
        if (t === 'pos') {
          const s = pvString(x);
          if (!worst || s.voc > worst.voc) worst = s;
        }
        return false;
      }
      return IN_LINE.has(model(x)) ? undefined : false;
    });
    const wst = worst as { panels: Comp[]; voc: number } | null;
    if (!wst) continue;
    const cold = wst.voc * PV_COLD_FACTOR;
    if (cold > vmax) out.push({ id: 'pv-voc', ref: 'NEC 690.7(A)', title: 'PV string voltage too high when cold', detail: `${wst.panels.length} panels in series: ${wst.voc.toFixed(1)} V at 25°C, but cold panels make more voltage — about ×${PV_COLD_FACTOR} on a −10°C morning ≈ ${cold.toFixed(1)} V. The controller's limit is ${vmax} V. Use fewer panels per string.`, fine: 150, comps: [cc.id, ...wst.panels.map((p) => p.id)], concept: 'pv-cold-voltage' });
  }

  // 8. Inverter needs a battery disconnect (chapter 3+).
  for (const c of comps) {
    const p = part(c.part);
    if (p.model === 'inverter' && (opts.chapter ?? 0) >= 3) {
      // The disconnect must actually isolate the inverter: with it open, no battery may still reach DC+.
      const reachBattery = (open?: string) => {
        let hit = false;
        const cands: string[] = [];
        g.walk({ c: c.id, t: 'dcp' }, (x, t) => (x.id !== open && ['fuse', 'breaker', 'switch', 'bus'].includes(model(x)) ? part(x.part).terminals.map((q) => q.id).filter((q) => q !== t) : []), (x) => {
          if (model(x) === 'battery') hit = true;
          if (x.id !== open && (model(x) === 'breaker' || x.part === 'disconnect')) cands.push(x.id);
        });
        return { hit, cands: [...new Set(cands)] };
      };
      const all = reachBattery();
      const ok = !all.hit || all.cands.some((id) => !reachBattery(id).hit);
      if (!ok && g.wiresAt(c.id, 'dcp').length) out.push({ id: 'ess-disc', ref: 'NEC 706.15 / 480.7', title: 'No battery disconnect', detail: 'There must be a lockable disconnect (or DC breaker) between the battery and the inverter so it can be safely isolated for service.', fine: 150, comps: [c.id], concept: 'lockout-tagout' });
    }
  }

  // 8b. A hot conductor may only land on a hot terminal (NEC 200.11, 250.24(A)(5), 250.142(B)).
  for (const w of g.world.wires) {
    const ca = g.comps.get(w.a.c), cb = g.comps.get(w.b.c);
    if (!ca || !cb || !g.world.wires.includes(w)) continue;
    if (!g.wiresAt(w.a.c, w.a.t).includes(w)) continue; // not built
    const ra = roleOf(ca, w.a.t), rb = roleOf(cb, w.b.t);
    const hot = (r?: Role) => r === 'line' || r === 'line2';
    const bad = (hot(ra) && (rb === 'neutral' || rb === 'ground')) || (hot(rb) && (ra === 'neutral' || ra === 'ground'));
    if (!bad) continue;
    const h = hot(ra) ? { c: ca, t: w.a.t } : { c: cb, t: w.b.t };
    const o = hot(ra) ? { c: cb, t: w.b.t, r: rb } : { c: ca, t: w.a.t, r: ra };
    out.push({ id: 'hot-to-neutral', ref: 'NEC 200.11 / 250.142(B)', title: o.r === 'ground' ? 'Hot wire landed on a ground terminal' : 'Hot wire landed on a neutral terminal', detail: `A wire joins the ${short(h.c)}'s hot ${h.t} to the ${short(o.c)}'s ${o.r} terminal ${o.t}. ${o.r === 'ground' ? 'That is a dead short through the safety ground — or a live metal case.' : 'Neutral terminals expect ~0 V; a hot there puts the wrong voltage on everything that trusts the neutral (and on 240 V service, 240 V across 120 V loads).'} Hots go to hot terminals (L, L1, L2, branch breakers).`, fine: 250, wires: [w.id], comps: [h.c.id, o.c.id], concept: 'distribution-voltage' });
  }
  //     A consumer's neutral may not land on ground either: that is a neutral-to-ground bond
  //     downstream of the service, and its return current then rides the green wires (250.142(B)).
  for (const w of g.world.wires) {
    if (!g.wiresAt(w.a.c, w.a.t).includes(w)) continue; // not built
    const ends = [{ c: g.comps.get(w.a.c)!, t: w.a.t }, { c: g.comps.get(w.b.c)!, t: w.b.t }];
    const n = ends.find((e) => isConsumer(e.c) && roleOf(e.c, e.t) === 'neutral');
    const gnd = ends.find((e) => e !== n && roleOf(e.c, e.t) === 'ground');
    if (!n || !gnd) continue;
    out.push({ id: 'neutral-on-ground', ref: 'NEC 250.24(A)(5) / 250.142(B)', title: 'Neutral landed on a ground terminal', detail: `The ${short(n.c)}'s neutral wire goes to the ${short(gnd.c)}'s ground terminal. Its return current now flows on the green ground wires and metal cases instead of the white neutral, and a broken ground would leave them live. Land the neutral on the N bar.`, fine: 200, wires: [w.id], comps: [n.c.id, gnd.c.id], concept: 'ngbond' });
  }
  // 8c. A generator must connect its neutral: without it, 120 V loads see a floating, unbalanced
  //     voltage the moment it takes over (NEC 250.30 / 702).
  for (const c of comps) {
    if (model(c) !== 'genset') continue;
    if ((g.wiresAt(c.id, 'L1').length || g.wiresAt(c.id, 'L2').length) && !g.wiresAt(c.id, 'N').length) out.push({ id: 'gen-neutral', ref: 'NEC 250.30 / 702', title: 'Generator neutral not connected', detail: 'Its L1 and L2 are wired but its N terminal is not. When it takes over, the 120 V loads on each leg share one floating return: the lightly loaded leg rises toward 240 V and burns out whatever is on it. Run the neutral to the panel N bar.', fine: 250, comps: [c.id], concept: 'distribution-voltage' });
  }

  // 9. AC appliances on DC, DC devices on AC.
  if (sol) {
    for (const c of comps) {
      const p = part(c.part);
      if (p.model !== 'load') continue;
      const r = sol.comp.get(c.id);
      if (r && /Needs AC|DC device on AC/.test(r.status)) out.push({ id: 'listing', ref: 'NEC 110.3(B)', title: `${p.short} on the wrong kind of power`, detail: r.status, fine: 50, comps: [c.id], concept: 'dc-vs-ac' });
    }
  }

  // 10. Fuse voltage rating (NEC 110.9 / 690.9(D)): blade fuses are rated 32 V DC.
  /** The series string a battery belongs to: its members, total nominal volts and internal resistance. */
  const bankString = (b: Comp) => {
    const seen = new Set<string>([b.id]);
    const q = [b];
    let v = 0;
    let r = 0;
    while (q.length) {
      const x = q.shift()!;
      v += part(x.part).params.vNom as number;
      r += part(x.part).params.rint as number;
      for (const [t, want] of [['neg', 'pos'], ['pos', 'neg']] as const) for (const w of g.wiresAt(x.id, t)) {
        const o = g.other(w, x.id, t);
        const oc = g.comps.get(o.c)!;
        if (model(oc) === 'battery' && o.t === want && !seen.has(oc.id)) { seen.add(oc.id); q.push(oc); }
      }
    }
    return { v, r, key: [...seen].sort().join(',') };
  };
  const bankVolts = (b: Comp) => bankString(b).v;
  /** Battery strings whose + reaches this terminal through wires, bus bars and in-line parts (not loads). */
  const stringsAt = (start: { c: string; t: string }, skip: string, pass: (c: Comp, t: string) => string[]) => {
    const strings = new Map<string, { v: number; r: number; bats: Comp[] }>();
    g.walk(start, (x, t) => (x.id === skip ? [] : pass(x, t)), (x, t, via) => {
      if (x.id === skip) return via ? false : undefined;
      if (model(x) === 'battery') {
        if (t !== 'pos') return false;
        const s = bankString(x);
        const e = strings.get(s.key) ?? { v: s.v, r: s.r, bats: [] };
        e.bats.push(x);
        strings.set(s.key, e);
        return undefined; // parallel jumpers continue from this + post
      }
      return pass(x, t).length || model(x) === 'bus' ? undefined : false;
    });
    return [...strings.values()];
  };
  for (const f of comps.filter((c) => model(c) === 'fuse' && part(c.part).params.kind === 'blade')) {
    let volts = 0;
    let ac = false;
    for (const t of ['a', 'b']) g.walk({ c: f.id, t }, (x, tt) => (x.id === f.id ? [] : inLine(x, tt)), (x, tt, via) => {
      if (x.id === f.id) return via ? false : undefined;
      const m = model(x);
      const r = roleOf(x, tt);
      if (r === 'line' || r === 'line2' || r === 'neutral') { ac = true; volts = Math.max(volts, 120); return false; }
      if (m === 'battery') volts = Math.max(volts, bankVolts(x));
      else if (m === 'inverter') volts = Math.max(volts, part(x.part).params.vDc as number);
      else if (m === 'pv' && tt === 'pos') volts = Math.max(volts, pvString(x).voc * PV_COLD_FACTOR);
      return IN_LINE.has(m) ? undefined : false;
    });
    if (volts > 32) out.push({ id: 'fuse-volt', ref: 'NEC 110.9 / 240.60', title: 'Fuse not rated for this voltage', detail: ac ? 'Automotive blade fuses are rated only 32 V DC. On a 120 V AC circuit the fuse may not be able to stop the arc when it blows. Use a breaker in the panel instead.' : `Automotive blade fuses are rated only 32 V DC, but this circuit runs at about ${volts.toFixed(0)} V. When it blows, the arc inside may keep burning instead of stopping the current. Use a Class-T fuse or a DC breaker rated for the system voltage.`, fine: 150, comps: [f.id], concept: 'fuses' });
  }

  // 11. Interrupting rating (NEC 110.9): the first fuse or breaker off a battery bank must be able
  //     to stop the bank's short-circuit current. Each string adds about V ÷ R_internal.
  if ((opts.chapter ?? 0) >= 3) {
    for (const d of comps.filter((c) => isOcp(c) && part(c.part).params.aic)) {
      const aic = part(d.part).params.aic as number;
      let isc = 0;
      for (const t of ['a', 'b']) for (const s of stringsAt({ c: d.id, t }, d.id, (x, tt) => (['switch', 'bus'].includes(model(x)) ? inLine(x, tt) : []))) isc += s.v / s.r;
      if (isc <= aic) continue;
      out.push({ id: 'aic', ref: 'NEC 110.9', title: `${short(d)} can't interrupt the battery's fault current`, detail: `A short here would draw about ${Math.round(isc / 100) * 100} A from the battery bank, but this ${short(d)} can only interrupt ${aic.toLocaleString()} A. Past that, the arc keeps burning across the blown element. Protect the bank with a Class-T fuse (20 kA) or a DC breaker (10 kA).`, fine: 200, comps: [d.id], concept: 'fuses' });
    }
  }

  // 12. PV must charge a battery through a charge controller (NEC 690.72).
  for (const pv of comps.filter((c) => model(c) === 'pv')) {
    const hit = stringsAt({ c: pv.id, t: 'pos' }, pv.id, inLine);
    if (!hit.length) continue;
    out.push({ id: 'pv-no-cc', ref: 'NEC 690.72', title: 'Solar panel wired straight to a battery', detail: 'Nothing regulates the charge: on a sunny day with low loads the panels keep pushing current until the battery is overcharged, boils (lead-acid) or trips its BMS (lithium). Run the panels through a charge controller.', fine: 200, comps: [pv.id, ...hit.flatMap((x) => x.bats.map((b) => b.id))], concept: 'charge-controller' });
  }

  // 13. Batteries in parallel must have the same voltage (NEC 480.4 / 110.3(B)).
  const mixDone = new Set<string>();
  const vClass = (v: number) => (v > 40 ? 48 : v > 20 ? 24 : 12);
  for (const b of comps.filter((c) => model(c) === 'battery')) {
    if (mixDone.has(b.id)) continue;
    const strs = stringsAt({ c: b.id, t: 'pos' }, '', inLine);
    for (const x of strs) for (const y of x.bats) mixDone.add(y.id);
    const classes = [...new Set(strs.map((x) => vClass(x.v)))];
    if (classes.length < 2) continue;
    out.push({ id: 'bat-mix', ref: 'NEC 480.4 / 110.3(B)', title: 'Batteries of different voltage in parallel', detail: `Their + terminals are joined, but they are ${classes.sort((p, q) => p - q).map((v) => `${v} V`).join(' and ')} banks. The higher one dumps current into the lower one, limited only by their internal resistance. Keep each voltage on its own bus.`, fine: 250, comps: strs.flatMap((x) => x.bats.map((y) => y.id)), concept: 'series-parallel-batteries' });
  }

  // 14. A dwelling service needs a surge protective device (NEC 230.67). Simplified: one grounded
  //     SPD anywhere on the system feeding the house.
  for (const h of comps.filter((c) => model(c) === 'house')) {
    if (!g.wiresAt(h.id, 'L1').length && !g.wiresAt(h.id, 'L2').length) continue;
    let ok = false;
    g.walk({ c: h.id, t: 'L1' }, (x, t) => part(x.part).terminals.map((q) => q.id).filter((q) => q !== t), (x) => {
      if (model(x) === 'spd' && g.wiresAt(x.id, 'G').length) ok = true;
    });
    if (!ok) out.push({ id: 'spd-service', ref: 'NEC 230.67', title: `${short(h)}: no surge protective device`, detail: 'A dwelling service must have an SPD at its panel, with its ground lead wired to the grounding system. Without one, a lightning surge on the long service conductors goes straight into the inverter and appliances.', fine: 150, comps: [h.id], concept: 'lightning-spd' });
  }
  return out;
}

export interface Advice {
  title: string;
  detail: string;
  kind: 'efficiency' | 'safety' | 'reliability';
  comps?: string[];
  wires?: string[];
  concept?: string;
}

function groupNominal(world: World, sol: Solution, g: number): number {
  const info = sol.groupInfo[g];
  if (!info) return 12;
  if (info.acSources.size) return 120;
  let best = 0;
  for (const id of info.dcSources) {
    const c = world.comps.find((x) => x.id === id);
    if (!c) continue;
    const p = part(c.part);
    if (p.model === 'battery') best = Math.max(best, (p.params.vNom as number) > 40 ? 48 : (p.params.vNom as number) > 20 ? 24 : 12);
  }
  return best || Math.max(12, info.maxV - info.minV);
}

export function advise(world: World, sol: Solution): Advice[] {
  const out: Advice[] = [];
  for (const { c, neutral } of returnBreaks(new Graph(world))) {
    if (c.part !== 'switch' || neutral || dcNegGrounded(sol, c)) continue;
    out.push({ kind: 'safety', title: `${part(c.part).short} in the negative wire`, detail: 'With the switch off, the load is still connected to the positive side, so it is "off" but still energized. This DC system is not grounded, so code does not forbid it, but switch the positive conductor instead.', comps: [c.id], concept: 'switch-hot-leg' });
  }
  for (const w of world.wires) {
    if (!w.built || w.damaged) continue;
    const r = sol.wire.get(w.id);
    if (!r || Math.abs(r.i) < 0.3) continue;
    const n = sol.nodeOf.get(tkey(w.a.c, w.a.t));
    if (n === undefined) continue;
    const nom = groupNominal(world, sol, sol.group[n]);
    const pct = (r.vDrop / nom) * 100;
    if ((w.loose ?? 0) > 0.02 && r.pLoss > 2) out.push({ kind: 'safety', title: 'Hot spot: loose connection', detail: `One lug on this ${gauge(w.gauge).label} wire is loose and making ${r.pLoss.toFixed(1)} W of heat right at the terminal. Order a re-torque.`, wires: [w.id], concept: 'workmanship-loose' });
    else if (pct > 3) out.push({ kind: 'efficiency', title: `Voltage drop ${pct.toFixed(1)}% on one conductor`, detail: `${gauge(w.gauge).label}, ${w.length.toFixed(0)} ft, carrying ${Math.abs(r.i).toFixed(1)} A wastes ${r.pLoss.toFixed(1)} W. Thicker wire (smaller AWG number) or a shorter run fixes it.`, wires: [w.id], concept: 'voltage-drop' });
    const amp = gauge(w.gauge).ampacity;
    if (Math.abs(r.i) > amp * 0.8 && Math.abs(r.i) <= amp) out.push({ kind: 'reliability', title: 'Wire near its ampacity', detail: `${Math.abs(r.i).toFixed(1)} A on wire rated ${amp} A. It is running warm.`, wires: [w.id], concept: 'wire-gauge-ampacity' });
  }
  for (const c of world.comps) {
    if (!c.built) continue;
    const p = part(c.part);
    const r = sol.comp.get(c.id);
    if (!r) continue;
    if (p.model === 'inverter' && r.ok && r.p < 30) out.push({ kind: 'efficiency', title: 'Inverter idling', detail: `It is delivering only ${Math.max(0, r.p).toFixed(0)} W but burns ${p.params.idle} W just being on — that is ${((p.params.idle as number) * 24 / 1000).toFixed(2)} kWh a day.`, comps: [c.id], concept: 'inverter-idle' });
    if (p.model === 'cc' && p.params.type === 'pwm' && r.p > 20) out.push({ kind: 'efficiency', title: 'PWM controller is wasting solar', detail: `The panels are held at ${(r.extra.vpv as number).toFixed(1)} V instead of their ~18 V sweet spot. An MPPT controller would harvest roughly 20–30% more.`, comps: [c.id], concept: 'mppt-vs-pwm' });
    if (p.model === 'pv' && (c.st.dirt ?? 0) > 0.08) out.push({ kind: 'efficiency', title: 'Dirty solar panel', detail: `Dust and pollen are blocking ${Math.round((c.st.dirt ?? 0) * 100)}% of the light. Schedule a cleaning.`, comps: [c.id], concept: 'irradiance-shading' });
    if (p.model === 'battery' && p.params.chem === 'la' && (c.st.soc ?? 1) < 0.5) out.push({ kind: 'reliability', title: 'Lead-acid below 50%', detail: 'Every deep cycle shortens its life. Add capacity or cut load.', comps: [c.id], concept: 'depth-of-discharge' });
    if (p.model === 'house' && (r.extra.in as number) > 20) out.push({ kind: 'efficiency', title: 'Unbalanced legs', detail: `Neutral is carrying ${(r.extra.in as number).toFixed(0)} A because L1 and L2 loads differ. Balanced legs cancel on the neutral.`, comps: [c.id], concept: 'neutral-current' });
    if (p.model === 'load' && r.warn && /Under-voltage|overheating/.test(r.warn)) out.push({ kind: 'reliability', title: `${p.short}: ${r.warn}`, detail: r.status, comps: [c.id], concept: 'voltage-drop' });
  }
  return out;
}
