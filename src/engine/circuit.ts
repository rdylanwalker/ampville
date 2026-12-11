// Builds the netlist from the built world, iterates non-linear parts to
// convergence and produces readings for every component and wire.

import { Netlist, solveNetlist } from './mna';
import { MODELS, reading, type ReadCtx, type Scratch } from './models';
import { compPart, part } from './parts';
import type { Comp, CompReading, Env, Flows, GroupInfo, Wire, WireReading, World } from './types';
import { wireResistance } from './wire';

export interface Solution {
  nodeOf: Map<string, number>;
  internalOf: Map<string, number>;
  v: Float64Array;
  group: Int32Array;
  groups: number[][];
  groupInfo: GroupInfo[];
  /** groups that have a conductive path to earth (ground rod, service ground) */
  grounded: Set<number>;
  comp: Map<string, CompReading>;
  wire: Map<string, WireReading>;
  flows: Flows;
  its: Map<string, Scratch>;
  iterations: number;
  /** false if the piecewise-linear solve hit its iteration cap (results unreliable) */
  converged: boolean;
  /** AC sources whose HOT conductors are tied together (not just a shared neutral). */
  acParallel: string[][];
  /** AC sources whose hot side is connected to a DC source's + (or other non-return) side. */
  dcOnAc: string[];
  readCtx: Map<string, ReadCtx>;
}

export const tkey = (c: string, t: string) => `${c}.${t}`;

export function wireOhms(w: Wire) {
  return wireResistance(w.gauge, w.length) + (w.loose ?? 0);
}

export function emptyFlows(): Flows {
  return { generated: 0, delivered: 0, wireLoss: 0, convLoss: 0, idleLoss: 0, batteryLoss: 0, batteryNet: 0, fuelGph: 0, purchasedW: 0 };
}

/** Persistent iteration scratch lets converters start from last frame's operating point. */
const SCRATCH = new WeakMap<World, Map<string, Scratch>>();
/** Forget a component's solver memory (call when it is replaced or reinstalled). */
export function resetScratch(world: World, compId: string) {
  SCRATCH.get(world)?.delete(compId);
}

