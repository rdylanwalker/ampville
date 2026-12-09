import { it } from 'vitest';
import { opts as P, build, lotoBuild, maintain, mk, newReport, place, run, summary, wire } from './play';
import type { Game } from '../../../src/game/game';

function attempt(k: number, o: { banks: 1 | 2; spd: boolean; panels: number; neglect?: boolean }) {
  const g = mk(2);
  const r = newReport(`ch3 #${k} banks=${o.banks} spd=${o.spd} panels=${o.panels}${o.neglect ? ' NEGLECT' : ''}`);
  r.cash.push({ t: g.s.t, day: 0, cash: g.s.cash });
  const b1 = place(g, 'bat12-100', 44, 34);
  const b2 = place(g, 'bat12-100', 44, 37);
  const ft = place(g, 'fuse-t', 46.4, 35.7); ft.st.rating = 150;
  const cf = place(g, 'fuse', 46.3, 37.6); cf.st.rating = 40;
  const cc = place(g, 'cc-mppt30', 52, 37);
  const disc = place(g, 'disconnect', 52, 32);
  const inv = place(g, 'inv2000-24', 57, 32);
  const pnl = place(g, 'panel120', 63, 32); pnl.st.bonded = true;
  const rod = place(g, 'rod', 38, 45);
  const nb = place(g, 'bus-neg', 49, 41);
  wire(g, b1, 'pos', b2, 'neg', '2/0');
  wire(g, b2, 'pos', ft, 'a', '2/0');
  wire(g, ft, 'b', disc, 'a', '2/0');
  wire(g, disc, 'b', inv, 'dcp', '2/0');
  wire(g, b1, 'neg', nb, 'j', '2/0');
  wire(g, nb, 'j', inv, 'dcn', '2/0');
  if (o.banks === 2) {
    const b3 = place(g, 'bat12-100', 41, 40);
    const b4 = place(g, 'bat12-100', 44.5, 40);
    wire(g, b3, 'pos', b4, 'neg', '2/0');
    wire(g, b4, 'pos', ft, 'a', '2/0');
    wire(g, b3, 'neg', nb, 'j', '2/0');
  }
  wire(g, inv, 'L', pnl, 'L', '10');
  wire(g, inv, 'N', pnl, 'N', '10');
  wire(g, inv, 'G', pnl, 'G', '10');
  wire(g, pnl, 'G', rod, 'G', '6');
  r.notes.push(`plan1 cash=${g.s.cash.toFixed(0)}`);
  build(g, r);
  g.toggle(inv.id);
  wire(g, b2, 'pos', cf, 'a', '8');
  wire(g, cf, 'b', cc, 'bp', '8');
  wire(g, cc, 'bn', nb, 'j', '8');
  build(g, r);
  const panels = Array.from({ length: o.panels }, (_, k) => place(g, 'pv200', 35 + k * 7, 62));
  const pp = place(g, 'bus-pos', 50, 70);
  const pn = place(g, 'bus-neg', 50, 73);
  for (let s = 0; s + 1 < panels.length; s += 2) {
    wire(g, panels[s], 'neg', panels[s + 1], 'pos', '10');
    wire(g, panels[s], 'pos', pp, 'j', '10');
    wire(g, panels[s + 1], 'neg', pn, 'j', '10');
  }
  for (const p of panels) wire(g, p, 'G', rod, 'G', '10');
  wire(g, pp, 'j', cc, 'pvp', '10');
  wire(g, pn, 'j', cc, 'pvn', '10');
  r.notes.push(`plan PV cash=${g.s.cash.toFixed(0)}`);
  build(g, r);
  // appliances (LOTO inverter)
  const fixed = g.world.comps.filter((c) => c.fixed);
  fixed.forEach((a, i) => {
    const br = i >= 2 ? '12' : '14';
    wire(g, pnl, `b${i + 1}`, a, 'L', br);
    wire(g, a, 'N', pnl, 'N', br);
    wire(g, a, 'G', pnl, 'G', br);
  });
  if (o.spd) {
    g.unlock('spd');
    const spd = place(g, 'spd', 66, 36);
    wire(g, spd, 'L', pnl, 'L', '10');
    wire(g, spd, 'N', pnl, 'N', '10');
    wire(g, spd, 'G', pnl, 'G', '10');
  }
  if (g.s.cash < 300) console.log(`LOW CASH before loads: ${g.s.cash.toFixed(0)} ledger=${JSON.stringify(g.s.ledger)} popups=${r.popups.map((p) => p.title).join('; ')}`);
  r.notes.push(`plan loads cash=${g.s.cash.toFixed(0)} violations(planned)=${g.inspectNow().map((v) => v.id).join(',')}`);
  lotoBuild(g, r, inv);
  for (const v of g.inspectNow()) r.notes.push(`VIOL ${v.id}: ${v.detail.slice(0, 140)}`);
  r.notes.push(`built all d${g.day}h${g.hour.toFixed(1)} cash=${g.s.cash.toFixed(0)} violations=${g.inspectNow().map((v) => v.id).join(',')}`);
  const react = o.neglect ? undefined : (gg: Game) => maintain(gg, { log: r.notes, isolate: () => inv });
  let inspected = false;
  for (let h = 0; h < 24 * 14 && !g.s.completed; h++) {
    run(g, r, 60, 0.5, react);
    if (g.objective?.id === 'inspect' && !inspected) {
      inspected = true;
      g.requestInspection();
      const insp = g.s.pendingPopups.find((p) => p.kind === 'inspection');
      if (insp) r.notes.push(`inspection d${g.day}: ${insp.title} :: ${(insp.list ?? []).map((x) => x.title).join(' | ')}`);
    }
    if (h % 24 === 23) {
      const bats = g.ofModel('battery').map((b) => `${Math.round((b.st.soc ?? 0) * 100)}%/${Math.round((b.st.health ?? 1) * 100)}`).join(' ');
      r.notes.push(`d${g.day}h${g.hour.toFixed(0)} obj=${g.objective?.id} ${g.s.objectiveNote ?? ''} cash=${g.s.cash.toFixed(0)} bats=${bats} sat=${g.s.customers[0].satisfaction.toFixed(0)} weather=${g.s.weather.kind}`);
    }
  }
  r.notes.push(`completed=${g.s.completed} d${g.day} cash=${g.s.cash.toFixed(0)} outages=${g.s.stats.outages} fires=${g.s.stats.fires} inj=${g.s.stats.injuries}`);
  run(g, r, (+(process.env.EXTRA ?? 3)) * 1440, 0.5, react);
  r.notes.push(...g.s.ledger.slice(-8).map((l) => `d${l.day}:` + Object.entries(l.items).map(([kk, v]) => `${kk}=${v.toFixed(0)}`).join(',')));
  r.notes.push(`final cash=${g.s.cash.toFixed(0)} sat=${g.s.customers[0].satisfaction.toFixed(0)} rep=${g.s.reputation}`);
  r.notes.push(`pvDawnHits(patched)=${P.pvDawnHits}`);
  r.notes.push(...g.s.log.filter((l) => /delivered|Lightning|LIGHTNING|FIRE|shock/i.test(l.text)).slice(-8).map((l) => `LOG d${Math.floor(l.t / 1440)} ${l.text.slice(0, 120)}`));
  console.log(JSON.stringify(summary(r), null, 1));
}

it('ch3 attempts', () => {
  P.patchMotorBug = !!process.env.PATCH; P.patchPvDawn = !!process.env.PATCH;
  const which = process.env.WHICH ?? 'abc';
  if (which.includes('a')) attempt(1, { banks: 2, spd: true, panels: 4 });
  if (which.includes('b')) try { attempt(2, { banks: 1, spd: false, panels: 4 }); } catch (e) { console.log('ATTEMPT 2 FAILED', String(e)); }
  if (which.includes('c')) attempt(3, { banks: 1, spd: false, panels: 4, neglect: true });
}, 900000);
