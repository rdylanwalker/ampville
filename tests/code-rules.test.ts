import { describe, expect, it } from 'vitest';
import { solveWorld } from '../src/engine/circuit';
import { advise, inspect, maxOcpFor } from '../src/engine/code';
import type { Comp, World } from '../src/engine/types';
import { add, env, wire, world } from './helpers';

const ids = (w: World, ch = 4) => inspect(w, null, { chapter: ch }).map((v) => v.id);

/** A code-correct 12 V → 120 V plant: battery, Class-T fuse, DC breaker, inverter, bonded panel, rod. */
function plant() {
  const w = world();
  const b = add(w, 'bat12-lfp', 0, 0, { soc: 0.9 });
  const ft = add(w, 'fuse-t', 0, 0, { rating: 200 });
  const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
  const inv = add(w, 'inv2000', 0, 0, { on: true });
  const pnl = add(w, 'panel120', 0, 0, { bonded: true });
  const rod = add(w, 'rod');
  wire(w, b, 'pos', ft, 'a', '4/0', 1);
  wire(w, ft, 'b', br, 'a', '4/0', 1);
  wire(w, br, 'b', inv, 'dcp', '4/0', 3);
  wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
  wire(w, inv, 'L', pnl, 'L', '10', 3);
  wire(w, inv, 'N', pnl, 'N', '10', 3);
  wire(w, inv, 'G', pnl, 'G', '6', 3);
  wire(w, pnl, 'G', rod, 'G', '6', 10);
  return { w, b, ft, br, inv, pnl, rod };
}
/** Branch circuit k (1-based) from the panel to an AC appliance. */
function branch(p: ReturnType<typeof plant>, partId: string, k: number, rating: number, hot = '12', neutral = hot, egc: string | null = hot): Comp {
  const ld = add(p.w, partId);
  p.pnl.st.breakers![k - 1].rating = rating;
  wire(p.w, p.pnl, `b${k}`, ld, 'L', hot, 20);
  wire(p.w, ld, 'N', p.pnl, 'N', neutral, 20);
  if (egc) wire(p.w, ld, 'G', p.pnl, 'G', egc, 20);
  return ld;
}
/** 12 V DC: battery → fuse → + bus → fans → − bus → battery. */
function dcShop(retGauge: string) {
  const w = world();
  const b = add(w, 'bat12-100');
  const f = add(w, 'fuse', 0, 0, { rating: 15 });
  const bp = add(w, 'bus-pos');
  const bn = add(w, 'bus-neg');
  wire(w, b, 'pos', f, 'a', '14', 2);
  wire(w, f, 'b', bp, 'j', '14', 10);
  for (let k = 0; k < 3; k++) {
    const fan = add(w, 'fan12');
    wire(w, bp, 'j', fan, 'pos', '14', 3);
    wire(w, fan, 'neg', bn, 'j', '14', 3);
  }
  const ret = wire(w, bn, 'j', b, 'neg', retGauge, 10);
  return { w, ret };
}

describe('baseline', () => {
  it('the reference plant passes', () => {
    const p = plant();
    branch(p, 'ac-fridge', 1, 15, '14');
    expect(ids(p.w)).toEqual([]);
  });
});

describe('1. return conductors and bank jumpers (NEC 240.4 / 310.14 / 200.4)', () => {
  it('DC negative return sized like the positive passes', () => {
    expect(ids(dcShop('14').w, 2)).toEqual([]);
  });
  it('18 AWG negative return on a 15 A fused circuit fails', () => {
    const s = dcShop('18');
    const v = inspect(s.w, null, { chapter: 2 });
    expect(v.map((x) => x.id)).toEqual(['neutral-size']);
    expect(v[0].wires).toEqual([s.ret.id]);
  });
  it('12 AWG neutral on a 20 A heater circuit passes; 18 AWG fails', () => {
    const ok = plant();
    branch(ok, 'ac-heater', 3, 20, '12');
    expect(ids(ok.w)).toEqual([]);
    const bad = plant();
    branch(bad, 'ac-heater', 3, 20, '12', '18');
    expect(ids(bad.w)).toEqual(['neutral-size']);
  });
  it('parallel-bank jumpers must be sized for the battery fuse', () => {
    const mk = (g: string) => {
      const w = world();
      const b1 = add(w, 'bat12-100');
      const b2 = add(w, 'bat12-100');
      const ft = add(w, 'fuse-t', 0, 0, { rating: 150 });
      const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
      const inv = add(w, 'inv2000');
      wire(w, b1, 'pos', b2, 'pos', g, 1);
      wire(w, b1, 'neg', b2, 'neg', g, 1);
      wire(w, b2, 'pos', ft, 'a', '2/0', 1);
      wire(w, ft, 'b', br, 'a', '2/0', 2);
      wire(w, br, 'b', inv, 'dcp', '2/0', 2);
      wire(w, b2, 'neg', inv, 'dcn', '2/0', 3);
      return ids(w, 2).filter((x) => x === 'ocp-wire' || x === 'neutral-size');
    };
    expect(mk('2/0')).toEqual([]);
    expect(mk('14')).toEqual(['ocp-wire', 'ocp-wire']);
  });
});

