import { describe, it } from 'vitest';
import { Game, newState } from '../../../src/game/game';
import type { Comp } from '../../../src/engine/types';
const L = (...a: unknown[]) => console.log('[novice]', ...a);
const popups: string[] = [];
function mk(ch: number) { const g = new Game(newState(ch), true); g.s.pendingPopups = []; return g; }
function run(g: Game, minutes: number, stepMin = 0.5) {
  for (let t = 0; t < minutes; t += stepMin) {
    for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 160)}`);
    g.s.pendingPopups = []; g.step(stepMin); g.checkObjective();
  }
  for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 160)}`);
  g.s.pendingPopups = [];
}
function place(g: Game, p: string, x: number, y: number): Comp { const c = g.place(p, x, y); if (typeof c === 'string') throw new Error(`${p}: ${c}`); return c; }
function wire(g: Game, a: Comp, at: string, b: Comp, bt: string, gauge = '14') { const w = g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, gauge); if (typeof w === 'string') { L('addWire failed:', w); return null; } return w; }
function build(g: Game, maxMin = 900) { g.dispatch(); for (let t = 0; t < maxMin && g.s.jobs.some((j) => j.status !== 'planned'); t += 1) run(g, 1); }
const st = (g: Game, tag: string) => L(tag, '| day', g.day, 'h', g.hour.toFixed(2), '| cash', g.s.cash.toFixed(0), '| obj', g.objective?.id, '| note', g.s.objectiveNote, '| inj', g.s.stats.injuries, 'fires', g.s.stats.fires, '| rep', g.s.reputation);
const drain = (tag: string) => { L(tag, 'popups:', popups.splice(0)); };

function goodBuild(g: Game, gauge = '4') {
  const disc = g.built('disconnect')[0];
  g.toggle(disc.id); g.toggleLock(disc.id);
  const bp = g.built('bus-pos')[0], bn = g.built('bus-neg')[0];
  const wp = place(g, 'bus-pos', 70, 10), wn = place(g, 'bus-neg', 70, 13);
  wire(g, bp, 'j', wp, 'j', gauge); wire(g, bn, 'j', wn, 'j', gauge);
  const loads = [0, 1, 2].map((k) => place(g, 'lightbar12', 80, 9 + k * 2));
  loads.push(place(g, 'fan12', 88, 20), place(g, 'fridge12', 80, 25));
  for (const b of loads) { wire(g, wp, 'j', b, 'pos'); wire(g, wn, 'j', b, 'neg'); }
  build(g); run(g, 2);
  g.toggleLock(disc.id); g.toggle(disc.id);
  return { disc, loads, wp, wn };
}

describe('ch2 continued', () => {
  it('good-ish novice build, then run days; inspection with starter-kit violations', () => {
    const g = mk(1);
    goodBuild(g);
    st(g, 'built');
    drain('');
    for (let d = 0; d < 6 && !g.s.completed; d++) {
      for (let h = 0; h < 24; h++) { run(g, 60); }
      const bat = g.built('bat12-100')[0];
      st(g, `day end ${d}`);
      L('   soc', bat.st.soc?.toFixed(2), 'maria', JSON.stringify(g.s.customers.map((c) => ({ act: c.active, sat: c.satisfaction.toFixed(0), q: c.quality.toFixed(2), out: c.outageCount }))));
      L('   ledger', JSON.stringify(g.s.ledger[g.s.ledger.length - 2]?.items));
      drain('  ');
      if (g.objective?.id === 'inspect') {
        g.requestInspection();
        drain('  inspection');
        break;
      }
    }
  });

  it('ch2 broke: spend nearly everything, then an injury; can revenue recover?', () => {
    const g = mk(1);
    goodBuild(g, '4');
    run(g, 60 * 6);
    st(g, 'built');
    drain('');
    // novice impulse buys: unlock LiFePO4 and buy loads... drain cash
    g.unlock('bat12-lfp');
    while (typeof g.place('bat12-50', 5 + Math.random() * 15, 30 + Math.random() * 8) !== 'string') { /* buy */ }
    st(g, 'after impulse spending (planned items)');
    g.s.cash -= 2500; // simulate an arc injury bill  
    st(g, 'after injury');
    for (let d = 0; d < 4; d++) { run(g, 1440); st(g, `broke day ${d}`); L('  ledger', JSON.stringify(g.s.ledger[g.s.ledger.length - 2]?.items)); }
    drain('');
    L('can place fuse?', (() => { const r = g.place('fuse', 30, 30); return typeof r === 'string' ? r : 'ok'; })());
    g.hire(0);
    L('hire apprentice at negative cash', g.s.workers.length, g.s.flags.toast);
  });
});
