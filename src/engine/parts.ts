import type { PartDef, Role, TerminalDef } from './types';

const T = (id: string, label: string, role: Role, dx: number, dy: number, extra: Partial<TerminalDef> = {}): TerminalDef => ({
  id,
  label,
  role,
  dx,
  dy,
  ...extra,
});

const acLoadTerms = (w: number) => [
  T('L', 'L', 'line', -w / 2 - 0.05, -0.3, { hint: 'Hot (black)' }),
  T('N', 'N', 'neutral', -w / 2 - 0.05, 0, { hint: 'Neutral (white)' }),
  T('G', '⏚', 'ground', -w / 2 - 0.05, 0.3, { hint: 'Equipment ground (green) — bonds the metal case' }),
];

export const PARTS: PartDef[] = [
  // ───────────── Storage ─────────────
  {
    id: 'bat12-50', name: '12V Lead-Acid Battery 50Ah', short: '12V 50Ah', category: 'Storage', cost: 110, w: 1.4, h: 0.9,
    terminals: [T('pos', '+', 'pos', 0.45, -0.5, { hint: 'Positive post (red)' }), T('neg', '−', 'neg', -0.45, -0.5, { hint: 'Negative post (black)' })],
    desc: 'A flooded deep-cycle battery. Stores 600 Wh. Lead-acid lasts longest if you rarely drain it below 50%. No built-in protection: a short circuit here can deliver hundreds of amps.',
    model: 'battery', params: { vNom: 12, ah: 50, rint: 0.012, chem: 'la' }, icon: 'battery', specs: [['Nominal', '12 V'], ['Capacity', '50 Ah (600 Wh)'], ['Usable (50% DoD)', '300 Wh'], ['Short-circuit current', '~1000 A']],
    jobMin: 20, concept: 'battery-capacity',
  },
  {
    id: 'bat12-100', name: '12V Lead-Acid Battery 100Ah', short: '12V 100Ah', category: 'Storage', cost: 210, w: 1.7, h: 1.0,
    terminals: [T('pos', '+', 'pos', 0.55, -0.55, { hint: 'Positive post (red)' }), T('neg', '−', 'neg', -0.55, -0.55, { hint: 'Negative post (black)' })],
    desc: 'A bigger flooded deep-cycle battery: 1.2 kWh. Needs its water topped up now and then.',
    model: 'battery', params: { vNom: 12, ah: 100, rint: 0.008, chem: 'la' }, icon: 'battery', specs: [['Nominal', '12 V'], ['Capacity', '100 Ah (1200 Wh)'], ['Usable (50% DoD)', '600 Wh']],
    jobMin: 25, concept: 'battery-capacity',
  },
  {
    id: 'bat12-lfp', name: '12.8V LiFePO4 Battery 100Ah', short: 'LiFePO4 100Ah', category: 'Storage', cost: 520, w: 1.6, h: 0.9,
    terminals: [T('pos', '+', 'pos', 0.5, -0.5, { hint: 'Positive post (red)' }), T('neg', '−', 'neg', -0.5, -0.5, { hint: 'Negative post (black)' })],
    desc: 'Lithium iron phosphate with a built-in Battery Management System (BMS) that disconnects it before over-charge, over-discharge or a dead short. 95% round-trip efficiency vs ~80% for lead-acid.',
    model: 'battery', params: { vNom: 12.8, ah: 100, rint: 0.005, chem: 'lfp', bmsMaxA: 150 }, icon: 'battery', color: '#3b82f6',
    specs: [['Nominal', '12.8 V'], ['Capacity', '100 Ah (1280 Wh)'], ['Usable (90% DoD)', '1150 Wh'], ['BMS limit', '150 A']],
    jobMin: 20, unlockCost: 400, concept: 'depth-of-discharge',
  },
  {
    id: 'bat48-lfp', name: '48V LiFePO4 Rack 100Ah', short: '48V 4.8kWh', category: 'Storage', cost: 1900, w: 2.0, h: 1.4,
    terminals: [T('pos', '+', 'pos', 0.6, -0.75, { hint: 'Positive (red)' }), T('neg', '−', 'neg', -0.6, -0.75, { hint: 'Negative (black)' })],
    desc: 'Server-rack lithium battery with BMS. 4.8 kWh. Higher voltage means one quarter of the current of a 12V system for the same power — thinner cables, less loss.',
    model: 'battery', params: { vNom: 51.2, ah: 100, rint: 0.02, chem: 'lfp', bmsMaxA: 120 }, icon: 'battery', color: '#3b82f6',
    specs: [['Nominal', '51.2 V'], ['Capacity', '100 Ah (5.1 kWh)'], ['BMS limit', '120 A']],
    jobMin: 40, concept: 'series-parallel-batteries',
  },

  // ───────────── Sources ─────────────
  {
    id: 'pv100', name: 'Solar Panel 100W (12V class)', short: 'PV 100W', category: 'Sources', cost: 140, w: 3.5, h: 2.0,
    terminals: [T('pos', '+', 'pos', 1.0, 1.05, { hint: 'PV positive' }), T('neg', '−', 'neg', 0.5, 1.05, { hint: 'PV negative' }), T('G', '⏚', 'ground', -1.5, 1.05, { hint: 'Frame ground (NEC 690.43)' })],
    desc: 'Photovoltaic module. Behaves like a current source: about 6 A in full sun, almost regardless of load, until the voltage reaches its ~18 V "knee". Must be outdoors in the sun; shade kills output.',
    model: 'pv', params: { voc: 22.0, vmp: 18.0, imp: 5.56, isc: 6.0 }, icon: 'pv', outdoor: 'required', chassis: true,
    specs: [['Pmax', '100 W'], ['Vmp / Imp', '18.0 V / 5.56 A'], ['Voc / Isc', '22.0 V / 6.0 A'], ['Temp coeff Voc', '−0.3 %/°C']],
    jobMin: 45, concept: 'solar-pv',
  },
  {
    id: 'pv200', name: 'Solar Panel 200W (12V class)', short: 'PV 200W', category: 'Sources', cost: 230, w: 5.2, h: 2.6,
    terminals: [T('pos', '+', 'pos', 1.6, 1.35, { hint: 'PV positive' }), T('neg', '−', 'neg', 1.0, 1.35, { hint: 'PV negative' }), T('G', '⏚', 'ground', -2.2, 1.35, { hint: 'Frame ground (NEC 690.43)' })],
    desc: 'A larger "12 V class" module (~19 V at max power). For a 24 V battery an MPPT controller needs more input voltage than the battery, so wire two of these in SERIES (voltages add: ~38 V). Keep it out of tree shade.',
    model: 'pv', params: { voc: 23.0, vmp: 19.0, imp: 10.5, isc: 11.2 }, icon: 'pv', outdoor: 'required', chassis: true,
    specs: [['Pmax', '200 W'], ['Vmp / Imp', '19.0 V / 10.5 A'], ['Voc / Isc', '23.0 V / 11.2 A'], ['Voc at −10°C', '≈ 25.4 V']],
    jobMin: 50, concept: 'solar-pv',
  },
  {
    id: 'pv400', name: 'Solar Panel 400W', short: 'PV 400W', category: 'Sources', cost: 320, w: 6.5, h: 3.4,
    terminals: [T('pos', '+', 'pos', 2.4, 1.75, { hint: 'PV positive' }), T('neg', '−', 'neg', 1.8, 1.75, { hint: 'PV negative' }), T('G', '⏚', 'ground', -3.0, 1.75, { hint: 'Frame ground (NEC 690.43)' })],
    desc: 'Full-size module for 48V systems. Wire several in series to build voltage — but check the coldest-morning open-circuit voltage against your controller limit (NEC 690.7).',
    model: 'pv', params: { voc: 49.5, vmp: 41.0, imp: 9.76, isc: 10.4 }, icon: 'pv', outdoor: 'required', chassis: true,
    specs: [['Pmax', '400 W'], ['Vmp / Imp', '41.0 V / 9.76 A'], ['Voc / Isc', '49.5 V / 10.4 A'], ['Voc at −10°C', '≈ 54.7 V']],
    jobMin: 60, concept: 'pv-cold-voltage',
  },
  {
    id: 'charger12', name: 'Shore-Power Battery Charger 12V 10A', short: 'Charger 10A', category: 'Sources', cost: 60, w: 1.0, h: 0.8,
    terminals: [T('pos', '+', 'pos', 0.55, -0.2, { hint: 'Charger output + (to battery +)' }), T('neg', '−', 'neg', 0.55, 0.2, { hint: 'Charger output − (to battery −)' })],
    desc: "Plugs into the neighbour's outlet (you pay $0.15/kWh) and pushes up to 10 A into a battery. Smart: it only charges when it sees a battery, and tapers off as the battery fills.",
    model: 'charger', params: { vSys: 12, iMax: 10, eff: 0.85 }, icon: 'charger',
    specs: [['Output', '14.4 V, 10 A max'], ['Efficiency', '85%'], ['Energy cost', '$0.15/kWh']],
    jobMin: 10, concept: 'energy',
  },
  {
    id: 'genset7k', name: 'Standby Generator 7 kW (120/240V)', short: 'Generator', category: 'Sources', cost: 4200, w: 4.0, h: 2.4,
    terminals: [T('L1', 'L1', 'line', 2.05, -0.6, { hint: 'Leg 1 (black)' }), T('N', 'N', 'neutral', 2.05, -0.2, { hint: 'Neutral (white)' }), T('L2', 'L2', 'line2', 2.05, 0.2, { hint: 'Leg 2 (red)' }), T('G', '⏚', 'ground', 2.05, 0.6, { hint: 'Frame ground' })],
    desc: 'A diesel engine spinning an alternator: magnets sweep past copper coils and induce voltage (Faraday). Burns ~0.35 gal/h at half load (~0.55 at full). Needs service every 100 run-hours. Never indoors (carbon monoxide). Start it through a transfer switch, never straight onto a live bus.',
    model: 'genset', params: { pRated: 7000, vAc: 120 }, icon: 'genset', outdoor: 'required', chassis: true,
    specs: [['Rated', '7000 W'], ['Output', '120/240 V split-phase'], ['Fuel', '≈0.15 + 0.06/kW gal/h'], ['Tank', '30 gal'], ['Service', 'every 100 h']],
    jobMin: 180, concept: 'generator-alternator',
  },

  // ───────────── Conversion ─────────────
  {
    id: 'cc-pwm', name: 'PWM Charge Controller 12V 20A', short: 'PWM 20A', category: 'Conversion', cost: 35, w: 1.2, h: 1.4,
    terminals: [
      T('pvp', 'PV+', 'pos', -0.65, -0.45, { hint: 'From solar +' }), T('pvn', 'PV−', 'neg', -0.65, -0.15, { hint: 'From solar −' }),
      T('bp', 'B+', 'pos', 0.65, -0.45, { hint: 'To battery + (via fuse)' }), T('bn', 'B−', 'neg', 0.65, -0.15, { hint: 'To battery −' }),
      T('G', '⏚', 'ground', 0, 0.75, { hint: 'Chassis ground' }),
    ],
    desc: 'Cheap controller: it simply connects the panel to the battery and switches off when full. That drags the panel down to battery voltage (~13 V) instead of its best ~18 V — wasting a quarter of your solar. Max PV input 30 V.',
    model: 'cc', params: { type: 'pwm', vSys: 12, iMax: 20, vPvMax: 30, eff: 0.98 }, icon: 'cc',
    specs: [['System', '12 V'], ['Max charge', '20 A'], ['Max PV Voc', '30 V'], ['Install order', 'Battery FIRST, then PV']],
    jobMin: 30, concept: 'charge-controller',
  },
  {
    id: 'cc-mppt30', name: 'MPPT Charge Controller 30A (12/24V)', short: 'MPPT 30A', category: 'Conversion', cost: 240, w: 1.3, h: 1.6,
    terminals: [
      T('pvp', 'PV+', 'pos', -0.7, -0.5, { hint: 'From solar +' }), T('pvn', 'PV−', 'neg', -0.7, -0.15, { hint: 'From solar −' }),
      T('bp', 'B+', 'pos', 0.7, -0.5, { hint: 'To battery + (via fuse)' }), T('bn', 'B−', 'neg', 0.7, -0.15, { hint: 'To battery −' }),
      T('G', '⏚', 'ground', 0, 0.85, { hint: 'Chassis ground' }),
    ],
    desc: 'Maximum Power Point Tracking: hunts for the panel voltage that gives the most watts and converts the extra voltage into extra charging current. 97% efficient. Max PV input 100 V. Auto-detects 12 V or 24 V battery — so connect the battery FIRST.',
    model: 'cc', params: { type: 'mppt', vSys: 0, iMax: 30, vPvMax: 100, eff: 0.97 }, icon: 'cc', color: '#0ea5e9',
    specs: [['System', '12/24 V auto'], ['Max charge', '30 A'], ['Max PV Voc', '100 V'], ['Install order', 'Battery FIRST, then PV']],
    jobMin: 30, unlockCost: 300, concept: 'mppt-vs-pwm',
  },
  {
    id: 'cc-mppt60', name: 'MPPT Charge Controller 60A (48V)', short: 'MPPT 60A', category: 'Conversion', cost: 650, w: 1.6, h: 2.0,
    terminals: [
      T('pvp', 'PV+', 'pos', -0.85, -0.6, { hint: 'From PV array +' }), T('pvn', 'PV−', 'neg', -0.85, -0.2, { hint: 'From PV array −' }),
      T('bp', 'B+', 'pos', 0.85, -0.6, { hint: 'To battery + (via fuse/breaker)' }), T('bn', 'B−', 'neg', 0.85, -0.2, { hint: 'To battery −' }),
      T('G', '⏚', 'ground', 0, 1.05, { hint: 'Chassis ground' }),
    ],
    desc: '48 V MPPT controller. Absolute max PV input 150 V — exceed it on a cold morning and it is destroyed.',
    model: 'cc', params: { type: 'mppt', vSys: 48, iMax: 60, vPvMax: 150, eff: 0.97 }, icon: 'cc', color: '#0ea5e9',
    specs: [['System', '48 V'], ['Max charge', '60 A (≈3 kW)'], ['Max PV Voc', '150 V (cold-corrected!)']],
    jobMin: 45, concept: 'pv-cold-voltage',
  },
  {
    id: 'inv1000', name: 'Inverter 12V→120V 1000W (modified sine)', short: 'Inverter 1kW', category: 'Conversion', cost: 140, w: 2.0, h: 1.2,
    terminals: [
      T('dcp', 'DC+', 'pos', -1.05, -0.3, { hint: 'From battery + (fused!)' }), T('dcn', 'DC−', 'neg', -1.05, 0.3, { hint: 'From battery −' }),
      T('L', 'L', 'line', 1.05, -0.35, { hint: 'AC hot out' }), T('N', 'N', 'neutral', 1.05, 0, { hint: 'AC neutral out' }), T('G', '⏚', 'ground', 1.05, 0.35, { hint: 'Chassis ground' }),
    ],
    desc: 'Turns 12 V DC into 120 V AC by switching transistors back and forth. 1000 W continuous, 2000 W surge. 85% efficient and draws 12 W just being on. Modified-sine output makes motors run hot.',
    model: 'inverter', params: { vDc: 12, pRated: 1000, eff: 0.85, idle: 12, msw: true }, icon: 'inverter', chassis: true,
    specs: [['Input', '12 V DC (10.5–15.5 V)'], ['Output', '120 V AC 60 Hz'], ['Continuous / surge', '1000 / 2000 W'], ['Efficiency', '85%'], ['Idle draw', '12 W']],
    jobMin: 40, concept: 'inverter',
  },
  {
    id: 'inv2000', name: 'Inverter 12V→120V 2000W (pure sine)', short: 'Inverter 2kW', category: 'Conversion', cost: 380, w: 2.2, h: 1.3,
    terminals: [
      T('dcp', 'DC+', 'pos', -1.15, -0.3, { hint: 'From battery + (fused!)' }), T('dcn', 'DC−', 'neg', -1.15, 0.3, { hint: 'From battery −' }),
      T('L', 'L', 'line', 1.15, -0.35, { hint: 'AC hot out' }), T('N', 'N', 'neutral', 1.15, 0, { hint: 'AC neutral out' }), T('G', '⏚', 'ground', 1.15, 0.35, { hint: 'Chassis ground' }),
    ],
    desc: 'Clean sine-wave output like the utility. 2000 W continuous, 4000 W surge — enough to start a well pump. 92% efficient, 18 W idle.',
    model: 'inverter', params: { vDc: 12, pRated: 2000, eff: 0.92, idle: 18, msw: false }, icon: 'inverter', color: '#0ea5e9', chassis: true,
    specs: [['Input', '12 V DC'], ['Output', '120 V AC pure sine'], ['Continuous / surge', '2000 / 4000 W'], ['Efficiency', '92%'], ['Idle draw', '18 W']],
    jobMin: 40, unlockCost: 350, concept: 'inverter-idle',
  },
  {
    id: 'inv2000-24', name: 'Inverter 24V→120V 2000W (pure sine)', short: 'Inverter 24V', category: 'Conversion', cost: 420, w: 2.2, h: 1.3,
    terminals: [
      T('dcp', 'DC+', 'pos', -1.15, -0.3, { hint: 'From 24 V battery + (fused!)' }), T('dcn', 'DC−', 'neg', -1.15, 0.3, { hint: 'From 24 V battery −' }),
      T('L', 'L', 'line', 1.15, -0.35, { hint: 'AC hot out' }), T('N', 'N', 'neutral', 1.15, 0, { hint: 'AC neutral out' }), T('G', '⏚', 'ground', 1.15, 0.35, { hint: 'Chassis ground' }),
    ],
    desc: 'Needs a 24 V battery bank (two 12 V batteries in series). Half the current of a 12 V inverter for the same power — so smaller cables and less loss. 2000 W continuous, 4000 W surge (enough for a well pump), 93% efficient, 20 W idle.',
    model: 'inverter', params: { vDc: 24, pRated: 2000, eff: 0.93, idle: 20, msw: false }, icon: 'inverter', color: '#0ea5e9', chassis: true,
    specs: [['Input', '24 V DC (21–31 V)'], ['Output', '120 V AC pure sine'], ['Continuous / surge', '2000 / 4000 W'], ['Efficiency', '93%'], ['Idle draw', '20 W']],
    jobMin: 40, concept: 'inverter',
  },
  {
    id: 'inv6000', name: 'Inverter 48V→120/240V 8000W (split-phase)', short: 'Inverter 8kW', category: 'Conversion', cost: 2600, w: 2.6, h: 1.8,
    terminals: [
      T('dcp', 'DC+', 'pos', -1.35, -0.3, { hint: 'From 48V battery + (fused)' }), T('dcn', 'DC−', 'neg', -1.35, 0.3, { hint: 'From 48V battery −' }),
      T('L1', 'L1', 'line', 1.35, -0.6, { hint: 'Leg 1 (black)' }), T('N', 'N', 'neutral', 1.35, -0.2, { hint: 'Neutral (white)' }),
      T('L2', 'L2', 'line2', 1.35, 0.2, { hint: 'Leg 2 (red)' }), T('G', '⏚', 'ground', 1.35, 0.6, { hint: 'Chassis ground' }),
    ],
    desc: 'Makes two 120 V legs 180° apart: 120 V from either leg to neutral, 240 V leg-to-leg, exactly like a utility service. 8000 W continuous, 16000 W surge. 94% efficient, 40 W idle.',
    model: 'inverter', params: { vDc: 48, pRated: 8000, eff: 0.94, idle: 40, split: true }, icon: 'inverter', color: '#0ea5e9', chassis: true,
    specs: [['Input', '48 V DC'], ['Output', '120/240 V split-phase'], ['Continuous / surge', '8000 / 16000 W'], ['Efficiency', '94%'], ['Idle draw', '40 W']],
    jobMin: 60, concept: 'split-phase',
  },

  // ───────────── Protection & switching ─────────────
  {
    id: 'fuse', name: 'Inline Fuse Holder', short: 'Fuse', category: 'Protection', cost: 8, w: 0.7, h: 0.35,
    terminals: [T('a', '•', 'pass', -0.42, 0), T('b', '•', 'pass', 0.42, 0)],
    desc: 'A thin strip of metal that melts when too much current flows, opening the circuit before the WIRE overheats. Size it no bigger than the wire can safely carry. Pulling the fuse is also a way to isolate a circuit.',
    model: 'fuse', params: { kind: 'blade', aic: 1000 }, icon: 'fuse', ratings: [3, 5, 7, 10, 15, 20, 25, 30, 40, 60], defaultRating: 10,
    specs: [['Ratings', '3–60 A'], ['Interrupt rating', '1 kA at 32 V'], ['Replacement fuse', '$3']],
    jobMin: 10, concept: 'fuses',
  },
  {
    id: 'fuse-t', name: 'Class-T Battery Fuse', short: 'Class T', category: 'Protection', cost: 45, w: 1.0, h: 0.5,
    terminals: [T('a', '•', 'pass', -0.57, 0), T('b', '•', 'pass', 0.57, 0)],
    desc: 'Heavy fuse for battery-to-inverter cables. Can interrupt the enormous current of a battery short circuit (20,000 A interrupt rating). Mount it right at the battery.',
    model: 'fuse', params: { kind: 'classT', aic: 20000 }, icon: 'fuse', color: '#f59e0b', ratings: [60, 100, 125, 150, 200, 225, 250, 300], defaultRating: 150,
    specs: [['Ratings', '60–300 A'], ['Interrupt rating', '20 kA'], ['Replacement fuse', '$30']],
    jobMin: 15, concept: 'fuses',
  },
  {
    id: 'breaker-dc', name: 'DC Circuit Breaker', short: 'DC Breaker', category: 'Protection', cost: 35, w: 0.6, h: 0.9,
    terminals: [T('a', '•', 'pass', 0, -0.5), T('b', '•', 'pass', 0, 0.5)],
    desc: 'Like a fuse, but resettable, and doubles as a switch you can lock open. Trips on overload (thermal) or instantly on a short (magnetic).',
    model: 'breaker', params: { aic: 10000 }, icon: 'breaker', ratings: [10, 15, 20, 30, 40, 50, 60, 80, 100, 125, 150, 175, 200, 225, 250], defaultRating: 60,
    specs: [['Ratings', '10–250 A'], ['Interrupt rating', '10 kA'], ['Trip', 'thermal + magnetic'], ['Lockable', 'yes']],
    jobMin: 15, concept: 'breakers-panels',
  },
  {
    id: 'disconnect', name: 'Disconnect Switch (lockable)', short: 'Disconnect', category: 'Protection', cost: 60, w: 0.9, h: 1.1,
    terminals: [T('a', '•', 'pass', 0, -0.6), T('b', '•', 'pass', 0, 0.6)],
    desc: 'A heavy-duty switch that visibly opens a circuit and takes a padlock. This is how you lock out energy before anyone touches the wires (OSHA 1910.147).',
    model: 'switch', params: { iMax: 100 }, icon: 'disconnect',
    options: [{ key: 'iMax', label: 'Current rating', values: [100, 250], fmt: (v: number) => `${v} A`, costs: [60, 180], help: 'It must carry the full current of the circuit it switches. Above about 1.5 × its rating the contacts overheat and burn.' }],
    variant: (q) => ({ name: `Disconnect Switch ${q.iMax}A (lockable)`, short: 'Disconnect', specs: [['Rating', `${q.iMax} A`], ['Lockable', 'yes']] }),
    specs: [['Rating', '100 A'], ['Lockable', 'yes']],
    jobMin: 20, concept: 'lockout-tagout',
  },
  {
    id: 'switch', name: 'Toggle Switch 15A', short: 'Switch', category: 'Protection', cost: 6, w: 0.6, h: 0.5,
    terminals: [T('a', '•', 'pass', -0.35, 0), T('b', '•', 'pass', 0.35, 0)],
    desc: 'Opens or closes a circuit. Put it in the positive (hot) wire so that when it is off, the load is truly dead (NEC 404.2(B)).',
    model: 'switch', params: { iMax: 15 }, icon: 'switch',
    specs: [['Rating', '15 A']],
    jobMin: 10, concept: 'switch-hot-leg',
  },
  {
    id: 'panel120', name: 'AC Load Center 120V (4 circuits)', short: 'AC Panel', category: 'Protection', cost: 140, w: 1.6, h: 2.4,
    terminals: [
      T('L', 'LINE', 'line', -0.85, -1.0, { hint: 'Hot in from the inverter' }),
      T('N', 'N bar', 'neutral', -0.85, 0.2, { multi: true, hint: 'Neutral bar (white wires)' }),
      T('G', 'G bar', 'ground', -0.85, 1.0, { multi: true, hint: 'Ground bar (green/bare wires)' }),
      T('b1', '1', 'line', 0.85, -0.9, { hint: 'Branch circuit 1 hot' }), T('b2', '2', 'line', 0.85, -0.45, { hint: 'Branch circuit 2 hot' }),
      T('b3', '3', 'line', 0.85, 0.0, { hint: 'Branch circuit 3 hot' }), T('b4', '4', 'line', 0.85, 0.45, { hint: 'Branch circuit 4 hot' }),
    ],
    desc: 'The breaker box. A 60 A main breaker feeds a bus; each branch breaker protects one circuit. The neutral and ground bars are separate — join them with the main bonding jumper only if this is the ONE bonding point of the system.',
    model: 'panel120', params: {}, icon: 'panel', chassis: true, ratings: [15, 20, 30],
    specs: [['Main', '60 A'], ['Branches', '4 × (15/20/30 A)'], ['Bonding jumper', 'selectable']],
    jobMin: 60, concept: 'breakers-panels',
  },
  {
    id: 'dist240', name: 'Distribution Panel 120/240V (3 feeders)', short: 'Dist. Panel', category: 'Protection', cost: 650, w: 2.4, h: 3.0,
    terminals: [
      T('L1', 'L1', 'line', -1.25, -1.2, { hint: 'Leg 1 in' }), T('L2', 'L2', 'line2', -1.25, -0.8, { hint: 'Leg 2 in' }),
      T('N', 'N bar', 'neutral', -1.25, 0.5, { multi: true, hint: 'Neutral bar' }), T('G', 'G bar', 'ground', -1.25, 1.2, { multi: true, hint: 'Ground bar' }),
      T('f1a', 'F1-L1', 'line', 1.25, -1.2), T('f1b', 'F1-L2', 'line2', 1.25, -0.9),
      T('f2a', 'F2-L1', 'line', 1.25, -0.3), T('f2b', 'F2-L2', 'line2', 1.25, 0.0),
      T('f3a', 'F3-L1', 'line', 1.25, 0.6), T('f3b', 'F3-L2', 'line2', 1.25, 0.9),
    ],
    desc: 'Splits the powerhouse output into three 2-pole feeder breakers, one per street circuit. Each feeder carries L1, L2 (and you add a neutral from the N bar).',
    model: 'dist240', params: {}, icon: 'panel', chassis: true, ratings: [30, 40, 50, 60, 70, 100],
    specs: [['Main', '200 A 2-pole'], ['Feeders', '3 × 2-pole (30–100 A)'], ['Bonding jumper', 'selectable']],
    jobMin: 120, concept: 'split-phase',
  },
  {
    id: 'ats', name: 'Automatic Transfer Switch 200A', short: 'ATS', category: 'Protection', cost: 900, w: 2.0, h: 2.0,
    terminals: [
      T('nL1', 'N-L1', 'line', -1.05, -0.6, { hint: 'Normal source leg 1 (inverter)' }), T('nL2', 'N-L2', 'line2', -1.05, -0.3, { hint: 'Normal source leg 2' }),
      T('eL1', 'E-L1', 'line', -1.05, 0.3, { hint: 'Emergency source leg 1 (generator)' }), T('eL2', 'E-L2', 'line2', -1.05, 0.6, { hint: 'Emergency source leg 2' }),
      T('oL1', 'OUT-L1', 'line', 1.05, -0.3, { hint: 'To load leg 1' }), T('oL2', 'OUT-L2', 'line2', 1.05, 0.0, { hint: 'To load leg 2' }),
      T('G', '⏚', 'ground', 0, 1.05, { hint: 'Chassis ground' }),
    ],
    desc: 'Connects the loads to EITHER the normal source OR the generator — never both (NEC 702.5). When normal power fails it starts the generator and transfers; when power returns it transfers back. Solid neutral: tie all neutrals together at the panel.',
    model: 'ats', params: {}, icon: 'ats', chassis: true,
    specs: [['Rating', '200 A'], ['Neutral', 'solid (not switched)'], ['Transfer delay', '0.5 min']],
    jobMin: 90, concept: 'transfer-switch',
  },
  {
    id: 'spd', name: 'Surge Protective Device (120V)', short: 'SPD', category: 'Protection', cost: 90, w: 0.8, h: 0.8,
    terminals: [T('L', 'L', 'line', -0.45, -0.2), T('N', 'N', 'neutral', -0.45, 0.15), T('G', '⏚', 'ground', 0.45, 0)],
    desc: 'Clamps lightning and switching surges between the hot, neutral and ground conductors at the panel, so the spike bypasses your equipment. Its ground lead must be short and tied into the bonded panel ground. This one is for AC panels; a DC or PV circuit needs a DC-rated SPD (NEC 690.35). Required for dwelling services by NEC 230.67.',
    model: 'spd', params: {}, icon: 'spd', unlockCost: 120,
    specs: [['Type', '2'], ['Protects', 'everything on the same AC system']],
    jobMin: 15, concept: 'lightning-spd',
  },
  {
    id: 'spd240', name: 'Surge Protective Device (120/240V)', short: 'SPD 240', category: 'Protection', cost: 140, w: 0.9, h: 1.0,
    terminals: [T('L1', 'L1', 'line', -0.5, -0.3), T('L2', 'L2', 'line2', -0.5, 0.0), T('N', 'N', 'neutral', -0.5, 0.3), T('G', '⏚', 'ground', 0.5, 0)],
    desc: 'Split-phase surge protector for the distribution panel.',
    model: 'spd', params: {}, icon: 'spd',
    specs: [['Type', '2'], ['Protects', 'everything on the same AC system']],
    jobMin: 15, concept: 'lightning-spd',
  },

  // ───────────── Grounding & distribution hardware ─────────────
  {
    id: 'rod', name: 'Ground Rod (8 ft copper-clad)', short: 'Ground rod', category: 'Grounding', cost: 25, w: 0.6, h: 0.6,
    terminals: [T('G', '⏚', 'ground', 0, 0, { multi: true, hint: 'Grounding electrode' })],
    desc: 'Driven 8 ft into the soil. Ties your system to the earth (about 25 Ω) to bleed off lightning and static. It is NOT what trips a breaker in a fault — the green equipment-ground wire back to the bond does that.',
    model: 'rod', params: { ohms: 25 }, icon: 'rod', outdoor: 'required',
    specs: [['Resistance to earth', '≈25 Ω (NEC 250.53)']],
    jobMin: 30, concept: 'grounding',
  },
  {
    id: 'bus-pos', name: 'Positive Bus Bar', short: '+ Bus', category: 'Grounding', cost: 12, w: 1.2, h: 0.3,
    terminals: [T('j', '+BUS', 'pos', 0, 0, { multi: true, hint: 'Many conductors allowed' })],
    desc: 'A copper bar rated for many lugs. Use it instead of stacking three or more wires on one terminal (NEC 110.14(A)).',
    model: 'bus', params: {}, icon: 'bus', color: '#dc2626', specs: [['Lugs', 'unlimited']], jobMin: 10, concept: 'series-parallel-loads',
  },
  {
    id: 'bus-neg', name: 'Negative Bus Bar', short: '− Bus', category: 'Grounding', cost: 12, w: 1.2, h: 0.3,
    terminals: [T('j', '−BUS', 'neg', 0, 0, { multi: true, hint: 'Many conductors allowed' })],
    desc: 'Common negative bar for parallel loads.',
    model: 'bus', params: {}, icon: 'bus', color: '#111827', specs: [['Lugs', 'unlimited']], jobMin: 10, concept: 'series-parallel-loads',
  },
  {
    id: 'bus-gnd', name: 'Ground Bus Bar', short: 'G Bus', category: 'Grounding', cost: 12, w: 1.2, h: 0.3,
    terminals: [T('j', '⏚BUS', 'ground', 0, 0, { multi: true, hint: 'Equipment grounding bar' })],
    desc: 'Collects green equipment-grounding conductors.',
    model: 'bus', params: {}, icon: 'bus', color: '#16a34a', specs: [['Lugs', 'unlimited']], jobMin: 10, concept: 'grounding',
  },

  // ───────────── Loads ─────────────
  {
    id: 'bulb12', name: '12V Incandescent Bulb 12W', short: 'Bulb 12W', category: 'Loads', cost: 4, w: 0.8, h: 0.8,
    terminals: [T('a', '•', 'pass', -0.45, 0.25), T('b', '•', 'pass', 0.45, 0.25)],
    desc: 'A filament that glows because current heats it. Works either way round. R = V²/P = 12²/12 = 12 Ω. Over-voltage burns the filament out; under-voltage makes it dim.',
    options: [{ key: 'p', label: 'Wattage', values: [5, 10, 12, 21, 25, 50], fmt: (v: number) => `${v} W`, costs: [3, 4, 4, 5, 5, 7], help: 'More watts means more light, more current (I = P ÷ V) and a faster-draining battery.' }],
    variant: (q) => ({ name: `12V Incandescent Bulb ${q.p}W`, short: `Bulb ${q.p}W`, specs: [['Rated', `12 V, ${q.p} W, ${(+q.p / 12).toFixed(2)} A`], ['Resistance (hot)', `${(144 / +q.p).toFixed(1)} Ω`]] }),
    model: 'load', params: { vNom: 12, p: 12, domain: 'any', sched: 'always', kind: 'bulb' }, icon: 'bulb',
    specs: [['Rated', '12 V, 12 W, 1 A'], ['Resistance (hot)', '12 Ω']],
    jobMin: 8, concept: 'ohms-law',
  },
  {
    id: 'led', name: 'Red LED Indicator', short: 'LED', category: 'Loads', cost: 1, w: 0.4, h: 0.4,
    terminals: [T('a', '+', 'pos', -0.28, 0, { hint: 'Anode (+, long leg)' }), T('k', '−', 'neg', 0.28, 0, { hint: 'Cathode (−, short leg)' })],
    desc: 'A diode that glows. Current flows only from + (anode) to − (cathode). It drops about 2 V and wants about 20 mA — connected straight to 12 V it would draw far too much and die. Always use a series resistor.',
    model: 'led', params: { vf: 2.0, ron: 10, iRated: 0.02, iMax: 0.05 }, icon: 'led',
    specs: [['Forward voltage', '2.0 V'], ['Rated current', '20 mA'], ['Absolute max', '50 mA']],
    jobMin: 5, concept: 'diodes-leds',
  },
  {
    id: 'r47', name: 'Resistor 47 Ω (½ W)', short: '47 Ω', category: 'Loads', cost: 0.5, w: 0.7, h: 0.25,
    terminals: [T('a', '•', 'pass', -0.42, 0), T('b', '•', 'pass', 0.42, 0)],
    desc: 'Limits current (I = V ÷ R). Choose its resistance and its power rating: if the heat it must shed (I² × R) exceeds the rating, it cooks.',
    options: [
      { key: 'r', label: 'Resistance', values: [10, 22, 47, 100, 220, 470, 1000, 2200, 4700, 10000], fmt: (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)} kΩ` : `${v} Ω`), help: 'Higher resistance lets less current through (I = V ÷ R).' },
      { key: 'pMax', label: 'Power rating', values: [0.25, 0.5, 1, 2, 5], fmt: (v: number) => `${v} W`, costs: [0.3, 0.5, 0.8, 1.5, 3], help: 'How much heat it can shed. It must exceed I² × R, or it burns.' },
    ],
    variant: (q) => { const ohm = ((v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)} kΩ` : `${v} Ω`))(q.r as number); return { name: `Resistor ${ohm} (${q.pMax} W)`, short: ohm, specs: [['Resistance', ohm], ['Power rating', `${q.pMax} W`]] }; },
    hidden: true, model: 'resistor', params: { r: 47, pMax: 0.5 }, icon: 'resistor', specs: [['Resistance', '47 Ω'], ['Power rating', '0.5 W']], jobMin: 5, concept: 'current-limiting',
  },
  {
    id: 'r470', name: 'Resistor (choose ohms & watts)', short: 'Resistor', category: 'Loads', cost: 0.5, w: 0.7, h: 0.25,
    terminals: [T('a', '•', 'pass', -0.42, 0), T('b', '•', 'pass', 0.42, 0)],
    desc: 'Limits current (I = V ÷ R). Choose its resistance and its power rating: if the heat it must shed (I² × R) exceeds the rating, it cooks.',
    options: [
      { key: 'r', label: 'Resistance', values: [10, 22, 47, 100, 220, 470, 1000, 2200, 4700, 10000], fmt: (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)} kΩ` : `${v} Ω`), help: 'Higher resistance lets less current through (I = V ÷ R).' },
      { key: 'pMax', label: 'Power rating', values: [0.25, 0.5, 1, 2, 5], fmt: (v: number) => `${v} W`, costs: [0.3, 0.5, 0.8, 1.5, 3], help: 'How much heat it can shed. It must exceed I² × R, or it burns.' },
    ],
    variant: (q) => { const ohm = ((v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)} kΩ` : `${v} Ω`))(q.r as number); return { name: `Resistor ${ohm} (${q.pMax} W)`, short: ohm, specs: [['Resistance', ohm], ['Power rating', `${q.pMax} W`]] }; },
    model: 'resistor', params: { r: 470, pMax: 0.5 }, icon: 'resistor', specs: [['Resistance', '470 Ω'], ['Power rating', '0.5 W']], jobMin: 5, concept: 'current-limiting',
  },
  {
    id: 'r4k7', name: 'Resistor 4.7 kΩ (½ W)', short: '4.7 kΩ', category: 'Loads', cost: 0.5, w: 0.7, h: 0.25,
    terminals: [T('a', '•', 'pass', -0.42, 0), T('b', '•', 'pass', 0.42, 0)],
    desc: 'Limits current (I = V ÷ R). Choose its resistance and its power rating: if the heat it must shed (I² × R) exceeds the rating, it cooks.',
    options: [
      { key: 'r', label: 'Resistance', values: [10, 22, 47, 100, 220, 470, 1000, 2200, 4700, 10000], fmt: (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)} kΩ` : `${v} Ω`), help: 'Higher resistance lets less current through (I = V ÷ R).' },
      { key: 'pMax', label: 'Power rating', values: [0.25, 0.5, 1, 2, 5], fmt: (v: number) => `${v} W`, costs: [0.3, 0.5, 0.8, 1.5, 3], help: 'How much heat it can shed. It must exceed I² × R, or it burns.' },
    ],
    variant: (q) => { const ohm = ((v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)} kΩ` : `${v} Ω`))(q.r as number); return { name: `Resistor ${ohm} (${q.pMax} W)`, short: ohm, specs: [['Resistance', ohm], ['Power rating', `${q.pMax} W`]] }; },
    hidden: true, model: 'resistor', params: { r: 4700, pMax: 0.5 }, icon: 'resistor', specs: [['Resistance', '4700 Ω'], ['Power rating', '0.5 W']], jobMin: 5, concept: 'current-limiting',
  },
  {
    id: 'lightbar12', name: '12V LED Light Bar 24W', short: 'Light bar', category: 'Loads', cost: 30, w: 2.0, h: 0.5,
    terminals: [T('pos', '+', 'pos', -1.05, -0.15, { hint: 'Red lead' }), T('neg', '−', 'neg', -1.05, 0.15, { hint: 'Black lead' })],
    desc: 'Bright, efficient shop light. Has a protection diode: wire it backwards and it simply stays dark. Needs at least 10.8 V to run properly.',
    options: [{ key: 'p', label: 'Wattage', values: [12, 24, 36, 48], fmt: (v: number) => `${v} W`, costs: [20, 30, 40, 50], help: 'A brighter bar draws more current: size the wire and fuse for it.' }],
    variant: (q) => ({ name: `12V LED Light Bar ${q.p}W`, short: `Light bar ${q.p}W`, specs: [['Rated', `12 V, ${q.p} W, ${(+q.p / 12).toFixed(1)} A`], ['Runs', 'work hours 8:00–18:00']] }),
    model: 'load', params: { vNom: 12, p: 24, domain: 'dc', sched: 'work', kind: 'light', polar: 'protect' }, icon: 'lightbar',
    specs: [['Rated', '12 V, 24 W, 2 A'], ['Runs', 'work hours 8:00–18:00']],
    jobMin: 15, concept: 'series-parallel-loads',
  },
  {
    id: 'fan12', name: '12V Shop Fan 48W', short: 'Fan', category: 'Loads', cost: 45, w: 1.2, h: 1.2,
    terminals: [T('pos', '+', 'pos', -0.65, -0.2), T('neg', '−', 'neg', -0.65, 0.2)],
    desc: 'A DC motor. Reverse the polarity and it spins backwards (blowing the wrong way). Starting draws ~4× running current for a moment.',
    model: 'load', params: { vNom: 12, p: 48, domain: 'dc', sched: 'work', kind: 'motor', polar: 'reverse', inrush: 4 }, icon: 'fan',
    specs: [['Rated', '12 V, 48 W, 4 A'], ['Start surge', '≈16 A'], ['Runs', 'work hours']],
    jobMin: 15, concept: 'motor-inrush',
  },
  {
    id: 'fridge12', name: '12V Compressor Fridge 60W', short: 'DC Fridge', category: 'Loads', cost: 380, w: 1.8, h: 1.4,
    terminals: [T('pos', '+', 'pos', -0.95, -0.2), T('neg', '−', 'neg', -0.95, 0.2)],
    desc: 'Compressor runs about 40% of the time. Reverse-polarity protected. Cuts out below 10.5 V to protect itself.',
    model: 'load', params: { vNom: 12, p: 60, domain: 'dc', sched: 'fridge', kind: 'motor', polar: 'protect', inrush: 3 }, icon: 'fridge',
    specs: [['Rated', '12 V, 60 W running'], ['Duty cycle', '≈40%'], ['Energy', '≈580 Wh/day']],
    jobMin: 20, concept: 'energy',
  },
  {
    id: 'ac-lights', name: 'LED Lighting Circuit 120V 80W', short: 'Lights', category: 'Loads', cost: 60, w: 1.2, h: 0.6,
    terminals: acLoadTerms(1.2),
    desc: 'Cabin lighting. On in the evening and early morning. Plastic fixtures (no metal case).',
    model: 'load', params: { vNom: 120, p: 80, domain: 'ac', sched: 'night', kind: 'light' }, icon: 'aclight',
    specs: [['Rated', '120 V, 80 W'], ['Schedule', '17:30–23:00, 5:30–7:30']],
    jobMin: 30, concept: 'power',
  },
  {
    id: 'ac-fridge', name: 'Refrigerator 120V 150W', short: 'Fridge', category: 'Loads', cost: 700, w: 2.4, h: 2.4,
    terminals: acLoadTerms(2.4),
    desc: 'Metal case — must be grounded. The compressor motor pulls ~6× its running current for an instant when it starts.',
    model: 'load', params: { vNom: 120, p: 150, domain: 'ac', sched: 'fridge', kind: 'motor', inrush: 6 }, icon: 'fridge', chassis: true,
    specs: [['Running', '150 W (1.25 A)'], ['Start surge', '≈900 W'], ['Duty', '≈40%']],
    jobMin: 30, concept: 'motor-inrush',
  },
  {
    id: 'ac-pump', name: 'Well Pump 120V 800W', short: 'Well pump', category: 'Loads', cost: 450, w: 1.5, h: 1.5,
    terminals: acLoadTerms(1.5),
    desc: 'Fills the pressure tank for a few minutes every couple of hours. Motor start surge ~3200 W — a 1000 W inverter cannot start it.',
    model: 'load', params: { vNom: 120, p: 800, domain: 'ac', sched: 'pump', kind: 'motor', inrush: 4 }, icon: 'pump', chassis: true,
    specs: [['Running', '800 W (6.7 A)'], ['Start surge', '≈3200 W'], ['Runs', '~8 min every 2 h (6:00–22:00)']],
    jobMin: 45, concept: 'motor-inrush',
  },
  {
    id: 'ac-micro', name: 'Microwave 120V 1200W', short: 'Microwave', category: 'Loads', cost: 150, w: 1.8, h: 1.2,
    terminals: acLoadTerms(1.8),
    desc: 'Short bursts of heavy load at mealtimes. Metal case.',
    model: 'load', params: { vNom: 120, p: 1200, domain: 'ac', sched: 'meals', kind: 'appliance' }, icon: 'microwave', chassis: true,
    specs: [['Rated', '1200 W (10 A)'], ['Runs', 'meals: 7:00, 12:00, 18:00']],
    jobMin: 20, concept: 'peak-demand',
  },
  {
    id: 'ac-tv', name: 'TV & Electronics 120V 120W', short: 'TV', category: 'Loads', cost: 300, w: 2.0, h: 0.6,
    terminals: acLoadTerms(2.0),
    desc: 'Evening entertainment. Sensitive electronics: hates surges and low voltage.',
    model: 'load', params: { vNom: 120, p: 120, domain: 'ac', sched: 'evening', kind: 'electronics' }, icon: 'tv',
    specs: [['Rated', '120 W'], ['Runs', '17:00–23:00']],
    jobMin: 20, concept: 'lightning-spd',
  },
  {
    id: 'ac-heater', name: 'Space Heater 120V 1500W', short: 'Heater', category: 'Loads', cost: 40, w: 1.2, h: 0.8,
    terminals: acLoadTerms(1.2),
    desc: 'Pure resistance: 1500 W, 12.5 A — a continuous load that needs a 20 A circuit (125% rule).',
    model: 'load', params: { vNom: 120, p: 1500, domain: 'ac', sched: 'always', kind: 'heater' }, icon: 'heater', chassis: true,
    specs: [['Rated', '1500 W (12.5 A)'], ['Continuous', 'yes → 15.6 A circuit min']],
    jobMin: 10, concept: 'continuous-load',
  },

  // ───────────── Customers (pre-placed) ─────────────
  {
    id: 'house', name: 'Customer House (120/240V service)', short: 'House', category: 'Customers', cost: 0, w: 26, h: 20,
    terminals: [
      T('L1', 'L1', 'line', -13.4, 5.0, { hint: 'Service leg 1' }), T('N', 'N', 'neutral', -13.4, 6.2, { hint: 'Service neutral' }),
      T('L2', 'L2', 'line2', -13.4, 7.4, { hint: 'Service leg 2' }),
    ],
    desc: 'A paying customer. Lights and plugs on each 120 V leg, plus a 240 V water heater / air conditioner across both legs. Has its own 100 A main breaker, meter and ground rod.',
    model: 'house', params: { peak: 2600 }, icon: 'house', hidden: true,
    specs: [['Service', '120/240 V, 100 A'], ['Peak demand', '≈2 kW (evening), more in a heat wave']],
    jobMin: 0, concept: 'peak-demand',
  },
];

