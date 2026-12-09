import { it } from 'vitest';
import { allPopups, opts as P, build, maintain, mk, newReport, place, run, summary, wire, type Report } from './play';
import { part } from '../../../src/engine/parts';
import type { Game } from '../../../src/game/game';
import type { Comp } from '../../../src/engine/types';

/** Full lockout of every AC source + dist main, build, restore. */
function lotoAll(g: Game, r: Report, maxMin = 900) {
  const devs: Comp[] = [];
  for (const c of g.built()) {
    const m = part(c.part).model;
    if (m === 'inverter' && c.st.on !== false) { g.toggle(c.id); devs.push(c); }
    if (m === 'genset') { if (c.st.mode !== 'off') c.st.mode = 'off'; devs.push(c); }
    if (m === 'dist240' && c.st.main?.closed) { g.setMain(c.id, false); devs.push(c); }
  }
  for (const d of devs) g.toggleLock(d.id);
  const t = build(g, r, maxMin);
  for (const d of devs) {
    g.toggleLock(d.id);
    const m = part(d.part).model;
    if (m === 'inverter') g.toggle(d.id);
    if (m === 'genset') d.st.mode = 'auto';
    if (m === 'dist240') g.setMain(d.id, true);
  }
  return t;
}

function attempt(k: number, o: { replaceBatAt?: number; solarFirst?: boolean; gauges: [string, string, string]; spd: boolean; panels: number; gen: boolean; neglect?: boolean; days?: number }) {
  const g = mk(3);
  const r = newReport(`ch4 #${k} feeders=${o.gauges.join('/')} spd=${o.spd} panels=${o.panels} gen=${o.gen}${o.neglect ? ' NEGLECT' : ''}`);
  r.cash.push({ t: g.s.t, day: 0, cash: g.s.cash });
  const bat = place(g, 'bat48-lfp', 18, 46);
  const ft = place(g, 'fuse-t', 23, 45); ft.st.rating = 200;
  const br = place(g, 'breaker-dc', 26, 46); br.st.rating = 125;
  const inv = place(g, 'inv6000', 31, 47);
  const dp = place(g, 'dist240', 38, 50); dp.st.bonded = true;
  const rod = place(g, 'rod', 46, 64);
  const gb = place(g, 'bus-gnd', 30, 56);
  wire(g, bat, 'pos', ft, 'a', '4/0');
  wire(g, ft, 'b', br, 'a', '4/0');
  wire(g, br, 'b', inv, 'dcp', '4/0');
  wire(g, bat, 'neg', inv, 'dcn', '4/0');
  const invL1 = wire(g, inv, 'L1', dp, 'L1', '2/0');
  const invL2 = wire(g, inv, 'L2', dp, 'L2', '2/0');
  wire(g, inv, 'N', dp, 'N', '2/0');
  wire(g, inv, 'G', gb, 'j', '6');
  wire(g, dp, 'G', gb, 'j', '6');
  wire(g, gb, 'j', rod, 'G', '6');
  r.notes.push(`plant planned cash=${g.s.cash.toFixed(0)}`);
  build(g, r);
  g.toggle(inv.id);
  run(g, r, 5);
  r.notes.push(`plant built d${g.day}h${g.hour.toFixed(1)} objs=${g.s.objectivesDone.join(',')} cash=${g.s.cash.toFixed(0)}`);
  function doSolar() {
  if (o.panels) {
    const cc = place(g, 'cc-mppt60', 20, 55);
    const cb = place(g, 'breaker-dc', 16, 52); cb.st.rating = 80; cb.x = 18.5; cb.y = 50; 
    wire(g, bat, 'pos', cb, 'a', '4');
    wire(g, cb, 'b', cc, 'bp', '4');
    wire(g, cc, 'bn', bat, 'neg', '4');
    wire(g, cc, 'G', gb, 'j', '10');
    build(g, r);
    const pp = place(g, 'bus-pos', 30, 75);
    const pn = place(g, 'bus-neg', 30, 78);
    for (let s = 0; s < o.panels / 2; s++) {
      const a = place(g, 'pv400', 20 + s * 16, 95);
      const b = place(g, 'pv400', 28 + s * 16, 95);
      wire(g, a, 'neg', b, 'pos', '10');
      wire(g, a, 'pos', pp, 'j', '10');
      wire(g, b, 'neg', pn, 'j', '10');
      wire(g, a, 'G', rod, 'G', '10');
      wire(g, b, 'G', rod, 'G', '10');
    }
    wire(g, pp, 'j', cc, 'pvp', '6');
    wire(g, pn, 'j', cc, 'pvn', '6');
    build(g, r);
    r.notes.push(`solar built d${g.day}h${g.hour.toFixed(1)} cash=${g.s.cash.toFixed(0)}`);
  }
  }
  if (o.solarFirst) doSolar();
  const houses = g.built('house');
  const ratings: Record<string, number> = { '6': 60, '4': 70, '2': 100, '1/0': 100, '2/0': 100, '8': 50 };
  houses.forEach((h, i) => {
    const ga = o.gauges[i];
    dp.st.breakers![i].rating = ratings[ga];
    wire(g, dp, `f${i + 1}a`, h, 'L1', ga);
    wire(g, dp, `f${i + 1}b`, h, 'L2', ga);
    wire(g, dp, 'N', h, 'N', ga);
  });
  r.notes.push(`feeders planned cash=${g.s.cash.toFixed(0)} lens=${g.world.wires.filter((w) => w.b.c === houses[0].id || w.b.c === houses[1].id || w.b.c === houses[2].id).map((w) => w.length).join(',')}`);
  // breaker ratings on a built panel need a job: use setBranch
  houses.forEach((_, i) => g.setBranch(dp.id, i, { rating: ratings[o.gauges[i]] }));
  lotoAll(g, r);
  run(g, r, 10);
  r.notes.push(`feeders built d${g.day}h${g.hour.toFixed(1)} objs=${g.s.objectivesDone.join(',')} cash=${g.s.cash.toFixed(0)} houses=${houses.map((h) => g.reading(h.id)?.status).join(' / ')}`);
  if (!o.solarFirst) doSolar();
  if (o.gen) {
    const ats = place(g, 'ats', 34, 42);
    const gen = place(g, 'genset7k', 50, 46);
    if (!process.env.NAIVE_GEN) { build(g, r); r.notes.push(`gen installed mode=${gen.st.mode}`); }
    g.remove({ wireId: invL1.id });
    g.remove({ wireId: invL2.id });
    wire(g, inv, 'L1', ats, 'nL1', '2/0');
    wire(g, inv, 'L2', ats, 'nL2', '2/0');
    wire(g, gen, 'L1', ats, 'eL1', '4');
    wire(g, gen, 'L2', ats, 'eL2', '4');
    wire(g, ats, 'oL1', dp, 'L1', '2/0');
    wire(g, ats, 'oL2', dp, 'L2', '2/0');
    wire(g, gen, 'N', dp, 'N', '4');
    wire(g, gen, 'G', gb, 'j', '8');
    wire(g, ats, 'G', gb, 'j', '8');
    r.notes.push(`backup planned cash=${g.s.cash.toFixed(0)}`);
    lotoAll(g, r);
    run(g, r, 5);
    // test transfer
    g.toggle(inv.id);
    run(g, r, 10);
    g.toggle(inv.id);
    run(g, r, 5);
    r.notes.push(`backup test d${g.day}h${g.hour.toFixed(1)} objs=${g.s.objectivesDone.join(',')} cash=${g.s.cash.toFixed(0)} gen=${g.reading(gen.id)?.status}`);
  }
  if (o.spd) {
    r.notes.push(`before spd cash=${g.s.cash.toFixed(0)} inj=${g.s.stats.injuries}`);
    const spd = place(g, 'spd240', 42, 45);
    wire(g, spd, 'L1', dp, 'L1', '10');
    wire(g, spd, 'L2', dp, 'L2', '10');
    wire(g, spd, 'N', dp, 'N', '10');
    wire(g, spd, 'G', gb, 'j', '10');
    lotoAll(g, r);
  }
  for (const v of g.inspectNow()) r.notes.push(`VIOL ${v.id}: ${v.title}`);
  const genC = () => g.ofModel('genset')[0];
  const react = o.neglect ? undefined : (gg: Game) => {
    maintain(gg, { log: r.notes, loto: () => lotoAll(gg, newReport('x'), 300) });
    const gen = genC();
    if (gen && (gen.st.sinceService ?? 0) > 85 && !gg.s.jobs.some((j) => j.kind === 'service')) {
      gg.orderService(gen.id);
      r.notes.push(`d${gg.day} service genset (${(gen.st.sinceService ?? 0).toFixed(0)}h)`);
      const prev = gen.st.mode; gen.st.mode = 'off'; gg.toggleLock(gen.id);
      build(gg, newReport('x'), 300);
      gg.toggleLock(gen.id); gen.st.mode = prev === 'off' ? 'auto' : prev;
    }
  };
  const days = o.days ?? 10;
  for (let h = 0; h < 24 * days; h++) {
    run(g, r, 60, 0.5, react);
    if (o.replaceBatAt && g.day >= 1 && Math.abs(g.hour - o.replaceBatAt) < 0.6 && (bat.st.soc ?? 0) <= 0.01 && !bat.replacing) {
      r.notes.push(`d${g.day}h${g.hour.toFixed(1)} RECOVERY: replace dead battery (bms=${bat.st.bms}) cash=${g.s.cash.toFixed(0)}`);
      g.orderReplace(bat.id); lotoAll(g, newReport('x'), 300);
      run(g, r, 30);
      r.notes.push(`  after replace soc=${bat.st.soc?.toFixed(2)} cc=${g.ofModel('cc').map((c) => g.reading(c.id)?.status).join(',')} obj=${g.objective?.id}`);
    }
    if (process.env.HOURLY && g.day < 3) r.notes.push(`H d${g.day}h${g.hour.toFixed(1)} soc=${bat.st.soc} bms=${bat.st.bms} v=${g.reading(bat.id)?.v.toFixed(2)} i=${g.reading(bat.id)?.i.toFixed(2)} ${g.reading(bat.id)?.status} n=${g.ofModel('battery').length}`);
    if (process.env.NOON && Math.abs(g.hour - 12) < 0.6) {
      r.notes.push(`NOON d${g.day} cc=${g.ofModel('cc').map((c) => { const rd = g.reading(c.id); return `${rd?.status} ${JSON.stringify(rd?.extra)}`; }).join(',')} pv=${g.ofModel('pv').slice(0, 2).map((c) => g.reading(c.id)?.status).join(',')} bat=${g.reading(bat.id)?.status} bms=${bat.st.bms} inv=${g.reading(g.ofModel("inverter")[0].id)?.status} conv=${g.sol?.converged} gen=${g.ofModel("genset").map((x) => g.reading(x.id)?.status)} ats=${g.ofModel("ats").map((x) => g.reading(x.id)?.status)}`);
    }
    if (h % 24 === 23) {
      const gen = genC();
      r.notes.push(`d${g.day}h${g.hour.toFixed(0)} obj=${g.objective?.id ?? 'DONE'} ${g.s.objectiveNote ?? ''} cash=${g.s.cash.toFixed(0)} net=${((g.s.flags[`dayNet${g.day - 1}`] as number) ?? 0).toFixed(0)} soc=${(bat.st.soc ?? 0).toFixed(2)} gen=${gen ? `${gen.st.fuel?.toFixed(1)}gal ${gen.st.sinceService?.toFixed(0)}h` : '-'} sat=${g.s.customers.map((c) => c.satisfaction.toFixed(0)).join('/')} w=${g.s.weather.kind}`);
    }
  }
  r.notes.push(`completed=${g.s.completed} cash=${g.s.cash.toFixed(0)} outages=${g.s.stats.outages} fires=${g.s.stats.fires} inj=${g.s.stats.injuries}`);
  r.notes.push(...g.s.ledger.slice(-6).map((l) => `d${l.day}:` + Object.entries(l.items).map(([kk, v]) => `${kk}=${v.toFixed(0)}`).join(',')));
  r.notes.push(...g.s.log.filter((l) => /LIGHTNING|FIRE|shock|tree|Wind|tripped|out of fuel|failed/i.test(l.text)).slice(-10).map((l) => `LOG d${Math.floor(l.t / 1440)}h${((l.t % 1440) / 60).toFixed(1)} ${l.text.slice(0, 110)}`));
  r.notes.push('INJURIES/FIRES: ' + allPopups.filter((p) => /shocked|burned|FIRE|hurt/i.test(p.title)).map((p) => `d${p.day}h${p.hr} ${p.title}`).join(' | '));
  allPopups.length = 0;
  console.log(JSON.stringify(summary(r), null, 1));
}

it('ch4 attempts', () => {
  P.patchMotorBug = !!process.env.PATCH; P.patchPvDawn = !!process.env.PATCH;
  const which = process.env.WHICH ?? 'ab';
  if (which.includes('a')) attempt(1, { gauges: ['6', '4', '2'], spd: true, panels: 6, gen: true, days: +(process.env.DAYS ?? 10) });
  if (which.includes('b')) attempt(2, { gauges: ['6', '4', '2'], spd: false, panels: 0, gen: false, days: +(process.env.DAYS ?? 10) });
  if (which.includes('d')) attempt(4, { solarFirst: true, gauges: ['6', '4', '2'], spd: true, panels: 6, gen: true, days: +(process.env.DAYS ?? 10) });
  if (which.includes('e')) attempt(5, { replaceBatAt: 10, gauges: ['6', '4', '2'], spd: false, panels: 6, gen: false, days: +(process.env.DAYS ?? 10) });
  if (which.includes('c')) attempt(3, { gauges: ['6', '4', '2'], spd: false, panels: 6, gen: true, neglect: true, days: +(process.env.DAYS ?? 10) });
}, 1800000);
