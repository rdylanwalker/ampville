import { it } from 'vitest';
import { Game, newState } from '../../../src/game/game';

it('ch1: add a switch to a live bulb circuit, as the objective says', () => {
  const g = new Game(newState(0), true);
  const say = (m: string) => console.log(m);
  const pop = () => { for (const p of g.s.pendingPopups) say(`POPUP [${p.title}] ${p.body.join(' ')}`.slice(0, 400)); g.s.pendingPopups = []; };
  const toast = () => { if (g.s.flags.toast) { say(`TOAST ${g.s.flags.toast}`); delete g.s.flags.toast; } };
  const run = (m: number) => { for (let t = 0; t < m; t += 0.5) { g.step(0.5); g.checkObjective(); pop(); } };
  const bat = g.place('bat12-50', 4, 5) as any;
  const bulb = g.place('bulb12', 12, 5) as any;
  const wp = g.addWire({ c: bat.id, t: 'pos' }, { c: bulb.id, t: 'a' }, '14') as any;
  g.addWire({ c: bulb.id, t: 'b' }, { c: bat.id, t: 'neg' }, '14');
  g.dispatch(); pop(); toast();
  for (let k = 0; k < 400 && g.s.jobs.length; k++) run(1);
  g.meterVoltage({ c: bulb.id, t: 'a' }, { c: bulb.id, t: 'b' });
  g.meterCurrent(wp.id);
  run(2);
  say(`objective: ${g.objective?.id}  bulb=${g.reading(bulb.id)?.status}`);
  // follow the instructions
  g.remove({ wireId: wp.id }); toast();
  const sw = g.place('switch', 8, 3); say(`place switch -> ${typeof sw === 'string' ? sw : 'ok'}`); toast();
  const w1 = g.addWire({ c: bat.id, t: 'pos' }, { c: (sw as any).id, t: 'a' }, '14'); say(`wire bat+ -> switch: ${typeof w1 === 'string' ? w1 : 'ok'}`); toast();
  const w2 = g.addWire({ c: (sw as any).id, t: 'b' }, { c: bulb.id, t: 'a' }, '14'); say(`wire switch -> bulb: ${typeof w2 === 'string' ? w2 : 'ok'}`); toast();
  say('briefing: ' + JSON.stringify(g.briefing().map((b) => [b.job.label, b.live.toFixed(1), b.short])));
  g.dispatch(); pop(); toast();
  say(`jobs after dispatch: ${g.s.jobs.map((j) => `${j.label}:${j.status}`).join(', ')}`);
  for (let k = 0; k < 400 && g.s.jobs.length; k++) { run(1); toast(); }
  say(`jobs left: ${g.s.jobs.map((j) => `${j.label}:${j.status}`).join(', ')}  objective=${g.objective?.id} note=${g.s.objectiveNote}`);
});
