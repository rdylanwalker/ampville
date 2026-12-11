// Regression tests for bugs and exploits found in the multi-persona playtest,
// plus the money-recovery features (sell-back, loans, service calls, insolvency).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comp } from '../src/engine/types';
import { CONTRACT_MIN, CONTRACT_PAY, Game, newState, wirePos } from '../src/game/game';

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
function build(g: Game, maxMin = 900) {
  g.dispatch();
  for (let t = 0; t < maxMin && g.s.jobs.length; t += 1) run(g, 1);
  expect(g.s.jobs.length).toBe(0);
}

describe('money exploits', () => {
  it('dragging a planned part then cancelling its wire refunds only what was paid', () => {
    const g = mk(3);
    const start = g.s.cash;
    const a = place(g, 'bus-pos', 60, 60);
    const b = place(g, 'bus-pos', 62, 60);
    const w = wire(g, a, 'j', b, 'j', '4/0');
    expect(g.movePlanned(b.id, 90, 120)).toBeNull(); // longer wire: charged the difference
    g.remove({ wireId: w.id });
    g.remove({ compId: a.id });
    g.remove({ compId: b.id });
    expect(g.s.cash).toBeCloseTo(start, 6);
  });

  it('refuel is billed on delivery, not at order time', () => {
    const g = mk(3);
    const gen = place(g, 'genset7k', 60, 100);
    build(g);
    gen.st.fuel = 30;
    g.orderRefuel(gen.id); // full tank: refused
    expect(g.s.jobs.length).toBe(0);
    gen.st.fuel = 10;
    const before = g.s.cash;
    g.orderRefuel(gen.id);
    expect(g.s.cash).toBe(before); // nothing charged yet
    gen.st.fuel = 2;
    build(g);
    expect(gen.st.fuel).toBe(30);
    // 28 gallons delivered and billed (wages also ran while the crew drove)
    const fuel = Object.values(g.s.ledger).reduce((acc, l) => acc + (l.items.Fuel ?? 0), 0);
    expect(fuel).toBeCloseTo(-28 * g.s.fuelPrice, 4);
  });

  it('re-selecting the same fuse rating does not give a free replacement', () => {
    const g = mk(1);
    const fuse = g.built('fuse')[0];
    fuse.st.blown = true;
    const before = g.s.cash;
    g.setRating(fuse.id, fuse.st.rating!);
    expect(g.s.cash).toBe(before - 3);
  });
});