describe('2. equipment ground must return to the bond (NEC 250.4(A)(5))', () => {
  it('fridge ground to the panel G bar passes', () => {
    const p = plant();
    branch(p, 'ac-fridge', 1, 15, '14');
    expect(ids(p.w, 3)).toEqual([]);
  });
  it('fridge ground to its own separate rod fails', () => {
    const p = plant();
    const fr = branch(p, 'ac-fridge', 1, 15, '14', '14', null);
    wire(p.w, fr, 'G', add(p.w, 'rod'), 'G', '14', 5);
    const v = inspect(p.w, null, { chapter: 3 });
    expect(v.map((x) => x.id)).toEqual(['egc']);
    expect(v[0].comps).toEqual([fr.id]);
  });
  it('bonded panel with no ground rod is a separate GEC violation', () => {
    const p = plant();
    p.w.wires = p.w.wires.filter((x) => x.b.c !== p.rod.id);
    expect(ids(p.w, 3)).toEqual(['gec']);
  });
  it('floating 12 V DC circuit in chapter 1 still passes', () => {
    const w = world();
    const b = add(w, 'bat12-50');
    const f = add(w, 'fuse', 0, 0, { rating: 5 });
    const sw = add(w, 'switch');
    const l = add(w, 'bulb12');
    wire(w, b, 'pos', f, 'a');
    wire(w, f, 'b', sw, 'a');
    wire(w, sw, 'b', l, 'a');
    wire(w, l, 'b', b, 'neg');
    expect(ids(w, 1)).toEqual([]);
  });
});

describe('3. PV string voltage (NEC 690.7(A))', () => {
  const pvRig = (n: number, panel: string, cc: string, via: 'direct' | 'bus' | 'fuse') => {
    const w = world();
    const b = add(w, cc === 'cc-mppt60' ? 'bat48-lfp' : 'bat12-100');
    const f = add(w, 'fuse-t', 0, 0, { rating: 60 });
    const c = add(w, cc);
    wire(w, b, 'pos', f, 'a', '6', 1);
    wire(w, f, 'b', c, 'bp', '6', 2);
    wire(w, c, 'bn', b, 'neg', '6', 2);
    const p = Array.from({ length: n }, () => add(w, panel));
    for (let k = 0; k + 1 < n; k++) wire(w, p[k], 'neg', p[k + 1], 'pos', '10', 3);
    if (via === 'direct') wire(w, p[0], 'pos', c, 'pvp', '10', 20);
    else if (via === 'bus') {
      const bp = add(w, 'bus-pos');
      wire(w, p[0], 'pos', bp, 'j', '10', 10);
      wire(w, bp, 'j', c, 'pvp', '10', 10);
    } else {
      const pf = add(w, 'breaker-dc', 0, 0, { rating: 15 });
      wire(w, p[0], 'pos', pf, 'a', '10', 10);
      wire(w, pf, 'b', c, 'pvp', '10', 10);
    }
    wire(w, p[n - 1], 'neg', c, 'pvn', '10', 20);
    return inspect(w, null, { chapter: 2 }).filter((v) => v.id === 'pv-voc');
  };
  it('strings routed through a bus bar or breaker are still checked', () => {
    expect(pvRig(3, 'pv400', 'cc-mppt60', 'bus')).toHaveLength(1);
    expect(pvRig(3, 'pv400', 'cc-mppt60', 'fuse')).toHaveLength(1);
    expect(pvRig(2, 'pv400', 'cc-mppt60', 'bus')).toHaveLength(0);
  });
  it('4 × 22 V Voc = 100.3 V at −10 °C fails a 100 V controller; 3 panels pass', () => {
    const v = pvRig(4, 'pv100', 'cc-mppt30', 'direct');
    expect(v).toHaveLength(1);
    expect(v[0].detail).toContain('100.3');
    expect(pvRig(3, 'pv100', 'cc-mppt30', 'direct')).toHaveLength(0);
  });
});

