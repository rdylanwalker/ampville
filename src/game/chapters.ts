// Campaign content: worlds, starting kit, objectives with live checks.

import { initState } from '../engine/models';
import { part } from '../engine/parts';
import type { Comp, Wire } from '../engine/types';
import type { Game } from './game';
import { netOf } from './ledger';
import type { Zone } from './types';

export interface ObjectiveResult {
  done: boolean;
  note?: string;
}
export interface ObjectiveDef {
  id: string;
  title: string;
  text: string;
  hint: string;
  concepts: string[];
  reward: number;
  done?: string;
  check(g: Game): boolean | ObjectiveResult;
  track?(g: Game, h: number): void;
  onStart?(g: Game): void;
}

export interface ChapterDef {
  num: number;
  key: string;
  title: string;
  subtitle: string;
  intro: string[];
  outro: string[];
  world: { w: number; h: number };
  zones: Zone[];
  trees?: { x: number; y: number; r: number }[];
  depot: { x: number; y: number };
  camera: { x: number; y: number; scale: number };
  startCash: number;
  startHour: number;
  baseTemp?: number;
  parts: string[];
  gauges: string[];
  unlocked?: string[];
  events: string[];
  eventsFrom?: number;
  eventRate?: number;
  sandbox?: boolean;
  setup(g: Game): void;
  objectives: ObjectiveDef[];
}

// ───────── helpers ─────────
function pre(g: Game, partId: string, x: number, y: number, st: Partial<Comp['st']> = {}, extra: Partial<Comp> = {}): Comp {
  const c: Comp = { id: g.newId('c'), part: partId, x, y, built: true, st: { ...initState(part(partId)), ...st }, ...extra };
  g.world.comps.push(c);
  return c;
}
function preWire(g: Game, a: Comp, at: string, b: Comp, bt: string, gauge: string): Wire {
  const w: Wire = { id: g.newId('w'), a: { c: a.id, t: at }, b: { c: b.id, t: bt }, gauge, length: 0, built: true, tempC: 22 };
  w.length = g.wireLength(w.a, w.b);
  g.world.wires.push(w);
  return w;
}
function hireStarter(g: Game, name: string, level: 'apprentice' | 'journeyman') {
  g.s.candidates = [{ name, level }];
  g.hire(0, true);
}
const daytime = (g: Game) => g.hour >= 8.5 && g.hour <= 16.5 && g.s.weather.kind !== 'storm';
const has = (g: Game, partId: string, planned = true) => g.world.comps.some((c) => c.part === partId && (planned || c.built));
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

/** Tracks a daily window [from,to) hour; calls done when a whole window passes with < graceMin bad minutes. */
function windowTracker(key: string, from: number, to: number, bad: (g: Game) => boolean, graceMin: number) {
  return (g: Game, h: number) => {
    const f = g.s.flags;
    const hr = g.hour;
    const inWin = from < to ? hr >= from && hr < to : hr >= from || hr < to;
    const startKey = `${key}Start`;
    if (inWin) {
      if (!f[startKey]) {
        const startedOnTime = from < to ? hr < from + 0.5 : hr >= from ? hr < from + 0.5 : false;
        if (!startedOnTime) return;
        f[startKey] = g.s.t;
        f[`${key}Bad`] = 0;
      }
      if (bad(g)) f[`${key}Bad`] = ((f[`${key}Bad`] as number) || 0) + h;
      if ((f[`${key}Bad`] as number) > graceMin) {
        f[startKey] = 0;
        f[`${key}Failed`] = ((f[`${key}Failed`] as number) || 0) + 1;
        g.log(`Objective attempt failed at ${String(Math.floor(hr)).padStart(2, '0')}:${String(Math.floor((hr % 1) * 60)).padStart(2, '0')} — more than ${graceMin} minutes of trouble. Next attempt starts at ${from}:00.`, 'warn');
      }
    } else if (f[startKey]) {
      if (((f[`${key}Bad`] as number) || 0) <= graceMin) f[`${key}Done`] = true;
      f[startKey] = 0;
    }
  };
}

/** Progress note shared by window objectives. */
function windowNote(g: Game, key: string, from: number, grace: number) {
  const f = g.s.flags;
  const failed = (f[`${key}Failed`] as number) || 0;
  if (f[`${key}Start`]) return `In progress… trouble so far: ${((f[`${key}Bad`] as number) || 0).toFixed(0)} of ${grace} allowed minutes`;
  return `Next attempt starts at ${from}:00 (it must cover the whole window)${failed ? ` · ${failed} failed attempt${failed > 1 ? 's' : ''} — check the Log for when it went wrong` : ''}`;
}
/** Day-streak trackers only count whole days: a day joined part-way doesn't count. */
const partialDay = (g: Game) => g.hour > 0.5;

const inspectObjective = (reward: number): ObjectiveDef => ({
  id: 'inspect',
  title: 'Pass the electrical inspection',
  text: 'Press "Request inspection" in the top bar. The inspector checks your work against the National Electrical Code. Fix every item they list, then ask again.',
  hint: 'Typical misses: a fuse too big for its wire, the switch on the negative side, more than two wires on one terminal, a metal case with no ground wire, a missing or doubled neutral-ground bond.',
  concepts: ['code-inspection'],
  reward,
  done: 'Signed off! Codes are written from real failures — following them is how you keep buildings standing and people alive.',
  check: (g) => !!g.s.flags.inspectionPassed,
  onStart: (g) => (g.s.flags.inspectionPassed = false),
});

