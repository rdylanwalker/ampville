// Random real-world events: weather, wear and tear, inspectors, demand spikes.

import { Graph } from '../engine/code';
import { part } from '../engine/parts';
import type { Comp } from '../engine/types';
import type { Game } from './game';

const pick = <T,>(a: T[]): T | undefined => a[Math.floor(Math.random() * a.length)];

export interface EventDef {
  id: string;
  weight: number;
  ok?: (g: Game) => boolean;
  run: (g: Game) => void;
}

export const EVENTS: Record<string, EventDef> = {
  cloudy: {
    id: 'cloudy', weight: 3,
    ok: (g) => g.s.weather.kind === 'clear',
    run: (g) => {
      const hrs = 6 + Math.random() * 18;
      g.s.weather = { kind: 'cloudy', until: g.s.t + hrs * 60 };
      g.log(`☁️ Overcast skies for ~${hrs.toFixed(0)} h — solar output drops to about 30%.`, 'warn');
      if (!g.s.seenCodes.includes('ev-cloudy')) {
        g.s.seenCodes.push('ev-cloudy');
        g.popup({ kind: 'event', title: '☁️ Clouds rolling in', body: ['Solar panels make power from sunlight intensity (irradiance). Under thick cloud they produce maybe 10–30% of their rating.', 'This is why off-grid systems are sized for the bad days, not the average day — more battery, more panels, or a backup generator.'], concept: 'irradiance-shading' });
      }
    },
  },
  storm: {
    id: 'storm', weight: 2,
    ok: (g) => g.s.weather.kind === 'clear' || g.s.weather.kind === 'cloudy',
    run: (g) => startStorm(g, 3 + Math.random() * 4),
  },
  heatwave: {
    id: 'heatwave', weight: 1,
    ok: (g) => g.s.weather.kind === 'clear',
    run: (g) => {
      g.s.weather = { kind: 'heatwave', until: g.s.t + 30 * 60 };
      g.popup({ kind: 'event', severity: 'warn', title: '🌡️ Heat wave', body: ['Temperatures will climb to around 35–40 °C. Air conditioners and fridges run harder, so demand climbs.', 'Wires also run hotter: in hot air a conductor can carry LESS current before it reaches its insulation limit (NEC ampacity correction factors).'], concept: 'peak-demand' });
    },
  },
  cold: {
    id: 'cold', weight: 1,
    ok: (g) => g.s.weather.kind === 'clear' && g.built().some((c) => part(c.part).model === 'pv'),
    run: (g) => {
      g.s.weather = { kind: 'cold', until: g.s.t + 16 * 60 };
      g.popup({ kind: 'event', severity: 'warn', title: '🥶 Cold snap', body: ['A freezing clear night is coming, then a crisp sunny morning.', 'Solar panel voltage RISES as panels get colder (~0.3% per °C). A string that is fine at 25 °C can exceed the controller\'s maximum input voltage at −10 °C. Check your strings (NEC 690.7).', 'Batteries also lose capacity in the cold.'], concept: 'pv-cold-voltage' });
    },
  },
  loose: {
    id: 'loose', weight: 2,
    ok: (g) => g.world.wires.some((w) => w.built && !w.damaged && Math.abs(g.sol?.wire.get(w.id)?.i ?? 0) > 1),
    run: (g) => {
      const w = pick(g.world.wires.filter((w) => w.built && !w.damaged && Math.abs(g.sol?.wire.get(w.id)?.i ?? 0) > 1));
      if (!w) return;
      w.loose = (w.loose ?? 0) + 0.04 + Math.random() * 0.14;
      g.log('🔧 Daily heating and cooling makes copper expand and contract… lugs can work loose. (Check the Thermal view!)', 'warn');
      if (!g.s.seenCodes.includes('ev-loose')) {
        g.s.seenCodes.push('ev-loose');
        g.popup({ kind: 'event', title: '🔧 Something is running hot…', body: ['A connection somewhere has worked loose. A loose lug has extra resistance, and current through resistance makes heat (P = I²R) — right at the terminal.', 'Turn on the 🌡 Thermal view to find the hot spot, then select the wire and order a re-torque. Left alone, loose connections are a leading cause of electrical fires.'], concept: 'workmanship-loose' });
      }
    },
  },
  'chassis-fault': {
    id: 'chassis-fault', weight: 1,
    ok: (g) => g.built().some((c) => part(c.part).chassis && part(c.part).model === 'load' && !c.st.damaged),
    run: (g) => {
      const c = pick(g.built().filter((c) => part(c.part).chassis && part(c.part).model === 'load' && !c.st.damaged));
      if (!c) return;
      c.st.chassisFault = true;
      g.log(`⚡ The cord inside the ${part(c.part).short} chafed through — its hot wire is touching the metal case.`, 'bad', { compId: c.id });
      g.popup({ kind: 'event', severity: 'bad', title: `⚡ Ground fault in the ${part(c.part).short}`, body: ['Vibration wore through the insulation; the hot conductor now touches the metal case.', 'If the case is grounded AND the system is bonded, a large fault current flows back to the source and the breaker trips (or the inverter shuts down) within seconds — annoying, but safe. If not, the case just sits at 120 V, waiting for someone to touch it.', 'Either way: replace the appliance (select it → Replace). Until then, do not let anyone touch it.'], concept: 'ground-fault' });
    },
  },
  inspector: {
    id: 'inspector', weight: 1.2,
    ok: (g) => g.world.wires.some((w) => w.built),
    run: (g) => g.surpriseInspection(),
  },
  demand: {
    id: 'demand', weight: 1.5,
    run: (g) => {
      const scale = 1.3 + Math.random() * 0.3;
      g.s.loadBoost = { scale, until: g.s.t + 180 };
      const who = g.ch.num >= 4 ? 'Families are hosting guests' : g.ch.num === 3 ? 'The renters have friends over' : 'Maria brought in extra equipment';
      g.log(`📈 ${who}: demand up ${Math.round((scale - 1) * 100)}% for 3 hours.`, 'warn');
    },
  },
  aging: {
    id: 'aging', weight: 1,
    ok: (g) => g.built().some((c) => part(c.part).model === 'battery'),
    run: (g) => {
      const b = pick(g.built().filter((c) => part(c.part).model === 'battery'));
      if (!b) return;
      b.st.health = Math.max(0.3, (b.st.health ?? 1) - 0.04);
      g.log(`🔋 A battery lost some capacity to age (health ${Math.round((b.st.health ?? 1) * 100)}%). Batteries are consumables.`, 'info', { compId: b.id });
    },
  },
  'line-down': {
    id: 'line-down', weight: 1,
    ok: (g) => g.world.wires.some((w) => w.built && !w.damaged && w.length > 40),
    run: (g) => {
      const w = pick(g.world.wires.filter((w) => w.built && !w.damaged && w.length > 40));
      if (!w) return;
      w.damaged = 'Tree fell on the line';
      g.popup({ kind: 'event', severity: 'bad', title: '🌳 Line down!', body: ['A tree came down across one of your feeders. Select the red damaged conductor and order a repair.', 'Before the crew climbs that pole: is the feeder breaker OFF and LOCKED? A downed line can still be live from the other end.'], concept: 'lockout-tagout' });
    },
  },
  'inv-maint': {
    id: 'inv-maint', weight: 1,
    ok: (g) => g.ofModel('inverter').length > 0 && !g.s.flags.maintAt,
    run: (g) => {
      g.s.flags.maintAt = g.s.t + 180;
      g.popup({ kind: 'event', title: '🛠 Scheduled maintenance in 3 hours', body: ['The inverter manufacturer requires a firmware update and inspection. The inverter will be offline for 2 hours, starting in 3 hours.', 'Planned outages are part of running a utility. Is your generator fueled, serviced and connected through the transfer switch?'], concept: 'transfer-switch' });
    },
  },
  'fuel-price': {
    id: 'fuel-price', weight: 0.7,
    ok: (g) => g.ofModel('genset').length > 0 && g.s.fuelPrice < 5,
    run: (g) => {
      g.s.fuelPrice = 6.5;
      g.s.flags.fuelPriceUntil = g.s.t + 3 * 1440;
      g.log('⛽ Diesel price spike: $6.50/gal for 3 days. Solar and batteries don\'t care.', 'warn');
    },
  },
};

