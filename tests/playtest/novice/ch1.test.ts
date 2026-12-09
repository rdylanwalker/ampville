import { describe, it } from 'vitest';
import { Game, newState } from '../../../src/game/game';
import type { Comp } from '../../../src/engine/types';

const L = (...a: unknown[]) => console.log('[novice]', ...a);
function mk(ch: number) {
  const g = new Game(newState(ch), true);
  g.s.pendingPopups = [];
  return g;
}
const popups: string[] = [];
function run(g: Game, minutes: number, stepMin = 0.5) {
  for (let t = 0; t < minutes; t += stepMin) {
    for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 160)}`);
    g.s.pendingPopups = [];
    g.step(stepMin);
    g.checkObjective();
  }
  for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 160)}`);
  g.s.pendingPopups = [];
}
function place(g: Game, p: string, x: number, y: number): Comp {
  const c = g.place(p, x, y);
  if (typeof c === 'string') throw new Error(`${p}: ${c}`);
  return c;
}
function wire(g: Game, a: Comp, at: string, b: Comp, bt: string, gauge = '14') {
  const w = g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, gauge);
  if (typeof w === 'string') { L('addWire failed:', w); return null; }
  return w;
}
function build(g: Game, maxMin = 600) {
  g.dispatch();
  for (let t = 0; t < maxMin && g.s.jobs.some((j) => j.status !== 'planned'); t += 1) run(g, 1);
}
const st = (g: Game, tag: string) => L(tag, 'cash', g.s.cash.toFixed(2), 'obj', g.objective?.id, 'note', g.s.objectiveNote, 'inj', g.s.stats.injuries, 'fires', g.s.stats.fires, 'workers', g.s.workers.map((w) => w.status).join(','), 'jobs', g.s.jobs.map((j) => `${j.label}:${j.status}`).join(';'));

describe('ch1 novice', () => {
  it('literal path: battery+bulb, two wires, dispatch', () => {
    popups.length = 0;
    const g = mk(0);
    st(g, 'start');
    const bat = place(g, 'bat12-50', 4, 5);
    const bulb = place(g, 'bulb12', 12, 5);
    run(g, 1);
    st(g, 'placed');
    wire(g, bat, 'pos', bulb, 'a');
    wire(g, bulb, 'b', bat, 'neg');
    build(g);
    run(g, 2);
    st(g, 'after loop');
    L('bulb reading', g.reading(bulb.id)?.status);
    L('loose wires', g.world.wires.map((w) => w.loose));
    L('popups', popups);
  });

  it('beginner short: wire + straight to − (thinks "close the loop")', () => {
    for (let trial = 0; trial < 3; trial++) {
      popups.length = 0;
      const g = mk(0);
      const bat = place(g, 'bat12-50', 4, 5);
      const bulb = place(g, 'bulb12', 12, 5);
      wire(g, bat, 'pos', bulb, 'a');
      wire(g, bulb, 'a', bat, 'neg'); // both on same bulb terminal -> dead short
      build(g);
      run(g, 30);
      st(g, `short trial ${trial}`);
      L('popups', popups);
      // Recovery attempt: can we still buy a fuse / switch / anything?
      L('try place fuse:', typeof g.place('fuse', 8, 4) === 'string' ? g.place('fuse', 8, 4) : 'ok');
      L('try place bulb:', (() => { const r = g.place('bulb12', 12, 7.5); return typeof r === 'string' ? r : 'ok'; })());
      L('battery state', JSON.stringify(bat.st), 'wires dmg', g.world.wires.map((w) => w.damaged));
      run(g, 60 * 24);
      st(g, 'after a day');
    }
  });

  it('no fuse short via resistor 47 ohm & LED no resistor', () => {
    popups.length = 0;
    const g = mk(0);
    const bat = place(g, 'bat12-50', 4, 5);
    const led = place(g, 'led', 10, 5);
    wire(g, bat, 'pos', led, 'a', '18');
    wire(g, led, 'k', bat, 'neg', '18');
    build(g);
    run(g, 10);
    st(g, 'led direct');
    L('led', g.reading(led.id)?.status, JSON.stringify(led.st));
    L('popups', popups);
    // replace LED
    g.orderReplace(led.id);
    st(g, 'after orderReplace');
  });

  it('switch on negative side, then fix; fuse default rating', () => {
    popups.length = 0;
    const g = mk(0);
    const bat = place(g, 'bat12-50', 4, 5);
    const bulb = place(g, 'bulb12', 12, 5);
    const w1 = wire(g, bat, 'pos', bulb, 'a')!;
    const w2 = wire(g, bulb, 'b', bat, 'neg')!;
    build(g);
    run(g, 2);
    g.meterVoltage({ c: bulb.id, t: 'a' }, { c: bulb.id, t: 'b' });
    g.meterCurrent(w1.id);
    run(g, 1);
    st(g, 'at switch obj');
    // novice puts switch in the - wire
    g.remove({ wireId: w2.id });
    const sw = place(g, 'switch', 9, 7.5);
    wire(g, bulb, 'b', sw, 'a');
    wire(g, sw, 'b', bat, 'neg');
    build(g);
    run(g, 2);
    g.toggle(sw.id); run(g, 1); g.toggle(sw.id); run(g, 2);
    st(g, 'switch on negative');
    // fix: move to + side
    g.remove({ wireId: w1.id });
    const sw2 = place(g, 'switch', 8, 3.5);
    wire(g, bat, 'pos', sw2, 'a');
    wire(g, sw2, 'b', bulb, 'a');
    build(g);
    run(g, 2);
    st(g, 'two switches');
    g.toggle(sw2.id); run(g, 1); g.toggle(sw2.id); run(g, 2);
    st(g, 'after toggling + switch');
    L('violations', g.inspectNow().map((v) => v.id + ':' + v.title));
    L('popups', popups);
  });
});
