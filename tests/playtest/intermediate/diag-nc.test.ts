import { it } from 'vitest';
import { readFileSync } from 'fs';
import { MODELS } from '../../../src/engine/models';
import { Game } from '../../../src/game/game';
import { part } from '../../../src/engine/parts';

it.skipIf(!process.env.NCFILE)('diag nonconvergence (set NCFILE to a dumped state)', () => {
  const s = JSON.parse(readFileSync(process.env.NCFILE!, 'utf8'));
  const g = new Game(s);
  const log: string[] = [];
  let it = 0;
  for (const [k, m] of Object.entries(MODELS)) {
    if (!m.iterate) continue;
    const orig = m.iterate.bind(m);
    m.iterate = (c) => {
      const before = JSON.stringify(c.it);
      const r = orig(c);
      if (r) log.push(`${k}:${c.comp.id}(${part(c.comp.part).short}) ${before} -> ${JSON.stringify(c.it)}`);
      return r;
    };
  }
  void it;
  let nc = 0;
  for (let k = 0; k < 600; k++) {
    log.length = 0;
    g.step(0.5);
    if (!g.sol!.converged) {
      nc++;
      if (nc <= 2) console.log(`t=${(g.hour).toFixed(2)} NONCONV\n` + log.slice(-16).join('\n'));
    }
  }
  console.log('nonconverged steps', nc, 'of 600');
});