describe('engine bugs', () => {
  it('a motor that starts normally does not slowly burn out', () => {
    const g = mk(1);
    g.s.cash = 20000;
    const bp = g.built('bus-pos')[0];
    const bn = g.built('bus-neg')[0];
    const wp = place(g, 'bus-pos', 70, 10);
    const wn = place(g, 'bus-neg', 70, 13);
    wire(g, bp, 'j', wp, 'j', '2');
    wire(g, bn, 'j', wn, 'j', '2');
    const fr = place(g, 'fridge12', 88, 22);
    const fan = place(g, 'fan12', 75, 22);
    wire(g, wp, 'j', fr, 'pos', '12');
    wire(g, fr, 'neg', wn, 'j', '12');
    wire(g, wp, 'j', fan, 'pos', '12');
    wire(g, fan, 'neg', wn, 'j', '12');
    build(g);
    run(g, 8 * 60, 1);
    expect(fr.st.damaged).toBeFalsy();
    expect(fr.st.dmg ?? 0).toBeLessThan(0.02);
    expect(fan.st.dmg ?? 0).toBeLessThan(0.02);
  });

  it('series solar strings survive dawn', () => {
    const g = mk(2);
    g.s.cash = 50000;
    const b1 = place(g, 'bat12-100', 44, 34);
    const b2 = place(g, 'bat12-100', 44, 37);
    const cf = place(g, 'fuse', 46.3, 37.6);
    cf.st.rating = 40;
    const cc = place(g, 'cc-mppt30', 52, 37);
    wire(g, b1, 'pos', b2, 'neg', '2/0');
    wire(g, b2, 'pos', cf, 'a', '8');
    wire(g, cf, 'b', cc, 'bp', '8');
    wire(g, cc, 'bn', b1, 'neg', '8');
    build(g);
    const panels = [0, 1, 2, 3].map((k) => place(g, 'pv200', 35 + k * 7, 62));
    const pp = place(g, 'bus-pos', 50, 70);
    const pn = place(g, 'bus-neg', 50, 73);
    for (let s = 0; s < 4; s += 2) {
      wire(g, panels[s], 'neg', panels[s + 1], 'pos', '10');
      wire(g, panels[s], 'pos', pp, 'j', '10');
      wire(g, panels[s + 1], 'neg', pn, 'j', '10');
    }
    wire(g, pp, 'j', cc, 'pvp', '10');
    wire(g, pn, 'j', cc, 'pvn', '10');
    build(g);
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 + 5.5 * 60;
    run(g, 120, 0.25);
    expect(panels.every((p) => !p.st.damaged)).toBe(true);
    expect(cc.st.damaged).toBeFalsy();
  });

  it('a lithium battery cut off by its BMS can be recharged by solar', () => {
    const g = mk(4); // sandbox
    const bat = place(g, 'bat48-lfp', 20, 50);
    const f = place(g, 'fuse-t', 24, 49);
    f.st.rating = 125;
    const cc = place(g, 'cc-mppt60', 30, 50);
    const p1 = place(g, 'pv400', 40, 70);
    const p2 = place(g, 'pv400', 48, 70);
    wire(g, bat, 'pos', f, 'a', '2');
    wire(g, f, 'b', cc, 'bp', '6');
    wire(g, cc, 'bn', bat, 'neg', '6');
    build(g);
    wire(g, p1, 'neg', p2, 'pos', '10');
    wire(g, p1, 'pos', cc, 'pvp', '10');
    wire(g, p2, 'neg', cc, 'pvn', '10');
    build(g);
    bat.st.soc = 0;
    bat.st.bms = 'noDischarge';
    g.s.weather = { kind: 'clear', until: 0 };
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 + 11 * 60;
    run(g, 60, 1);
    expect(bat.st.soc!).toBeGreaterThan(0.02);
  });

  it('an empty lithium bank with an inverter on it recovers from solar (LFP wake)', () => {
    const g = mk(4);
    const bat = place(g, 'bat48-lfp', 20, 50);
    const f = place(g, 'fuse-t', 24, 49);
    f.st.rating = 150;
    const inv = place(g, 'inv6000', 30, 40);
    const cc = place(g, 'cc-mppt60', 30, 55);
    wire(g, bat, 'pos', f, 'a', '2/0');
    wire(g, f, 'b', inv, 'dcp', '2/0');
    wire(g, inv, 'dcn', bat, 'neg', '2/0');
    wire(g, f, 'b', cc, 'bp', '6');
    wire(g, cc, 'bn', bat, 'neg', '6');
    const ps = [0, 1, 2, 3].map((k) => place(g, 'pv400', 40 + k * 8, 70));
    wire(g, ps[0], 'neg', ps[1], 'pos', '10');
    wire(g, ps[2], 'neg', ps[3], 'pos', '10');
    wire(g, ps[0], 'pos', cc, 'pvp', '10');
    wire(g, ps[2], 'pos', cc, 'pvp', '10');
    wire(g, ps[1], 'neg', cc, 'pvn', '10');
    wire(g, ps[3], 'neg', cc, 'pvn', '10');
    build(g);
    g.s.weather = { kind: 'clear', until: 0 };
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 + 10 * 60;
    g.toggle(inv.id);
    run(g, 10, 0.5); // controller locks on to the battery
    bat.st.soc = 0;
    bat.st.bms = 'noDischarge';
    let nc = 0;
    for (let k = 0; k < 240; k++) { g.step(0.5); if (!g.sol!.converged) nc++; }
    expect(nc).toBeLessThan(5);
    expect(bat.st.soc!).toBeGreaterThan(0.05);
    expect(bat.st.soc!).toBeLessThanOrEqual(1);
  });

  it('chapter 4 profit streak counts profitable days', () => {
    const g = mk(3);
    g.s.objectiveIdx = g.ch.objectives.findIndex((o) => o.id === 'profit');
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 + 1; // start just after midnight
    for (let d = 0; d < 6; d++) {
      g.book('Revenue', 1000);
      run(g, 1440, 5);
    }
    expect(g.s.objectivesDone).toContain('profit');
  });

  it('borrowing money does not count as a profitable day', () => {
    const g = mk(3);
    g.s.objectiveIdx = g.ch.objectives.findIndex((o) => o.id === 'profit');
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 + 1;
    for (let d = 0; d < 6; d++) {
      g.borrow(2000);
      g.book('Fuel', -100);
      run(g, 1440, 5);
    }
    expect(g.s.objectivesDone).not.toContain('profit');
  });

  it('a stale lightning flash timestamp is cleared on load', () => {
    const s = newState(0);
    s.flags.flash = 600000;
    s.flags.toast = 'x';
    const g = new Game(JSON.parse(JSON.stringify(s)));
    expect(g.s.flags.flash).toBeUndefined();
    expect(g.s.flags.toast).toBeUndefined();
  });
});

