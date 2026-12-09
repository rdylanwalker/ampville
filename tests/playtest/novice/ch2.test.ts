import { describe, it } from 'vitest';
import { Game, newState } from '../../../src/game/game';
import type { Comp } from '../../../src/engine/types';

const L = (...a: unknown[]) => console.log('[novice]', ...a);
const popups: string[] = [];
function mk(ch: number) { const g = new Game(newState(ch), true); g.s.pendingPopups = []; return g; }
function run(g: Game, minutes: number, stepMin = 0.5) {
  for (let t = 0; t < minutes; t += stepMin) {
    for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 220)}`);
    g.s.pendingPopups = [];
    g.step(stepMin);
    g.checkObjective();
  }
  for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 220)}`);
  g.s.pendingPopups = [];
}
function place(g: Game, p: string, x: number, y: number): Comp { const c = g.place(p, x, y); if (typeof c === 'string') throw new Error(`${p}: ${c}`); return c; }
function wire(g: Game, a: Comp, at: string, b: Comp, bt: string, gauge = '14') { const w = g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, gauge); if (typeof w === 'string') { L('addWire failed:', w); return null; } return w; }
function build(g: Game, maxMin = 900) { g.dispatch(); for (let t = 0; t < maxMin && g.s.jobs.some((j) => j.status !== 'planned'); t += 1) run(g, 1); }
const st = (g: Game, tag: string) => L(tag, '| day', g.day, 'h', g.hour.toFixed(2), '| cash', g.s.cash.toFixed(0), '| obj', g.objective?.id, '| note', g.s.objectiveNote, '| inj', g.s.stats.injuries, 'fires', g.s.stats.fires, '| workers', g.s.workers.map((w) => w.status).join(','));
const drain = (tag: string) => { L(tag, 'popups:', popups.splice(0)); };

function feeders(g: Game, gauge: string) {
  const bp = g.built('bus-pos')[0], bn = g.built('bus-neg')[0];
  const wp = place(g, 'bus-pos', 70, 10), wn = place(g, 'bus-neg', 70, 13);
  wire(g, bp, 'j', wp, 'j', gauge); wire(g, bn, 'j', wn, 'j', gauge);
  return { bp, bn, wp, wn };
}

describe('ch2 novice', () => {
  it('ignores briefing: sends crew without lockout', () => {
    for (let trial = 0; trial < 3; trial++) {
      const g = mk(1);
      st(g, 'start');
      const { wp, wn } = feeders(g, '14');
      L('briefing', g.briefing().map((b) => `${b.job.label} live=${b.live.toFixed(1)}`));
      build(g); run(g, 2);
      st(g, `t${trial} after no-LOTO build`);
      drain('  ');
      // Now novice locks out and... nothing left to do? Try lock + another bar.
      const disc = g.built('disconnect')[0];
      g.toggle(disc.id); g.toggleLock(disc.id);
      const lb = place(g, 'lightbar12', 80, 10);
      wire(g, wp, 'j', lb, 'pos'); wire(g, wn, 'j', lb, 'neg');
      L('briefing2', g.briefing().map((b) => `${b.job.label} live=${b.live.toFixed(1)}`));
      build(g); run(g, 2);
      st(g, `t${trial} after locked second job`);
      drain('  ');
    }
  });

  it('off but not locked', () => {
    for (let trial = 0; trial < 4; trial++) {
      const g = mk(1);
      const disc = g.built('disconnect')[0];
      g.toggle(disc.id);
      feeders(g, '14');
      L('briefing', g.briefing().map((b) => `${b.job.label} live=${b.live.toFixed(1)}`));
      build(g); run(g, 2);
      st(g, `offNoLock t${trial}`);
      drain('  ');
    }
  });

  it('proper path but with novice wire (14 AWG feeder), forget to re-close disconnect', () => {
    const g = mk(1);
    const disc = g.built('disconnect')[0];
    g.toggle(disc.id); g.toggleLock(disc.id);
    const { wp, wn } = feeders(g, '14');
    build(g); run(g, 2);
    st(g, 'loto done');
    drain('  ');
    const bars = [0, 1, 2].map((k) => place(g, 'lightbar12', 80, 9 + k * 2));
    for (const b of bars) { wire(g, wp, 'j', b, 'pos'); wire(g, wn, 'j', b, 'neg'); }
    L('briefing', g.briefing().map((b) => `${b.job.label} live=${b.live.toFixed(1)}`));
    build(g); run(g, 30);
    st(g, 'bars built, disconnect still locked off');
    g.toggleLock(disc.id); g.toggle(disc.id); run(g, 5);
    st(g, 'after re-close');
    L('bar status', bars.map((b) => g.reading(b.id)?.status));
    const fan = place(g, 'fan12', 88, 20), fr = place(g, 'fridge12', 80, 25);
    for (const b of [fan, fr]) { wire(g, wp, 'j', b, 'pos'); wire(g, wn, 'j', b, 'neg'); }
    L('briefing (fan/fridge, disconnect ON)', g.briefing().map((b) => `${b.job.label} live=${b.live.toFixed(1)}`));
    build(g); run(g, 30);
    st(g, 'fan+fridge 14AWG');
    L('statuses', [...bars, fan, fr].map((b) => g.reading(b.id)?.status));
    L('violations', g.inspectNow().map((v) => v.id + ': ' + v.title));
    L('advice', g.advice().map((a: any) => a.title ?? JSON.stringify(a)).slice(0, 5));
    drain('  ');
    // re-run feeders in 4 AWG: remove old, add new — with LOTO
    g.toggle(disc.id); g.toggleLock(disc.id);
    for (const w of g.world.wires.filter((w) => w.gauge === '14' && (w.a.c === wp.id || w.b.c === wp.id || w.a.c === wn.id || w.b.c === wn.id) && ((g.comp(w.a.c)!.x < 30) || (g.comp(w.b.c)!.x < 30)))) g.remove({ wireId: w.id });
    const bp = g.built('bus-pos')[0], bn = g.built('bus-neg')[0];
    wire(g, bp, 'j', wp, 'j', '4'); wire(g, bn, 'j', wn, 'j', '4');
    build(g); run(g, 2);
    g.toggleLock(disc.id); g.toggle(disc.id); run(g, 10);
    st(g, 'after 4 AWG feeder');
    drain('  ');
    // run through days
    for (let d = 0; d < 4; d++) {
      run(g, 1440);
      const bat = g.built('bat12-100')[0];
      st(g, `day+${d + 1}`);
      L('   soc', bat.st.soc?.toFixed(2), 'maria', JSON.stringify(g.s.customers.map((c) => ({ sat: c.satisfaction.toFixed(0), q: c.quality.toFixed(2), out: c.outageCount }))));
      drain('  ');
    }
  });
});
