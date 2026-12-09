import { it } from 'vitest';
import { inspect } from '../../../src/engine/code';
import { solveWorld } from '../../../src/engine/circuit';
import { world, add, wire, env } from '../../helpers';
it('switch in hot of L2 120V circuit', () => {
  const w = world();
  const b = add(w, 'bat48-lfp', 0, 0, { soc: 0.9 });
  const ft = add(w, 'fuse-t', 0, 0, { rating: 200 }); const br = add(w, 'breaker-dc', 0, 0, { rating: 125 });
  const inv = add(w, 'inv6000', 0, 0, { on: true });
  const dp = add(w, 'dist240', 0, 0, { bonded: true }); const rod = add(w, 'rod');
  wire(w, b, 'pos', ft, 'a', '4/0', 1); wire(w, ft, 'b', br, 'a', '4/0', 1); wire(w, br, 'b', inv, 'dcp', '4/0', 3); wire(w, b, 'neg', inv, 'dcn', '4/0', 3);
  wire(w, inv, 'L1', dp, 'L1', '4/0', 3); wire(w, inv, 'L2', dp, 'L2', '4/0', 3); wire(w, inv, 'N', dp, 'N', '4/0', 3);
  wire(w, inv, 'G', dp, 'G', '6', 3); wire(w, dp, 'G', rod, 'G', '6', 3);
  dp.st.breakers![0].rating = 30;
  const sw = add(w, 'switch'); const lt = add(w, 'ac-lights');
  wire(w, dp, 'f1b', sw, 'a', '10', 5); wire(w, sw, 'b', lt, 'L', '10', 5); wire(w, lt, 'N', dp, 'N', '10', 5);
  const sol = solveWorld(w, env({ hour: 20, t: 1200 }));
  console.log('[PROBE] switch in L2 hot:', inspect(w, sol, { chapter: 4 }).map((v) => v.id + ':' + v.title));
});
