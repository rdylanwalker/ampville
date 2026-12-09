import { it } from 'vitest';
import { opts as P, build, lotoBuild, maintain, mk, newReport, place, run, summary, wire } from './play';
import type { Game } from '../../../src/game/game';
import type { Comp } from '../../../src/engine/types';

function fusedBranch(g: Game, bus: Comp, neg: Comp, load: Comp, fx: number, fy: number, rating: number, ga: string, posT = 'pos', negT = 'neg') {
  const f = g.place('fuse', fx, fy) as Comp;
  if (typeof f === 'string') throw new Error(f);
  f.st.rating = rating;
  wire(g, bus, 'j', f, 'a', '10');
  wire(g, f, 'b', load, posT, ga);
  wire(g, load, negT, neg, 'j', ga);
}

function attempt(k: number, o: { firstGauge: string; fuses: boolean; neglect?: boolean; fixPreset: boolean }) {
  const g = mk(1);
  const r = newReport(`ch2 #${k} feeder=${o.firstGauge} fuses=${o.fuses}${o.neglect ? ' NEGLECT' : ''}`);
  r.cash.push({ t: g.s.t, day: 0, cash: g.s.cash });
  const react = o.neglect ? undefined : (gg: Game) => maintain(gg, { log: r.notes });
  const disc = g.built('disconnect')[0];
  const bp = g.built('bus-pos')[0];
  const bn = g.built('bus-neg')[0];
  const wp = place(g, 'bus-pos', 68, 10);
  const wn = place(g, 'bus-neg', 68, 13);
  let f1 = wire(g, bp, 'j', wp, 'j', o.firstGauge);
  let f2 = wire(g, bn, 'j', wn, 'j', o.firstGauge);
  lotoBuild(g, r, disc);
  const loads: [string, number, number, string, number, number][] = [['lightbar12', 80, 9, '14', 72, 9], ['lightbar12', 80, 11, '14', 72, 11], ['lightbar12', 80, 13, '14', 72, 13], ['fan12', 76, 22, '12', 71, 20], ['fridge12', 88, 22, '12', 71, 24]];
  for (const [p, x, y, ga, fx, fy] of loads) {
    const c = place(g, p, x, y);
    if (o.fuses) fusedBranch(g, wp, wn, c, fx, fy, p === 'lightbar12' ? 5 : 10, ga);
    else { wire(g, wp, 'j', c, 'pos', ga); wire(g, c, 'neg', wn, 'j', ga); }
  }
  if (o.fixPreset) {
    const bulb = g.built('bulb12')[0];
    const chg = g.built('charger12')[0];
    for (const w of g.world.wires.filter((w) => (w.a.c === bulb.id && w.a.t === 'a') || (w.b.c === bulb.id && w.b.t === 'a') || (w.a.c === chg.id && w.a.t === 'pos') || (w.b.c === chg.id && w.b.t === 'pos'))) g.remove({ wireId: w.id });
    const fb = place(g, 'fuse', 19, 10.5); fb.st.rating = 5;
    wire(g, bp, 'j', fb, 'a', '10'); wire(g, fb, 'b', bulb, 'a', '14');
    const fc = place(g, 'fuse', 9, 17); fc.st.rating = 15;
    wire(g, chg, 'pos', fc, 'a', '12'); wire(g, fc, 'b', bp, 'j', '10');
  }
  r.notes.push(`after build plan cash=${g.s.cash.toFixed(0)}`);
  build(g, r, 900, react);
  let upgraded = false;
  for (let d = 0; d < 240 && !g.s.objectivesDone.includes('twodays'); d++) {
    run(g, r, 60, 0.5, react);
    if (!upgraded && o.firstGauge !== '2' && g.objective?.id === 'shop' && /Drop/.test(g.s.objectiveNote ?? '') && g.hour > 9) {
      r.notes.push(`d${g.day}h${g.hour.toFixed(0)} shop blocked: ${g.s.objectiveNote} -> re-run feeder as 2 AWG`);
      upgraded = true;
      g.remove({ wireId: f1.id }); g.remove({ wireId: f2.id });
      f1 = wire(g, bp, 'j', wp, 'j', '2');
      f2 = wire(g, bn, 'j', wn, 'j', '2');
      const t = lotoBuild(g, r, disc);
      r.notes.push(`re-run took ${t} min, cash=${g.s.cash.toFixed(0)}`);
    }
  }
  r.notes.push(`objective now: ${g.objective?.id} note=${g.s.objectiveNote}`);
  for (let i = 0; i < 2 && !g.s.completed; i++) {
    g.requestInspection();
    const insp = g.s.pendingPopups.find((p) => p.kind === 'inspection');
    if (insp) r.notes.push(`inspection d${g.day}: ${insp.title} :: ${(insp.list ?? []).map((x) => x.title).join(' | ')}`);
    run(g, r, 5, 0.5, react);
  }
  const m = g.s.customers[0];
  r.notes.push(`completed=${g.s.completed} day=${g.day} cash=${g.s.cash.toFixed(0)} maria sat=${m.satisfaction.toFixed(0)} active=${m.active} outages=${g.s.stats.outages} fires=${g.s.stats.fires} inj=${g.s.stats.injuries}`);
  run(g, r, (+(process.env.EXTRA ?? 4)) * 1440, 0.5, react);
  const bat = g.built('bat12-100')[0];
  r.notes.push(`battery soc=${(bat.st.soc ?? 0).toFixed(2)} health=${(bat.st.health ?? 1).toFixed(2)}`);
  r.notes.push(...g.s.ledger.slice(-12).map((l) => `d${l.day}:` + Object.entries(l.items).map(([k, v]) => `${k}=${v.toFixed(0)}`).join(',')));
  r.notes.push(`final cash=${g.s.cash.toFixed(0)} maria sat=${m.satisfaction.toFixed(0)} rep=${g.s.reputation}`);
  console.log(JSON.stringify(summary(r), null, 1));
}

it('ch2 attempts', () => {
  P.patchMotorBug = !!process.env.PATCH;
  attempt(1, { firstGauge: '2', fuses: true, fixPreset: true });
  attempt(2, { firstGauge: '6', fuses: false, fixPreset: false });
  attempt(3, { firstGauge: '6', fuses: false, fixPreset: false, neglect: true });
}, 600000);