describe('penalty dodges and objective bypasses', () => {
  it("a crew's lock cannot be removed while they are working under it", () => {
    const g = mk(1);
    const disc = g.built('disconnect')[0];
    g.toggle(disc.id);
    g.toggleLock(disc.id);
    expect(disc.st.locked).toBe(true);
    const bp = g.built('bus-pos')[0];
    const wp = place(g, 'bus-pos', 70, 10);
    wire(g, bp, 'j', wp, 'j', '4');
    g.dispatch();
    for (let k = 0; k < 400 && !g.s.jobs.some((j) => j.lockedBy); k++) run(g, 0.5, 0.5);
    expect(g.s.jobs.some((j) => j.lockedBy === disc.id)).toBe(true);
    g.toggleLock(disc.id);
    expect(disc.st.locked).toBe(true);
  });

  it('chapter 1 switch objective needs the switch to actually control the bulb', () => {
    const g = mk(0);
    g.s.cash = 5000;
    const bat = place(g, 'bat12-50', 4, 5);
    const bulb = place(g, 'bulb12', 12, 5);
    wire(g, bat, 'pos', bulb, 'a');
    wire(g, bulb, 'b', bat, 'neg');
    build(g);
    g.meterVoltage({ c: bulb.id, t: 'a' }, { c: bulb.id, t: 'b' });
    g.meterCurrent(g.world.wires[0].id);
    run(g, 2);
    expect(g.objective?.id).toBe('switch');
    const sw = place(g, 'switch', 8, 3); // never wired into the circuit
    build(g);
    g.toggle(sw.id);
    run(g, 1);
    g.toggle(sw.id);
    run(g, 2);
    expect(g.objective?.id).toBe('switch');
  });

  it('chapter 1: a live battery circuit can be disconnected and locked before adding the switch', () => {
    const g = mk(0);
    const bat = place(g, 'bat12-50', 4, 5);
    const bulb = place(g, 'bulb12', 12, 5);
    const wp = wire(g, bat, 'pos', bulb, 'a');
    wire(g, bulb, 'b', bat, 'neg');
    build(g);
    g.meterVoltage({ c: bulb.id, t: 'a' }, { c: bulb.id, t: 'b' });
    g.meterCurrent(wp.id);
    run(g, 2);
    expect(g.objective?.id).toBe('switch');
    // the lock alone is refused with a helpful explanation, not a dead end
    g.toggleLock(bat.id);
    expect(bat.st.locked).toBeFalsy();
    expect(String(g.s.flags.toast)).toMatch(/Disconnect/);
    // pro habit: disconnect, lock, then plan and dispatch
    g.toggle(bat.id);
    g.toggleLock(bat.id);
    expect(bat.st.locked).toBe(true);
    run(g, 1);
    expect(g.reading(bulb.id)?.ok).toBe(false);
    g.remove({ wireId: wp.id });
    const sw = place(g, 'switch', 8, 3);
    wire(g, bat, 'pos', sw, 'a');
    wire(g, sw, 'b', bulb, 'a');
    expect(g.briefing().every((b) => b.live < 1)).toBe(true);
    build(g);
    expect(g.s.flags.lotoSafe).toBe(true);
    g.toggleLock(bat.id);
    g.toggle(bat.id);
    run(g, 1);
    expect(g.reading(bulb.id)?.ok).toBe(true);
    g.toggle(sw.id);
    run(g, 1);
    g.toggle(sw.id);
    run(g, 2);
    expect(g.s.objectivesDone).toContain('switch');
  });

  it('chapter 2 starting kit passes inspection', () => {
    const g = mk(1);
    expect(g.inspectNow()).toEqual([]);
  });
});