describe('4. switch / OCPD in the grounded conductor (NEC 404.2(B), 240.22)', () => {
  const split = () => {
    const w = world();
    const b = add(w, 'bat48-lfp');
    const ft = add(w, 'fuse-t', 0, 0, { rating: 200 });
    const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
    const inv = add(w, 'inv6000');
    const dp = add(w, 'dist240', 0, 0, { bonded: true });
    const rod = add(w, 'rod');
    wire(w, b, 'pos', ft, 'a', '4/0', 1); wire(w, ft, 'b', br, 'a', '4/0', 1); wire(w, br, 'b', inv, 'dcp', '4/0', 3); wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
    wire(w, inv, 'L1', dp, 'L1', '4/0', 3); wire(w, inv, 'L2', dp, 'L2', '4/0', 3); wire(w, inv, 'N', dp, 'N', '4/0', 3);
    wire(w, inv, 'G', dp, 'G', '6', 3); wire(w, dp, 'G', rod, 'G', '6', 3);
    dp.st.breakers![0].rating = 30;
    return { w, dp };
  };
  it('switch in the L2 hot of a split-phase panel passes', () => {
    const { w, dp } = split();
    const sw = add(w, 'switch'); const lt = add(w, 'ac-lights');
    wire(w, dp, 'f1b', sw, 'a', '10', 5); wire(w, sw, 'b', lt, 'L', '10', 5); wire(w, lt, 'N', dp, 'N', '10', 5);
    expect(ids(w)).toEqual([]);
  });
  it('switch in the AC neutral fails', () => {
    const { w, dp } = split();
    const sw = add(w, 'switch'); const lt = add(w, 'ac-lights');
    wire(w, dp, 'f1b', lt, 'L', '10', 5); wire(w, lt, 'N', sw, 'a', '10', 5); wire(w, sw, 'b', dp, 'N', '10', 5);
    expect(ids(w)).toEqual(['switch-neg']);
  });
  it('switch in a DC negative fails (bulb with no polarity marks)', () => {
    const w = world();
    const b = add(w, 'bat12-50'); const f = add(w, 'fuse', 0, 0, { rating: 5 }); const sw = add(w, 'switch'); const l = add(w, 'bulb12');
    wire(w, b, 'pos', f, 'a'); wire(w, f, 'b', l, 'a'); wire(w, l, 'b', sw, 'a'); wire(w, sw, 'b', b, 'neg');
    expect(ids(w, 1)).toEqual(['switch-neg']);
  });
  it('switch in a DC negative: a violation only if the negative is grounded (404.2(B)), otherwise advice', () => {
    const rig = (grounded: boolean) => {
      const w = world();
      const b = add(w, 'bat12-50'); const f = add(w, 'fuse', 0, 0, { rating: 5 }); const sw = add(w, 'switch'); const l = add(w, 'bulb12');
      wire(w, b, 'pos', f, 'a'); wire(w, f, 'b', l, 'a'); wire(w, l, 'b', sw, 'a'); wire(w, sw, 'b', b, 'neg');
      if (grounded) wire(w, b, 'neg', add(w, 'rod'), 'G', '6');
      const sol = solveWorld(w, env());
      return { v: inspect(w, sol, { chapter: 1 }).map((x) => x.id), a: advise(w, sol).map((x) => x.title) };
    };
    const floating = rig(false);
    expect(floating.v).not.toContain('switch-neg');
    expect(floating.a.some((t) => /negative wire/.test(t))).toBe(true);
    const grounded = rig(true);
    expect(grounded.v).toContain('switch-neg');
    expect(grounded.a.some((t) => /negative wire/.test(t))).toBe(false);
  });
  it('DC breaker in an AC neutral fails', () => {
    const p = plant();
    const h = add(p.w, 'ac-heater');
    const d = add(p.w, 'breaker-dc', 0, 0, { rating: 20 });
    p.pnl.st.breakers![2].rating = 20;
    wire(p.w, p.pnl, 'b3', h, 'L', '12', 20); wire(p.w, h, 'N', d, 'a', '12', 10); wire(p.w, d, 'b', p.pnl, 'N', '12', 10); wire(p.w, h, 'G', p.pnl, 'G', '12', 20);
    expect(ids(p.w)).toEqual(['neutral-break']);
  });
});

