import { describe, expect, it } from 'vitest';
import { solveWorld } from '../src/engine/circuit';
import { Simulator } from '../src/engine/sim';
import { add, env, wire, world } from './helpers';

describe('DC basics', () => {
  it('lights a bulb (Ohm\'s law)', () => {
    const w = world();
    const b = add(w, 'bat12-50');
    const l = add(w, 'bulb12');
    wire(w, b, 'pos', l, 'a');
    wire(w, l, 'b', b, 'neg');
    const s = solveWorld(w, env());
    const r = s.comp.get(l.id)!;
    expect(r.v).toBeGreaterThan(12.2);
    expect(r.v).toBeLessThan(12.7);
    expect(r.i).toBeCloseTo(r.v / 12, 3);
    expect(r.ok).toBe(true);
  });

  it('open loop = no current', () => {
    const w = world();
    const b = add(w, 'bat12-50');
    const l = add(w, 'bulb12');
    wire(w, b, 'pos', l, 'a');
    const s = solveWorld(w, env());
    expect(Math.abs(s.comp.get(l.id)!.i)).toBeLessThan(1e-6);
  });

  it('series bulbs share voltage, parallel do not', () => {
    const w = world();
    const b = add(w, 'bat12-50');
    const l1 = add(w, 'bulb12');
    const l2 = add(w, 'bulb12');
    wire(w, b, 'pos', l1, 'a');
    wire(w, l1, 'b', l2, 'a');
    wire(w, l2, 'b', b, 'neg');
    const s = solveWorld(w, env());
    expect(s.comp.get(l1.id)!.v).toBeCloseTo(s.comp.get(l2.id)!.v, 2);
    expect(s.comp.get(l1.id)!.v).toBeLessThan(6.5);
  });

  it('LED with 470Ω glows ~21 mA; without resistor it burns', () => {
    const w = world();
    const b = add(w, 'bat12-50');
    const r = add(w, 'r470');
    const d = add(w, 'led');
    wire(w, b, 'pos', r, 'a');
    wire(w, r, 'b', d, 'a');
    wire(w, d, 'k', b, 'neg');
    const s = solveWorld(w, env());
    const i = s.comp.get(d.id)!.i;
    expect(i).toBeGreaterThan(0.018);
    expect(i).toBeLessThan(0.024);

    const w2 = world();
    const b2 = add(w2, 'bat12-50');
    const d2 = add(w2, 'led');
    wire(w2, b2, 'pos', d2, 'a');
    wire(w2, d2, 'k', b2, 'neg');
    const sim = new Simulator(w2);
    sim.advance(env(), 1);
    expect(d2.st.damaged).toBeTruthy();
  });

  it('reversed LED stays dark', () => {
    const w = world();
    const b = add(w, 'bat12-50');
    const r = add(w, 'r470');
    const d = add(w, 'led');
    wire(w, b, 'pos', r, 'a');
    wire(w, r, 'b', d, 'k');
    wire(w, d, 'a', b, 'neg');
    const s = solveWorld(w, env());
    expect(s.comp.get(d.id)!.i).toBeLessThan(1e-4);
  });
});

describe('protection', () => {
  it('a dead short with no fuse starts a wire fire', () => {
    const w = world();
    const b = add(w, 'bat12-50');
    wire(w, b, 'pos', b, 'neg', '14', 3);
    const sim = new Simulator(w);
    for (let k = 0; k < 10; k++) sim.advance(env(), 0.5);
    const kinds = sim.events.map((e) => e.kind);
    expect(kinds.some((k) => k === 'fire' || k === 'explosion')).toBe(true);
  });

  it('a 10A fuse blows before the 14 AWG wire burns', () => {
    const w = world();
    const b = add(w, 'bat12-50');
    const f = add(w, 'fuse');
    wire(w, b, 'pos', f, 'a', '14', 1);
    wire(w, f, 'b', b, 'neg', '14', 3);
    const sim = new Simulator(w);
    for (let k = 0; k < 10; k++) sim.advance(env(), 0.5);
    expect(f.st.blown).toBe(true);
    expect(sim.events.some((e) => e.kind === 'fire')).toBe(false);
  });

  it('an undersized wire on a big load overheats over minutes', () => {
    const w = world();
    const b = add(w, 'bat12-100');
    const loads = [0, 1, 2, 3, 4, 5].map(() => add(w, 'fan12', 0, 0, { wasRunning: true }));
    const busP = add(w, 'bus-pos');
    const busN = add(w, 'bus-neg');
    wire(w, b, 'pos', busP, 'j', '18', 2); // 18 AWG for 24 A
    wire(w, b, 'neg', busN, 'j', '8', 2);
    for (const l of loads) {
      wire(w, busP, 'j', l, 'pos', '10', 1);
      wire(w, l, 'neg', busN, 'j', '10', 1);
    }
    const sim = new Simulator(w);
    for (let k = 0; k < 40; k++) sim.advance(env(), 0.5);
    expect(sim.events.some((e) => e.kind === 'fire')).toBe(true);
  });
});

