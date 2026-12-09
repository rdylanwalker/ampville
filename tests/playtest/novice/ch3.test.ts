import { part } from '../../../src/engine/parts';
import { it } from 'vitest';
import { Game, newState } from '../../../src/game/game';
import type { Comp } from '../../../src/engine/types';
const L = (...a: unknown[]) => console.log('[n3]', ...a);
const popups: string[] = [];
function run(g: Game, minutes: number, stepMin = 0.5) {
  for (let t = 0; t < minutes; t += stepMin) { for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 160)}`); g.s.pendingPopups = []; g.step(stepMin); g.checkObjective(); }
  for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 160)}`); g.s.pendingPopups = [];
}
function place(g: Game, p: string, x: number, y: number): Comp { let c = g.place(p, x, y); if (c === 'Not enough cash') { g.borrow(Math.ceil(part(p).cost - g.s.cash + 50)); c = g.place(p, x, y); } if (typeof c === 'string') { L('PLACE FAIL', p, c, 'cash', g.s.cash.toFixed(0)); throw new Error(c); } return c; }
function wire(g: Game, a: Comp, at: string, b: Comp, bt: string, gauge = '14') { const w = g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, gauge); if (typeof w === 'string') { L('WIRE FAIL', w, 'cash', g.s.cash.toFixed(0)); return null; } return w; }
function build(g: Game, maxMin = 1500) { g.dispatch(); for (let t = 0; t < maxMin && g.s.jobs.some((j) => j.status !== 'planned'); t += 1) run(g, 1); }
const st = (g: Game, tag: string) => L(tag, '| day', g.day, 'h', g.hour.toFixed(2), '| cash', g.s.cash.toFixed(0), '| obj', g.objective?.id, '| note', g.s.objectiveNote, '| inj', g.s.stats.injuries, 'fires', g.s.stats.fires);
const drain = () => L('popups', popups.splice(0));

it('ch3 novice: builds in the order the intro lists (panels → controller → battery), one dispatch', () => {
  for (let trial = 0; trial < 3; trial++) {
    const g = new Game(newState(2), true); g.s.pendingPopups = [];
    st(g, `T${trial} start`);
    const panels = [0, 1, 2, 3].map((k) => place(g, 'pv200', 35 + k * 7, 62));
    const cc = place(g, 'cc-mppt30', 52, 37);
    const b1 = place(g, 'bat12-100', 44, 34), b2 = place(g, 'bat12-100', 44, 37);
    const cf = place(g, 'fuse', 46.3, 37.6); g.setRating(cf.id, 40);
    st(g, 'parts placed');
    wire(g, panels[0], 'neg', panels[1], 'pos', '10'); wire(g, panels[2], 'neg', panels[3], 'pos', '10');
    const pp = place(g, 'bus-pos', 50, 70), pn = place(g, 'bus-neg', 50, 73);
    wire(g, panels[0], 'pos', pp, 'j', '10'); wire(g, panels[2], 'pos', pp, 'j', '10');
    wire(g, panels[1], 'neg', pn, 'j', '10'); wire(g, panels[3], 'neg', pn, 'j', '10');
    wire(g, pp, 'j', cc, 'pvp', '10'); wire(g, pn, 'j', cc, 'pvn', '10');
    wire(g, b1, 'pos', b2, 'neg', '2/0');
    wire(g, b2, 'pos', cf, 'a', '8'); wire(g, cf, 'b', cc, 'bp', '8'); wire(g, cc, 'bn', b1, 'neg', '8');
    st(g, 'all planned');
    L('briefing', g.briefing().filter((b) => b.live > 1).map((b) => `${b.job.label} ${b.live.toFixed(0)}V`));
    build(g);
    st(g, 'built'); drain();
    L('cc', g.reading(cc.id)?.status, cc.st.damaged);
    if (cc.st.damaged) { g.orderReplace(cc.id); build(g); st(g, 'cc replaced'); }
    g.s.t = Math.ceil(g.s.t / 1440) * 1440 + 10 * 60;
    run(g, 30);
    st(g, 'next morning'); drain();
    // AC: novice uses 14 AWG? uses 4 AWG DC (default dropdown 14 first..). follow text
    const ft = place(g, 'fuse-t', 46.4, 31.5); 
    const disc = place(g, 'disconnect', 52, 30);
    const inv = place(g, 'inv2000-24', 57, 30);
    const pnl = place(g, 'panel120', 63, 32);
    wire(g, b2, 'pos', ft, 'a', '2'); wire(g, ft, 'b', disc, 'a', '2'); wire(g, disc, 'b', inv, 'dcp', '2'); wire(g, b1, 'neg', inv, 'dcn', '2');
    wire(g, inv, 'L', pnl, 'L', '10'); wire(g, inv, 'N', pnl, 'N', '10');
    st(g, 'ac planned');
    L('briefing', g.briefing().filter((b) => b.live > 1).map((b) => `${b.job.label} ${b.live.toFixed(0)}V`));
    build(g);
    st(g, 'ac built'); drain();
    L('inv', g.reading(inv.id)?.status, 'panel', g.reading(pnl.id)?.status, 'fuse-t rating', ft.st.rating);
    if (g.objective?.id === 'ac' && g.reading(inv.id)?.status?.match(/off/i)) { g.toggle(inv.id); run(g, 2); st(g, 'inverter switched on'); }
    L('violations', g.inspectNow().map((v) => `${v.id}: ${v.title}`));
    L('cash end', g.s.cash.toFixed(0));
  }
});
