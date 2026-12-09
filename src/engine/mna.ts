// Nodal analysis: every element is reduced to conductances and current sources
// (Norton equivalents), so solving G·v = i gives every node voltage.
// Node 0 is EARTH (the reference). Networks that only touch each other through
// earth are independent and are solved separately.

export interface GElem {
  a: number;
  b: number;
  g: number;
}
export interface IElem {
  /** Current flows from `from`, through the source, into `to`. */
  from: number;
  to: number;
  i: number;
}

export class Netlist {
  nodeCount = 1; // node 0 = earth
  gs: GElem[] = [];
  is: IElem[] = [];

  newNode(): number {
    return this.nodeCount++;
  }
  g(a: number, b: number, g: number) {
    if (a === b || !(g > 0) || !isFinite(g)) return;
    this.gs.push({ a, b, g });
  }
  r(a: number, b: number, ohms: number) {
    this.g(a, b, 1 / Math.max(ohms, 1e-6));
  }
  i(from: number, to: number, amps: number) {
    if (from === to || amps === 0 || !isFinite(amps)) return;
    this.is.push({ from, to, i: amps });
  }
  /** Ideal source V in series with R (Norton form). `pos` ends up V above `neg`. */
  vsrc(pos: number, neg: number, volts: number, ohms: number) {
    const r = Math.max(ohms, 1e-6);
    this.g(pos, neg, 1 / r);
    this.i(neg, pos, volts / r);
  }
  /** Piecewise-linear diode, conducting: I(a→k) = (Va − Vk − vf)/r. */
  diodeOn(a: number, k: number, vf: number, ohms: number) {
    const r = Math.max(ohms, 1e-6);
    this.g(a, k, 1 / r);
    this.i(k, a, vf / r);
  }
}

class DSU {
  p: Int32Array;
  constructor(n: number) {
    this.p = new Int32Array(n);
    for (let i = 0; i < n; i++) this.p[i] = i;
  }
  find(x: number): number {
    while (this.p[x] !== x) {
      this.p[x] = this.p[this.p[x]];
      x = this.p[x];
    }
    return x;
  }
  union(a: number, b: number) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p[ra] = rb;
  }
}

export interface SolveResult {
  v: Float64Array;
  /** group id per node (node 0 = -1). Nodes in the same group are conductively connected. */
  group: Int32Array;
  groups: number[][];
}

const LEAK = 1e-9; // every node leaks to earth so floating circuits are still solvable

export function solveNetlist(net: Netlist): SolveResult {
  const n = net.nodeCount;
  const dsu = new DSU(n);
  for (const e of net.gs) if (e.a !== 0 && e.b !== 0 && e.g > 1e-7) dsu.union(e.a, e.b);
  for (const e of net.is) if (e.from !== 0 && e.to !== 0) dsu.union(e.from, e.to);

  const group = new Int32Array(n).fill(-1);
  const groups: number[][] = [];
  const rootToGroup = new Map<number, number>();
  for (let k = 1; k < n; k++) {
    const r = dsu.find(k);
    let gi = rootToGroup.get(r);
    if (gi === undefined) {
      gi = groups.length;
      rootToGroup.set(r, gi);
      groups.push([]);
    }
    group[k] = gi;
    groups[gi].push(k);
  }

  const local = new Int32Array(n).fill(-1);
  for (const nodes of groups) nodes.forEach((node, idx) => (local[node] = idx));

  // Bucket elements by group.
  const gByGroup: GElem[][] = groups.map(() => []);
  const iByGroup: IElem[][] = groups.map(() => []);
  for (const e of net.gs) {
    const gi = e.a !== 0 ? group[e.a] : e.b !== 0 ? group[e.b] : -1;
    if (gi >= 0) gByGroup[gi].push(e);
  }
  for (const e of net.is) {
    const gi = e.from !== 0 ? group[e.from] : e.to !== 0 ? group[e.to] : -1;
    if (gi >= 0) iByGroup[gi].push(e);
  }

  const v = new Float64Array(n);
  for (let gi = 0; gi < groups.length; gi++) {
    const nodes = groups[gi];
    const m = nodes.length;
    const A = new Float64Array(m * m);
    const b = new Float64Array(m);
    for (let k = 0; k < m; k++) A[k * m + k] = LEAK;
    for (const e of gByGroup[gi]) {
      const ia = e.a === 0 ? -1 : local[e.a];
      const ib = e.b === 0 ? -1 : local[e.b];
      if (ia >= 0) A[ia * m + ia] += e.g;
      if (ib >= 0) A[ib * m + ib] += e.g;
      if (ia >= 0 && ib >= 0) {
        A[ia * m + ib] -= e.g;
        A[ib * m + ia] -= e.g;
      }
    }
    for (const e of iByGroup[gi]) {
      if (e.to !== 0) b[local[e.to]] += e.i;
      if (e.from !== 0) b[local[e.from]] -= e.i;
    }
    const x = gauss(A, b, m);
    for (let k = 0; k < m; k++) v[nodes[k]] = x[k];
  }
  return { v, group, groups };
}

/** Dense Gaussian elimination with partial pivoting (in place). */
export function gauss(A: Float64Array, b: Float64Array, m: number): Float64Array {
  for (let col = 0; col < m; col++) {
    let piv = col;
    let best = Math.abs(A[col * m + col]);
    for (let r = col + 1; r < m; r++) {
      const val = Math.abs(A[r * m + col]);
      if (val > best) {
        best = val;
        piv = r;
      }
    }
    if (best < 1e-18) continue;
    if (piv !== col) {
      for (let c = col; c < m; c++) {
        const t = A[col * m + c];
        A[col * m + c] = A[piv * m + c];
        A[piv * m + c] = t;
      }
      const t = b[col];
      b[col] = b[piv];
      b[piv] = t;
    }
    const d = A[col * m + col];
    for (let r = col + 1; r < m; r++) {
      const f = A[r * m + col] / d;
      if (f === 0) continue;
      for (let c = col; c < m; c++) A[r * m + c] -= f * A[col * m + c];
      b[r] -= f * b[col];
    }
  }
  const x = new Float64Array(m);
  for (let r = m - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < m; c++) s -= A[r * m + c] * x[c];
    const d = A[r * m + r];
    x[r] = Math.abs(d) < 1e-18 ? 0 : s / d;
  }
  return x;
}