describe('5. NEC 240.4(B) next size up', () => {
  it('table values', () => {
    expect(maxOcpFor('2')).toBe(125);
    expect(maxOcpFor('6')).toBe(70);
    expect(maxOcpFor('4/0')).toBe(250);
    expect(maxOcpFor('8')).toBe(50);
    expect(maxOcpFor('10')).toBe(30); // 240.4(D) cap stays
    expect(maxOcpFor('14')).toBe(15);
  });
  const dcRun = (g: string, rating: number) => {
    const w = world();
    const b = add(w, 'bat48-lfp');
    const ft = add(w, 'fuse-t', 0, 0, { rating });
    const br = add(w, 'breaker-dc', 0, 0, { rating: Math.min(rating, 125) });
    const inv = add(w, 'inv6000');
    wire(w, b, 'pos', ft, 'a', g, 1); wire(w, ft, 'b', br, 'a', g, 2); wire(w, br, 'b', inv, 'dcp', g, 3); wire(w, b, 'neg', inv, 'dcn', g, 3);
    return ids(w, 2).filter((x) => x === 'ocp-wire' || x === 'neutral-size');
  };
  it('2 AWG (115 A) on a 125 A Class T passes; on 150 A fails', () => {
    expect(dcRun('2', 125)).toEqual([]);
    expect(dcRun('2', 150).length).toBeGreaterThan(0);
  });
  it('6 AWG on a 70 A feeder passes; on 100 A fails', () => {
    const mk = (rating: number) => {
      const w = world();
      const b = add(w, 'bat48-lfp'); const ft = add(w, 'fuse-t', 0, 0, { rating: 200 }); const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
      const inv = add(w, 'inv6000'); const dp = add(w, 'dist240', 0, 0, { bonded: true }); const rod = add(w, 'rod');
      wire(w, b, 'pos', ft, 'a', '4/0', 1); wire(w, ft, 'b', br, 'a', '4/0', 1); wire(w, br, 'b', inv, 'dcp', '4/0', 3); wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
      wire(w, inv, 'L1', dp, 'L1', '2/0', 3); wire(w, inv, 'L2', dp, 'L2', '2/0', 3); wire(w, inv, 'N', dp, 'N', '2/0', 3);
      wire(w, inv, 'G', dp, 'G', '6', 3); wire(w, dp, 'G', rod, 'G', '6', 3);
      const house = add(w, 'house');
      dp.st.breakers![0].rating = rating;
      wire(w, dp, 'f1a', house, 'L1', '6', 110); wire(w, dp, 'f1b', house, 'L2', '6', 110); wire(w, dp, 'N', house, 'N', '6', 110);
      const spd = add(w, 'spd240'); dp.st.breakers![1].rating = 30;
      wire(w, dp, 'f2a', spd, 'L1', '10', 1); wire(w, dp, 'f2b', spd, 'L2', '10', 1); wire(w, dp, 'N', spd, 'N', '10', 1); wire(w, spd, 'G', dp, 'G', '10', 1);
      return ids(w);
    };
    expect(mk(70)).toEqual([]);
    expect(mk(100)).toEqual(['ocp-wire', 'ocp-wire', 'neutral-size']);
  });
  it('12 AWG keeps its 20 A cap (240.4(D))', () => {
    const p = plant();
    branch(p, 'ac-micro', 4, 30, '12', '12', '10');
    expect(ids(p.w)).toContain('ocp-wire');
  });
});

describe('6. grounding conductor sizes (NEC 250.122, 250.64(B))', () => {
  it('EGC: 12 AWG on a 20 A circuit passes, 14 AWG fails', () => {
    const ok = plant();
    branch(ok, 'ac-micro', 3, 20, '12', '12', '12');
    expect(ids(ok.w)).toEqual([]);
    const bad = plant();
    branch(bad, 'ac-micro', 3, 20, '12', '12', '14');
    expect(ids(bad.w)).toEqual(['egc-size']);
  });
  it('inverter chassis EGC is sized from its DC breaker', () => {
    const p = plant();
    p.w.wires.find((x) => x.a.c === p.inv.id && x.a.t === 'G')!.gauge = '10';
    expect(ids(p.w)).toEqual(['egc-size']);
  });
  it('GEC to the rod: 6 AWG passes, 14 AWG fails', () => {
    const p = plant();
    p.w.wires.find((x) => x.b.c === p.rod.id)!.gauge = '14';
    expect(ids(p.w)).toEqual(['gec-size']);
  });
});