const BY_ID = new Map(PARTS.map((p) => [p.id, p]));
export function part(id: string): PartDef {
  const p = BY_ID.get(id);
  if (!p) throw new Error(`unknown part ${id}`);
  return p;
}
/** Part definition for one placed component: its chosen option values merged in. */
const VARIANTS = new Map<string, PartDef>();
export function compPart(c: { part: string; st?: { opts?: Record<string, number> } }): PartDef {
  const base = part(c.part);
  const opts = c.st?.opts;
  if (!base.options && !base.variant) return base;
  const key = `${base.id}|${opts ? JSON.stringify(opts) : ''}`;
  let p = VARIANTS.get(key);
  if (!p) {
    const params = { ...base.params, ...(opts ?? {}) };
    let cost = base.cost;
    for (const o of base.options ?? []) if (o.costs) { const k = o.values.indexOf(params[o.key] as number); if (k >= 0) cost = o.costs[k]; }
    const v = base.variant?.(params);
    p = { ...base, params, cost, name: v?.name ?? base.name, short: v?.short ?? base.short, specs: v?.specs ?? base.specs };
    VARIANTS.set(key, p);
  }
  return p;
}
/** Terminal offset after the component's rotation (quarter turns clockwise, screen y down). */
export function rotOffset(dx: number, dy: number, rot = 0): { dx: number; dy: number } {
  switch (((rot % 4) + 4) % 4) {
    case 1: return { dx: -dy, dy: dx };
    case 2: return { dx: -dx, dy: -dy };
    case 3: return { dx: dy, dy: -dx };
    default: return { dx, dy };
  }
}
export function termOffset(c: { part: string; rot?: number }, termId: string) {
  const t = termDef(c.part, termId);
  return t ? rotOffset(t.dx, t.dy, c.rot) : undefined;
}
/** Width and height on the map after rotation. */
export function footprint(c: { part: string; rot?: number }) {
  const p = part(c.part);
  return (c.rot ?? 0) % 2 ? { w: p.h, h: p.w } : { w: p.w, h: p.h };
}
export function termDef(partId: string, termId: string) {
  return part(partId).terminals.find((t) => t.id === termId);
}
