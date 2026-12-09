import { initState } from '../src/engine/models';
import { part } from '../src/engine/parts';
import type { Comp, Env, Wire, World } from '../src/engine/types';

export function world(): World {
  return { comps: [], wires: [], nextId: 1 };
}
export function add(w: World, partId: string, x = 0, y = 0, st: Partial<Comp['st']> = {}): Comp {
  const c: Comp = { id: `c${w.nextId++}`, part: partId, x, y, built: true, st: { ...initState(part(partId)), ...st } };
  w.comps.push(c);
  return c;
}
export function wire(w: World, a: Comp, at: string, b: Comp, bt: string, gauge = '14', length = 3): Wire {
  const wr: Wire = { id: `w${w.nextId++}`, a: { c: a.id, t: at }, b: { c: b.id, t: bt }, gauge, length, built: true, tempC: 25 };
  w.wires.push(wr);
  return wr;
}
export function env(over: Partial<Env> = {}): Env {
  return { t: 12 * 60, hour: 12, sun: 1, ambientC: 25, sunAt: () => 1, loadScale: 1, heatLoad: 1, ...over };
}
