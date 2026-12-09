import { describe, it } from 'vitest';
import { Game, newState } from '../../../src/game/game';
import type { Comp } from '../../../src/engine/types';

const L = (...a: unknown[]) => console.log('[novice]', ...a);
const popups: string[] = [];
function mk(ch: number) { const g = new Game(newState(ch), true); g.s.pendingPopups = []; return g; }
function run(g: Game, minutes: number, stepMin = 0.5) {
  for (let t = 0; t < minutes; t += stepMin) {
    for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 200)}`);
    g.s.pendingPopups = [];
    g.step(stepMin);
    g.checkObjective();
  }
  for (const p of g.s.pendingPopups) popups.push(`${p.title} | ${p.body.join(' ').slice(0, 200)}`);
  g.s.pendingPopups = [];
}
function place(g: Game, p: string, x: number, y: number): Comp { const c = g.place(p, x, y); if (typeof c === 'string') throw new Error(`${p}: ${c}`); return c; }
function wire(g: Game, a: Comp, at: string, b: Comp, bt: string, gauge = '14') { const w = g.addWire({ c: a.id, t: at }, { c: b.id, t: bt }, gauge); if (typeof w === 'string') { L('addWire failed:', w); return null; } return w; }
function build(g: Game, maxMin = 600) { g.dispatch(); for (let t = 0; t < maxMin && g.s.jobs.some((j) => j.status !== 'planned'); t += 1) run(g, 1); }
const st = (g: Game, tag: string) => L(tag, '| cash', g.s.cash.toFixed(2), '| obj', g.objective?.id, '| note', g.s.objectiveNote, '| inj', g.s.stats.injuries, 'fires', g.s.stats.fires);

function toMeter(g: Game) {
  const bat = place(g, 'bat12-50', 4, 5);
  const bulb = place(g, 'bulb12', 12, 5);
  const w1 = wire(g, bat, 'pos', bulb, 'a')!;
  const w2 = wire(g, bulb, 'b', bat, 'neg')!;
  build(g); run(g, 2);
  g.meterVoltage({ c: bulb.id, t: 'a' }, { c: bulb.id, t: 'b' });
  g.meterCurrent(w1.id); run(g, 1);
  return { bat, bulb, w1, w2 };
}

describe('ch1 more novice', () => {
  it('switch added but original + wire left in place (switch bypassed)', () => {
    popups.length = 0;
    const g = mk(0);
    const { bat, bulb } = toMeter(g);
    const sw = place(g, 'switch', 8, 3);
    wire(g, bat, 'pos', sw, 'a'); wire(g, sw, 'b', bulb, 'a');
    build(g); run(g, 2);
    g.toggle(sw.id); run(g, 1);
    L('switch OFF -> bulb', g.reading(bulb.id)?.status, g.reading(bulb.id)?.ok);
    g.toggle(sw.id); run(g, 2);
    st(g, 'bypassed switch');
  });

  it('fuse obj: fuse placed in - wire / fuse far away / 20A fuse', () => {
    for (const variant of ['neg', 'far', 'big']) {
      popups.length = 0;
      const g = mk(0);
      const { bat, bulb, w1, w2 } = toMeter(g);
      g.remove({ wireId: w1.id });
      const sw = place(g, 'switch', 9, 3);
      wire(g, bat, 'pos', sw, 'a'); wire(g, sw, 'b', bulb, 'a');
      build(g); run(g, 2); g.toggle(sw.id); run(g, 1); g.toggle(sw.id); run(g, 2);
      st(g, variant + ' at fuse');
      const swA = g.world.wires.find((w) => w.b.c === sw.id && w.b.t === 'a')!;
      if (variant === 'neg') {
        g.remove({ wireId: w2.id });
        const f = place(g, 'fuse', 6, 7.5);
        wire(g, bulb, 'b', f, 'a'); wire(g, f, 'b', bat, 'neg');
      } else {
        g.remove({ wireId: swA.id });
        const f = place(g, 'fuse', variant === 'far' ? 14 : 6, variant === 'far' ? 8 : 3);
        if (variant === 'big') g.setRating(f.id, 20);
        wire(g, bat, 'pos', f, 'a'); wire(g, f, 'b', sw, 'a');
      }
      build(g); run(g, 3);
      st(g, variant + ' after fuse');
      L('violations', g.inspectNow().map((v) => v.id + ': ' + v.detail));
    }
  });

  it('LED objective: backwards / 47 ohm / 4.7k / no resistor', () => {
    for (const variant of ['back', 'r47', 'r4k7', 'none', 'r470']) {
      popups.length = 0;
      const g = mk(0);
      g.s.objectiveIdx = 5; // skip to led objective
      const bat = place(g, 'bat12-50', 4, 5);
      const led = place(g, 'led', 12, 5);
      if (variant === 'none') {
        wire(g, bat, 'pos', led, 'a', '18'); wire(g, led, 'k', bat, 'neg', '18');
      } else {
        const r = place(g, variant === 'back' ? 'r470' : variant, 8, 5);
        wire(g, bat, 'pos', r, 'a', '18');
        if (variant === 'back') { wire(g, r, 'b', led, 'k', '18'); wire(g, led, 'a', bat, 'neg', '18'); }
        else { wire(g, r, 'b', led, 'a', '18'); wire(g, led, 'k', bat, 'neg', '18'); }
      }
      build(g); run(g, 10);
      st(g, 'LED ' + variant);
      L('  led status', g.reading(led.id)?.status, 'damaged', led.st.damaged);
      L('  popups', popups.filter((p) => !p.startsWith('✅ Unbox')));
    }
  });

  it('cash floor: how much can a novice waste in ch1 without hazards? idle time cost', () => {
    const g = mk(0);
    const { bat } = toMeter(g);
    const c0 = g.s.cash;
    run(g, 60 * 24 * 3);
    st(g, `3 idle days (cash before ${c0.toFixed(2)})`);
    L('battery soc', bat.st.soc, 'bulb status', g.reading(g.built('bulb12')[0].id)?.status);
  });
});
