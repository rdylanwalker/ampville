import { it } from 'vitest';
import { Game, newState } from '../../../src/game/game';
it('ch2/ch3 start violations', () => {
  for (const ch of [1, 2]) {
    const g = new Game(newState(ch), true); g.s.pendingPopups = [];
    g.step(0.5);
    console.log('ch', ch + 1, g.inspectNow().map((v) => `${v.id}: ${v.detail} wires=${v.wires} comps=${v.comps}`));
    console.log(g.world.wires.map(w => `${w.id} ${w.a.c}.${w.a.t}->${w.b.c}.${w.b.t} ${w.gauge}`));
    console.log(g.world.comps.map(c => `${c.id} ${c.part}`));
  }
});
