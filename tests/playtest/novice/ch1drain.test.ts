import { it } from 'vitest';
import { Game, newState } from '../../../src/game/game';
it('drain', () => {
  const g = new Game(newState(0), true); g.s.pendingPopups = [];
  const bat = g.place('bat12-50', 4, 5) as any; const bulb = g.place('bulb12', 12, 5) as any;
  g.addWire({ c: bat.id, t: 'pos' }, { c: bulb.id, t: 'a' }, '14'); g.addWire({ c: bulb.id, t: 'b' }, { c: bat.id, t: 'neg' }, '14');
  g.dispatch();
  let firstOk = -1, lastOk = -1;
  for (let m = 0; m < 4000; m++) { g.s.pendingPopups = []; g.step(1); g.checkObjective(); const ok = g.reading(bulb.id)?.ok; if (ok && firstOk < 0) firstOk = m; if (ok) lastOk = m; }
  console.log('soc0', 0.8, 'lit from min', firstOk, 'to min', lastOk, 'hours lit', (lastOk - firstOk) / 60, 'status', g.reading(bulb.id)?.status, 'soc', bat.st.soc, 'obj', g.objective?.id);
  console.log('battery reading', JSON.stringify(g.reading(bat.id)));
});
