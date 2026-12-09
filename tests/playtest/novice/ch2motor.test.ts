import { it, vi } from 'vitest';
import { Game, newState } from '../../../src/game/game';
it('motor dmg with reference-quality build (from tests/game.test.ts)', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.999);
  const g = new Game(newState(1), true); g.s.pendingPopups = []; g.s.cash = 20000;
  const P = (p: string, x: number, y: number) => g.place(p, x, y) as any;
  const W = (a: any, at: string, b: any, bt: string, ga = '14') => g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, ga);
  const disc = g.built('disconnect')[0]; g.toggle(disc.id); g.toggleLock(disc.id);
  const bp = g.built('bus-pos')[0], bn = g.built('bus-neg')[0];
  const wp = P('bus-pos', 70, 10), wn = P('bus-neg', 70, 13);
  W(bp, 'j', wp, 'j', '2'); W(bn, 'j', wn, 'j', '2');
  const bars = [0, 1, 2].map((k) => P('lightbar12', 80, 9 + k * 2));
  for (const b of bars) { W(wp, 'j', b, 'pos'); W(b, 'neg', wn, 'j'); }
  const fan = P('fan12', 75, 22), fr = P('fridge12', 88, 22);
  W(wp, 'j', fan, 'pos', '12'); W(fan, 'neg', wn, 'j', '12'); W(wp, 'j', fr, 'pos', '12'); W(fr, 'neg', wn, 'j', '12');
  g.dispatch();
  for (let m = 0; m < 900 && g.s.jobs.length; m++) { g.s.pendingPopups = []; g.step(1); g.checkObjective(); }
  g.toggleLock(disc.id); g.toggle(disc.id);
  for (let m = 0; m < 60 * 30; m++) {
    g.s.pendingPopups = []; g.step(1); g.checkObjective();
    if (m % 60 === 0) console.log('day', g.day, 'h', g.hour.toFixed(1), 'obj', g.objective?.id, '| fan dmg', (fan.st.dmg ?? 0).toFixed(2), fan.st.damaged ?? '', '| fridge dmg', (fr.st.dmg ?? 0).toFixed(2), fr.st.damaged ?? '', '| fridge', g.reading(fr.id)?.status, '| soc', g.built('bat12-100')[0].st.soc?.toFixed(2), 'note', g.s.objectiveNote, 'cash', g.s.cash.toFixed(0));
  }
});
it('replaced fridge keeps dying (sticky dmgRate)', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.999);
  const g = new Game(newState(1), true); g.s.pendingPopups = []; g.s.cash = 20000;
  const P = (p: string, x: number, y: number) => g.place(p, x, y) as any;
  const W = (a: any, at: string, b: any, bt: string, ga = '14') => g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, ga);
  const bp = g.built('bus-pos')[0], bn = g.built('bus-neg')[0];
  const fr = P('fridge12', 20, 20);
  W(bp, 'j', fr, 'pos', '10'); W(fr, 'neg', bn, 'j', '10');
  g.dispatch();
  for (let m = 0; m < 300 && g.s.jobs.length; m++) { g.s.pendingPopups = []; g.step(1); }
  for (let m = 0; m < 60 * 6; m++) { g.s.pendingPopups = []; g.step(1); if (m % 60 === 0) console.log('NEAR h', g.hour.toFixed(1), 'fridge dmg', (fr.st.dmg ?? 0).toFixed(2), fr.st.damaged ?? '', g.reading(fr.id)?.status); }
});
it('replace after burnout in reference build', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.999);
  const g = new Game(newState(1), true); g.s.pendingPopups = []; g.s.cash = 20000;
  const P = (p: string, x: number, y: number) => g.place(p, x, y) as any;
  const W = (a: any, at: string, b: any, bt: string, ga = '14') => g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, ga);
  const disc = g.built('disconnect')[0]; g.toggle(disc.id); g.toggleLock(disc.id);
  const bp = g.built('bus-pos')[0], bn = g.built('bus-neg')[0];
  const wp = P('bus-pos', 70, 10), wn = P('bus-neg', 70, 13);
  W(bp, 'j', wp, 'j', '2'); W(bn, 'j', wn, 'j', '2');
  const bars = [0, 1, 2].map((k) => P('lightbar12', 80, 9 + k * 2));
  for (const b of bars) { W(wp, 'j', b, 'pos'); W(b, 'neg', wn, 'j'); }
  const fan = P('fan12', 75, 22), fr = P('fridge12', 88, 22);
  W(wp, 'j', fan, 'pos', '12'); W(fan, 'neg', wn, 'j', '12'); W(wp, 'j', fr, 'pos', '12'); W(fr, 'neg', wn, 'j', '12');
  const go = (n: number) => { for (let m = 0; m < n; m++) { g.s.pendingPopups = []; g.step(1); g.checkObjective(); } };
  g.dispatch(); for (let m = 0; m < 900 && g.s.jobs.length; m++) go(1);
  g.toggleLock(disc.id); g.toggle(disc.id);
  go(180);
  console.log('REP before', fr.st.damaged, fan.st.damaged, fan.st.dmg);
  g.orderReplace(fr.id); if (fan.st.damaged) g.orderReplace(fan.id);
  g.dispatch(); for (let m = 0; m < 900 && g.s.jobs.length; m++) go(1);
  for (let k = 0; k < 6; k++) { go(30); console.log('REP h', g.hour.toFixed(1), 'fridge', (fr.st.dmg ?? 0).toFixed(2), fr.st.damaged ?? '', g.reading(fr.id)?.status, '| fan', (fan.st.dmg ?? 0).toFixed(2), fan.st.damaged ?? '', g.reading(fan.id)?.status); }
});