// ═════════════════════════ Chapter 1 ═════════════════════════
const ch1: ChapterDef = {
  num: 1,
  key: 'first-light',
  title: 'First Light',
  subtitle: 'One battery, one bulb, and why everything needs a loop',
  intro: [
    'Welcome to Ampville! You just started an electrical contracting business out of your garage. Your first employee, Sam, is an apprentice — eager, but only as safe as your plans.',
    'Today: get a light working on the workbench, then make it safe enough to pass inspection.',
    'How it works: YOU plan (place parts, draw wires). Your CREW builds when you press Dispatch. Physics decides what happens next.',
  ],
  outro: ['You built a protected, switched DC circuit and learned Ohm\'s law, polarity, current limiting and why fuses exist. Next: a real customer.'],
  world: { w: 26, h: 18 },
  zones: [
    { id: 'garage', label: 'Your garage', x: 0, y: 0, w: 26, h: 18, kind: 'building' },
    { id: 'bench', label: 'Workbench', x: 2, y: 2, w: 15, h: 7, kind: 'bench' },
  ],
  depot: { x: 23.5, y: 15 },
  camera: { x: 10, y: 6.5, scale: 58 },
  startCash: 300,
  startHour: 9,
  parts: ['bat12-50', 'bulb12', 'switch', 'fuse', 'led', 'r47', 'r470', 'r4k7', 'bus-pos', 'bus-neg', 'charger12'],
  gauges: ['18', '16', '14', '12', '10'],
  events: [],
  setup: (g) => hireStarter(g, 'Sam Ortiz', 'apprentice'),
  objectives: [
    {
      id: 'place', title: 'Unbox a battery and a bulb', reward: 0,
      text: 'Open the Parts catalog on the left. Click "12V 50Ah" battery, then click on the workbench to place it. Do the same with "Bulb 12W". Placed parts are dashed outlines — PLANS — until your crew installs them.',
      hint: 'Press Esc to stop placing. Right-drag or middle-drag to pan; scroll to zoom.',
      concepts: ['voltage'],
      done: 'A battery is a charge pump: chemistry keeps its + terminal 12 volts "higher" than its − terminal. Voltage is that push.',
      check: (g) => has(g, 'bat12-50') && has(g, 'bulb12'),
    },
    {
      id: 'loop', title: 'Close the loop', reward: 50,
      text: 'Pick the Wire tool (W) and 14 AWG. Click battery +, then one bulb terminal. Then wire the other bulb terminal back to battery −. Now press DISPATCH (top bar) so Sam builds it.',
      hint: 'Current must leave the + terminal, pass through the bulb, and come BACK to −. One wire is not enough — no loop, no current.',
      concepts: ['circuit-loop', 'current', 'resistance'],
      done: 'Light! Charge flows out of +, through the filament (whose resistance turns it into heat and light), and back to −. Break the loop anywhere and it all stops.',
      check: (g) => g.built('bulb12').some((c) => g.reading(c.id)?.ok),
    },
    {
      id: 'meter', title: 'Measure volts and amps', reward: 40,
      text: 'Pick the Meter tool (M). Click the bulb\'s two terminals to read the VOLTAGE across it. Then click on one of the wires to clamp it and read the CURRENT through it.',
      hint: 'Ohm\'s law: Resistance = Voltage ÷ Current. ~12.4 V ÷ ~1.03 A ≈ 12 Ω. Power = V × I ≈ 12.8 W.',
      concepts: ['ohms-law', 'multimeter', 'power'],
      done: 'Voltage is measured ACROSS a part (two probes). Current is measured THROUGH a wire (the clamp). V = I × R ties them together.',
      check: (g) => ({ done: !!g.s.flags.meterV && !!g.s.flags.meterI, note: `${g.s.flags.meterV ? '✔' : '○'} voltage   ${g.s.flags.meterI ? '✔' : '○'} current` }),
    },
    {
      id: 'switch', title: 'Add a switch — in the + wire', reward: 60,
      text: 'Put a toggle switch between battery + and the bulb: select the + wire and Remove it, then wire battery + → switch → bulb. The circuit is live while Sam works. 12 V cannot shock you, so you may just dispatch, but the pro habit is to select the battery, click Disconnect and Lock it first. Afterwards, unlock and Reconnect it. Finally, toggle the switch OFF and back ON.',
      hint: 'A battery has no off switch. Electricians "disconnect" it by lifting the cable from its − terminal, so nothing can flow. Select the battery → Disconnect (lift − lead), then use the Lock tool on it. When the crew is done: Lock tool again to remove your lock, then Reconnect battery.',
      concepts: ['switch-hot-leg', 'arc-flash'],
      done: 'Switching the positive (hot) side means that when it is off, everything past the switch is truly dead. Code requires it (NEC 404.2(B)).',
      track: (g) => {
        const sw = g.built('switch');
        if (!sw.length) return;
        const lit = g.built('bulb12').some((c) => g.reading(c.id)?.ok);
        if (sw.every((c) => c.st.on === false) && !lit) g.s.flags.swDark = true;
        if (sw.every((c) => c.st.on !== false) && lit && g.s.flags.swDark) g.s.flags.swWorks = true;
      },
      check: (g) => {
        const sw = g.built('switch');
        const lit = g.built('bulb12').some((c) => g.reading(c.id)?.ok);
        const v = g.inspectNow().some((x) => x.id === 'switch-neg');
        if (!sw.length) return { done: false, note: 'No switch installed yet' };
        if (v) return { done: false, note: 'The switch is on the NEGATIVE side — move it to the + wire' };
        if (sw.every((c) => c.st.on === false) && lit) return { done: false, note: 'The switch is OFF but the bulb is still lit — current is bypassing the switch. Remove the old battery + → bulb wire.' };
        if (!g.s.flags.swDark) return { done: false, note: 'Toggle the switch OFF — the bulb should go dark' };
        if (!lit) return { done: false, note: 'Now switch it back ON' };
        return { done: !!g.s.flags.swWorks, note: '' };
      },
    },
    {
      id: 'fuse', title: 'Fuse it at the battery', reward: 80,
      text: 'Any wire leaving battery + must have a fuse right at the battery, sized no bigger than the wire allows (14 AWG → 15 A max). Rewire: battery + → fuse (as close to the battery as practical — within about 4 ft here) → switch → bulb. Choose the fuse rating in the inspector panel.',
      hint: 'The fuse protects the WIRE. A 12 W bulb draws 1 A — a 3 or 5 A fuse is plenty, and still below the wire\'s limit.',
      concepts: ['fuses', 'short-circuit', 'wire-gauge-ampacity'],
      done: 'If anything ever shorts, the fuse melts in milliseconds instead of the wire turning into a heating element. Cheap insurance.',
      check: (g) => {
        const v = g.inspectNow().filter((x) => x.id === 'bat-ocp' || x.id === 'ocp-wire');
        const fused = g.built('fuse').some((c) => !c.st.blown);
        const lit = g.built('bulb12').some((c) => g.reading(c.id)?.ok);
        return { done: fused && lit && !v.length, note: v.length ? v[0].title : !fused ? 'No working fuse yet' : !lit ? 'Bulb is dark' : '' };
      },
    },
    {
      id: 'led', title: 'Add a power-indicator LED', reward: 60,
      text: 'Add a red LED that glows when the switch is on. LEDs are diodes: current flows only from + (anode) to − (cathode). And they need a series resistor: place a Resistor, then select it and pick its resistance (and wattage) in the panel, just like a fuse\'s amp rating.',
      hint: 'Resistor = (12 V − 2 V) ÷ 0.020 A = 500 Ω. Nearest is 470 Ω. Too small → LED (or resistor) burns. Too big → barely glows. Backwards → stays dark. Wattage: P = I² × R = 0.02² × 470 ≈ 0.19 W, so a ¼ W resistor is enough.',
      concepts: ['diodes-leds', 'current-limiting', 'power-rating', 'polarity'],
      done: 'The resistor sets the current; the LED sets ~2 V. Polarity matters for diodes, batteries, chargers and inverters — get it wrong and things either refuse to work or die.',
      check: (g) => {
        const leds = g.built('led');
        if (!leds.length) return { done: false, note: 'No LED installed yet' };
        if (leds.some((c) => g.reading(c.id)?.ok && !c.st.damaged)) return true;
        const c = leds[0];
        const r = g.reading(c.id);
        if (c.st.damaged) return { done: false, note: 'The LED burned out — too much current. Use a bigger resistor and replace the LED.' };
        if (!r || Math.abs(r.i) < 0.0005) return { done: false, note: r && r.v < -0.5 ? 'The LED is BACKWARDS (reverse-biased): swap its two wires.' : 'No current through the LED — is it in a complete loop with a resistor, and is the switch on?' };
        return { done: false, note: `LED current ${(r.i * 1000).toFixed(1)} mA — ${r.i < 0.008 ? 'too dim; the resistor is too big' : 'too much; the resistor is too small'} (aim for ~20 mA)` };
      },
    },
    inspectObjective(150),
  ],
};