export function solveWorld(world: World, env: Env, opts: { includePlanned?: boolean } = {}): Solution {
  const comps = world.comps.filter((c) => (opts.includePlanned ? !c.removing || c.built : c.built));
  const compById = new Map(comps.map((c) => [c.id, c]));
  const nodeOf = new Map<string, number>();
  const internalOf = new Map<string, number>();
  let count = 1;
  for (const c of comps) for (const t of part(c.part).terminals) nodeOf.set(tkey(c.id, t.id), count++);

  let scratchAll = SCRATCH.get(world);
  if (!scratchAll || opts.includePlanned) {
    scratchAll = new Map();
    if (!opts.includePlanned) SCRATCH.set(world, scratchAll);
  }
  const its = new Map<string, Scratch>();
  for (const c of comps) {
    let s = scratchAll.get(c.id);
    if (!s) {
      s = {};
      scratchAll.set(c.id, s);
    }
    its.set(c.id, s);
  }

  const wires = world.wires.filter(
    (w) => (opts.includePlanned ? true : w.built) && !w.damaged && compById.has(w.a.c) && compById.has(w.b.c),
  );

  const internal = (cid: string) => (key: string) => {
    const k = `${cid}#${key}`;
    let n = internalOf.get(k);
    if (n === undefined) {
      n = count++;
      internalOf.set(k, n);
    }
    return n;
  };
  const nodeFn = (cid: string) => (t: string) => nodeOf.get(tkey(cid, t)) ?? 0;

  let sol = solveNetlist(new Netlist());
  let sources: { domain: 'dc' | 'ac'; node: number; comp: string }[] = [];
  let net = new Netlist();
  const readCtx = new Map<string, ReadCtx>();
  let iterations = 0;

  const mkRead = (c: Comp): ReadCtx => {
    const n = nodeFn(c.id);
    const ii = internal(c.id);
    return {
      comp: c,
      part: compPart(c),
      env,
      it: its.get(c.id)!,
      v: (t) => sol.v[n(t)] ?? 0,
      vi: (k) => sol.v[ii(k)] ?? 0,
      joined: (a, b) => {
        const ga = sol.group[n(a)];
        return ga >= 0 && ga === sol.group[n(b)];
      },
      domains: (t) => {
        const g = sol.group[n(t)];
        return g >= 0 && infos[g] ? infos[g].domains : new Set();
      },
    };
  };
  let infos: GroupInfo[] = [];

  const MAX_IT = 60;
  let converged = false;
  for (iterations = 0; iterations < MAX_IT; iterations++) {
    net = new Netlist();
    sources = [];
    for (const w of wires) {
      const a = nodeOf.get(tkey(w.a.c, w.a.t));
      const b = nodeOf.get(tkey(w.b.c, w.b.t));
      if (a !== undefined && b !== undefined) net.r(a, b, wireOhms(w));
    }
    for (const c of comps) {
      const p = compPart(c);
      MODELS[p.model].stamp({
        net,
        comp: c,
        part: p,
        env,
        it: its.get(c.id)!,
        n: nodeFn(c.id),
        internal: internal(c.id),
        source: (domain, node) => sources.push({ domain, node, comp: c.id }),
      });
    }
    net.nodeCount = Math.max(net.nodeCount, count);
    sol = solveNetlist(net);
    let changed = false;
    for (const c of comps) {
      const p = part(c.part);
      const m = MODELS[p.model];
      if (m.iterate && m.iterate(mkRead(c))) changed = true;
    }
    if (!changed) { converged = true; break; }
  }

  // group information
  infos = sol.groups.map((nodes) => {
    let minV = Infinity;
    let maxV = -Infinity;
    for (const n of nodes) {
      const v = sol.v[n];
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    return { minV, maxV, domains: new Set<'dc' | 'ac'>(), acSources: new Set<string>(), dcSources: new Set<string>() };
  });
  for (const s of sources) {
    const g = sol.group[s.node];
    if (g < 0) continue;
    infos[g].domains.add(s.domain);
    (s.domain === 'ac' ? infos[g].acSources : infos[g].dcSources).add(s.comp);
  }
  const grounded = new Set<number>();
  for (const e of net.gs) {
    if (e.g < 1e-6) continue;
    if (e.a === 0 && e.b !== 0) grounded.add(sol.group[e.b]);
    if (e.b === 0 && e.a !== 0) grounded.add(sol.group[e.a]);
  }

  // Hot-conductor connectivity: union over low-impedance elements (wires, closed switches and
  // breakers, source resistance), ignoring return conductors (neutral, ground, DC negative) and
  // earth. Two sources linked here are truly paralleled. Loads (> 2 Ω) don't count: two
  // unsynchronised inverters on L1/L2 only put a wandering voltage across a 240 V load.
  const HOT_TIE_G = 0.5; // ≤ 2 Ω: any wire run in the game, never a 120/240 V load
  const RETURN = new Set(['neutral', 'ground', 'neg']);
  const isReturn = new Uint8Array(count + 1);
  for (const c of comps) for (const t of part(c.part).terminals) if (RETURN.has(t.role)) isReturn[nodeOf.get(tkey(c.id, t.id))!] = 1;
  const uf = Array.from({ length: count + 1 }, (_, k) => k);
  const find = (x: number): number => (uf[x] === x ? x : (uf[x] = find(uf[x])));
  for (const e of net.gs) {
    if (e.g < HOT_TIE_G || e.a === 0 || e.b === 0 || isReturn[e.a] || isReturn[e.b]) continue;
    uf[find(e.a)] = find(e.b);
  }
  const acSrc = sources.filter((x) => x.domain === 'ac');
  const dcSrc = sources.filter((x) => x.domain === 'dc');
  const byRoot = new Map<number, Set<string>>();
  for (const x of acSrc) {
    const r = find(x.node);
    if (!byRoot.has(r)) byRoot.set(r, new Set());
    byRoot.get(r)!.add(x.comp);
  }
  const acParallel = [...byRoot.values()].filter((v) => v.size > 1).map((v) => [...v]);
  const dcRoots = new Set(dcSrc.map((x) => find(x.node)));
  const dcOnAc = [...new Set(acSrc.filter((x) => dcRoots.has(find(x.node))).map((x) => x.comp))];

  const compR = new Map<string, CompReading>();
  const flows = emptyFlows();
  for (const c of comps) {
    const p = part(c.part);
    const m = MODELS[p.model];
    const rc = mkRead(c);
    readCtx.set(c.id, rc);
    let r: CompReading;
    try {
      r = m.read(rc);
    } catch {
      r = reading({ status: 'error' });
    }
    compR.set(c.id, r);
    m.flows?.(r, rc, flows);
  }
  const wireR = new Map<string, WireReading>();
  for (const w of wires) {
    const a = nodeOf.get(tkey(w.a.c, w.a.t));
    const b = nodeOf.get(tkey(w.b.c, w.b.t));
    if (a === undefined || b === undefined) continue;
    const R = wireOhms(w);
    const vd = sol.v[a] - sol.v[b];
    const i = vd / R;
    wireR.set(w.id, { i, vDrop: Math.abs(vd), pLoss: i * i * R });
    flows.wireLoss += i * i * R;
  }
  return { nodeOf, internalOf, v: sol.v, group: sol.group, groups: sol.groups, groupInfo: infos, grounded, comp: compR, wire: wireR, flows, its, iterations, converged, acParallel, dcOnAc, readCtx };
}

/**
 * Voltage a worker is exposed to at a terminal: relative to earth for grounded
 * systems, or relative to the most-negative conductor of a floating system.
 */
export function liveVoltage(sol: Solution, compId: string, termId: string): number {
  const n = sol.nodeOf.get(tkey(compId, termId));
  if (n === undefined) return 0;
  const g = sol.group[n];
  if (g < 0) return 0;
  const info = sol.groupInfo[g];
  if (!info) return 0;
  const v = sol.v[n];
  if (sol.grounded.has(g)) return Math.abs(v);
  return Math.max(v - info.minV, 0);
}

export function termVoltage(sol: Solution, compId: string, termId: string): number | undefined {
  const n = sol.nodeOf.get(tkey(compId, termId));
  return n === undefined ? undefined : sol.v[n];
}