describe('digging out of debt', () => {
  it('selling a used part refunds part of its value', () => {
    const g = mk(1);
    const bulb = g.built('bulb12')[0];
    const before = g.s.cash;
    const value = g.resaleValue(bulb);
    expect(value).toBeGreaterThan(0);
    g.remove({ compId: bulb.id });
    build(g);
    expect(g.comp(bulb.id)).toBeUndefined();
    const sales = g.s.ledger.reduce((a, l) => a + (l.items['Equipment sales'] ?? 0), 0);
    expect(sales).toBeGreaterThanOrEqual(value);
    void before;
  });

  it('loans add cash, accrue interest at midnight, and can be repaid', () => {
    const g = mk(1);
    const c0 = g.s.cash;
    g.borrow(500);
    expect(g.s.cash).toBe(c0 + 500);
    expect(g.s.loan!.balance).toBe(500);
    g.borrow(1e9);
    expect(g.s.loan!.balance).toBeLessThanOrEqual(g.creditLimit());
    const owed = g.s.loan!.balance;
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 - 1;
    run(g, 2, 1);
    expect(g.s.loan!.balance).toBeGreaterThan(owed);
    g.s.cash = 1e6;
    g.repay(1e9);
    expect(g.s.loan!.balance).toBe(0);
  });

  it('an idle worker can take a paid service call', () => {
    const g = mk(0);
    const w = g.s.workers[0];
    g.sendOnContract(w.id);
    expect(w.status).toBe('contract');
    run(g, CONTRACT_MIN + 2, 1);
    expect(w.status).toBe('idle');
    const earned = g.s.ledger.reduce((a, l) => a + (l.items['Contract work'] ?? 0), 0);
    expect(earned).toBe(CONTRACT_PAY[w.level]);
    const wages = g.s.ledger.reduce((a, l) => a + (l.items.Labor ?? 0), 0);
    expect(earned + wages).toBeGreaterThan(0); // worth doing
  });

  it('purchases are blocked below zero, but recovery actions are not', () => {
    const g = mk(0);
    g.s.cash = -500;
    expect(g.place('bulb12', 10, 5)).toBe('Not enough cash');
    g.borrow(200);
    expect(g.s.cash).toBe(-300);
    g.sendOnContract(g.s.workers[0].id);
    expect(g.s.workers[0].status).toBe('contract');
  });

  it('restructuring does not wipe a bank loan (no borrow-spend-restructure exploit)', () => {
    const g = mk(3);
    g.borrow(1e9);
    const owed = g.s.loan!.balance;
    g.s.cash = -100;
    g.popupAction('restructure');
    expect(g.s.loan!.balance).toBe(owed);
    expect(g.loanRoom()).toBe(0);
  });

  it('insolvency offers a restructuring that clears the debt but caps the stars', () => {
    const g = mk(0);
    g.s.cash = -5000;
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 - 1;
    let offered = false;
    for (let k = 0; k < 3 * 1440 && !offered; k += 10) {
      g.step(10);
      offered = g.s.pendingPopups.some((p) => p.actions?.some((a) => a.id === 'restructure'));
      if (!offered) g.s.pendingPopups = [];
    }
    expect(offered).toBe(true);
    g.popupAction('restructure');
    expect(g.s.cash).toBe(0);
    expect(g.s.restructured).toBe(true);
    expect(g.loanRoom()).toBe(0);
  });
});