// ═════════════════════════ Chapter 2 ═════════════════════════
const ch2: ChapterDef = {
  num: 2,
  key: 'workshop',
  title: 'The Workshop',
  subtitle: 'Parallel loads, wire size, voltage drop — and lockout/tagout',
  intro: [
    'Your neighbor Maria rents the workshop across the yard. She will pay $6/hour while her lights, fan and fridge all run properly.',
    'Your garage already has a LIVE 12 V system: a 100 Ah battery, a 30 A fuse, a lockable disconnect, bus bars and a shore-power charger. Your crew will be connecting to it.',
    'New this chapter: before anyone touches live equipment — switch it off and LOCK it.',
  ],
  outro: ['You ran a paying customer through real-world problems: voltage drop, parallel wiring, energized work. Next: a cabin with no utility at all.'],
  world: { w: 100, h: 44 },
  zones: [
    { id: 'garage', label: 'Garage (power room)', x: 2, y: 8, w: 24, h: 18, kind: 'building' },
    { id: 'workshop', label: "Maria's workshop", x: 64, y: 6, w: 32, h: 24, kind: 'building' },
    { id: 'path', label: '', x: 26, y: 15, w: 38, h: 4, kind: 'road' },
  ],
  trees: [{ x: 40, y: 32, r: 5 }, { x: 54, y: 36, r: 4 }, { x: 10, y: 36, r: 5 }],
  depot: { x: 46, y: 40 },
  camera: { x: 48, y: 18, scale: 11 },
  startCash: 1500,
  startHour: 7,
  parts: ['bat12-50', 'bat12-100', 'bat12-lfp', 'bulb12', 'switch', 'fuse', 'breaker-dc', 'disconnect', 'bus-pos', 'bus-neg', 'lightbar12', 'fan12', 'fridge12', 'charger12', 'led', 'r470'],
  gauges: ['18', '16', '14', '12', '10', '8', '6', '4', '2'],
  events: ['loose', 'demand', 'inspector', 'aging'],
  eventsFrom: 4,
  setup: (g) => {
    const bat = pre(g, 'bat12-100', 6, 12, { soc: 0.9 });
    const fuse = pre(g, 'fuse', 9.5, 11.4, { rating: 30 });
    const disc = pre(g, 'disconnect', 12.5, 12);
    const bp = pre(g, 'bus-pos', 16.5, 11.4);
    const bn = pre(g, 'bus-neg', 16.5, 14.5);
    const bulb = pre(g, 'bulb12', 21, 12.5);
    const chg = pre(g, 'charger12', 6, 17);
    preWire(g, bat, 'pos', fuse, 'a', '10');
    preWire(g, fuse, 'b', disc, 'a', '10');
    preWire(g, disc, 'b', bp, 'j', '10');
    preWire(g, bat, 'neg', bn, 'j', '10');
    preWire(g, bp, 'j', bulb, 'a', '10');
    preWire(g, bulb, 'b', bn, 'j', '10');
    preWire(g, chg, 'pos', bp, 'j', '10');
    preWire(g, chg, 'neg', bn, 'j', '10');
    hireStarter(g, 'Sam Ortiz', 'apprentice');
    g.addCustomer({ id: 'maria', name: "Maria's Workshop", rate: 6, outagePenalty: 15, zone: 'workshop', expects: [{ part: 'lightbar12', count: 3 }, { part: 'fan12', count: 1 }, { part: 'fridge12', count: 1 }], activeFrom: 'shop' });
  },
  objectives: [
    {
      id: 'loto', title: 'Lock out, then connect', reward: 100,
      text: 'Put + and − bus bars in the workshop and plan two feeder wires from the garage bus bars to them. BEFORE you dispatch: select the Disconnect, switch it OFF, then use the 🔒 Lock tool on it. The Dispatch briefing shows which jobs would be live.',
      hint: 'The briefing lists each job\'s voltage. At 12 V there is no shock risk, but a wrench across an energized battery circuit makes an arc — it shows as ENERGIZED. Isolate first. Only the person holding the key can re-energize a locked device. Already built the feeders unlocked? Lock the disconnect and dispatch any other garage job (for example, a second feeder pair).',
      concepts: ['lockout-tagout', 'shock-thresholds', 'arc-flash'],
      done: 'Off → Locked → Tested → Work. That sequence is OSHA 1910.147, and it prevents thousands of injuries a year. Now unlock the disconnect and switch it back on.',
      check: (g) => {
        if (g.s.flags.lotoSafe) return true;
        const disc = g.built('disconnect')[0];
        const feeders = g.built('bus-pos').filter((c) => g.inZone(c, 'workshop')).length;
        if (feeders && g.plannedJobs().length === 0 && !g.s.jobs.length) return { done: false, note: 'The feeders were built WITHOUT a lockout, so this does not count. Lock the disconnect, then plan and dispatch another garage job.' };
        return { done: false, note: !disc ? '' : disc.st.locked ? '✔ Disconnect locked — now dispatch the crew' : disc.st.on === false ? 'Disconnect is off, but not LOCKED — anyone could switch it back on' : '○ Switch the Disconnect OFF, then lock it' };
      },
    },
    {
      id: 'parallel', title: 'Three light bars, in parallel', reward: 120,
      text: 'Mount 3 LED light bars in the workshop. Wire each one directly across the + and − bus bars (PARALLEL) so each sees the full 12 V. Remember to unlock and re-close the disconnect.',
      hint: 'In SERIES (+ of one to − of the next) three loads split the 12 V three ways. Light bars only run during work hours (8:00–18:00).',
      concepts: ['series-parallel-loads'],
      done: 'Parallel: same voltage on each, currents add up (3 × 2 A = 6 A in the feeder). Series: same current through each, voltages add up.',
      check: (g) => {
        const bars = g.built('lightbar12').filter((c) => g.inZone(c, 'workshop'));
        if (bars.length < 3) return { done: false, note: `${bars.length}/3 light bars in the workshop` };
        if (g.hour < 8 || g.hour >= 18) return { done: false, note: 'Waiting for work hours (8:00–18:00) to test under load' };
        const ok = bars.filter((c) => g.reading(c.id)?.ok).length;
        const vmin = Math.min(...bars.map((c) => g.reading(c.id)?.v ?? 0));
        const why = ok >= 3 ? '' : vmin < 1 ? ' — some get no power: check both + and − wires' : vmin < 11 ? ` — lowest sees only ${vmin.toFixed(1)} V: the feeder wire is too thin (voltage drop), try a thicker gauge` : '';
        return { done: ok >= 3, note: `${ok}/3 running at proper voltage${why}` };
      },
    },
    {
      id: 'shop', title: 'Fan + fridge, within 5% voltage drop', reward: 150,
      text: 'Add the 12 V fan and 12 V fridge. With everything on, ~15 A flows down a ~45 ft feeder. Keep the voltage at the workshop bus bars within 5% of the battery\'s (NEC guidance: ≤3% on a feeder or branch, ≤5% overall — written for AC, but the same physics applies to DC). Check with the meter and the Advisor.',
      hint: 'Voltage drop = current × resistance of BOTH wires (out and back). 14 AWG: 3.07 Ω per 1000 ft. Thicker wire (smaller AWG number) = less drop. Re-run the feeder if needed.',
      concepts: ['voltage-drop', 'wire-gauge-ampacity', 'i2r-losses'],
      done: 'Every volt lost in the wire is power turned into heat in the wall, not work in the shop. Big currents over long runs need fat copper — or higher voltage.',
      track: (g) => {
        for (const c of g.built('fridge12')) if (g.inZone(c, 'workshop') && g.reading(c.id)?.ok && g.reading(c.id)!.p > 1) g.s.flags.fridgeRan = true;
      },
      check: (g) => {
        const shop = g.world.comps.filter((c) => c.built && g.inZone(c, 'workshop'));
        const fan = shop.find((c) => c.part === 'fan12');
        const fridge = shop.find((c) => c.part === 'fridge12');
        if (!fan || !fridge) return { done: false, note: `${fan ? '✔' : '○'} fan  ${fridge ? '✔' : '○'} fridge` };
        const broken = shop.filter((c) => c.st.damaged);
        if (broken.length) return { done: false, note: `${broken.map((c) => part(c.part).short).join(', ')} is BROKEN — select it and order a replacement` };
        const stray = g.built('charger12').filter((c) => !g.inZone(c, 'garage'));
        if (stray.length) return { done: false, note: 'The shore charger must stay in the garage, next to the outlet it plugs into.' };
        if (g.hour < 8 || g.hour >= 18) return { done: false, note: 'Waiting for work hours to measure under full load' };
        if (!g.s.flags.fridgeRan) return { done: false, note: 'Waiting for the fridge compressor to run once (is it wired to both bus bars?)' };
        const bat = g.built().find((c) => part(c.part).model === 'battery' && g.inZone(c, 'garage'));
        const vb = bat ? g.reading(bat.id)?.v ?? 0 : 0;
        const bp = shop.find((c) => c.part === 'bus-pos');
        const bn = shop.find((c) => c.part === 'bus-neg');
        const vbus = bp && bn ? (g.reading(bp.id) ? (g.sol!.v[g.sol!.nodeOf.get(`${bp.id}.j`)!] - g.sol!.v[g.sol!.nodeOf.get(`${bn.id}.j`)!]) : 0) : 0;
        const loads = shop.filter((c) => ['lightbar12', 'fan12'].includes(c.part));
        const drop = vb > 1 ? (vb - vbus) / vb : 1;
        const allOk = loads.every((c) => g.reading(c.id)?.ok);
        return { done: allOk && drop <= 0.05, note: `Drop battery → workshop bus: ${pct(drop)} (target ≤ 5%)${allOk ? '' : ' — not all loads running'}` };
      },
    },
    {
      id: 'workday', title: 'Keep Maria in business for a full workday', reward: 200,
      text: 'Maria is now paying. Keep her lights, fan and fridge running from 8:00 to 18:00 without interruption (a few minutes of grace allowed).',
      hint: 'Watch the battery: the 10 A charger cannot keep up with ~12 A of load, so the battery covers the difference during the day and recovers at night. Fan motors surge on start.',
      concepts: ['energy', 'battery-capacity', 'motor-inrush'],
      done: 'Energy is power × time. Your system is now an energy BUDGET: what the charger puts in each day must cover what the shop takes out, plus losses.',
      track: windowTracker('wd', 8, 18, (g) => (g.s.customers.find((c) => c.id === 'maria')?.quality ?? 0) < 0.95, 10),
      check: (g) => ({ done: !!g.s.flags.wdDone, note: windowNote(g, 'wd', 8, 10) }),
    },
    {
      id: 'twodays', title: 'Two clean days', reward: 250,
      text: 'Random events are now ON (loose connections, demand spikes, aging, surprise inspections). Run two full days in a row with Maria\'s satisfaction above 70, and no fires or injuries.',
      hint: 'Use the 🌡 Thermal view to catch loose connections before they burn. The Advisor lists inefficiencies. Keep the battery above 50%.',
      concepts: ['workmanship-loose', 'efficiency'],
      done: 'Maintenance is half of electrical work. Systems degrade; good operators catch it early.',
      track: (g) => {
        const f = g.s.flags;
        const m = g.s.customers.find((c) => c.id === 'maria');
        const day = g.day;
        if (f.tdDay === undefined) { f.tdDay = day; f.tdBase = g.s.stats.fires + g.s.stats.injuries; f.tdCount = 0; f.tdOk = !partialDay(g); }
        if ((m?.satisfaction ?? 0) < 70 || g.s.stats.fires + g.s.stats.injuries > (f.tdBase as number)) { f.tdOk = false; f.tdCount = 0; f.tdBase = g.s.stats.fires + g.s.stats.injuries; }
        if (day !== f.tdDay) {
          if (f.tdOk) f.tdCount = ((f.tdCount as number) || 0) + 1;
          f.tdDay = day;
          f.tdOk = true;
        }
      },
      check: (g) => ({ done: ((g.s.flags.tdCount as number) || 0) >= 2, note: `Clean days: ${(g.s.flags.tdCount as number) || 0}/2 (today ${g.s.flags.tdOk === false ? 'does not count — counting starts at midnight or after a problem' : 'so far so good'})` }),
    },
    inspectObjective(200),
  ],
};