describe('7. bond location (NEC 250.24(A)(5) / 250.30(A)(1))', () => {
  const mk = (mainBonded: boolean) => {
    const w = world();
    const b = add(w, 'bat48-lfp'); const ft = add(w, 'fuse-t', 0, 0, { rating: 200 }); const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
    const inv = add(w, 'inv6000');
    const dp = add(w, 'dist240', 0, 0, { bonded: mainBonded });
    const sub = add(w, 'panel120', 0, 0, { bonded: !mainBonded });
    const rod = add(w, 'rod');
    wire(w, b, 'pos', ft, 'a', '4/0', 1); wire(w, ft, 'b', br, 'a', '4/0', 1); wire(w, br, 'b', inv, 'dcp', '4/0', 3); wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
    wire(w, inv, 'L1', dp, 'L1', '2/0', 3); wire(w, inv, 'L2', dp, 'L2', '2/0', 3); wire(w, inv, 'N', dp, 'N', '2/0', 3);
    wire(w, inv, 'G', dp, 'G', '6', 3); wire(w, dp, 'G', rod, 'G', '6', 3);
    wire(w, dp, 'f1a', sub, 'L', '6', 30); wire(w, dp, 'N', sub, 'N', '6', 30); wire(w, sub, 'G', dp, 'G', '10', 30);
    const ld = add(w, 'ac-tv'); wire(w, sub, 'b1', ld, 'L', '14', 10); wire(w, ld, 'N', sub, 'N', '14', 10);
    return ids(w);
  };
  it('bond at the main distribution panel passes', () => expect(mk(true)).toEqual([]));
  it('bond only in the downstream subpanel fails', () => expect(mk(false)).toContain('bond-location'));
});

describe('8. continuous loads at 125 % (NEC 210.20(A), 424.4(B))', () => {
  it('1500 W heater on a 20 A breaker passes, on 15 A fails', () => {
    const ok = plant();
    branch(ok, 'ac-heater', 3, 20, '12');
    expect(ids(ok.w)).toEqual([]);
    const bad = plant();
    branch(bad, 'ac-heater', 1, 15, '14');
    expect(ids(bad.w)).toEqual(['continuous']);
  });
});

describe('9. fuse voltage rating (NEC 110.9)', () => {
  const rig = (bat: string, fuse: string) => {
    const w = world();
    const b = add(w, bat);
    const f = add(w, fuse, 0, 0, { rating: 60 });
    const br = add(w, 'breaker-dc', 0, 0, { rating: 60 });
    const cc = add(w, bat === 'bat48-lfp' ? 'cc-mppt60' : 'cc-mppt30');
    wire(w, b, 'pos', f, 'a', '6', 1); wire(w, f, 'b', br, 'a', '6', 1); wire(w, br, 'b', cc, 'bp', '6', 2); wire(w, cc, 'bn', b, 'neg', '6', 2);
    return ids(w, 2);
  };
  it('blade fuse on 12 V passes; Class T on 48 V passes', () => {
    expect(rig('bat12-100', 'fuse')).toEqual([]);
    expect(rig('bat48-lfp', 'fuse-t')).toEqual([]);
  });
  it('blade fuse on a 48 V battery fails', () => {
    expect(rig('bat48-lfp', 'fuse')).toEqual(['fuse-volt']);
  });
  it('blade fuse on a 36 V series bank fails', () => {
    const w = world();
    const bs = [0, 1, 2].map(() => add(w, 'bat12-100'));
    wire(w, bs[0], 'pos', bs[1], 'neg', '2/0', 1); wire(w, bs[1], 'pos', bs[2], 'neg', '2/0', 1);
    const f = add(w, 'fuse', 0, 0, { rating: 10 }); const l = add(w, 'r4k7');
    wire(w, bs[2], 'pos', f, 'a', '14', 1); wire(w, f, 'b', l, 'a', '14', 1); wire(w, l, 'b', bs[0], 'neg', '14', 1);
    expect(ids(w, 2)).toContain('fuse-volt');
  });
});