describe('editing the dispatch list', () => {
  it('cancelling planned steps undoes them and refunds purchases', () => {
    const g = mk(1);
    const c0 = g.s.cash;
    const bp = g.built('bus-pos')[0];
    const bulb = g.built('bulb12')[0];
    const old = g.world.wires.find((w) => w.built && (w.a.c === bulb.id || w.b.c === bulb.id))!;
    g.remove({ wireId: old.id }); // plan removing a built wire
    const sw = place(g, 'switch', 30, 10);
    wire(g, bp, 'j', sw, 'a', '10');
    expect(g.plannedJobs().length).toBe(3);
    const unwire = g.plannedJobs().find((j) => j.kind === 'unwire')!;
    g.cancelJob(unwire.id);
    expect(old.removing).toBeFalsy();
    const install = g.plannedJobs().find((j) => j.kind === 'install')!;
    g.cancelJob(install.id); // also cancels the wire planned to the switch
    expect(g.plannedJobs().length).toBe(0);
    expect(g.comp(sw.id)).toBeUndefined();
    expect(g.s.cash).toBeCloseTo(c0, 6);
  });

  it('cancelling a paid replacement refunds it and leaves the part as it was', () => {
    const g = mk(1);
    const fuse = g.built('fuse')[0];
    const r0 = fuse.st.rating;
    const c0 = g.s.cash;
    g.setRating(fuse.id, r0 === 15 ? 20 : 15);
    expect(g.s.cash).toBeLessThan(c0);
    g.cancelJob(g.plannedJobs()[0].id);
    expect(g.s.cash).toBeCloseTo(c0, 6);
    expect((fuse.st as Record<string, unknown>).nextRating).toBeUndefined();
    expect(fuse.st.rating).toBe(r0);
  });

  it('crews take jobs in the order the player sets', () => {
    const g = mk(0);
    const a = place(g, 'bulb12', 6, 5);
    const b = place(g, 'bulb12', 14, 5);
    const jb = g.plannedJobs().find((j) => j.compId === b.id)!;
    g.moveJob(jb.id, -1);
    expect(g.plannedJobs()[0].compId).toBe(b.id);
    g.dispatch();
    for (let k = 0; k < 600 && !a.built && !b.built; k++) run(g, 0.5, 0.5);
    expect(b.built).toBe(true);
    expect(a.built).toBe(false);
  });

  it('a job a worker has started cannot be cancelled', () => {
    const g = mk(0);
    place(g, 'bulb12', 6, 5);
    g.dispatch();
    for (let k = 0; k < 600 && !g.s.jobs.some((j) => j.status === 'active'); k++) run(g, 0.5, 0.5);
    const j = g.s.jobs.find((x) => x.status === 'active')!;
    g.cancelJob(j.id);
    expect(g.s.jobs).toContain(j);
  });
});

describe('part tags and labels', () => {
  it('identical parts get distinct tags and job lists use them', () => {
    const g = mk(1);
    const a = place(g, 'bat12-100', 10, 10);
    const b = place(g, 'bat12-100', 14, 10);
    expect(a.tag).toMatch(/^BAT\d+$/);
    expect(b.tag).toMatch(/^BAT\d+$/);
    expect(a.tag).not.toBe(b.tag);
    const w = wire(g, a, 'pos', b, 'pos', '4');
    const job = g.s.jobs.find((j) => j.wireId === w.id)!;
    const d = g.describeJob(job);
    expect(d.verb).toBe('WIRE');
    expect(d.text).toContain(`${a.tag} +`);
    expect(d.text).toContain(`${b.tag} +`);
  });

  it('removal jobs are labelled REMOVE and renames show up everywhere', () => {
    const g = mk(1);
    const bat = g.ofModel('battery')[0];
    const w = g.world.wires.find((x) => x.built && (x.a.c === bat.id || x.b.c === bat.id))!;
    g.remove({ wireId: w.id });
    const j = g.plannedJobs().find((x) => x.wireId === w.id)!;
    g.setLabel(bat.id, 'Shop bank');
    const d = g.describeJob(j);
    expect(d.verb).toBe('REMOVE');
    expect(d.text).toContain('Shop bank');
    g.setLabel(bat.id, '   ');
    expect(bat.name).toBeUndefined();
    expect(g.describeJob(j).text).toContain(bat.tag!);
  });

  it('every part in a loaded save gets a tag, and tags are unique', () => {
    const s = newState(3);
    for (const c of s.world.comps) delete c.tag;
    const g = new Game(JSON.parse(JSON.stringify(s)));
    const tags = g.world.comps.map((c) => c.tag);
    expect(tags.every(Boolean)).toBe(true);
    expect(new Set(tags).size).toBe(tags.length);
  });
});

