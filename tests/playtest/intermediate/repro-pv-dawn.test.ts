import { it } from 'vitest';
import { build, mk, newReport, place, run, wire } from './play';
it('dbg dawn', () => {
  const g = mk(2);
  g.s.cash = 50000;
  const r = newReport('d');
  const b1 = place(g, 'bat12-100', 44, 34);
  const b2 = place(g, 'bat12-100', 44, 37);
  const cf = place(g, 'fuse', 46.3, 37.6); cf.st.rating = 40;
  const cc = place(g, 'cc-mppt30', 52, 37);
  const rod = place(g, 'rod', 38, 45);
  wire(g, b1, 'pos', b2, 'neg', '2/0');
  wire(g, b2, 'pos', cf, 'a', '8');
  wire(g, cf, 'b', cc, 'bp', '8');
  wire(g, cc, 'bn', b1, 'neg', '8');
  build(g, r);
  const n = +(process.env.NP ?? 4);
  const panels = Array.from({ length: n }, (_, k) => place(g, 'pv200', 35 + k * 7, 62));
  const pp = place(g, 'bus-pos', 50, 70);
  const pn = place(g, 'bus-neg', 50, 73);
  for (let s = 0; s + 1 < n; s += 2) {
    wire(g, panels[s], 'neg', panels[s + 1], 'pos', '10');
    wire(g, panels[s], 'pos', pp, 'j', '10');
    wire(g, panels[s + 1], 'neg', pn, 'j', '10');
  }
  wire(g, pp, 'j', cc, 'pvp', '10');
  wire(g, pn, 'j', cc, 'pvn', '10');
  build(g, r);
  g.s.t = 1440 + 5.9 * 60;
  for (let i = 0; i < 30; i++) {
    run(g, r, 1, 0.25);
    console.log(g.hour.toFixed(2), 'sun', g.env().sun.toFixed(4), panels.map((p) => `${g.reading(p.id)!.v.toFixed(1)}V ${g.reading(p.id)!.i.toFixed(1)}A ${p.st.damaged ? 'DMG' : ''}`).join(' | '), 'cc', g.reading(cc.id)!.status);
  }
});