describe('solar', () => {
  function pvSystem(cc: string) {
    const w = world();
    const p = add(w, 'pv100');
    const c = add(w, cc);
    const b = add(w, 'bat12-100', 0, 0, { soc: 0.5 });
    wire(w, c, 'bp', b, 'pos', '10', 3);
    wire(w, c, 'bn', b, 'neg', '10', 3);
    wire(w, p, 'pos', c, 'pvp', '10', 10);
    wire(w, p, 'neg', c, 'pvn', '10', 10);
    return { w, p, c, b };
  }
  it('PWM charges at panel current pinned near battery voltage', () => {
    const { w, p, c } = pvSystem('cc-pwm');
    const sim = new Simulator(w);
    for (let k = 0; k < 20; k++) sim.advance(env(), 0.2);
    const pr = sim.sol!.comp.get(p.id)!;
    const cr = sim.sol!.comp.get(c.id)!;
    expect(cr.i).toBeGreaterThan(5);
    expect(pr.v).toBeLessThan(14);
    expect(pr.p).toBeLessThan(85);
  });
  it('MPPT finds ~100W', () => {
    const { w, p, c } = pvSystem('cc-mppt30');
    const sim = new Simulator(w);
    for (let k = 0; k < 200; k++) sim.advance(env(), 0.2);
    const pr = sim.sol!.comp.get(p.id)!;
    expect(pr.p).toBeGreaterThan(92);
    expect(sim.sol!.comp.get(c.id)!.i).toBeGreaterThan(6.4);
  });
  it('over-panelled MPPT curtails the panels at its current limit instead of burning the surplus', () => {
    const w = world();
    const c = add(w, 'cc-mppt30');
    const b = add(w, 'bat12-100', 0, 0, { soc: 0.5 });
    wire(w, c, 'bp', b, 'pos', '4', 3);
    wire(w, c, 'bn', b, 'neg', '4', 3);
    for (let k = 0; k < 8; k++) {
      const p = add(w, 'pv100');
      wire(w, p, 'pos', c, 'pvp', '4', 10);
      wire(w, p, 'neg', c, 'pvn', '4', 10);
    }
    const sim = new Simulator(w);
    for (let k = 0; k < 100; k++) sim.advance(env(), 0.2);
    const r = sim.sol!.comp.get(c.id)!;
    const out = r.i * r.v;
    expect(r.i).toBeGreaterThan(29.5);
    expect(r.extra.ppv as number).toBeLessThan((out / 0.97) * 1.04);
    expect(r.extra.ppv as number).toBeGreaterThan(out);
  });
  it('panel at night produces nothing and does not drain battery', () => {
    const { w, b } = pvSystem('cc-pwm');
    const s = new Simulator(w).advance(env({ sun: 0, hour: 0, t: 0 }), 1);
    expect(Math.abs(s.comp.get(b.id)!.i)).toBeLessThan(0.05);
  });
});

describe('AC', () => {
  it('inverter feeds an AC load through a panel and draws DC current', () => {
    const w = world();
    const b = add(w, 'bat12-100', 0, 0, { soc: 0.9 });
    const inv = add(w, 'inv1000', 0, 0, { on: true });
    const pnl = add(w, 'panel120', 0, 0, { bonded: true });
    const tv = add(w, 'ac-heater');
    tv.part = 'ac-micro';
    tv.st.on = true;
    const lamp = add(w, 'ac-tv');
    wire(w, b, 'pos', inv, 'dcp', '2/0', 3);
    wire(w, b, 'neg', inv, 'dcn', '2/0', 3);
    wire(w, inv, 'L', pnl, 'L', '10', 3);
    wire(w, inv, 'N', pnl, 'N', '10', 3);
    wire(w, pnl, 'b1', lamp, 'L', '14', 20);
    wire(w, lamp, 'N', pnl, 'N', '14', 20);
    const e = env({ hour: 20, t: 20 * 60 });
    const sim = new Simulator(w);
    sim.advance(e, 0.1);
    const r = sim.sol!.comp.get(lamp.id)!;
    expect(r.v).toBeGreaterThan(115);
    expect(r.ok).toBe(true);
    const ir = sim.sol!.comp.get(inv.id)!;
    // 120 W / 0.85 + 12 W idle ≈ 153 W → ~12 A at 12.5 V
    expect(ir.i).toBeGreaterThan(10);
    expect(ir.i).toBeLessThan(15);
  });

  it('battery on inverter AC output destroys it', () => {
    const w = world();
    const b = add(w, 'bat12-100');
    const b2 = add(w, 'bat12-100');
    const inv = add(w, 'inv1000', 0, 0, { on: true });
    wire(w, b, 'pos', inv, 'dcp', '4', 3);
    wire(w, b, 'neg', inv, 'dcn', '4', 3);
    wire(w, b2, 'pos', inv, 'L', '4', 3);
    wire(w, b2, 'neg', inv, 'N', '4', 3);
    const sim = new Simulator(w);
    sim.advance(env(), 0.2);
    expect(inv.st.damaged).toBeTruthy();
  });

  it('ground fault trips breaker only when bonded', () => {
    for (const bonded of [true, false]) {
      const w = world();
      const b = add(w, 'bat12-100', 0, 0, { soc: 0.9 });
      const inv = add(w, 'inv2000', 0, 0, { on: true });
      const pnl = add(w, 'panel120', 0, 0, { bonded });
      const rod = add(w, 'rod');
      const fr = add(w, 'ac-fridge', 0, 0, { chassisFault: true });
      wire(w, b, 'pos', inv, 'dcp', '2/0', 3);
      wire(w, b, 'neg', inv, 'dcn', '2/0', 3);
      wire(w, inv, 'L', pnl, 'L', '10', 3);
      wire(w, inv, 'N', pnl, 'N', '10', 3);
      wire(w, inv, 'G', pnl, 'G', '10', 3);
      wire(w, pnl, 'G', rod, 'G', '6', 10);
      wire(w, pnl, 'b1', fr, 'L', '14', 20);
      wire(w, fr, 'N', pnl, 'N', '14', 20);
      wire(w, fr, 'G', pnl, 'G', '14', 20);
      const sim = new Simulator(w);
      for (let k = 0; k < 5; k++) sim.advance(env(), 0.2);
      const tripped = pnl.st.breakers![0].tripped || !!inv.st.fault;
      expect(tripped).toBe(bonded);
    }
  });
});