describe('part options (ohms, watts) and rotation', () => {
  it('a resistor value chosen in the panel changes the physics and the price', () => {
    const g = mk(4);
    const bat = place(g, 'bat12-50', 10, 10);
    const r = place(g, 'r470', 16, 10);
    const c0 = g.s.cash;
    g.setOption(r.id, 'r', 47);
    g.setOption(r.id, 'pMax', 5);
    expect(g.s.cash).toBeLessThanOrEqual(c0); // sandbox: free, but never refunds money
    wire(g, bat, 'pos', r, 'a');
    wire(g, r, 'b', bat, 'neg');
    build(g);
    run(g, 1);
    const i = Math.abs(g.reading(r.id)!.i);
    expect(i).toBeGreaterThan(0.2);
    expect(i).toBeLessThan(0.3); // ≈ 12.6 V / 47 Ω
    expect(r.st.damaged).toBeFalsy(); // 3.4 W on a 5 W part
  });

  it('changing a built part\'s value is a paid swap job, applied when the crew finishes', () => {
    const g = mk(1);
    const bulb = g.ofModel('load').find((c) => c.part === 'bulb12')!;
    const c0 = g.s.cash;
    g.setOption(bulb.id, 'p', 21);
    expect(g.s.cash).toBe(c0 - 5);
    expect(bulb.st.nextOpts).toEqual({ p: 21 });
    // cancel refunds and clears the pending value
    g.cancelJob(g.plannedJobs()[0].id);
    expect(g.s.cash).toBe(c0);
    expect(bulb.st.nextOpts).toBeUndefined();
    g.setOption(bulb.id, 'p', 21);
    build(g);
    expect(bulb.st.opts).toEqual({ p: 21 });
  });

  it('rotating a planned part moves its leads and reprices its wires', () => {
    const g = mk(4);
    const bat = place(g, 'bat12-50', 10, 10);
    const bulb = place(g, 'bulb12', 20, 10);
    const w = wire(g, bat, 'pos', bulb, 'a');
    const before = wirePos(g.world, { c: bulb.id, t: 'a' });
    expect(g.rotate(bulb.id)).toBeNull();
    const after = wirePos(g.world, { c: bulb.id, t: 'a' });
    expect(after).not.toEqual(before);
    expect(w.length).toBe(g.wireLength(w.a, w.b));
    for (let k = 0; k < 3; k++) g.rotate(bulb.id);
    expect(wirePos(g.world, { c: bulb.id, t: 'a' })).toEqual(before); // four turns = back home
    build(g);
    expect(g.rotate(bulb.id)).toMatch(/Built parts/);
  });

  it('a rotated part uses its turned footprint for placement', () => {
    const g = mk(4);
    const bar = place(g, 'lightbar12', 20, 20, ); // 2.0 × 0.5 ft
    expect(g.placeCheck('bulb12', 20, 21.2)).toBeNull(); // clear of the flat bar
    g.rotate(bar.id); // now 0.5 × 2.0: it reaches down to y = 21
    expect(g.placeCheck('bulb12', 20, 21.2)).toMatch(/Overlaps/);
  });
});

describe('objectives while paused', () => {
  it('passing the final inspection while paused completes the chapter (no resume needed)', () => {
    const g = mk(0);
    g.s.objectiveIdx = g.ch.objectives.findIndex((o) => o.id === 'inspect');
    g.objective!.onStart?.(g);
    const bat = place(g, 'bat12-50', 4, 5);
    const fuse = place(g, 'fuse', 7, 4);
    fuse.st.rating = 5;
    const bulb = place(g, 'bulb12', 12, 5);
    wire(g, bat, 'pos', fuse, 'a');
    wire(g, fuse, 'b', bulb, 'a');
    wire(g, bulb, 'b', bat, 'neg');
    build(g);
    expect(g.inspectNow()).toEqual([]);
    g.speedIdx = 0; // paused, as a player reading the result would be
    g.requestInspection();
    expect(g.s.pendingPopups.some((p) => /passed/.test(p.title))).toBe(true);
    for (let k = 0; k < 20; k++) g.tick(0.05); // one second of real frames, popup still open
    expect(g.s.completed).toBe(true);
    expect(g.s.pendingPopups.some((p) => p.kind === 'chapter')).toBe(true);
  });
});