describe('7. rules added after the expert playtest', () => {
  const fused = (bat: string, fuse: string, ch: number) => {
    const w = world();
    const b = add(w, bat); const f = add(w, fuse, 0, 0, { rating: fuse === 'fuse-t' ? 60 : 20 }); const l = add(w, 'bulb12');
    wire(w, b, 'pos', f, 'a', '6', 1); wire(w, f, 'b', l, 'a', '6', 3); wire(w, l, 'b', b, 'neg', '6', 3);
    return ids(w, ch).filter((x) => x === 'aic');
  };
  it('110.9: a blade fuse cannot be the first protection on a bank that can deliver more than 1 kA (chapter 3+)', () => {
    expect(fused('bat12-100', 'fuse', 3)).toEqual(['aic']); // ~1500 A
    expect(fused('bat12-50', 'fuse', 3)).toEqual([]); // ~1000 A: within rating
    expect(fused('bat12-100', 'fuse-t', 3)).toEqual([]);
    expect(fused('bat12-100', 'breaker-dc', 3)).toEqual([]);
    expect(fused('bat12-100', 'fuse', 2)).toEqual([]); // before Class-T is available
  });
  it('110.9: parallel strings add their fault current', () => {
    const w = world();
    const bs = [0, 1, 2, 3].map(() => add(w, 'bat12-lfp'));
    for (let k = 1; k < 4; k++) { wire(w, bs[0], 'pos', bs[k], 'pos', '2/0', 1); wire(w, bs[0], 'neg', bs[k], 'neg', '2/0', 1); }
    const br = add(w, 'breaker-dc', 0, 0, { rating: 100 }); const l = add(w, 'bulb12');
    wire(w, bs[0], 'pos', br, 'a', '2', 1); wire(w, br, 'b', l, 'a', '2', 3); wire(w, l, 'b', bs[0], 'neg', '2', 3);
    expect(ids(w, 3)).toContain('aic'); // 4 × 2560 A > 10 kA
  });
  it('690.72: PV wired straight to a battery fails', () => {
    const w = world();
    const p = add(w, 'pv100'); const b = add(w, 'bat12-100'); const f = add(w, 'fuse', 0, 0, { rating: 10 });
    wire(w, p, 'pos', f, 'a', '10', 3); wire(w, f, 'b', b, 'pos', '10', 1); wire(w, p, 'neg', b, 'neg', '10', 3);
    expect(ids(w, 2)).toContain('pv-no-cc');
  });
  it('480.4: batteries of different voltage joined + to + fail; same voltage passes', () => {
    const rig = (other: string) => {
      const w = world();
      const a = add(w, 'bat12-100'); const b = add(w, other);
      wire(w, a, 'pos', b, 'pos', '2', 1); wire(w, a, 'neg', b, 'neg', '2', 1);
      return ids(w, 2).filter((x) => x === 'bat-mix');
    };
    expect(rig('bat48-lfp')).toEqual(['bat-mix']);
    expect(rig('bat12-lfp')).toEqual([]);
  });
  it('250.142(B): a load neutral landed on the G bar fails, even when it is the only bond', () => {
    for (const bonded of [true, false]) {
      const p = plant();
      p.pnl.st.bonded = bonded;
      const ld = add(p.w, 'ac-lights');
      p.pnl.st.breakers![0].rating = 15;
      wire(p.w, p.pnl, 'b1', ld, 'L', '14', 20);
      wire(p.w, ld, 'N', p.pnl, 'G', '14', 20);
      wire(p.w, ld, 'G', p.pnl, 'G', '14', 20);
      const v = ids(p.w);
      expect(v).toContain('neutral-on-ground');
      expect(v).not.toContain('multi-bond'); // cited once, not also as a second bond
    }
    const p = plant();
    branch(p, 'ac-lights', 1, 15, '14');
    expect(ids(p.w)).not.toContain('neutral-on-ground');
  });
  it('230.67: a house service with no grounded SPD fails', () => {
    const w = world();
    const b = add(w, 'bat48-lfp'); const ft = add(w, 'fuse-t', 0, 0, { rating: 200 });
    const inv = add(w, 'inv6000'); const house = add(w, 'house');
    wire(w, b, 'pos', ft, 'a', '4/0', 1); wire(w, ft, 'b', inv, 'dcp', '4/0', 3); wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
    wire(w, inv, 'L1', house, 'L1', '2/0', 30); wire(w, inv, 'L2', house, 'L2', '2/0', 30); wire(w, inv, 'N', house, 'N', '2/0', 30);
    expect(ids(w)).toContain('spd-service');
    const spd = add(w, 'spd240');
    wire(w, inv, 'L1', spd, 'L1', '10', 1); wire(w, inv, 'L2', spd, 'L2', '10', 1); wire(w, inv, 'N', spd, 'N', '10', 1);
    expect(ids(w)).toContain('spd-service'); // its ground lead isn't connected yet
    wire(w, spd, 'G', add(w, 'rod'), 'G', '6', 3);
    expect(ids(w)).not.toContain('spd-service');
  });
});