describe('AC sources paralleled', () => {
  function twoInverters(join: 'house' | 'wire') {
    const w = world();
    const invs = [0, 1].map(() => {
      const b = add(w, 'bat12-100', 0, 0, { soc: 0.9 });
      const inv = add(w, 'inv2000', 0, 0, { on: true });
      wire(w, b, 'pos', inv, 'dcp', '2', 2);
      wire(w, b, 'neg', inv, 'dcn', '2', 2);
      return inv;
    });
    if (join === 'house') {
      const h = add(w, 'house');
      wire(w, invs[0], 'L', h, 'L1', '10', 5);
      wire(w, invs[1], 'L', h, 'L2', '10', 5);
      wire(w, invs[0], 'N', h, 'N', '10', 5);
      wire(w, invs[1], 'N', h, 'N', '10', 5);
    } else {
      wire(w, invs[0], 'L', invs[1], 'L', '10', 5);
      wire(w, invs[0], 'N', invs[1], 'N', '10', 5);
    }
    const sim = new Simulator(w);
    for (let k = 0; k < 5; k++) sim.advance(env(), 0.2);
    return invs;
  }
  it('two separate inverters on L1/L2 with a shared neutral are not "hots tied" through a 240 V load', () => {
    for (const inv of twoInverters('house')) expect(inv.st.damaged).toBeFalsy();
  });
  it('a wire joining two inverter hots still destroys them', () => {
    for (const inv of twoInverters('wire')) expect(inv.st.damaged).toBeTruthy();
  });
});

describe('charge controller voltage guessed from PV', () => {
  it('stays latched while energised and clears once PV and battery are both removed', () => {
    const w = world();
    const c = add(w, 'cc-mppt30', 0, 0, { vSys: 24, vSysFromPv: true });
    const b = add(w, 'bat12-100', 0, 0, { soc: 0.8 });
    const p = add(w, 'pv200');
    const p2 = add(w, 'pv200');
    wire(w, p, 'neg', p2, 'pos', '10', 2);
    const pvWires = [wire(w, p, 'pos', c, 'pvp', '10', 5), wire(w, p2, 'neg', c, 'pvn', '10', 5)];
    const batWires = [wire(w, c, 'bp', b, 'pos', '8', 2), wire(w, c, 'bn', b, 'neg', '8', 2)];
    const sim = new Simulator(w);
    for (let k = 0; k < 5; k++) sim.advance(env(), 0.2);
    expect(sim.sol!.comp.get(c.id)!.ok).toBe(false);
    w.wires = w.wires.filter((x) => !batWires.includes(x));
    for (let k = 0; k < 5; k++) sim.advance(env(), 0.2);
    expect(c.st.vSysFromPv).toBe(true); // PV alone keeps it awake with the wrong guess
    w.wires = w.wires.filter((x) => !pvWires.includes(x));
    for (let k = 0; k < 5; k++) sim.advance(env(), 0.2);
    expect(c.st.vSysFromPv).toBe(false);
    w.wires.push(...batWires);
    for (let k = 0; k < 5; k++) sim.advance(env(), 0.2);
    expect(sim.sol!.comp.get(c.id)!.ok).toBe(true);
    expect(c.st.vSys).toBe(12);
  });
});