// ═════════════════════════ Chapter 3 ═════════════════════════
const ch3: ChapterDef = {
  num: 3,
  key: 'cabin',
  title: 'Off-Grid Cabin',
  subtitle: 'Solar, batteries, inverters, AC panels, grounding and bonding',
  intro: [
    'A rental cabin in the woods with no utility line. The Lee family arrives soon and will pay $14/hour while the fridge, lights, TV and well pump all work.',
    'You will build a complete 24 V solar power system. Energy flows panels → charge controller → battery bank → inverter → breaker panel → appliances. But BUILD it battery-first: a charge controller must see its battery before the panels are connected.',
    'This is the first chapter with 120 V AC. At 120 V, current can pass through a body. Lockout/tagout is no longer optional.',
  ],
  outro: ['You built a code-compliant off-grid power system from sunlight to wall outlet. Next: a whole street, at utility scale.'],
  world: { w: 120, h: 90 },
  zones: [
    { id: 'cabin', label: 'Rental cabin', x: 40, y: 18, w: 34, h: 24, kind: 'building' },
    { id: 'clearing', label: 'Sunny clearing', x: 22, y: 52, w: 76, h: 30, kind: 'sunny' },
    { id: 'drive', label: '', x: 100, y: 0, w: 7, h: 90, kind: 'road' },
  ],
  trees: [
    ...[8, 20, 32, 46, 60, 74, 88].map((x) => ({ x, y: 7, r: 5 })),
    { x: 112, y: 40, r: 6 }, { x: 8, y: 36, r: 6 }, { x: 10, y: 62, r: 6 }, { x: 90, y: 54, r: 5 }, { x: 28, y: 46, r: 4 },
  ],
  depot: { x: 104, y: 84 },
  camera: { x: 58, y: 42, scale: 7.5 },
  startCash: 4500,
  startHour: 8,
  baseTemp: 18,
  parts: ['pv100', 'pv200', 'cc-pwm', 'cc-mppt30', 'bat12-100', 'bat12-lfp', 'inv1000', 'inv2000-24', 'fuse', 'fuse-t', 'breaker-dc', 'disconnect', 'panel120', 'rod', 'bus-pos', 'bus-neg', 'bus-gnd', 'spd', 'switch'],
  gauges: ['14', '12', '10', '8', '6', '4', '2', '1/0', '2/0', '4/0'],
  unlocked: ['cc-mppt30'],
  events: ['cloudy', 'storm', 'heatwave', 'loose', 'chassis-fault', 'inspector', 'demand', 'aging'],
  eventsFrom: 4,
  setup: (g) => {
    pre(g, 'ac-fridge', 47, 22.5, {}, { fixed: true });
    pre(g, 'ac-lights', 60, 21, {}, { fixed: true });
    pre(g, 'ac-tv', 66, 38, {}, { fixed: true });
    pre(g, 'ac-pump', 84, 30, {}, { fixed: true });
    hireStarter(g, 'Sam Ortiz', 'journeyman');
    g.addCustomer({ id: 'lee', name: 'The Lee family (cabin)', rate: 14, outagePenalty: 40, expects: [{ part: 'ac-fridge', count: 1 }, { part: 'ac-lights', count: 1 }, { part: 'ac-tv', count: 1 }, { part: 'ac-pump', count: 1 }], activeFrom: 'loads' });
  },
  objectives: [
    {
      id: 'charge', title: 'Sunlight → controller → 24 V battery bank', reward: 200,
      text: 'Make a 24 V bank: two 12 V batteries in SERIES (+ of one to − of the other; the bank\'s output is the remaining + and −). Put panels in the sunny clearing (out of tree shade), two in series per string, wired to the MPPT controller\'s PV+/PV−. Controller B+/B− go to the bank (protect the + at the battery with a DC breaker: a blade fuse can\'t interrupt a battery bank\'s short-circuit current). Connect the BATTERY to the controller before the PV.',
      hint: 'Series adds VOLTS, parallel adds AMP-HOURS. An MPPT controller needs panel voltage well above battery voltage — two 19 V panels in series give ~38 V. Dispatch battery wiring first, then the PV wires as a second batch.',
      concepts: ['series-parallel-batteries', 'solar-pv', 'charge-controller', 'install-sequence'],
      done: 'Photons knock electrons loose in silicon; the controller harvests that power at the panel\'s best voltage and charges the battery safely, stopping when full.',
      check: (g) => {
        const ccs = g.ofModel('cc');
        if (!ccs.length) return { done: false, note: 'No charge controller installed' };
        for (const c of ccs) {
          const r = g.reading(c.id);
          if (!r) continue;
          if (r.ok && r.i > 1 && (r.extra.sys as number) === 24) return true;
          if ((r.extra.sys as number) === 12) return { done: false, note: 'The controller sees a 12 V battery. This cabin needs a 24 V bank (two in series).' };
        }
        if (!daytime(g)) return { done: false, note: 'Waiting for good sun (8:30–16:30)' };
        return { done: false, note: g.reading(ccs[0].id)?.status ?? '' };
      },
    },
    {
      id: 'ac', title: 'Make 120 V AC', reward: 150,
      text: 'Battery bank + → Class-T fuse (right at the battery) → lockable disconnect → 24 V inverter DC+. Bank − → inverter DC−. Inverter L → panel LINE, inverter N → panel N bar. Inverters ship switched OFF: once it is built, select it and switch it ON. Check the bus reads ~120 V.',
      hint: 'Use heavy cable on the DC side: 2000 W ÷ 24 V ≈ 90 A ×1.25 ≈ 110 A. 2 AWG (115 A) with the Class-T fuse set to 125 A (the next standard size up is allowed, NEC 240.4(B)), or 1/0 for headroom. A 12 V inverter on a 24 V bank will be destroyed. AC side: the inverter can push 2000 W ÷ 120 V × 125 % ≈ 21 A into its L and N wires before any breaker, so run 12 AWG or bigger to the panel.',
      concepts: ['dc-vs-ac', 'inverter', 'rms'],
      done: 'Inside the inverter, transistors flip the DC back and forth 60 times a second and a transformer steps it up: 120 V RMS AC, the same as a wall outlet.',
      check: (g) => {
        if (g.ofModel('panel120').some((p) => (g.reading(p.id)?.v ?? 0) > 114)) return true;
        const inv = g.ofModel('inverter')[0];
        if (!inv) return { done: false, note: 'No inverter installed yet' };
        if (inv.st.damaged) return { done: false, note: `The inverter is destroyed (${inv.st.damaged}). Select it to order a replacement.` };
        if (inv.st.on === false) return { done: false, note: 'The inverter is built but switched OFF — select it and switch it ON' };
        return { done: false, note: g.reading(inv.id)?.status ?? '' };
      },
    },
    {
      id: 'ground', title: 'Ground and bond', reward: 200,
      text: 'Drive a ground rod outside. Run a green wire from the panel G bar to the rod. Run green wires from the ⏚ terminal of EVERY metal case (inverter, panels\' frames, fridge, pump) to the G bar or a ground bus. Then set the panel\'s bonding jumper: exactly ONE neutral-to-ground bond. Size them: the wire to the rod is at least 6 AWG, and the inverter\'s ground wire must match its big DC fuse (6 AWG for 125–200 A, NEC 250.122).',
      hint: 'Grounding connects metal to earth. Bonding ties all the metal together, and the main bonding jumper joins neutral to ground at exactly ONE point, so a fault has a low-resistance path home and trips the breaker. Zero bonds: no trip. Two bonds: neutral current flows on ground wires.',
      concepts: ['grounding', 'bonding', 'ngbond', 'ground-fault'],
      done: 'Now if a hot wire ever touches a metal case, fault current rushes down the green wire to the bond and back to the source, and the system shuts it off fast: on utility power the breaker trips in milliseconds; on an inverter, the inverter usually hits its own current limit first and shuts down (then retries). Either way the case never sits at 120 V, and if the power keeps cycling off, go looking for a fault.',
      check: (g) => {
        const v = g.inspectNow().filter((x) => ['egc', 'no-bond', 'multi-bond', 'gec', 'egc-size', 'gec-size', 'bond-location'].includes(x.id));
        const rods = g.built('rod').filter((r) => g.world.wires.some((w) => w.built && (w.a.c === r.id || w.b.c === r.id)));
        if (!rods.length) return { done: false, note: 'No connected ground rod yet' };
        return { done: !v.length, note: v.length ? `${v.length} issue(s): ${v[0].title}` : '' };
      },
    },
    {
      id: 'loads', title: 'Wire the cabin', reward: 200,
      text: 'Connect the fridge, lights, TV and well pump to branch breakers: hot → breaker terminal, neutral → N bar, ground → G bar. Size each wire for its breaker (14 AWG ≤ 15 A, 12 AWG ≤ 20 A). Each must run properly at least once.',
      hint: 'The fridge cycles, the pump runs a few minutes every 2 h, the TV in the evening, lights at dusk. Motors pull 5–6× current to start: the inverter needs surge capacity.',
      concepts: ['breakers-panels', 'motor-inrush', 'continuous-load'],
      done: 'Each branch breaker protects one circuit\'s wire. The Lee family has moved in and is paying!',
      track: (g) => {
        for (const id of ['ac-fridge', 'ac-lights', 'ac-tv', 'ac-pump']) for (const c of g.built(id)) if (g.reading(c.id)?.ok) g.s.flags[`ever_${id}`] = true;
      },
      check: (g) => {
        const names: Record<string, string> = { 'ac-fridge': 'fridge', 'ac-lights': 'lights', 'ac-tv': 'TV', 'ac-pump': 'pump' };
        const v = g.inspectNow().filter((x) => x.id === 'ocp-wire' || x.id === 'neutral-size');
        const st = Object.keys(names).map((k) => `${g.s.flags[`ever_${k}`] ? '✔' : '○'} ${names[k]}`).join('  ');
        const all = Object.keys(names).every((k) => g.s.flags[`ever_${k}`]);
        return { done: all && !v.length, note: v.length ? `Wire too small for its breaker! ${st}` : st };
      },
    },
    {
      id: 'night', title: 'Make it through the night', reward: 250,
      text: 'From 18:00 to 07:00 the Lees need power with the sun down. Keep everything running all night (≤ 10 min of trouble).',
      hint: 'Overnight load ≈ fridge + lights + TV + inverter idle ≈ 2.5 kWh. A 24 V 100 Ah bank holds 2.4 kWh, but lead-acid should only use half. More batteries (in parallel pairs) or lithium.',
      concepts: ['battery-capacity', 'inverter-idle', 'depth-of-discharge'],
      done: 'Off-grid design is energy accounting: daily kWh used vs kWh stored vs kWh harvested.',
      track: windowTracker('nt', 18, 7, (g) => (g.s.customers.find((c) => c.id === 'lee')?.quality ?? 0) < 0.95, 10),
      check: (g) => ({ done: !!g.s.flags.ntDone, note: windowNote(g, 'nt', 18, 10) }),
    },
    {
      id: 'balance', title: 'Energy balance: three days in a row', reward: 400,
      text: 'Weather events are now active. Run three consecutive days with no outage and with every battery staying above 40% charge.',
      hint: 'If evenings drain the bank faster than the days refill it, add panels (in series pairs), clean them, upgrade PWM → MPPT, or add storage. The Advisor shows where energy is wasted.',
      concepts: ['energy', 'efficiency', 'irradiance-shading'],
      done: 'A balanced system harvests more than it uses on an average day and stores enough to ride out the bad ones.',
      track: (g) => {
        const f = g.s.flags;
        if (f.ebDay === undefined) { f.ebDay = g.day; f.ebCount = 0; f.ebOk = !partialDay(g); f.ebOut = g.s.stats.outages; }
        const minSoc = Math.min(...g.ofModel('battery').map((b) => b.st.soc ?? 0), 1);
        if (minSoc < 0.4 || g.s.stats.outages > (f.ebOut as number)) { f.ebOk = false; f.ebCount = 0; f.ebOut = g.s.stats.outages; }
        if (g.day !== f.ebDay) { if (f.ebOk) f.ebCount = ((f.ebCount as number) || 0) + 1; f.ebDay = g.day; f.ebOk = true; }
      },
      check: (g) => ({ done: ((g.s.flags.ebCount as number) || 0) >= 3, note: `Good days: ${(g.s.flags.ebCount as number) || 0}/3 (today: ${g.s.flags.ebOk === false ? 'does not count — counting starts at midnight or after a problem' : 'OK so far'})` }),
    },
    inspectObjective(300),
  ],
};