describe('motor inrush is the same at every game speed', () => {
  for (const stepMin of [1 / 60, 1.5]) {
    it(`a fan's starting surge does not blow a correctly sized fuse (step ${stepMin.toFixed(3)} min)`, () => {
      const g = mk(4);
      const bat = place(g, 'bat12-100', 4, 5);
      const fuse = place(g, 'fuse', 7, 5);
      fuse.st.rating = 10; // fan runs ~4 A; its start surge is ~16 A for a fraction of a second
      const fan = place(g, 'fan12', 11, 5);
      wire(g, bat, 'pos', fuse, 'a');
      wire(g, fuse, 'b', fan, 'pos');
      wire(g, fan, 'neg', bat, 'neg');
      build(g);
      g.s.t = Math.floor(g.s.t / 1440) * 1440 + 9 * 60; // mid-morning: the fan wants to run
      for (let k = 0; k < 6; k++) { // start it several times
        fan.st.on = false; fan.st.wasRunning = false;
        run(g, 3, stepMin);
        fan.st.on = true;
        run(g, 3, stepMin);
      }
      expect(fuse.st.blown).toBeFalsy();
      expect(Math.abs(g.reading(fan.id)!.i)).toBeGreaterThan(3);
    });
  }
});

describe('neutral-ground bonding jumper drawn as a wire', () => {
  it('counts as exactly one bond', () => {
    const g = mk(4);
    const bat = place(g, 'bat12-100', 3, 5);
    const inv = place(g, 'inv2000', 8, 5);
    const pnl = place(g, 'panel120', 13, 5);
    const lt = place(g, 'ac-lights', 18, 4);
    const rod = place(g, 'rod', 13, 9);
    wire(g, bat, 'pos', inv, 'dcp', '2');
    wire(g, bat, 'neg', inv, 'dcn', '2');
    wire(g, inv, 'L', pnl, 'L', '12');
    wire(g, inv, 'N', pnl, 'N', '12');
    wire(g, inv, 'G', pnl, 'G', '12');
    wire(g, pnl, 'b1', lt, 'L');
    wire(g, lt, 'N', pnl, 'N');
    wire(g, lt, 'G', pnl, 'G');
    wire(g, pnl, 'G', rod, 'G', '6');
    pnl.st.bonded = false;
    wire(g, pnl, 'N', pnl, 'G', '6'); // the main bonding jumper, as a wire
    build(g);
    const ids = g.inspectNow().map((v) => v.id);
    expect(ids).not.toContain('multi-bond');
    expect(ids).not.toContain('no-bond');
    pnl.st.bonded = true; // jumper AND the panel's own bond screw: now there really are two
    expect(g.inspectNow().find((v) => v.id === 'multi-bond')?.detail).toMatch(/Found 2 bonds/);
  });
});

describe('source output conductors are sized from the source (NEC 690.8 / 705.28)', () => {
  it('an inverter feeding its panel through 18 AWG fails; 12 AWG passes', () => {
    for (const [gz, bad] of [['18', true], ['12', false]] as const) {
      const g = mk(4);
      const bat = place(g, 'bat12-100', 3, 5);
      const inv = place(g, 'inv2000', 8, 5);
      const pnl = place(g, 'panel120', 13, 5);
      wire(g, bat, 'pos', inv, 'dcp', '2');
      wire(g, bat, 'neg', inv, 'dcn', '2');
      wire(g, inv, 'L', pnl, 'L', gz);
      wire(g, inv, 'N', pnl, 'N', gz);
      build(g);
      expect(g.inspectNow().some((v) => v.id === 'source-wire')).toBe(bad);
    }
  });
  it('parallel panels add up on the shared wire; a series string does not', () => {
    const g = mk(4);
    const a = place(g, 'pv200', 6, 4), b = place(g, 'pv200', 13, 4);
    const bus = place(g, 'bus-pos', 9, 9);
    const cc = place(g, 'cc-mppt30', 14, 10);
    wire(g, a, 'pos', bus, 'j', '12');
    wire(g, b, 'pos', bus, 'j', '12');
    const shared = wire(g, bus, 'j', cc, 'pvp', '12'); // 2 × 11.2 A × 1.56 = 35 A > 25 A
    wire(g, a, 'neg', cc, 'pvn', '10');
    wire(g, b, 'neg', cc, 'pvn', '10');
    build(g);
    const v = g.inspectNow().filter((x) => x.id === 'source-wire');
    expect(v.map((x) => x.wires?.[0])).toEqual([shared.id]);
    // in series, one module's current flows everywhere: 12 AWG is plenty
    const s = mk(4);
    const p1 = place(s, 'pv200', 6, 4), p2 = place(s, 'pv200', 13, 4);
    const c2 = place(s, 'cc-mppt30', 14, 10);
    wire(s, p1, 'pos', p2, 'neg', '12');
    wire(s, p2, 'pos', c2, 'pvp', '12');
    wire(s, p1, 'neg', c2, 'pvn', '12');
    build(s);
    expect(s.inspectNow().some((x) => x.id === 'source-wire')).toBe(false);
    // ...but even the short link between modules must carry one module's current
    const t = mk(4);
    const q1 = place(t, 'pv200', 6, 4), q2 = place(t, 'pv200', 13, 4);
    const c3 = place(t, 'cc-mppt30', 14, 10);
    const link = wire(t, q1, 'pos', q2, 'neg', '18');
    wire(t, q2, 'pos', c3, 'pvp', '12');
    wire(t, q1, 'neg', c3, 'pvn', '12');
    build(t);
    expect(t.inspectNow().filter((x) => x.id === 'source-wire').map((x) => x.wires?.[0])).toEqual([link.id]);
  });
});