export function startStorm(g: Game, hours: number) {
  g.s.weather = { kind: 'storm', until: g.s.t + hours * 60 };
  for (const c of g.built()) if (part(c.part).model === 'pv') c.st.dirt = 0;
  g.popup({ kind: 'event', severity: 'warn', title: '⛈️ Thunderstorm', body: [`A storm is moving through for about ${hours.toFixed(0)} hours. Solar output collapses, wind may bring down long outdoor wires, and lightning may strike.`, 'Lightning induces huge voltage surges on long conductors. A grounded surge protective device (SPD) shunts them to earth before they reach sensitive electronics.'], concept: 'lightning-spd' });
  if (Math.random() < 0.35) {
    const w = pick(g.world.wires.filter((w) => w.built && !w.damaged && w.length > 25 && !g.isIndoor(w.a.c ? g.comp(w.a.c)!.x : 0, g.comp(w.a.c)?.y ?? 0)));
    if (w) {
      w.damaged = 'Torn down by wind';
      g.log('🌬 Wind tore down an outdoor wire!', 'bad', { wireId: w.id });
    }
  }
}

export function lightningStrike(g: Game) {
  const outdoor = g.built().filter((c) => !g.isIndoor(c.x, c.y) && part(c.part).model !== 'house');
  const target = pick(outdoor);
  g.s.flags.flash = performance.now();
  if (!target) {
    g.log('⚡ Lightning struck nearby. Nothing of yours was hit.', 'info');
    return;
  }
  const graph = new Graph(g.world);
  const system: Comp[] = [];
  const seen = new Set<string>();
  graph.walk({ c: target.id, t: part(target.part).terminals[0].id }, (c, t) => part(c.part).terminals.map((x) => x.id).filter((x) => x !== t), (c) => {
    if (!seen.has(c.id)) {
      seen.add(c.id);
      system.push(c);
    }
  });
  const hasRod = system.some((c) => part(c.part).model === 'rod');
  // An SPD only works if its own ground lead is connected (and the system has an electrode).
  const groundWired = (c: Comp) => g.world.wires.some((w) => w.built && ((w.a.c === c.id && w.a.t === 'G') || (w.b.c === c.id && w.b.t === 'G')));
  const spd = system.find((c) => part(c.part).model === 'spd' && !c.st.damaged && hasRod && groundWired(c));
  const victims = system.filter((c) => {
    const p = part(c.part);
    return !c.st.damaged && (['inverter', 'cc', 'charger'].includes(p.model) || (p.model === 'load' && ['electronics', 'appliance'].includes(p.params.kind as string)));
  });
  if (spd) {
    spd.st.spdUsed = (spd.st.spdUsed ?? 0) + 0.35;
    if ((spd.st.spdUsed ?? 0) >= 1) spd.st.damaged = 'Spent absorbing surges';
    g.log(`⚡ LIGHTNING hit near the ${part(target.part).short}! The surge protector clamped it to ground. Nothing damaged.`, 'good', { compId: spd.id });
    if (!g.s.seenCodes.includes('ev-spd')) {
      g.s.seenCodes.push('ev-spd');
      g.popup({ kind: 'event', title: '⚡ Lightning — and your SPD saved the day', body: ['The surge protective device diverted thousands of volts into the ground rod in microseconds.', `SPD life left: ${Math.max(0, Math.round((1 - (spd.st.spdUsed ?? 0)) * 100))}%. They wear out; replace them after big hits.`], concept: 'lightning-spd' });
    }
    return;
  }
  const chance = hasRod ? 0.4 : 0.75;
  const hit = victims.filter(() => Math.random() < chance);
  for (const v of hit) v.st.damaged = 'Lightning surge';
  g.log(`⚡ LIGHTNING hit near the ${part(target.part).short}! ${hit.length ? `${hit.length} device(s) fried.` : 'Lucky — nothing damaged.'}`, hit.length ? 'critical' : 'warn', { compId: target.id });
  if (hit.length) {
    const cost = 0;
    g.popup({ kind: 'incident', severity: 'bad', title: '⚡ Lightning surge damage', body: [`A nearby strike induced a surge of thousands of volts on your wiring. It destroyed: ${hit.map((h) => part(h.part).short).join(', ')}.`, hasRod ? 'Your system is grounded, which helped, but without a surge protective device the spike still passed through the electronics.' : 'With no ground rod and no surge protector, the surge had nowhere to go but through your electronics.', 'Fix: a ground rod + an SPD at the panel. Then replace the damaged parts.'], concept: 'lightning-spd', cost });
  }
}