// ═════════════════════════ Chapter 4 ═════════════════════════
const houseNames = ['Elm Cottage (Nguyen)', 'Birch House (Okafor)', 'Cedar House (Silva)'];
const ch4: ChapterDef = {
  num: 4,
  key: 'maple',
  title: 'Maple Street Microgrid',
  subtitle: 'Split-phase distribution, peak demand, backup generation and storms',
  intro: [
    'Maple Street lost its utility connection after a landslide, and the county hired you to run a microgrid for three homes. Each pays $5/hour while powered within ±10% of 120 V.',
    'Homes in the US use SPLIT-PHASE power: two 120 V legs (L1, L2) and a neutral. L1–N = 120 V, L2–N = 120 V, L1–L2 = 240 V.',
    'Long distances mean voltage drop, evening peaks mean capacity planning, and storms mean downed lines. You are a utility now.',
  ],
  outro: ['You ran a small utility: generation, storage, distribution, backup, protection and economics. Chapters 5+ (transformers, three-phase power, substations and the grid) are coming — try Sandbox meanwhile!'],
  world: { w: 360, h: 150 },
  zones: [
    { id: 'yard', label: 'Powerhouse yard', x: 6, y: 34, w: 96, h: 104, kind: 'yard' },
    { id: 'shed', label: 'Equipment shed', x: 12, y: 40, w: 30, h: 20, kind: 'building' },
    { id: 'road', label: 'Maple Street', x: 0, y: 14, w: 360, h: 12, kind: 'road' },
    { id: 'lot1', label: '', x: 130, y: 56, w: 40, h: 40, kind: 'yard' },
    { id: 'lot2', label: '', x: 210, y: 56, w: 40, h: 40, kind: 'yard' },
    { id: 'lot3', label: '', x: 290, y: 56, w: 40, h: 40, kind: 'yard' },
  ],
  trees: [{ x: 120, y: 110, r: 7 }, { x: 196, y: 112, r: 6 }, { x: 270, y: 108, r: 7 }, { x: 345, y: 100, r: 6 }, { x: 112, y: 40, r: 5 }, { x: 192, y: 44, r: 5 }, { x: 272, y: 44, r: 5 }],
  depot: { x: 345, y: 8 },
  camera: { x: 120, y: 70, scale: 3.4 },
  startCash: 22000,
  startHour: 8,
  baseTemp: 21,
  parts: ['pv400', 'cc-mppt60', 'bat48-lfp', 'inv6000', 'dist240', 'ats', 'genset7k', 'spd240', 'rod', 'bus-pos', 'bus-neg', 'bus-gnd', 'breaker-dc', 'fuse-t', 'disconnect', 'fuse'],
  gauges: ['14', '12', '10', '8', '6', '4', '2', '1/0', '2/0', '4/0'],
  events: ['cloudy', 'storm', 'heatwave', 'cold', 'loose', 'inspector', 'line-down', 'inv-maint', 'fuel-price', 'aging', 'demand'],
  eventsFrom: 3,
  eventRate: 1.2,
  setup: (g) => {
    [150, 230, 310].forEach((x, k) => {
      const h = pre(g, 'house', x, 76, {}, { fixed: true, name: houseNames[k] });
      g.addCustomer({ id: `house${k + 1}`, name: houseNames[k], rate: 5, outagePenalty: 25, houseId: h.id });
    });
    hireStarter(g, 'Sam Ortiz', 'journeyman');
    g.s.candidates = [{ name: 'Priya Natarajan', level: 'journeyman' }, { name: 'Dev Okafor', level: 'apprentice' }, { name: 'Lena Kowalski', level: 'master' }];
    g.hire(0, true);
  },
  objectives: [
    {
      id: 'plant', title: 'Build the 48 V power plant', reward: 500,
      text: 'In the shed: 48 V lithium battery → Class-T fuse → DC breaker → 8 kW split-phase inverter → distribution panel (L1, L2, N). Bond neutral to ground at the distribution panel, ground everything to a rod.',
      hint: 'At 48 V, 8000 W is ~175 A; DC conductors and the fuse are sized at 125% of that (≈220 A): use 4/0 cable (230 A) with a 225–250 A Class-T fuse and DC breaker, and set the battery disconnect to its 250 A size. On the AC side, check L1–N ≈ 120 V, N–L2 ≈ 120 V, L1–L2 ≈ 240 V with the meter.',
      concepts: ['split-phase', 'series-parallel-batteries'],
      done: 'Two 120 V legs, 180° apart: big appliances use 240 V across both legs, and the neutral only carries the imbalance.',
      check: (g) => g.ofModel('dist240').some((d) => {
        const e = g.reading(d.id)?.extra;
        return !!e && Math.abs((e.v1 as number) - 120) < 6 && Math.abs((e.v2 as number) - 120) < 6 && Math.abs((e.v12 as number) - 240) < 12;
      }),
    },
    {
      id: 'house1', title: 'Energize Elm Cottage', reward: 400,
      text: 'Run a feeder from a 2-pole feeder breaker (F1-L1, F1-L2) plus a neutral from the N bar to the closest house\'s service terminals (L1, N, L2 on its left wall). It is ~110 ft away: size the conductors for ≤ 3% drop at the evening peak.',
      hint: 'Design for ≈ 20 A per leg (a house\'s evening peak in a heatwave; a normal evening is nearer 10 A). Round trip matters. 6 AWG ≈ 0.49 Ω/1000 ft. Feeder breaker rating must not exceed the wire\'s limit.',
      concepts: ['voltage-drop', 'distribution-voltage'],
      done: 'The Nguyens have power — and you have revenue.',
      check: (g) => !!g.reading(g.built('house')[0]?.id)?.ok,
    },
    {
      id: 'solar', title: 'Add a solar array', reward: 500,
      text: 'The battery alone will not last the night once more homes are connected. Install 400 W panels in the yard, strings of two in series, into the 60 A MPPT controller (max 150 V input!) charging the 48 V battery. Reach 10 A of charging.',
      hint: 'Three 49.5 V panels in series = 148.5 V at 25 °C… ≈169 V on a freezing morning (the inspector uses NEC Table 690.7(A): × 1.14). That destroys a 150 V controller. Two per string; add strings in parallel. Wire size: each string carries its short-circuit current × 156 % ≈ 16 A; where two strings share a wire to the controller it is ≈ 33 A, so use 10 AWG there.',
      concepts: ['pv-cold-voltage', 'mppt-vs-pwm'],
      done: 'Every kWh from the sun is a kWh you did not buy as diesel.',
      check: (g) => {
        const best = Math.max(0, ...g.ofModel('cc').map((c) => g.reading(c.id)?.i ?? 0));
        if (best > 10) return true;
        if (!g.ofModel('cc').length) return { done: false, note: 'No charge controller installed yet' };
        if (!daytime(g)) return { done: false, note: 'Waiting for good sun (8:30–16:30)' };
        return { done: false, note: `Charging at ${best.toFixed(1)} A of 10 A — more panels, or is the battery full?` };
      },
    },
    {
      id: 'allhouses', title: 'Power the whole street', reward: 600,
      text: 'Connect Birch House (~200 ft) and Cedar House (~290 ft) on feeders F2 and F3. All three must be powered within spec at the same time.',
      hint: 'Longer runs need fatter wire for the same drop. Watch the evening peak around 19:00 — the inverter is 8 kW.',
      concepts: ['peak-demand', 'neutral-current'],
      done: 'Three customers, one plant. Notice the neutral currents: only the difference between L1 and L2 flows back on the neutral.',
      check: (g) => {
        const hs = g.built('house');
        const ok = hs.filter((h) => g.reading(h.id)?.ok).length;
        return { done: ok === 3, note: `${ok}/3 houses powered` };
      },
    },
    {
      id: 'backup', title: 'Backup generator through a transfer switch', reward: 600,
      text: 'Place the generator outdoors. Wire inverter L1/L2 → ATS normal side, generator L1/L2 → ATS emergency side, ATS output → distribution panel L1/L2. All neutrals meet at the panel N bar (one bond only!). The generator ships switched OFF so nobody gets hurt while it is wired: once everything is built, select it and set it to AUTO. Then TEST it: switch the inverter off and keep all houses powered.',
      hint: 'Never tie two AC sources together directly — the ATS picks one or the other. Generator and inverter should have their own bond OFF; the distribution panel holds the only bond.',
      concepts: ['transfer-switch', 'generator-alternator', 'load-shedding'],
      done: 'Automatic backup: when normal power fails, the generator starts, the ATS transfers, and the street barely notices.',
      track: (g) => {
        const ats = g.ofModel('ats');
        if (ats.some((a) => a.st.pos === 'emergency') && g.built('house').every((h) => g.reading(h.id)?.ok)) g.s.flags.backupOk = true;
      },
      check: (g) => ({ done: !!g.s.flags.backupOk, note: g.ofModel('ats').length ? 'Switch the inverter off to test the transfer' : 'Install the ATS and generator' }),
    },
    {
      id: 'storm', title: 'Weather the storm', reward: 600,
      text: 'The forecast shows a big thunderstorm in about 3 hours. Keep the street at ≥ 90% service through it. Consider: surge protection, ground rods, fuel, spare crew.',
      hint: 'Lightning surges fry inverters unless an SPD is connected to the panel and grounded. Downed lines must be locked out before repair.',
      concepts: ['lightning-spd', 'grounding'],
      done: 'Utilities measure reliability in minutes of outage per customer per year. You just protected yours.',
      onStart: (g) => { g.s.flags.stormAt = g.s.t + 180; g.s.flags.stQ = 0; g.s.flags.stT = 0; g.s.flags.stSeen = false; },
      track: (g, h) => {
        const f = g.s.flags;
        if (g.s.weather.kind === 'storm') {
          f.stSeen = true;
          const hs = g.s.customers.filter((c) => c.houseId);
          const q = hs.reduce((a, c) => a + c.quality, 0) / Math.max(1, hs.length);
          f.stQ = ((f.stQ as number) || 0) + q * h;
          f.stT = ((f.stT as number) || 0) + h;
        } else if (f.stSeen && !f.stDone) {
          const avg = ((f.stQ as number) || 0) / Math.max(1, (f.stT as number) || 1);
          if (avg >= 0.9) f.stDone = true;
          else { f.stSeen = false; f.stQ = 0; f.stT = 0; f.stormAt = g.s.t + 600; g.log(`Storm service was only ${(avg * 100).toFixed(0)}%. Another storm is forecast in 10 hours.`, 'warn'); }
        }
      },
      check: (g) => ({ done: !!g.s.flags.stDone, note: g.s.weather.kind === 'storm' ? `Storm service so far: ${((((g.s.flags.stQ as number) || 0) / Math.max(1e-6, (g.s.flags.stT as number) || 1e-6)) * 100).toFixed(0)}%` : g.s.flags.stormAt ? `Storm arrives in ${Math.max(0, ((g.s.flags.stormAt as number) - g.s.t) / 60).toFixed(1)} h` : '' }),
    },
    {
      id: 'profit', title: 'Five profitable days', reward: 1500,
      text: 'Run Maple Street for five days in a row with a positive daily profit and no injuries. Fuel, wages, repairs and outage credits all count.',
      hint: 'Solar cuts fuel cost. Batteries shift solar into the evening. Clean panels, service the generator before 100 h, and keep the crew safe.',
      concepts: ['efficiency', 'peak-demand'],
      done: 'Reliable, safe AND profitable. That is what running a utility means.',
      track: (g) => {
        const f = g.s.flags;
        if (f.pfDay === undefined) { f.pfDay = g.day; f.pfCount = 0; f.pfInj = g.s.stats.injuries; f.pfSkip = partialDay(g); }
        if (g.day !== f.pfDay) {
          const L = g.s.ledger.find((l) => l.day === f.pfDay);
          const net = L ? netOf(L.items) : 0;
          if (f.pfSkip) { f.pfSkip = false; f.pfDay = g.day; f.pfInj = g.s.stats.injuries; return; }
          if (net > 0 && g.s.stats.injuries === f.pfInj) f.pfCount = ((f.pfCount as number) || 0) + 1;
          else f.pfCount = 0;
          f.pfInj = g.s.stats.injuries;
          f.pfDay = g.day;
        }
      },
      check: (g) => ({ done: ((g.s.flags.pfCount as number) || 0) >= 5, note: `Profitable days in a row: ${(g.s.flags.pfCount as number) || 0}/5${g.s.flags.pfSkip ? ' (counting starts at midnight)' : ''}` }),
    },
  ],
};

