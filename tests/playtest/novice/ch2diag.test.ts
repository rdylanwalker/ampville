import { it } from 'vitest';
import { Game, newState } from '../../../src/game/game';
import { part } from '../../../src/engine/parts';
it('diag', () => {
  const g = new Game(newState(1), true); g.s.pendingPopups = []; g.s.cash = 9999;
  const P = (p: string, x: number, y: number) => g.place(p, x, y) as any;
  const W = (a: any, at: string, b: any, bt: string, ga = '14') => g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, ga);
  const disc = g.built('disconnect')[0]; g.toggle(disc.id); g.toggleLock(disc.id);
  const bp = g.built('bus-pos')[0], bn = g.built('bus-neg')[0];
  const wp = P('bus-pos', 70, 10), wn = P('bus-neg', 70, 13);
  W(bp, 'j', wp, 'j', '4'); W(bn, 'j', wn, 'j', '4');
  const loads = [0, 1, 2].map((k) => P('lightbar12', 80, 9 + k * 2)); loads.push(P('fan12', 88, 20), P('fridge12', 80, 25));
  for (const b of loads) { W(wp, 'j', b, 'pos'); W(wn, 'j', b, 'neg'); }
  g.dispatch();
  for (let m = 0; m < 900 && g.s.jobs.length; m++) { g.s.pendingPopups = []; g.step(1); }
  g.toggleLock(disc.id); g.toggle(disc.id);
  for (let m = 0; m < 240; m++) {
    g.s.pendingPopups = []; g.step(1); g.checkObjective();
    if (m % 20 === 0) {
      const fr = loads[4];
      console.log('h', g.hour.toFixed(2), 'fridge', g.reading(fr.id)?.status, g.reading(fr.id)?.v.toFixed(2), 'i', g.reading(fr.id)?.i.toFixed(1), 'dmg', fr.st.dmg?.toFixed(2), 'bat v', g.reading(g.built('bat12-100')[0].id)?.v.toFixed(2), 'note', g.s.objectiveNote);
    }
  }
  for (const w of g.world.wires) { const r = g.sol!.wire.get(w.id); console.log(`${part(g.comp(w.a.c)!.part).short}.${w.a.t} -> ${part(g.comp(w.b.c)!.part).short}.${w.b.t} ${w.gauge} ${w.length}ft I=${r?.i.toFixed(2)} drop=${r?.vDrop.toFixed(3)} loose=${w.loose ?? 0}`); }
  for (const c of g.built()) { const r = g.reading(c.id); console.log(part(c.part).short, r?.v.toFixed(2), r?.i.toFixed(2), r?.status); }
});