export function rollEvent(g: Game) {
  const pool = g.ch.events.map((id) => EVENTS[id]).filter((e) => e && (!e.ok || e.ok(g)));
  const total = pool.reduce((a, e) => a + e.weight, 0);
  let r = Math.random() * total;
  for (const e of pool) {
    r -= e.weight;
    if (r <= 0) {
      e.run(g);
      return;
    }
  }
}

/** Scheduled things that must happen at a time (maintenance windows, price resets). */
export function tickScheduled(g: Game) {
  const f = g.s.flags;
  if (f.maintAt && g.s.t >= (f.maintAt as number) && !f.maintActive) {
    f.maintActive = true;
    f.maintEnd = g.s.t + 120;
    for (const inv of g.ofModel('inverter')) inv.st.fault = 'Scheduled maintenance';
    g.log('🛠 Inverter offline for scheduled maintenance (2 h).', 'warn');
  }
  if (f.maintActive && g.s.t >= (f.maintEnd as number)) {
    for (const inv of g.ofModel('inverter')) if (inv.st.fault === 'Scheduled maintenance') inv.st.fault = null;
    f.maintActive = false;
    f.maintAt = 0;
    g.log('🛠 Maintenance finished — inverter back online.', 'good');
  }
  if (f.fuelPriceUntil && g.s.t >= (f.fuelPriceUntil as number)) {
    g.s.fuelPrice = 4;
    f.fuelPriceUntil = 0;
  }
  if (f.stormAt && g.s.t >= (f.stormAt as number)) {
    f.stormAt = 0;
    startStorm(g, 4);
  }
}
