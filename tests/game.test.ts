import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Game, newState } from '../src/game/game';
import type { Comp } from '../src/engine/types';

// Deterministic: crews never get unlucky and never leave loose lugs in these tests.
beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.999);
});

function mk(ch: number) {
  const g = new Game(newState(ch), true);
  g.s.pendingPopups = [];
  return g;
}
function run(g: Game, minutes: number, stepMin = 0.5) {
  for (let t = 0; t < minutes; t += stepMin) {
    g.s.pendingPopups = [];
    g.step(stepMin);
    g.checkObjective();
  }
  g.s.pendingPopups = [];
}
function place(g: Game, p: string, x: number, y: number): Comp {
  const c = g.place(p, x, y);
  if (typeof c === 'string') throw new Error(`${p}: ${c}`);
  return c;
}
function wire(g: Game, a: Comp, at: string, b: Comp, bt: string, gauge = '14') {
  const w = g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, gauge);
  if (typeof w === 'string') throw new Error(w);
  return w;
}
function build(g: Game, maxMin = 600) {
  g.dispatch();
  for (let t = 0; t < maxMin && g.s.jobs.length; t += 1) run(g, 1);
  expect(g.s.jobs.length).toBe(0);
}
const obj = (g: Game) => g.objective?.id;

describe('chapter 1 playthrough', () => {
  it('completes every objective with a correct build', () => {
    const g = mk(0);
    g.s.cash = 5000;
    const bat = place(g, 'bat12-50', 4, 5);
    const bulb = place(g, 'bulb12', 12, 5);
    run(g, 1);
    expect(obj(g)).toBe('loop');
    const fuse = place(g, 'fuse', 7, 4);
    fuse.st.rating = 5;
    const sw = place(g, 'switch', 9.5, 4);
    wire(g, bat, 'pos', fuse, 'a', '14');
    wire(g, fuse, 'b', sw, 'a', '14');
    wire(g, sw, 'b', bulb, 'a', '14');
    wire(g, bulb, 'b', bat, 'neg', '14');
    build(g);
    run(g, 2);
    expect(obj(g)).toBe('meter');
    g.meterVoltage({ c: bulb.id, t: 'a' }, { c: bulb.id, t: 'b' });
    g.meterCurrent(g.world.wires[0].id);
    run(g, 1);
    expect(obj(g)).toBe('switch');
    g.toggle(sw.id);
    run(g, 1);
    g.toggle(sw.id);
    run(g, 2);
    expect(obj(g)).toBe('led');
    const r = place(g, 'r470', 12, 7.5);
    const led = place(g, 'led', 15, 7.5);
    wire(g, sw, 'b', r, 'a', '18');
    wire(g, r, 'b', led, 'a', '18');
    wire(g, led, 'k', bat, 'neg', '18');
    build(g);
    run(g, 2);
    expect(obj(g)).toBe('inspect');
    g.requestInspection();
    g.s.pendingPopups = [];
    run(g, 1);
    expect(g.s.completed).toBe(true);
    expect(g.s.stats.fires).toBe(0);
  });

  it('a dead short with a 30A fuse on 14 AWG still burns (fuse too big)', () => {
    const g = mk(0);
    g.s.cash = 5000;
    const bat = place(g, 'bat12-50', 4, 5);
    const fuse = place(g, 'fuse', 7, 4);
    fuse.st.rating = 30;
    const r = place(g, 'r47', 10, 5);
    wire(g, bat, 'pos', fuse, 'a', '18');
    wire(g, fuse, 'b', r, 'a', '18');
    wire(g, r, 'b', bat, 'neg', '18');
    build(g);
    run(g, 5);
    // 47 Ω across 12 V is ~3 W on a ½ W resistor — it burns open
    expect(r.st.damaged).toBeTruthy();
  });
});

describe('chapter 2', () => {
  it('lockout makes a safe job and the workshop runs', () => {
    const g = mk(1);
    g.s.cash = 20000;
    const disc = g.built('disconnect')[0];
    const bp = g.built('bus-pos')[0];
    const bn = g.built('bus-neg')[0];
    g.toggle(disc.id);
    g.toggleLock(disc.id);
    expect(disc.st.locked).toBe(true);
    const wp = place(g, 'bus-pos', 70, 10);
    const wn = place(g, 'bus-neg', 70, 13);
    wire(g, bp, 'j', wp, 'j', '2');
    wire(g, bn, 'j', wn, 'j', '2');
    build(g);
    run(g, 1);
    expect(g.s.flags.lotoSafe).toBe(true);
    expect(obj(g)).toBe('parallel');
    g.toggleLock(disc.id);
    g.toggle(disc.id);
    const bars = [0, 1, 2].map((k) => place(g, 'lightbar12', 80, 9 + k * 2));
    for (const b of bars) {
      wire(g, wp, 'j', b, 'pos', '14');
      wire(g, b, 'neg', wn, 'j', '14');
    }
    const fan = place(g, 'fan12', 75, 22);
    const fr = place(g, 'fridge12', 88, 22);
    wire(g, wp, 'j', fan, 'pos', '12');
    wire(g, fan, 'neg', wn, 'j', '12');
    wire(g, wp, 'j', fr, 'pos', '12');
    wire(g, fr, 'neg', wn, 'j', '12');
    build(g);
    run(g, 120);
    expect(g.s.objectivesDone).toContain('parallel');
    expect(g.s.objectivesDone).toContain('shop');
    expect(g.s.stats.injuries).toBe(0);
  });
});