// ═════════════════════════ Sandbox ═════════════════════════
const sandbox: ChapterDef = {
  num: 5,
  key: 'sandbox',
  title: 'Sandbox',
  subtitle: 'Every part, lots of money, all events. Build anything.',
  intro: ['Free build. Every component is unlocked and you have $100,000. Random events are on. Experiment: what happens if…?'],
  outro: [],
  world: { w: 300, h: 180 },
  zones: [
    { id: 'shop', label: 'Workshop', x: 10, y: 10, w: 36, h: 24, kind: 'building' },
    { id: 'cabin', label: 'Cabin', x: 70, y: 10, w: 34, h: 24, kind: 'building' },
    { id: 'field', label: 'Solar field', x: 10, y: 60, w: 110, h: 60, kind: 'sunny' },
    { id: 'road', label: 'Road', x: 0, y: 130, w: 300, h: 10, kind: 'road' },
  ],
  trees: [{ x: 140, y: 40, r: 6 }, { x: 160, y: 100, r: 7 }],
  depot: { x: 290, y: 170 },
  camera: { x: 80, y: 60, scale: 6 },
  startCash: 100000,
  startHour: 8,
  parts: [],
  gauges: ['18', '16', '14', '12', '10', '8', '6', '4', '2', '1/0', '2/0', '4/0'],
  events: ['cloudy', 'storm', 'heatwave', 'cold', 'loose', 'chassis-fault', 'demand', 'aging', 'line-down', 'fuel-price'],
  sandbox: true,
  setup: (g) => {
    [200, 260].forEach((x, k) => {
      const h = pre(g, 'house', x, 160, {}, { fixed: true, name: `House ${k + 1}` });
      g.addCustomer({ id: `h${k}`, name: `House ${k + 1}`, rate: 5, outagePenalty: 25, houseId: h.id });
    });
    hireStarter(g, 'Sam Ortiz', 'journeyman');
    g.s.candidates = [{ name: 'Lena Kowalski', level: 'master' }];
    g.hire(0, true);
  },
  objectives: [],
};

export const CHAPTERS: ChapterDef[] = [ch1, ch2, ch3, ch4, sandbox];