describe('battery disconnect must isolate the inverter (NEC 706.15)', () => {
  const rig = (withDisc: boolean) => {
    const g = mk(4);
    const bat = place(g, 'bat12-100', 3, 5);
    const ft = place(g, 'fuse-t', 6, 4);
    ft.st.rating = 250;
    const bus = place(g, 'bus-pos', 9, 4);
    const inv = place(g, 'inv2000', 15, 5);
    const br = place(g, 'breaker-dc', 10, 8);
    br.st.rating = 10;
    const bar = place(g, 'lightbar12', 13, 9);
    wire(g, bat, 'pos', ft, 'a', '4/0');
    wire(g, ft, 'b', bus, 'j', '4/0');
    if (withDisc) {
      const d = place(g, 'disconnect', 12, 4);
      d.st.opts = { iMax: 250 };
      wire(g, bus, 'j', d, 'a', '4/0');
      wire(g, d, 'b', inv, 'dcp', '4/0');
    } else wire(g, bus, 'j', inv, 'dcp', '4/0');
    wire(g, bat, 'neg', inv, 'dcn', '4/0');
    wire(g, bus, 'j', br, 'a', '14'); // a small branch breaker on the same bus
    wire(g, br, 'b', bar, 'pos', '14');
    wire(g, bar, 'neg', bat, 'neg', '14');
    build(g);
    return g.inspectNow().some((v) => v.id === 'ess-disc');
  };
  it('a breaker on a side branch does not count', () => expect(rig(false)).toBe(true));
  it('a disconnect in series with the inverter does', () => expect(rig(true)).toBe(false));
});

describe('hot conductors land only on hot terminals', () => {
  it('flags an inverter hot wired to the panel N bar', () => {
    const g = mk(4);
    const bat = place(g, 'bat12-100', 3, 5);
    const inv = place(g, 'inv2000', 8, 5);
    const pnl = place(g, 'panel120', 13, 5);
    wire(g, bat, 'pos', inv, 'dcp', '2');
    wire(g, bat, 'neg', inv, 'dcn', '2');
    wire(g, inv, 'L', pnl, 'N', '12'); // swapped
    wire(g, inv, 'N', pnl, 'L', '12');
    build(g);
    expect(g.inspectNow().some((v) => v.id === 'hot-to-neutral')).toBe(true);
  });
});

describe('PV connected before the battery (install sequence)', () => {
  it('an auto 12/24 V MPPT fed high PV voltage first latches 24 V and refuses a 12 V battery, without random damage', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0); // the old rule destroyed it on a low roll
    const g = mk(2);
    g.s.cash = 50000;
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 + 12 * 60;
    const cc = place(g, 'cc-mppt30', 52, 37);
    const p1 = place(g, 'pv200', 35, 62);
    const p2 = place(g, 'pv200', 42, 62);
    wire(g, p1, 'neg', p2, 'pos', '10');
    wire(g, p1, 'pos', cc, 'pvp', '10');
    wire(g, p2, 'neg', cc, 'pvn', '10');
    build(g);
    expect(cc.st.damaged).toBeFalsy();
    expect(cc.st.vSysFromPv).toBe(true);
    const b = place(g, 'bat12-100', 44, 34);
    wire(g, b, 'pos', cc, 'bp', '8');
    wire(g, cc, 'bn', b, 'neg', '8');
    build(g);
    run(g, 5);
    expect(cc.st.damaged).toBeFalsy();
    expect(g.reading(cc.id)!.status).toMatch(/detected a 24 V system/);
  });
});