describe('chapter 3', () => {
  it('24 V solar cabin produces AC and charges', () => {
    const g = mk(2);
    g.s.cash = 50000;
    g.s.t = 9 * 60;
    const b1 = place(g, 'bat12-100', 44, 34);
    const b2 = place(g, 'bat12-100', 44, 37);
    const ft = place(g, 'fuse-t', 46.4, 35.7);
    ft.st.rating = 150;
    const cf = place(g, 'breaker-dc', 46.3, 37.6); // a blade fuse can't interrupt the bank's ~1500 A (NEC 110.9)
    cf.st.rating = 40;
    const cc = place(g, 'cc-mppt30', 52, 37);
    const disc = place(g, 'disconnect', 52, 32);
    const inv = place(g, 'inv2000-24', 57, 32);
    const pnl = place(g, 'panel120', 63, 32);
    pnl.st.bonded = true;
    const rod = place(g, 'rod', 38, 45);
    // series bank: b1+ -> b2-
    wire(g, b1, 'pos', b2, 'neg', '2/0');
    wire(g, b2, 'pos', ft, 'a', '2/0');
    wire(g, ft, 'b', disc, 'a', '2/0');
    wire(g, disc, 'b', inv, 'dcp', '2/0');
    wire(g, b1, 'neg', inv, 'dcn', '2/0');
    wire(g, inv, 'L', pnl, 'L', '10');
    wire(g, inv, 'N', pnl, 'N', '10');
    wire(g, inv, 'G', pnl, 'G', '6'); // EGC for a 150 A DC circuit: 6 AWG (NEC 250.122)
    wire(g, pnl, 'G', rod, 'G', '6');
    build(g);
    g.toggle(inv.id);
    // controller: battery first
    wire(g, b2, 'pos', cf, 'a', '8');
    wire(g, cf, 'b', cc, 'bp', '8');
    wire(g, cc, 'bn', b1, 'neg', '8');
    build(g);
    const panels = [0, 1, 2, 3].map((k) => place(g, 'pv200', 35 + k * 7, 62));
    wire(g, panels[0], 'neg', panels[1], 'pos', '10');
    wire(g, panels[2], 'neg', panels[3], 'pos', '10');
    const pp = place(g, 'bus-pos', 50, 70);
    const pn = place(g, 'bus-neg', 50, 73);
    wire(g, panels[0], 'pos', pp, 'j', '10');
    wire(g, panels[2], 'pos', pp, 'j', '10');
    wire(g, panels[1], 'neg', pn, 'j', '10');
    wire(g, panels[3], 'neg', pn, 'j', '10');
    for (const p of panels) wire(g, p, 'G', rod, 'G', '10');
    wire(g, pp, 'j', cc, 'pvp', '10');
    wire(g, pn, 'j', cc, 'pvn', '10');
    build(g);
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 + 10 * 60; // next morning
    run(g, 20, 0.2);
    expect(cc.st.damaged).toBeFalsy();
    const r = g.reading(cc.id)!;
    expect(r.extra.sys).toBe(24);
    expect(r.i).toBeGreaterThan(5);
    expect(g.s.objectivesDone).toContain('charge');
    expect(g.s.objectivesDone).toContain('ac');
    // appliances
    const fixed = g.world.comps.filter((c) => c.fixed);
    fixed.forEach((a, k) => {
      const br = k >= 2 ? '12' : '14';
      wire(g, pnl, `b${k + 1}`, a, 'L', br);
      wire(g, a, 'N', pnl, 'N', br);
      wire(g, a, 'G', pnl, 'G', br);
    });
    g.toggle(inv.id);
    g.toggleLock(inv.id);
    build(g);
    g.toggleLock(inv.id);
    g.toggle(inv.id);
    run(g, 30, 0.5);
    const v = g.inspectNow();
    expect(v.map((x) => x.id)).toEqual([]);
    expect(g.s.objectivesDone).toContain('ground');
    run(g, 60 * 14, 1);
    expect(g.s.objectivesDone).toContain('loads');
    expect(g.s.stats.fires).toBe(0);
  });
});

describe('chapter 4', () => {
  it('split-phase plant powers a house', () => {
    const g = mk(3);
    g.s.cash = 100000;
    const bat = place(g, 'bat48-lfp', 18, 46);
    const ft = place(g, 'fuse-t', 23, 45);
    ft.st.rating = 200;
    const br = place(g, 'breaker-dc', 26, 46);
    br.st.rating = 125;
    const inv = place(g, 'inv6000', 31, 47);
    const dp = place(g, 'dist240', 38, 50);
    dp.st.bonded = true;
    wire(g, bat, 'pos', ft, 'a', '4/0');
    wire(g, ft, 'b', br, 'a', '4/0');
    wire(g, br, 'b', inv, 'dcp', '4/0');
    wire(g, bat, 'neg', inv, 'dcn', '4/0');
    wire(g, inv, 'L1', dp, 'L1', '2/0');
    wire(g, inv, 'L2', dp, 'L2', '2/0');
    wire(g, inv, 'N', dp, 'N', '2/0');
    build(g);
    g.toggle(inv.id);
    run(g, 2);
    expect(g.s.objectivesDone).toContain('plant');
    const h1 = g.built('house')[0];
    wire(g, dp, 'f1a', h1, 'L1', '6');
    wire(g, dp, 'f1b', h1, 'L2', '6');
    wire(g, dp, 'N', h1, 'N', '6');
    g.toggle(inv.id);
    g.toggleLock(inv.id);
    build(g, 2000);
    g.toggleLock(inv.id);
    g.toggle(inv.id);
    run(g, 5);
    expect(g.reading(h1.id)!.ok).toBe(true);
    expect(g.s.objectivesDone).toContain('house1');
  });
});
