import { describe, it, vi, beforeEach } from 'vitest';
import { Simulator } from '../../../src/engine/sim';
import { inspect } from '../../../src/engine/code';
import { solveWorld } from '../../../src/engine/circuit';
import { tripRate } from '../../../src/engine/models';
import { wireSteadyTemp } from '../../../src/engine/wire';
import { world, add, wire, env } from '../../helpers';
import type { World } from '../../../src/engine/types';

beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(0.999); });
const ids = (w: World, ch = 3) => { const s = new Simulator(w); const sol = s.advance(env(), 0.01); return inspect(w, sol, { chapter: ch }).map((v) => v.id); };
const L = (...a: unknown[]) => console.log('[PROBE]', ...a);

describe('expert probes', () => {
  it('1 undersized negative return conductor', () => {
    const w = world();
    const b = add(w, 'bat12-100', 0, 0, { soc: 0.9 });
    const f = add(w, 'fuse', 0, 0, { rating: 15 });
    const h = add(w, 'r47'); // placeholder
    w.comps.pop();
    const fan = add(w, 'fan12'); const fan2 = add(w, 'fan12'); const fan3 = add(w, 'fan12');
    wire(w, b, 'pos', f, 'a', '14', 2);
    const bp = add(w, 'bus-pos'); const bn = add(w, 'bus-neg');
    wire(w, f, 'b', bp, 'j', '14', 10);
    for (const x of [fan, fan2, fan3]) { wire(w, bp, 'j', x, 'pos', '14', 3); wire(w, x, 'neg', bn, 'j', '14', 3); }
    const ret = wire(w, bn, 'j', b, 'neg', '18', 10);
    const sim = new Simulator(w);
    const e = env({ hour: 10, t: 600 });
    for (let k = 0; k < 30; k++) sim.advance(e, 1);
    L('neg return 18AWG on 15A fuse circuit: violations', inspect(w, sim.sol, { chapter: 2 }).map((v) => v.id), 'I=', sim.sol!.wire.get(ret.id)?.i.toFixed(1), sim.events.map((e) => e.title), 'T=', ret.tempC?.toFixed(0), 'dmg', ret.damaged, 'fuse blown', f.st.blown);
    void h;
  });

  it('2 next-size-up 240.4(B)', () => {
    const w = world();
    const b = add(w, 'bat48-lfp');
    const ft = add(w, 'fuse-t', 0, 0, { rating: 125 });
    const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
    const inv = add(w, 'inv2000-24');
    wire(w, b, 'pos', ft, 'a', '2', 1);
    wire(w, ft, 'b', br, 'a', '2', 2);
    wire(w, br, 'b', inv, 'dcp', '2', 3);
    wire(w, b, 'neg', inv, 'dcn', '2', 3);
    L('2 AWG (115A) on 125A Class T: ', ids(w));
  });

  it('3 14 AWG jumper in a parallel bank', () => {
    const w = world();
    const b1 = add(w, 'bat12-100', 0, 0, { soc: 0.9 }); const b2 = add(w, 'bat12-100', 0, 0, { soc: 0.9 });
    const ft = add(w, 'fuse-t', 0, 0, { rating: 150 }); const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
    const inv = add(w, 'inv2000', 0, 0, { on: true });
    const pnl = add(w, 'panel120', 0, 0, { bonded: true }); const h = add(w, 'ac-heater', 0, 0, {});
    const j1 = wire(w, b1, 'pos', b2, 'pos', '14', 1);
    const j2 = wire(w, b1, 'neg', b2, 'neg', '14', 1);
    wire(w, b2, 'pos', ft, 'a', '2/0', 1); wire(w, ft, 'b', br, 'a', '2/0', 2); wire(w, br, 'b', inv, 'dcp', '2/0', 2); wire(w, b2, 'neg', inv, 'dcn', '2/0', 3);
    wire(w, inv, 'L', pnl, 'L', '10', 3); wire(w, inv, 'N', pnl, 'N', '10', 3);
    pnl.st.breakers![0].rating = 20;
    wire(w, pnl, 'b1', h, 'L', '12', 10); wire(w, h, 'N', pnl, 'N', '12', 10);
    const sim = new Simulator(w);
    for (let k = 0; k < 20; k++) sim.advance(env(), 0.5);
    L('14AWG bank jumper: violations', inspect(w, sim.sol, { chapter: 3 }).map((v) => v.id), 'jumper I', sim.sol!.wire.get(j1.id)?.i.toFixed(1), 'jumper T', j1.tempC?.toFixed(0), 'dmg', j1.damaged, j2.damaged, JSON.stringify(sim.events.map((e) => e.title)));
  });

  it('4 PV Voc check bypassed by bus bar / PV disconnect', () => {
    for (const via of ['direct', 'bus', 'fuse']) {
      const w = world();
      const b = add(w, 'bat48-lfp');
      const f = add(w, 'fuse', 0, 0, { rating: 60 });
      const cc = add(w, 'cc-mppt60');
      wire(w, b, 'pos', f, 'a', '6', 1); wire(w, f, 'b', cc, 'bp', '6', 2); wire(w, cc, 'bn', b, 'neg', '6', 2);
      const p = [0, 1, 2].map(() => add(w, 'pv400'));
      wire(w, p[0], 'neg', p[1], 'pos', '10', 3); wire(w, p[1], 'neg', p[2], 'pos', '10', 3);
      if (via === 'direct') wire(w, p[0], 'pos', cc, 'pvp', '10', 20);
      else if (via === 'bus') { const bp = add(w, 'bus-pos'); wire(w, p[0], 'pos', bp, 'j', '10', 10); wire(w, bp, 'j', cc, 'pvp', '10', 10); }
      else { const pf = add(w, 'fuse', 0, 0, { rating: 15 }); wire(w, p[0], 'pos', pf, 'a', '10', 10); wire(w, pf, 'b', cc, 'pvp', '10', 10); }
      wire(w, p[2], 'neg', cc, 'pvn', '10', 20);
      L('3x pv400 -> mppt60 via', via, ids(w, 4).filter((x) => x === 'pv-voc'));
    }
    const w = world();
    const b = add(w, 'bat12-100'); const f = add(w, 'fuse', 0, 0, { rating: 30 }); const cc = add(w, 'cc-mppt30');
    wire(w, b, 'pos', f, 'a', '10', 1); wire(w, f, 'b', cc, 'bp', '10', 2); wire(w, cc, 'bn', b, 'neg', '10', 2);
    const p = [0, 1, 2, 3].map(() => add(w, 'pv100'));
    for (let k = 0; k < 3; k++) wire(w, p[k], 'neg', p[k + 1], 'pos', '10', 3);
    wire(w, p[0], 'pos', cc, 'pvp', '10', 10); wire(w, p[3], 'neg', cc, 'pvn', '10', 10);
    L('4x pv100 (88V Voc) on 100V MPPT (NEC table 1.14 -> 100.3V):', ids(w).filter((x) => x === 'pv-voc'));
    // physics at -25C ambient dawn
    const s = new Simulator(w);
    s.advance(env({ ambientC: -25, sun: 0.15, hour: 7.5, t: 450 }), 0.2);
    L('  at -25C dawn: cc damaged?', cc.st.damaged, 'vpv', s.sol!.comp.get(cc.id)!.extra.vpv);
  });

  it('5 EGC to separate rod, not back to bond', () => {
    const w = world();
    const b = add(w, 'bat12-100', 0, 0, { soc: 0.9 });
    const inv = add(w, 'inv2000', 0, 0, { on: true });
    const pnl = add(w, 'panel120', 0, 0, { bonded: true });
    const rod = add(w, 'rod'); const rod2 = add(w, 'rod');
    const fr = add(w, 'ac-fridge', 0, 0, { chassisFault: true });
    const ft = add(w, 'fuse-t', 0, 0, { rating: 200 }); const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
    wire(w, b, 'pos', ft, 'a', '2/0', 1); wire(w, ft, 'b', br, 'a', '2/0', 1); wire(w, br, 'b', inv, 'dcp', '2/0', 3);
    wire(w, b, 'neg', inv, 'dcn', '2/0', 3);
    wire(w, inv, 'L', pnl, 'L', '10', 3); wire(w, inv, 'N', pnl, 'N', '10', 3); wire(w, inv, 'G', pnl, 'G', '10', 3);
    wire(w, pnl, 'G', rod, 'G', '6', 10);
    wire(w, pnl, 'b1', fr, 'L', '14', 20); wire(w, fr, 'N', pnl, 'N', '14', 20);
    wire(w, fr, 'G', rod2, 'G', '14', 5); // EGC to its own rod!
    const sim = new Simulator(w);
    for (let k = 0; k < 10; k++) sim.advance(env(), 0.5);
    const sol = sim.sol!;
    L('EGC->separate rod: violations', inspect(w, sol, { chapter: 3 }).map((v) => v.id), 'breaker tripped', pnl.st.breakers![0].tripped, 'chassis V', Math.abs(sol.v[sol.nodeOf.get(fr.id + '.G')!]).toFixed(0));
  });

  it('6 undersized EGC / GEC', () => {
    const w = world();
    const b = add(w, 'bat12-100', 0, 0, { soc: 0.9 });
    const inv = add(w, 'inv2000', 0, 0, { on: true });
    const pnl = add(w, 'panel120', 0, 0, { bonded: true });
    const rod = add(w, 'rod');
    const fr = add(w, 'ac-micro', 0, 0, {});
    const ft = add(w, 'fuse-t', 0, 0, { rating: 200 }); const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
    wire(w, b, 'pos', ft, 'a', '2/0', 1); wire(w, ft, 'b', br, 'a', '2/0', 1); wire(w, br, 'b', inv, 'dcp', '2/0', 3);
    wire(w, b, 'neg', inv, 'dcn', '2/0', 3);
    wire(w, inv, 'L', pnl, 'L', '10', 3); wire(w, inv, 'N', pnl, 'N', '10', 3); wire(w, inv, 'G', pnl, 'G', '14', 3);
    wire(w, pnl, 'G', rod, 'G', '14', 10);
    pnl.st.breakers![0].rating = 20;
    wire(w, pnl, 'b1', fr, 'L', '12', 20); wire(w, fr, 'N', pnl, 'N', '12', 20); wire(w, fr, 'G', pnl, 'G', '14', 20);
    L('14AWG EGC on 20A circuit + 14AWG GEC: ', ids(w));
    // neutral undersized
    const w2 = world();
    const b2 = add(w2, 'bat12-lfp', 0, 0, { soc: 0.9 });
    const inv2 = add(w2, 'inv2000', 0, 0, { on: true });
    const p2 = add(w2, 'panel120', 0, 0, { bonded: true }); const r2 = add(w2, 'rod');
    const h2 = add(w2, 'ac-heater');
    const ft2 = add(w2, 'fuse-t', 0, 0, { rating: 200 }); const br2 = add(w2, 'disconnect');
    wire(w2, b2, 'pos', ft2, 'a', '4/0', 1); wire(w2, ft2, 'b', br2, 'a', '4/0', 1); wire(w2, br2, 'b', inv2, 'dcp', '4/0', 3); wire(w2, b2, 'neg', inv2, 'dcn', '4/0', 3);
    wire(w2, inv2, 'L', p2, 'L', '10', 3); wire(w2, inv2, 'N', p2, 'N', '10', 3); wire(w2, inv2, 'G', p2, 'G', '10', 3); wire(w2, p2, 'G', r2, 'G', '6', 10);
    p2.st.breakers![0].rating = 20;
    wire(w2, p2, 'b1', h2, 'L', '12', 20); const nn = wire(w2, h2, 'N', p2, 'N', '18', 20); wire(w2, h2, 'G', p2, 'G', '12', 20);
    const sim = new Simulator(w2);
    for (let k = 0; k < 30; k++) sim.advance(env(), 1);
    L('18AWG neutral on 20A heater circuit: ', inspect(w2, sim.sol, { chapter: 3 }).map((v) => v.id), 'I', sim.sol!.wire.get(nn.id)?.i.toFixed(1), 'T', nn.tempC?.toFixed(0), 'dmg', nn.damaged, JSON.stringify(sim.events.slice(0,4).map((e) => e.title)), sim.sol!.comp.get(h2.id)!.status, 'inv', sim.sol!.comp.get(inv2.id)!.status, sim.sol!.comp.get(b2.id)!.v.toFixed(2));
  });

  it('7 switching neutral with disconnect/breaker; inverter bolted fault current', () => {
    const w = world();
    const b = add(w, 'bat12-100', 0, 0, { soc: 0.9 });
    const inv = add(w, 'inv2000', 0, 0, { on: true });
    const pnl = add(w, 'panel120', 0, 0, { bonded: true }); const rod = add(w, 'rod');
    const h = add(w, 'ac-heater'); const d = add(w, 'breaker-dc', 0, 0, { rating: 20 });
    const ft = add(w, 'fuse-t', 0, 0, { rating: 200 }); const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
    wire(w, b, 'pos', ft, 'a', '2/0', 1); wire(w, ft, 'b', br, 'a', '2/0', 1); wire(w, br, 'b', inv, 'dcp', '2/0', 3); wire(w, b, 'neg', inv, 'dcn', '2/0', 3);
    wire(w, inv, 'L', pnl, 'L', '10', 3); wire(w, inv, 'N', pnl, 'N', '10', 3); wire(w, inv, 'G', pnl, 'G', '10', 3); wire(w, pnl, 'G', rod, 'G', '6', 10);
    pnl.st.breakers![0].rating = 20;
    wire(w, pnl, 'b1', h, 'L', '12', 20); wire(w, h, 'N', d, 'a', '12', 10); wire(w, d, 'b', pnl, 'N', '12', 10); wire(w, h, 'G', pnl, 'G', '12', 20);
    L('DC breaker in AC neutral:', ids(w));
    // bolted L-N fault at end of a 50ft 12 AWG branch
    const w2 = world();
    const b2 = add(w2, 'bat12-100', 0, 0, { soc: 0.9 });
    const inv2 = add(w2, 'inv2000', 0, 0, { on: true });
    const p2 = add(w2, 'panel120', 0, 0, { bonded: true });
    wire(w2, b2, 'pos', inv2, 'dcp', '2/0', 3); wire(w2, b2, 'neg', inv2, 'dcn', '2/0', 3);
    wire(w2, inv2, 'L', p2, 'L', '10', 3); wire(w2, inv2, 'N', p2, 'N', '10', 3);
    const sh = add(w2, 'switch');
    wire(w2, p2, 'b1', sh, 'a', '14', 50); wire(w2, sh, 'b', p2, 'N', '14', 50);
    const s2 = new Simulator(w2);
    const sol = s2.solve(env());
    L('Bolted fault on 2kW inverter, 50ft 14AWG: I =', sol.comp.get(p2.id)!.extra.i1, 'A; inverter DC A', sol.comp.get(inv2.id)!.i.toFixed(0), 'pac', sol.comp.get(inv2.id)!.p.toFixed(0));
    s2.advance(env(), 0.1);
    L('  events', JSON.stringify(s2.events.map((e) => e.title + ': ' + e.msg.slice(0, 100))));
  });

  it('8 ATS backup: genset start while inverter on -> paralleling?', () => {
    const w = world();
    const b = add(w, 'bat48-lfp', 0, 0, { soc: 0.9 });
    const inv = add(w, 'inv6000', 0, 0, { on: true });
    const gen = add(w, 'genset7k', 0, 0, { mode: 'on' });
    const ats = add(w, 'ats'); const dp = add(w, 'dist240', 0, 0, { bonded: true }); const rod = add(w, 'rod');
    wire(w, b, 'pos', inv, 'dcp', '4/0', 3); wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
    wire(w, inv, 'L1', ats, 'nL1', '2/0', 3); wire(w, inv, 'L2', ats, 'nL2', '2/0', 3);
    wire(w, gen, 'L1', ats, 'eL1', '6', 10); wire(w, gen, 'L2', ats, 'eL2', '6', 10);
    wire(w, ats, 'oL1', dp, 'L1', '2/0', 3); wire(w, ats, 'oL2', dp, 'L2', '2/0', 3);
    wire(w, inv, 'N', dp, 'N', '2/0', 3); wire(w, gen, 'N', dp, 'N', '6', 10);
    wire(w, inv, 'G', dp, 'G', '6', 3); wire(w, gen, 'G', dp, 'G', '8', 10); wire(w, dp, 'G', rod, 'G', '6', 5);
    const sim = new Simulator(w);
    const e = env();
    for (let k = 0; k < 6; k++) { e.t += 0.5; sim.advance(e, 0.5); }
    L('ATS normal, genset exercising (running): inv damaged', inv.st.damaged, 'gen fault', gen.st.fault, sim.events.map((x) => x.title));
    L('  inspect', inspect(w, sim.sol, { chapter: 4 }).map((v) => v.id));
  });

  it('8b ATS realistic: inverter LVD/off -> gen -> inverter back', () => {
    const w = world();
    const b = add(w, 'bat48-lfp', 0, 0, { soc: 0.9 });
    const inv = add(w, 'inv6000', 0, 0, { on: true });
    const gen = add(w, 'genset7k', 0, 0, {});
    const ats = add(w, 'ats'); const dp = add(w, 'dist240', 0, 0, { bonded: true }); const rod = add(w, 'rod');
    const ft = add(w, 'fuse-t', 0, 0, { rating: 200 }); const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
    wire(w, b, 'pos', ft, 'a', '4/0', 1); wire(w, ft, 'b', br, 'a', '4/0', 1); wire(w, br, 'b', inv, 'dcp', '4/0', 3); wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
    wire(w, inv, 'L1', ats, 'nL1', '2/0', 3); wire(w, inv, 'L2', ats, 'nL2', '2/0', 3);
    wire(w, gen, 'L1', ats, 'eL1', '6', 10); wire(w, gen, 'L2', ats, 'eL2', '6', 10);
    wire(w, ats, 'oL1', dp, 'L1', '2/0', 3); wire(w, ats, 'oL2', dp, 'L2', '2/0', 3);
    wire(w, inv, 'N', dp, 'N', '2/0', 3); wire(w, gen, 'N', dp, 'N', '6', 10);
    wire(w, inv, 'G', dp, 'G', '6', 3); wire(w, gen, 'G', dp, 'G', '8', 10); wire(w, dp, 'G', rod, 'G', '6', 5); wire(w, ats, 'G', dp, 'G', '6', 3);
    L('ATS design inspect:', inspect(w, solveWorld(w, env()), { chapter: 4 }).map((v) => v.id));
    const sim = new Simulator(w);
    const e = env();
    const tick = (n: number) => { for (let k = 0; k < n; k++) { e.t += 0.5; sim.advance(e, 0.5); } };
    tick(2);
    inv.st.on = false; tick(8);
    L('after inverter off: ats', ats.st.pos, 'gen running', gen.st.running, 'events', JSON.stringify(sim.events.map((x) => x.title)));
    inv.st.on = true; tick(4);
    L('after inverter back on: inv damaged', inv.st.damaged, 'gen fault', gen.st.fault, JSON.stringify(sim.events.map((x) => x.title)));
  });

  it('8c unbonded floating chassis fault & no EGC case', () => {
    for (const mode of ['floating-no-bond', 'bonded-no-egc']) {
      const w = world();
      const b = add(w, 'bat12-100', 0, 0, { soc: 0.9 });
      const inv = add(w, 'inv2000', 0, 0, { on: true });
      const pnl = add(w, 'panel120', 0, 0, { bonded: mode !== 'floating-no-bond' }); const rod = add(w, 'rod');
      const fr = add(w, 'ac-fridge', 0, 0, { chassisFault: true });
      wire(w, b, 'pos', inv, 'dcp', '2/0', 3); wire(w, b, 'neg', inv, 'dcn', '2/0', 3);
      wire(w, inv, 'L', pnl, 'L', '10', 3); wire(w, inv, 'N', pnl, 'N', '10', 3); wire(w, inv, 'G', pnl, 'G', '10', 3); wire(w, pnl, 'G', rod, 'G', '6', 10);
      wire(w, pnl, 'b1', fr, 'L', '14', 20); wire(w, fr, 'N', pnl, 'N', '14', 20);
      if (mode === 'floating-no-bond') wire(w, fr, 'G', pnl, 'G', '14', 20);
      const sol = solveWorld(w, env());
      const v = (c: string, t: string) => sol.v[sol.nodeOf.get(c + '.' + t)!];
      L(mode, 'case-to-earth V', v(fr.id, 'G').toFixed(0), 'case-to-N V', (v(fr.id, 'G') - v(pnl.id, 'N')).toFixed(0), 'violations', inspect(w, sol, { chapter: 3 }).map((x) => x.id));
    }
  });

  it('9 AC meter sign & DC bias on AC; LVD', () => {
    const w = world();
    const b = add(w, 'bat48-lfp', 0, 0, { soc: 0.9 });
    const inv = add(w, 'inv6000', 0, 0, { on: true });
    const dp = add(w, 'dist240', 0, 0, { bonded: true });
    wire(w, b, 'pos', inv, 'dcp', '4/0', 3); wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
    wire(w, inv, 'L1', dp, 'L1', '2/0', 3); wire(w, inv, 'L2', dp, 'L2', '2/0', 3); wire(w, inv, 'N', dp, 'N', '2/0', 3);
    const sol = solveWorld(w, env());
    const v = (a: string, t: string) => sol.v[sol.nodeOf.get(a + '.' + t)!];
    L('meter red L2 black N =', (v(dp.id, 'L2') - v(dp.id, 'N')).toFixed(1), ' (real DMM AC: +120)');
  });

  it('10 trip-time curves', () => {
    for (const r of [1.35, 2, 3, 5, 10]) {
      const tf = 1 / tripRate(r * 10, 10, 'fuse') * 60; const tb = 1 / tripRate(r * 20, 20, 'breaker') * 60;
      L(`x${r}: fuse ${tf.toFixed(1)} s, breaker ${r >= 8 ? 'instant' : tb.toFixed(1) + ' s'}`);
    }
    for (const [g, a] of [['14', 15], ['14', 20], ['14', 30], ['12', 40]] as const) L(`steady T ${g}AWG @${a}A = ${wireSteadyTemp(a, g, 30).toFixed(0)}C`);
  });

  it('11 bolted DC fault on battery through fuse: currents', () => {
    for (const bp of ['bat12-50', 'bat12-lfp', 'bat48-lfp']) {
      const w = world();
      const b = add(w, bp, 0, 0, { soc: 0.9 });
      const f = add(w, 'fuse', 0, 0, { rating: 30 });
      wire(w, b, 'pos', f, 'a', '10', 1); const ww = wire(w, f, 'b', b, 'neg', '10', 3);
      const sim = new Simulator(w);
      const sol = sim.solve(env());
      const i = sol.wire.get(ww.id)!.i;
      sim.advance(env(), 0.1);
      L(`${bp} short via 30A blade fuse + 4ft 10AWG: ${i.toFixed(0)} A; events:`, sim.events.map((e) => e.title), '(blade fuse AIC ~1kA @32V; 58V LFP exceeds 32V rating)');
    }
  });

  it('12 bond counting edge: dist240 with N-G wire jumper AND house bonds', () => {
    const w = world();
    const b = add(w, 'bat48-lfp', 0, 0, { soc: 0.9 });
    const inv = add(w, 'inv6000', 0, 0, { on: true, bonded: false });
    const dp = add(w, 'dist240', 0, 0, { bonded: false });
    const sub = add(w, 'panel120', 0, 0, { bonded: true }); // "subpanel" fed off feeder 1 L1
    const rod = add(w, 'rod');
    wire(w, b, 'pos', inv, 'dcp', '4/0', 3); wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
    wire(w, inv, 'L1', dp, 'L1', '2/0', 3); wire(w, inv, 'L2', dp, 'L2', '2/0', 3); wire(w, inv, 'N', dp, 'N', '2/0', 3);
    wire(w, inv, 'G', dp, 'G', '6', 3); wire(w, dp, 'G', rod, 'G', '6', 3);
    wire(w, dp, 'f1a', sub, 'L', '6', 30); wire(w, dp, 'N', sub, 'N', '6', 30); wire(w, sub, 'G', dp, 'G', '10', 30);
    const ld = add(w, 'ac-tv'); wire(w, sub, 'b1', ld, 'L', '14', 10); wire(w, ld, 'N', sub, 'N', '14', 10);
    L('only bond is in subpanel (main dist unbonded):', ids(w, 4));
  });
});
