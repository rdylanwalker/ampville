// Electropedia: plain-language reference entries for Ampville.
// Every number here is meant to be real-world accurate. If you edit an example,
// re-check the arithmetic.

export type ConceptCategory =
  | 'Basics'
  | 'Circuits'
  | 'Protection'
  | 'Safety'
  | 'Wiring'
  | 'Storage'
  | 'Solar'
  | 'AC Power'
  | 'Grounding'
  | 'Grid';

export interface Concept {
  id: string;
  title: string;
  category: ConceptCategory;
  summary: string; // one plain sentence, <= 140 chars
  body: string[]; // 2-4 short paragraphs
  formula?: string;
  analogy?: string;
  example?: string;
  codeRef?: string;
}

export const CONCEPTS: Record<string, Concept> = {
  'circuit-loop': {
    id: 'circuit-loop',
    title: 'The Circuit Loop',
    category: 'Basics',
    summary: 'Electricity only flows when there is a complete loop from the source, through the load, and back again.',
    body: [
      "A circuit is a closed path. Current leaves the battery's positive terminal, flows through the wire to a bulb, and returns through another wire to the negative terminal.",
      'Break the loop anywhere, with a switch, a blown fuse, or a loose wire, and the flow stops everywhere at once. That is called an open circuit.',
      'Every working device in Ampville sits on a loop like this. When something will not turn on, the first question is always: where is the loop broken?',
    ],
    analogy: 'Think of a bike chain. If one link is missing, the pedals spin but the wheel does not move. Every link has to be connected.',
    example: 'A 12V battery, two wires, and a 12W bulb make a complete loop and the bulb lights. Unclip one wire and the bulb goes dark instantly.',
  },

  voltage: {
    id: 'voltage',
    title: 'Voltage (Volts)',
    category: 'Basics',
    summary: 'Voltage is the electrical "push" that drives current through a circuit, measured in volts (V).',
    body: [
      'Voltage is a difference in electrical pressure between two points. A 12V battery has 12 volts more push at its + terminal than at its − terminal.',
      'Voltage alone does nothing. It needs a complete loop before any current flows, just like pressure in a closed pipe.',
      'In Ampville you will see 12V batteries, 18V solar panels, 120V household outlets, and 240V for big appliances. Higher voltage can push current through more things, including people.',
    ],
    analogy: 'Voltage is water pressure. A tall water tower pushes harder than a short one, even if no tap is open yet.',
    example: 'A car battery is about 12.6V when full. A US wall outlet is 120V, roughly 10 times more push.',
  },

  current: {
    id: 'current',
    title: 'Current (Amps)',
    category: 'Basics',
    summary: 'Current is how much electricity is flowing past a point each second, measured in amperes (A, or "amps").',
    body: [
      'Current is the actual flow of electric charge. One amp is about 6.24 billion billion electrons passing a point every second.',
      'Current is what heats wires, trips breakers, and hurts people. Wires and fuses are sized by how many amps they can safely carry.',
      'In a simple loop, the same current flows through every part. The current leaving the battery equals the current coming back.',
    ],
    formula: 'I = P ÷ V',
    analogy: 'Current is the flow rate of water in a pipe, like gallons per minute.',
    example: 'A 12W bulb on a 12V battery draws 12W ÷ 12V = 1A.',
  },

  resistance: {
    id: 'resistance',
    title: 'Resistance (Ohms)',
    category: 'Basics',
    summary: 'Resistance is how strongly something opposes the flow of current, measured in ohms (Ω).',
    body: [
      'Every material resists current a little. Copper resists very little, which is why wires are made of it. Rubber and plastic resist so much they are used as insulation.',
      'Resistance turns electrical energy into heat. That is useful in a toaster and dangerous in a wire that is too thin.',
      'Longer and thinner wires have more resistance. Hotter metal usually has more resistance too.',
    ],
    formula: 'R = V ÷ I',
    analogy: 'Resistance is a narrow or clogged section of pipe. The narrower it is, the harder it is to push water through.',
    example: 'A 12W bulb on 12V draws 1A, so its resistance is 12V ÷ 1A = 12Ω.',
  },

  'ohms-law': {
    id: 'ohms-law',
    title: "Ohm's Law",
    category: 'Basics',
    summary: "Ohm's Law links voltage, current, and resistance: volts equal amps times ohms.",
    body: [
      "Ohm's Law is the most-used rule in electricity. If you know any two of voltage, current, and resistance, you can find the third.",
      'More voltage means more current. More resistance means less current. That simple balance explains most of what happens in a circuit.',
      'Rearranged: I = V ÷ R and R = V ÷ I. Keep all three in your toolbox.',
    ],
    formula: 'V = I × R',
    analogy: 'Pressure (voltage) pushes water (current) through a narrow pipe (resistance). Push harder or widen the pipe, and more water flows.',
    example: 'A 6Ω heater on a 12V battery draws 12V ÷ 6Ω = 2A.',
  },

  power: {
    id: 'power',
    title: 'Power (Watts)',
    category: 'Basics',
    summary: 'Power is how fast energy is used or delivered, measured in watts (W): volts times amps.',
    body: [
      'Power tells you how hard a device is working right now. A 12W bulb uses energy at a gentle rate. A 1500W space heater uses it 125 times faster.',
      'Watts come from multiplying the push (volts) by the flow (amps). The same power can be low voltage with high current, or high voltage with low current.',
      'Every device in Ampville has a watt rating. Add them up to see what your battery, panel, or circuit has to supply.',
    ],
    formula: 'P = V × I',
    analogy: 'Power is like how much work a waterwheel does: strong pressure and lots of flow together turn it fastest.',
    example: 'A 120V microwave drawing 10A uses 120V × 10A = 1200W.',
  },

  energy: {
    id: 'energy',
    title: 'Energy (Watt-hours)',
    category: 'Basics',
    summary: 'Energy is power used over time, measured in watt-hours (Wh) or kilowatt-hours (kWh).',
    body: [
      'Watts tell you how fast. Watt-hours tell you how much in total. A 12W bulb left on for 5 hours uses 60 Wh.',
      'Batteries store energy, and your utility bill charges for energy. One kilowatt-hour (kWh) is 1,000 Wh.',
      'To save energy, use less power or run things for less time. Either one works.',
    ],
    formula: 'E = P × t',
    analogy: 'Power is the speed of the water coming out of a hose. Energy is how many buckets you filled by the end.',
    example: 'A 60W TV running 4 hours uses 60W × 4h = 240 Wh, or 0.24 kWh.',
  },

  polarity: {
    id: 'polarity',
    title: 'Polarity (+ and −)',
    category: 'Basics',
    summary: 'DC sources have a positive and a negative side, and many devices only work when connected the right way round.',
    body: [
      'A battery has a + terminal and a − terminal. In DC wiring, red usually means positive and black usually means negative.',
      'Bulbs and heaters do not care which way current flows. LEDs, electronics, charge controllers, and inverters do. Hook them up backwards and they may not work, or may be destroyed instantly.',
      'Always double-check polarity before making the last connection. On DC, a multimeter showing a minus sign means your probes are on backwards. On AC there is no minus sign: the meter shows the RMS size of a voltage that reverses 60 times a second.',
    ],
    analogy: 'Like a one-way street: some vehicles can drive either way, but others will crash if they enter from the wrong end.',
    example: 'Connect an LED backwards to a 12V battery and it stays dark. Connect a charge controller backwards and it can be ruined in a fraction of a second.',
  },

  'short-circuit': {
    id: 'short-circuit',
    title: 'Short Circuit',
    category: 'Circuits',
    summary: 'A short circuit is an accidental low-resistance path that lets huge current flow, bypassing the load.',
    body: [
      'Normally current must squeeze through a load like a bulb, which limits how much flows. In a short, + touches − through almost nothing, so resistance falls to nearly zero.',
      "Ohm's Law says tiny resistance means enormous current. Wires glow red, insulation melts, and batteries can vent or catch fire.",
      'Shorts are why every circuit needs a fuse or breaker. The fuse is the only thing that stops the flood.',
    ],
    formula: 'I = V ÷ R (with R nearly 0, I gets huge)',
    analogy: 'Like a dam break: instead of water flowing gently through a turbine, it all rushes out through a hole.',
    example: 'A wrench with 0.02Ω of resistance dropped across a 12V battery could carry up to 12V ÷ 0.02Ω = 600A, enough to weld metal.',
  },

  fuses: {
    id: 'fuses',
    title: 'Fuses',
    category: 'Protection',
    summary: 'A fuse is a deliberate weak link that melts and opens the circuit when current gets dangerously high.',
    body: [
      'Inside a fuse is a thin metal strip. Too much current heats it until it melts, breaking the loop before the wire overheats.',
      'A fuse protects the WIRE, not the gadget. Pick a fuse no bigger than the wire is allowed to carry. A 14 AWG wire gets a fuse of 15A or less.',
      'Put the fuse as close to the battery as practical. Any wire between the battery and the fuse is unprotected if it shorts.',
      'A blown fuse is a message. Find out why before replacing it, and never swap in a bigger one.',
    ],
    analogy: 'A fuse is like a pressure-relief valve on a water heater: it sacrifices itself so the tank does not burst.',
    example: 'Three 12W bulbs on 12V draw 3 × 1A = 3A total. A 5A fuse handles that and still blows quickly on a short.',
    codeRef: 'NEC 240.4, NEC 240.21(H)',
  },

  'switch-hot-leg': {
    id: 'switch-hot-leg',
    title: 'Switch the Hot Leg',
    category: 'Circuits',
    summary: 'Switches go on the hot (positive) wire, so the load is fully de-energized when the switch is off.',
    body: [
      'A switch in either wire will turn a bulb off, because either way the loop is broken. But only one way is safe.',
      'If you switch the return (neutral or negative) wire, the bulb is still connected to the hot side. It is off, but it is still "live," and touching it can still complete a path through you.',
      'Switch the hot wire and the load is truly dead downstream of the switch. That is why the code says switches must not disconnect the grounded (neutral) conductor.',
    ],
    analogy: 'Shut off water at the supply valve, not the drain. Close the drain and the pipes are still full and under pressure.',
    codeRef: 'NEC 404.2(B)',
  },

  'series-parallel-loads': {
    id: 'series-parallel-loads',
    title: 'Series and Parallel Loads',
    category: 'Circuits',
    summary: 'Loads in series share the voltage; loads in parallel each get full voltage and their currents add up.',
    body: [
      'In series, devices are chained one after another in a single loop. Their resistances add, current is the same through all of them, and the voltage is split between them. If one fails, they all go dark.',
      'In parallel, each device gets its own path between + and −. Each sees the full voltage and runs independently. Total current is the sum of each branch.',
      'Your house is wired in parallel. That is why one burned-out bulb does not kill the whole house.',
    ],
    formula: 'Series: R = R₁ + R₂ · Parallel: 1/R = 1/R₁ + 1/R₂',
    analogy: 'Series is one long hose with two sprinklers in a row. Parallel is a manifold feeding each sprinkler its own hose.',
    example: 'Two 6Ω bulbs in series on 12V: 12Ω total, so 1A flows and each gets 6V. In parallel: each gets 12V and draws 2A, for 4A total.',
  },

  'series-parallel-batteries': {
    id: 'series-parallel-batteries',
    title: 'Series and Parallel Batteries',
    category: 'Storage',
    summary: 'Batteries in series add voltage; batteries in parallel add capacity (amp-hours). Total energy is the same either way.',
    body: [
      'Series: connect + of one battery to − of the next. Voltages add up and amp-hours stay the same.',
      'Parallel: connect + to + and − to −. Voltage stays the same and amp-hours add up.',
      'Only combine batteries of the same type, age, and size. A weak battery in the bank drags down the others.',
    ],
    formula: 'Series: V adds · Parallel: Ah adds',
    analogy: 'Series is stacking water tanks on top of each other for more pressure. Parallel is placing tanks side by side for more volume.',
    example: 'Two 12V 100Ah batteries: in series, 24V 100Ah = 2,400 Wh. In parallel, 12V 200Ah = 2,400 Wh.',
  },

  'wire-gauge-ampacity': {
    id: 'wire-gauge-ampacity',
    title: 'Wire Gauge and Ampacity',
    category: 'Wiring',
    summary: 'Thicker wire safely carries more current; in AWG, a SMALLER number means a THICKER wire.',
    body: [
      'Ampacity is how many amps a wire can carry without overheating. US wire is sized in AWG (American Wire Gauge), and the scale runs backwards: 10 AWG is thicker than 14 AWG.',
      'The NEC table for copper at 75°C lists: 14 AWG 20A, 12 AWG 25A, 10 AWG 35A, 8 AWG 50A, 6 AWG 65A, 4 AWG 85A.',
      'But for small wire, a separate rule caps the fuse or breaker: 14 AWG gets 15A max, 12 AWG gets 20A max, 10 AWG gets 30A max. That extra margin is why 14 AWG runs on 15A breakers in houses.',
      'Two simplifications in this game. It assumes every terminal is rated 75°C; if a terminal is only rated 60°C, circuits of 100A or less must use the lower 60°C column (8 AWG drops to 40A, NEC 110.14(C)). And every wire here must be protected at its own ampacity; real code also allows short "tap" conductors, under 10 ft, off a larger fuse (NEC 240.21(B)).',
    ],
    analogy: 'A fire hose carries far more water than a garden hose. Push too much through the small hose and it bursts.',
    example: 'A 25A load needs at least 10 AWG, because 12 AWG is limited to a 20A breaker even though its table ampacity is 25A.',
    codeRef: 'NEC 310.16, NEC 240.4(D), NEC 110.14(C)',
  },

  'voltage-drop': {
    id: 'voltage-drop',
    title: 'Voltage Drop',
    category: 'Wiring',
    summary: 'Long or thin wires eat some voltage before it reaches the load, leaving dim lights and weak motors.',
    body: [
      'Every wire has a little resistance, so some voltage is lost along the way. The loss grows with current, wire length, and thinner wire.',
      'Remember current goes out AND back, so use the round-trip length. A load 50 feet away has 100 feet of wire in its loop.',
      'Copper resistance per 1,000 feet: 14 AWG 3.07Ω, 12 AWG 1.93Ω, 10 AWG 1.21Ω. The NEC recommends keeping drop to 3% or less on a branch circuit and 5% total.',
      'Low-voltage systems suffer most. Losing 2 volts is nothing at 120V but a disaster at 12V.',
    ],
    formula: 'V_drop = I × R_wire (round trip)',
    analogy: 'A long, skinny garden hose: plenty of pressure at the tap, a weak trickle at the far end.',
    example: '10A to a load 50 ft away on 12 AWG: 100 ft round trip = 0.193Ω, so drop = 10A × 0.193Ω ≈ 1.93V. That is 16% of 12V, but only 1.6% of 120V.',
    codeRef: 'NEC 210.19 (Informational Note)',
  },

  'i2r-losses': {
    id: 'i2r-losses',
    title: 'I²R Losses',
    category: 'Wiring',
    summary: 'Heat wasted in a wire equals current squared times resistance, so doubling current quadruples the loss.',
    body: [
      'Whenever current flows through resistance, some power turns into heat. In a wire, that heat is pure waste.',
      'The current is squared. Twice the current means four times the heat. Three times the current means nine times the heat.',
      'This is the single biggest reason engineers raise voltage: same power, less current, far less waste.',
    ],
    formula: 'P_loss = I² × R',
    analogy: 'Like friction in a pipe: push water twice as fast and the friction losses jump far more than double.',
    example: '10A through 0.2Ω of wire wastes 10² × 0.2 = 20W. At 20A it wastes 20² × 0.2 = 80W, four times as much.',
  },

  efficiency: {
    id: 'efficiency',
    title: 'Efficiency',
    category: 'Basics',
    summary: 'Efficiency is the share of input power that becomes useful output; the rest turns into heat.',
    body: [
      'No device is perfect. Inverters, chargers, motors, and even wires lose some power as heat.',
      'Efficiency is output divided by input, shown as a percent. 90% efficient means 10% of the power is lost.',
      'Losses stack up. Power going through several devices in a row loses a little at each step.',
    ],
    formula: 'Efficiency = P_out ÷ P_in × 100%',
    analogy: 'A leaky bucket: you pour in 10 gallons, carry it across the yard, and only 9 arrive.',
    example: 'An inverter takes 1,000W from the battery and delivers 900W to your appliances: 900 ÷ 1,000 = 90% efficient, with 100W lost as heat.',
  },

  'battery-capacity': {
    id: 'battery-capacity',
    title: 'Battery Capacity',
    category: 'Storage',
    summary: 'Battery capacity is how much energy it stores, usually given in amp-hours (Ah) at a rated voltage.',
    body: [
      'An amp-hour rating says how many amps a battery can deliver for how many hours. A 100Ah battery could supply 5A for 20 hours, in theory.',
      'To compare batteries of different voltages, convert to watt-hours by multiplying volts by amp-hours.',
      'Real batteries deliver less if drained fast, when cold, or when old. Treat the label as a best case.',
    ],
    formula: 'Wh = V × Ah',
    analogy: 'Capacity is the size of a water tank. Bigger tank, longer you can keep the tap running.',
    example: 'A 12V 100Ah battery stores 12 × 100 = 1,200 Wh, enough to run a 60W load for 1,200 ÷ 60 = 20 hours (ideally).',
  },

  'depth-of-discharge': {
    id: 'depth-of-discharge',
    title: 'Depth of Discharge',
    category: 'Storage',
    summary: 'Depth of discharge is how much of a battery you use; draining it too deeply shortens its life.',
    body: [
      'Depth of discharge (DoD) is the percent of capacity you take out before recharging. 50% DoD means half empty.',
      'Lead-acid batteries last much longer if kept above about 50%. Lithium iron phosphate (LiFePO4) batteries handle 80-100% DoD for thousands of cycles.',
      'So "usable" capacity can be much smaller than the label. Plan your system around what you can actually use.',
    ],
    formula: 'Usable Wh = V × Ah × DoD',
    analogy: 'Like a well: pump it dry every day and the pump wears out fast. Leave some water and it lasts for years.',
    example: 'A 12V 100Ah lead-acid battery at 50% DoD gives 12 × 100 × 0.5 = 600 Wh usable, half its label.',
  },

  'battery-overcharge': {
    id: 'battery-overcharge',
    title: 'Overcharging Batteries',
    category: 'Storage',
    summary: 'Pushing too much charge into a full battery makes heat and gas, ruins the battery, and can start fires.',
    body: [
      'Once a battery is full, extra charging energy has nowhere useful to go. It becomes heat and, in lead-acid batteries, explosive hydrogen gas.',
      'Lithium batteries rely on a built-in Battery Management System (BMS) to cut off charging. Overcharging lithium can cause thermal runaway: a fire that is very hard to put out.',
      'Never connect a solar panel straight to a battery for long. A charge controller stops charging when the battery is full.',
    ],
    analogy: 'Like filling a glass from a fire hose: once it is full, everything else spills on the floor.',
    example: 'A 12V lead-acid battery typically charges up to around 14.4V, then drops to a float of about 13.5V. Held at 15V for days, it boils off its water.',
  },

  'diodes-leds': {
    id: 'diodes-leds',
    title: 'Diodes and LEDs',
    category: 'Circuits',
    summary: 'A diode lets current flow only one way; an LED is a diode that glows when current flows the right way.',
    body: [
      'A diode is an electrical one-way valve. Current flows from its anode (+) to its cathode (−), and is blocked the other way.',
      'Every diode "uses up" a little voltage when conducting, called forward voltage. About 0.7V for a silicon diode, about 2V for a red LED, and about 3V for a white LED.',
      'LEDs make much more light per watt than old filament bulbs, but they have almost no resistance of their own once on. They need something to limit their current.',
    ],
    analogy: 'A check valve in a pipe: water can push through one way, but the flap slams shut if it tries to flow back.',
    example: 'A silicon diode in series with a 12V battery leaves about 12 − 0.7 = 11.3V for the load.',
  },

  'current-limiting': {
    id: 'current-limiting',
    title: 'Current Limiting',
    category: 'Circuits',
    summary: 'Some parts, like LEDs, need a resistor or driver to keep current at a safe level or they burn out.',
    body: [
      'An LED does not limit its own current. Connect one straight to a battery and current shoots up until the LED dies, often with a pop.',
      'A series resistor soaks up the extra voltage and sets the current. Pick its value with Ohm\'s Law using the leftover voltage.',
      'Bigger LED lights use a "driver," an electronic circuit that holds the current steady.',
    ],
    formula: 'R = (V_supply − V_LED) ÷ I',
    analogy: 'A faucet aerator restricts flow so a full-pressure line does not blast the sink.',
    example: 'A 2V red LED at 20mA on 12V needs (12 − 2) ÷ 0.02 = 500Ω. That resistor burns 10V × 0.02A = 0.2W, so use a 1/2W part.',
  },

  'power-rating': {
    id: 'power-rating',
    title: 'Power Ratings',
    category: 'Circuits',
    summary: 'Every part has a maximum power it can handle; exceed it and the part overheats, smokes, or fails.',
    body: [
      'Resistors, bulbs, wires, and inverters all have power ratings in watts. That is how much heat they can shed without damage.',
      'A good rule of thumb: choose parts rated for at least double the power they will actually see.',
      'Bulbs are rated at a voltage too. A 12V 12W bulb on 24V would try to use about four times the power and burn out quickly.',
    ],
    formula: 'P = V² ÷ R',
    analogy: 'A bridge has a weight limit. Drive a heavier truck over it and something gives.',
    example: 'A 100Ω resistor across 12V dissipates 12² ÷ 100 = 1.44W. A 1/4W resistor would cook; use a 3W one.',
  },

  multimeter: {
    id: 'multimeter',
    title: 'The Multimeter',
    category: 'Safety',
    summary: 'A multimeter measures volts, amps, and ohms, and is your main tool for testing whether a circuit is live.',
    body: [
      'To measure voltage, touch the probes across two points (in parallel). This is the most common and safest measurement.',
      'To measure current, the meter must be part of the loop (in series). Putting a meter on amps mode across a battery is a short circuit.',
      'Measure resistance only on dead circuits. Before working, test your meter on a known live source, test the circuit, then test the meter again. This is "test before touch."',
    ],
    analogy: 'A pressure gauge for electricity: it tells you what is in the pipe before you open it.',
    example: 'A healthy, fully charged 12V lead-acid battery at rest reads about 12.6-12.7V. About 12.2V means roughly half charged, and 12.0V means only about a quarter left. (Rest it for a few hours before measuring: charging or loads skew the reading.)',
  },

  'lockout-tagout': {
    id: 'lockout-tagout',
    title: 'Lockout/Tagout (LOTO)',
    category: 'Safety',
    summary: 'Before working on equipment, shut it off, lock the disconnect so no one can turn it on, tag it, and verify it is dead.',
    body: [
      'An open switch is not enough. Someone who does not know you are working can flip it back on. Lockout/tagout puts your personal lock on the disconnect so only you can re-energize it.',
      'The steps: notify others, shut it off, isolate the energy source, apply your lock and tag, release stored energy (like charged capacitors), then VERIFY with a meter.',
      'Test before touch. Only after the meter confirms zero volts do you start work.',
    ],
    analogy: 'Like putting your own padlock on a gym locker. Nobody else can open it while your stuff is inside.',
    example: 'Open the 30A disconnect, hang your lock and a tag with your name, measure 0V at the load, and only then start unbolting wires.',
    codeRef: 'OSHA 1910.147',
  },

  'shock-thresholds': {
    id: 'shock-thresholds',
    title: 'Shock Thresholds',
    category: 'Safety',
    summary: 'It is current through your body that hurts; about 50V and up can push dangerous current through skin.',
    body: [
      'Roughly 1 mA through the body is a tingle, around 10 mA can make muscles lock so you cannot let go, and around 100 mA through the chest can stop the heart from beating properly.',
      'NFPA 70E treats 50V and above as a shock hazard. Below that, dry skin usually resists enough current.',
      'But low voltage is not harmless. A 12V battery shorted by a wrench, ring, or watch band can push hundreds of amps, making metal red hot and causing severe burns or fires. Take off jewelry before working.',
    ],
    formula: 'I = V ÷ R_body',
    analogy: 'Pressure decides whether water gets through your raincoat. Low pressure beads off; high pressure soaks you.',
    example: 'Dry skin around 100,000Ω on 12V: 12 ÷ 100,000 = 0.12 mA, unnoticeable. Wet hands around 1,000Ω on 120V: 120 ÷ 1,000 = 120 mA, potentially deadly.',
    codeRef: 'NFPA 70E',
  },

  'arc-flash': {
    id: 'arc-flash',
    title: 'Arc Flash',
    category: 'Safety',
    summary: 'An arc flash is an explosive electrical blast through the air that can burn, blind, and deafen people nearby.',
    body: [
      'When a fault jumps through the air, it creates a blinding arc. Temperatures can reach around 35,000°F, hotter than the surface of the sun.',
      'The blast vaporizes metal, throws molten droplets, and creates a pressure wave. Arc flash can injure people several feet away who never touched anything.',
      'The best protection is working on de-energized equipment. When that is not possible, NFPA 70E requires a risk assessment, boundaries, and arc-rated protective clothing.',
    ],
    analogy: 'Less like a spark from static and more like a small bomb going off inside the panel.',
    example: 'A dropped screwdriver bridging two bus bars in a live panel can start an arc flash in a few thousandths of a second.',
    codeRef: 'NFPA 70E',
  },

  'workmanship-loose': {
    id: 'workmanship-loose',
    title: 'Loose Connections',
    category: 'Wiring',
    summary: 'A loose or corroded connection adds resistance in one tiny spot, which heats up and can start fires.',
    body: [
      'A connection that only touches a little has extra resistance. All the heat from that resistance is concentrated in one small spot.',
      'Heat makes metal expand and oxidize, which loosens the joint and raises resistance further. It is a vicious cycle that can end in melted insulation or fire.',
      'Tighten terminals to the manufacturer\'s torque spec, use the right crimp tool, and never leave stray strands. Good workmanship is a safety feature.',
    ],
    formula: 'P = I² × R',
    analogy: 'A kink in a hose: all the strain gathers right at the kink, and that is where it bursts.',
    example: 'A loose lug with 0.05Ω at 20A makes 20² × 0.05 = 20W of heat, like a soldering iron buried in your panel.',
    codeRef: 'NEC 110.14(D)',
  },

  'solar-pv': {
    id: 'solar-pv',
    title: 'Solar PV Panels',
    category: 'Solar',
    summary: 'Solar photovoltaic (PV) panels turn sunlight directly into DC electricity with no moving parts.',
    body: [
      'A panel is made of many silicon cells wired in series. Each cell makes about 0.5V in sunlight. A typical "12V" panel has 36 cells.',
      'A "12V" 100W panel actually makes its best power around 18V and 5.5A. The extra voltage is what lets it charge a 12V battery.',
      'Panel output depends on sunlight. Plan around "peak sun hours," the number of hours per day equal to full-strength sun.',
    ],
    formula: 'P = V × I',
    analogy: 'A solar panel is like a water wheel under a waterfall of sunlight. More sunlight, faster it turns.',
    example: 'A 100W panel with 5 peak sun hours makes about 100W × 5h = 500 Wh per day, before losses.',
  },

  'irradiance-shading': {
    id: 'irradiance-shading',
    title: 'Irradiance and Shading',
    category: 'Solar',
    summary: 'Panel output rises and falls with sunlight strength, and even a small shadow can cut output sharply.',
    body: [
      'Irradiance is how much sunlight power hits a surface, in watts per square meter. Panels are rated at 1,000 W/m², about full noon sun on a clear day.',
      'Clouds, haze, low sun angles, and dirt lower irradiance, and output drops roughly in proportion.',
      'Because cells are in series, shading one cell can choke the current of the whole string. Bypass diodes help by routing current around shaded sections, but shade still costs a lot.',
    ],
    formula: 'P ≈ P_rated × (irradiance ÷ 1000 W/m²)',
    analogy: 'Cells in series are like a garden hose: step on one spot and the whole hose slows down.',
    example: 'On a hazy day at 500 W/m², a 100W panel makes about 100 × (500 ÷ 1000) = 50W.',
  },

  'pv-cold-voltage': {
    id: 'pv-cold-voltage',
    title: 'Cold Weather Panel Voltage',
    category: 'Solar',
    summary: 'Solar panels make HIGHER voltage when cold, which can exceed and destroy a charge controller on frosty mornings.',
    body: [
      'Panel open-circuit voltage (Voc) rises about 0.3% for every °C below 25°C. Cold, sunny mornings produce the highest voltages of the year.',
      'Charge controllers have a hard maximum input voltage. Go over it even once and the controller can be destroyed.',
      'The NEC requires calculating the maximum system voltage at the coldest expected temperature where you live, not at the label temperature.',
    ],
    formula: 'Voc_cold ≈ Voc × (1 + 0.003 × (25 − T))',
    analogy: 'Like a guitar string that tightens in the cold: same string, higher pitch.',
    example: 'Four 22V Voc panels in series make 88V at 25°C. At −10°C (35°C colder) that rises about 10.5% to 97V, just under a 100V controller. A fifth panel would hit about 122V.',
    codeRef: 'NEC 690.7',
  },

  'charge-controller': {
    id: 'charge-controller',
    title: 'Charge Controllers',
    category: 'Solar',
    summary: 'A charge controller sits between solar panels and battery, feeding the right amount of charge and stopping when full.',
    body: [
      'Solar panels have no idea when the battery is full. The charge controller watches battery voltage and throttles the charge to prevent overcharging.',
      'It also blocks current from leaking back into the panels at night, and many have a load output with low-voltage disconnect to protect the battery from over-draining.',
      'Controllers are rated by maximum current and maximum input voltage. Respect both.',
    ],
    formula: 'I_charge ≈ P_panel ÷ V_battery',
    analogy: 'A smart faucet on a bathtub that slows the water as the tub fills and shuts off before it overflows.',
    example: 'Two 100W panels charging a 12V battery can push about 200W ÷ 12V ≈ 16.7A, so pick a 20A controller.',
  },

  'mppt-vs-pwm': {
    id: 'mppt-vs-pwm',
    title: 'MPPT vs PWM Controllers',
    category: 'Solar',
    summary: 'PWM controllers drag the panel down to battery voltage; MPPT controllers convert extra voltage into extra charging current.',
    body: [
      'A "12V" 100W panel makes its maximum power around 18V. A PWM controller connects the panel almost directly to the battery, pinning it near 13V. The panel current barely changes, so power is lost, typically 20-30%.',
      'An MPPT (Maximum Power Point Tracking) controller lets the panel run at its best voltage, then converts that power down to battery voltage at higher current, like a gearbox.',
      'PWM is cheap and fine for tiny systems. MPPT costs more but harvests noticeably more energy, especially in cold weather or with high-voltage panel strings.',
    ],
    analogy: 'PWM is riding a bike stuck in one gear. MPPT is a bike with gears that always picks the best one.',
    example: 'Panel at 18V × 5.5A = 99W. PWM pins it to 13V: 13V × 5.5A = 71.5W, about 28% lost. MPPT at 95% efficiency delivers about 94W, or roughly 7.2A into the battery.',
  },

  'install-sequence': {
    id: 'install-sequence',
    title: 'Installation Sequence',
    category: 'Solar',
    summary: 'Many charge controllers need the battery connected first and the solar panels second; remove them in reverse order.',
    body: [
      'Many controllers sense the battery when they power up to decide whether it is a 12V, 24V, or 48V system. Connect the panels first and the controller may guess wrong, or be hit with full panel voltage and no battery to absorb it.',
      'The usual order: battery first, then PV. To remove: PV first, then battery.',
      'Always read the manual. Equipment must be installed following its listing and the manufacturer\'s instructions, and the order can differ between brands.',
    ],
    analogy: 'Like putting the glass under the tap before you turn the water on, and turning the water off before you take the glass away.',
    codeRef: 'NEC 110.3(B)',
  },

  'dc-vs-ac': {
    id: 'dc-vs-ac',
    title: 'DC vs AC',
    category: 'AC Power',
    summary: 'DC flows one direction steadily; AC flips direction back and forth many times a second.',
    body: [
      'Direct current (DC) comes from batteries and solar panels. The voltage is steady and current always flows the same way.',
      'Alternating current (AC) comes from the grid and generators. In the US it completes 60 full back-and-forth cycles per second, called 60 hertz (Hz).',
      'AC won the grid because transformers can easily raise or lower its voltage. Most household appliances are built for 120V AC.',
    ],
    formula: 'Period = 1 ÷ frequency',
    analogy: 'DC is a river flowing steadily downhill. AC is the tide sloshing in and out, over and over.',
    example: 'At 60Hz, one complete cycle takes 1 ÷ 60 ≈ 0.0167 seconds, about 16.7 milliseconds.',
  },

  rms: {
    id: 'rms',
    title: 'RMS Voltage',
    category: 'AC Power',
    summary: 'The "120V" on an outlet is an RMS value: the DC voltage that would heat things the same amount.',
    body: [
      'AC voltage is constantly changing, swinging from zero to a peak and back. So what does "120V" mean?',
      'It is the RMS (root mean square) value. A 120V RMS AC supply heats a toaster exactly as much as 120V DC would.',
      'The actual peak is higher, about 170V. That matters for insulation and electronics that see the peaks.',
    ],
    formula: 'V_peak = V_rms × √2',
    analogy: 'Like describing a bumpy road by its average height: the average is useful, but the bumps are still taller.',
    example: 'A 120V outlet peaks at 120 × 1.414 ≈ 170V, in both directions, 60 times a second.',
  },

  inverter: {
    id: 'inverter',
    title: 'Inverters',
    category: 'AC Power',
    summary: 'An inverter converts DC battery power into 120V AC so you can run normal household appliances.',
    body: [
      'Inverters switch DC on and off very rapidly and shape the result into an AC wave. A "pure sine wave" inverter makes power as clean as the grid.',
      'Because power in equals power out (plus losses), a small AC load means a big DC current at 12V. Battery cables to an inverter must be thick and well fused.',
      'Inverters are rated for continuous watts and a short surge rating for starting motors.',
    ],
    formula: 'I_dc = P_ac ÷ (V_dc × efficiency)',
    analogy: 'Like a pump that turns a steady stream into a back-and-forth flow, burning a little energy to do it.',
    example: 'A 600W AC load on a 12V battery through a 90% efficient inverter draws 600 ÷ (12 × 0.9) ≈ 55.6A of DC.',
  },

  'inverter-idle': {
    id: 'inverter-idle',
    title: 'Inverter Idle Draw',
    category: 'AC Power',
    summary: 'An inverter uses power just by being switched on, even with nothing plugged in.',
    body: [
      'Keeping an inverter ready to deliver AC costs energy. Its internal electronics and cooling run all the time.',
      'A few watts sounds tiny, but it runs 24 hours a day and can quietly drain a battery overnight.',
      'Turn inverters off when not needed, or pick one with a low-power "search" or sleep mode.',
    ],
    formula: 'E = P_idle × t',
    analogy: 'Like a car idling in the driveway: it is not going anywhere but still burning fuel.',
    example: 'A 20W idle draw × 24h = 480 Wh per day, which is 40% of a 1,200 Wh battery doing nothing.',
  },

  grounding: {
    id: 'grounding',
    title: 'Grounding',
    category: 'Grounding',
    summary: 'Grounding connects the electrical system to the earth to limit voltage from lightning and surges, but the earth cannot trip breakers.',
    body: [
      'A ground rod connects your system to the earth. This helps drain lightning and utility surges and keeps the system voltage steady relative to the ground you stand on.',
      'A common myth: "fault current flows to earth and trips the breaker." It does not. The earth has far too much resistance to be an effective fault path.',
      'What actually trips the breaker is the equipment grounding conductor, the green or bare wire, which carries fault current back to the source.',
    ],
    formula: 'I = V ÷ R_earth',
    analogy: 'The ground rod is a lightning drain. The green wire is the emergency return pipe. They do different jobs.',
    example: 'A single ground rod might measure 25Ω. A fault through it draws 120V ÷ 25Ω = 4.8A, far too little to trip a 15A breaker.',
    codeRef: 'NEC 250.4(A)(5), NEC 250.53(A)(2)',
  },

  bonding: {
    id: 'bonding',
    title: 'Bonding',
    category: 'Grounding',
    summary: 'Bonding connects all metal parts together so they stay at the same voltage and a fault has a solid path back.',
    body: [
      'Metal boxes, panel enclosures, pipes, and equipment frames are all tied together with conductors. That is bonding.',
      'If everything metal is at the same voltage, touching two of them at once cannot push current through you.',
      'Bonding also creates the low-resistance path that lets fault current rush back to the source and trip the breaker fast.',
    ],
    analogy: 'Like connecting all the water tanks in a building with big pipes so the water level is always the same in every one.',
    example: 'If a metal sink and a metal appliance case are bonded and a fault energizes the case, both rise together and the breaker trips instead of you becoming the connection between them.',
    codeRef: 'NEC Article 250',
  },

  'ground-fault': {
    id: 'ground-fault',
    title: 'Ground Faults',
    category: 'Grounding',
    summary: 'A ground fault is when a hot wire touches metal or a person, sending current somewhere other than the normal return wire.',
    body: [
      'If a hot wire rubs through its insulation and touches a metal case, the case becomes live. Anyone touching it could be shocked.',
      'With a proper equipment grounding conductor, the fault current has a low-resistance path back to the source. Current spikes, and the breaker trips in a fraction of a second.',
      'Without it, the fault may try to go through earth. The earth is NOT an effective fault-current path, so the breaker may never trip and the case stays live.',
      'A GFCI outlet adds people protection: it compares current out and current back and trips at about 5 mA of difference.',
    ],
    formula: 'I_fault = V ÷ R_path',
    analogy: 'Like a burst pipe with a big drain right below it versus one that just soaks into the floor.',
    example: 'With a 0.2Ω grounding path, a 120V fault draws 120 ÷ 0.2 = 600A and trips a 15A breaker instantly. Through a 25Ω ground rod it draws only 4.8A and nothing trips.',
    codeRef: 'NEC 250.4(A)(5)',
  },

  ngbond: {
    id: 'ngbond',
    title: 'Neutral-Ground Bond',
    category: 'Grounding',
    summary: 'Neutral and ground must be connected at exactly one point per system: not zero places, not two.',
    body: [
      'At the main service panel (or a separately derived source like a transformer), the neutral bar is bonded to the ground bar. That one link is what lets fault current on the ground wire get back to the source and trip the breaker.',
      'Missing bond: a ground fault has no low-resistance path home. The breaker may not trip, and metal cases can stay dangerously live.',
      'Extra bonds (for example, in a subpanel): normal neutral current splits onto ground wires, metal conduit, and pipes. This "objectionable current" can shock people and confuse protective devices.',
    ],
    analogy: 'Like a single bridge between two islands: no bridge and nobody can get home; many bridges and traffic spills onto roads never meant for it.',
    example: 'In a subpanel fed from the main panel, the neutral bar must float (not bonded) and the ground bar is bonded to the enclosure. Only the main panel has the bond.',
    codeRef: 'NEC 250.24(A)(5), NEC 250.30(A), NEC 250.6',
  },

  'breakers-panels': {
    id: 'breakers-panels',
    title: 'Breakers and Panels',
    category: 'Protection',
    summary: 'A breaker panel splits incoming power into circuits, each protected by a breaker that trips on overload or short.',
    body: [
      'The panel is the hub of a building. Power comes in, flows onto bus bars, and each breaker takes a slice out to one circuit.',
      'A breaker is a resettable fuse. A heat-sensing strip trips it on slow overloads, and a magnetic trip opens it instantly on a short.',
      'Like fuses, breakers are sized to protect the wire: 15A on 14 AWG, 20A on 12 AWG, 30A on 10 AWG.',
    ],
    formula: 'P_max = V × I_breaker',
    analogy: 'The panel is a water main with a valve for each room, and each valve slams shut if that room\'s pipe starts gushing.',
    example: 'A 20A, 120V kitchen circuit can deliver at most 120 × 20 = 2,400W before the breaker trips.',
    codeRef: 'NEC 240.4(D)',
  },

  'continuous-load': {
    id: 'continuous-load',
    title: 'Continuous Loads',
    category: 'Protection',
    summary: 'Loads that run 3 hours or more must be sized at 125%, so a breaker is only loaded to about 80% continuously.',
    body: [
      'A continuous load runs at full current for 3 hours or more, like a water heater, EV charger, or grow lights.',
      'Breakers and wires heat up over time. Running them at 100% for hours can cause nuisance trips and overheating.',
      'So the NEC requires sizing the wire and breaker for 125% of the continuous load. Flip that around and a breaker should carry no more than 80% of its rating continuously.',
    ],
    formula: 'Required rating = continuous amps × 1.25',
    analogy: 'Like a runner: you can sprint all-out for a minute, but you cannot run at that pace all day.',
    example: 'A 16A continuous load needs 16 × 1.25 = 20A of capacity: a 20A breaker on 12 AWG wire.',
    codeRef: 'NEC 210.19(A), NEC 210.20(A)',
  },

  'motor-inrush': {
    id: 'motor-inrush',
    title: 'Motor Inrush Current',
    category: 'AC Power',
    summary: 'Motors gulp several times their running current for a split second when starting.',
    body: [
      'A motor that is standing still has no "back-push" to limit current, so it draws a big surge when switched on. This is called locked-rotor or inrush current.',
      'The surge is often 3 to 6 times running current, lasting a fraction of a second until the motor spins up.',
      'Inverters and generators must have enough surge capacity, or they shut down every time the fridge, well pump, or air conditioner starts.',
    ],
    formula: 'Surge ≈ running current × 3 to 6',
    analogy: 'Pushing a stalled car takes a huge shove; keeping it rolling takes much less.',
    example: 'A pump that runs at 10A on 120V (1,200W) may draw 5 × 10 = 50A, about 6,000W, for an instant when it starts.',
  },

  'split-phase': {
    id: 'split-phase',
    title: 'Split-Phase Power',
    category: 'AC Power',
    summary: 'US homes get two 120V legs that are opposite each other, giving 120V for outlets and 240V for big appliances.',
    body: [
      'The utility transformer feeds your house with three wires: two hot "legs" (L1 and L2) and a neutral from the middle of the transformer winding.',
      'L1 and L2 swing in opposite directions, 180° apart. Each leg to neutral is 120V. Leg to leg is 240V.',
      'Ordinary outlets use one leg and neutral. Dryers, water heaters, ranges, and air conditioners use both legs for 240V, which means half the current for the same power.',
    ],
    formula: 'V(L1–L2) = V(L1–N) + V(N–L2) = 120V + 120V = 240V',
    analogy: 'Like two kids on a seesaw: when one is up 120, the other is down 120, so the gap between them is 240.',
    example: 'A 4,500W water heater draws 4,500 ÷ 240 = 18.75A at 240V. At 120V it would need 37.5A.',
  },

  'neutral-current': {
    id: 'neutral-current',
    title: 'Neutral Current',
    category: 'AC Power',
    summary: 'In split-phase systems, the neutral carries only the difference between the two legs\' currents.',
    body: [
      'Because L1 and L2 push in opposite directions, their return currents on the neutral cancel each other out.',
      'If both legs carry equal current, the neutral carries almost nothing. If one leg is loaded and the other is not, the neutral carries the full imbalance.',
      'Balancing loads across both legs keeps neutral current low and reduces losses. A lost or loose neutral in an unbalanced system can send voltages swinging wildly and fry equipment.',
    ],
    formula: 'I_N = |I_L1 − I_L2|',
    analogy: 'Two people pulling a rope in opposite directions: the knot in the middle only moves by the difference in their pull.',
    example: 'L1 carries 12A and L2 carries 8A of 120V loads: the neutral carries 12 − 8 = 4A.',
  },

  'transfer-switch': {
    id: 'transfer-switch',
    title: 'Transfer Switches',
    category: 'Grid',
    summary: 'A transfer switch lets a building use grid OR generator power, never both, so the generator cannot backfeed the grid.',
    body: [
      'If a generator is plugged into a house that is still connected to the grid, its power flows out through the service and into the utility transformer, which steps it UP to thousands of volts.',
      'Line workers who think the line is dead can be killed. This is called backfeeding, and it is illegal and deadly.',
      'A transfer switch physically disconnects from the grid before connecting the generator. Never use a "suicide cord" with two male plugs.',
    ],
    analogy: 'A railroad switch: the train can go down one track or the other, never both at once.',
    example: 'A 240V generator backfeeding a 7,200V-to-240V transformer (a 30:1 ratio) puts 240 × 30 = 7,200V on the line a worker may be touching.',
    codeRef: 'NEC 702.5',
  },

  'generator-alternator': {
    id: 'generator-alternator',
    title: 'Generators and Alternators',
    category: 'Grid',
    summary: 'Generators make electricity by spinning magnets past coils of wire, turning fuel or motion into power.',
    body: [
      'Moving a magnet past a coil of wire induces a voltage. That is Faraday\'s law, and it powers nearly every power plant on Earth.',
      'A portable generator burns gas, propane, or diesel to spin its alternator. Fuel costs money, so generator power is usually more expensive than grid or solar power. Oil changes and scheduled maintenance keep it reliable.',
      'NEVER run a generator indoors, in a garage, or near windows. Engine exhaust contains carbon monoxide, an invisible, odorless gas that kills.',
    ],
    formula: 'f = RPM × poles ÷ 120',
    analogy: 'Like a water wheel turning a millstone: something has to keep it spinning, and that something costs fuel.',
    example: 'A 2-pole alternator spinning at 3,600 RPM makes 3,600 × 2 ÷ 120 = 60Hz, exactly US grid frequency.',
  },

  'peak-demand': {
    id: 'peak-demand',
    title: 'Peak Demand',
    category: 'Grid',
    summary: 'Peak demand is the most power used at any single moment, and it decides how big your equipment must be.',
    body: [
      'Energy (kWh) is the total over a day. Peak demand (kW) is the highest moment. A system can have plenty of daily energy but still fail when everything turns on at once.',
      'Inverters, generators, breakers, and the grid itself must be sized for the peak, not the average.',
      'Utilities build expensive power plants just to cover a few peak hours a year, which is why some charge extra for peak usage.',
    ],
    formula: 'Peak = sum of all loads running at once',
    analogy: 'Like a highway: it handles traffic fine all day, then jams at 5 p.m. when everyone leaves work.',
    example: 'Microwave 1,200W + kettle 1,500W + toaster 900W = 3,600W. At 120V that is 30A, more than a 20A circuit can handle.',
  },

  'load-shedding': {
    id: 'load-shedding',
    title: 'Load Shedding',
    category: 'Grid',
    summary: 'Load shedding means switching off less important loads so the critical ones keep running when power is short.',
    body: [
      'When demand exceeds what your source can supply, something has to give. Better to choose what turns off than let everything crash.',
      'Rank loads: critical (fridge, medical devices, lights), important (pumps, fans), and optional (toaster, hair dryer, EV charging).',
      'Utilities do this on a huge scale, rotating outages between neighborhoods to keep the whole grid from collapsing.',
    ],
    analogy: 'Like a lifeboat that is too heavy: you throw the luggage overboard, not the passengers.',
    example: 'A 3,000W inverter facing 3,600W of demand: shed the 900W toaster and the load drops to 2,700W, safely under the limit.',
  },

  'lightning-spd': {
    id: 'lightning-spd',
    title: 'Lightning and Surge Protection',
    category: 'Protection',
    summary: 'Surge protective devices (SPDs) divert voltage spikes from lightning and switching to ground before they hit equipment.',
    body: [
      'Lightning strikes and utility switching can send brief voltage spikes of thousands of volts into wiring. Electronics are the first victims.',
      'An SPD acts like a pressure-relief valve: normally it does nothing, but when voltage spikes it instantly conducts the surge to ground.',
      'An SPD only works if it is properly grounded and bonded, with short, straight leads. The NEC (2020 and later) requires one at the service for every new or replaced dwelling service.',
    ],
    analogy: 'A spillway on a dam: it stays dry most days, but during a flood it diverts the excess water around the dam.',
    example: 'A surge of 6,000V arrives on a 120V line. The SPD clamps it to a few hundred volts for a few millionths of a second, and the TV survives.',
    codeRef: 'NEC 230.67',
  },

  'code-inspection': {
    id: 'code-inspection',
    title: 'Codes and Inspection',
    category: 'Safety',
    summary: 'Electrical codes are safety rules learned from real fires and injuries, and inspectors check that work follows them.',
    body: [
      'The National Electrical Code (NEC) is updated every three years. Nearly every rule exists because someone was hurt or something burned down before it was written.',
      'An inspector checks wire sizes match breakers, connections are tight, grounding and bonding are correct, boxes are covered, equipment is listed and installed per its instructions, and clearances are kept.',
      'Passing inspection is not paperwork for its own sake. It means a second set of trained eyes confirmed your work will not hurt the next person who lives there.',
    ],
    analogy: 'Like a pre-flight checklist: pilots follow it every time because each line was written after a crash.',
    example: 'An inspector finds 14 AWG wire on a 20A breaker. That fails, because 14 AWG is limited to 15A; swap in a 15A breaker or upgrade to 12 AWG.',
    codeRef: 'NEC 90.1',
  },

  'power-factor': {
    id: 'power-factor',
    title: 'Power Factor',
    category: 'AC Power',
    summary: 'Power factor is how much of the current in an AC circuit actually does useful work.',
    body: [
      'In AC circuits, motors and some electronics draw current that sloshes back and forth without doing work. The wires still have to carry it.',
      'Real power (watts, kW) does work. Apparent power (volt-amps, VA or kVA) is volts × amps, including the sloshing part. Power factor is the ratio.',
      'A heater has a power factor of 1.0. Motors are often 0.7 to 0.9. Low power factor means bigger wires and transformers for the same useful work.',
    ],
    formula: 'PF = kW ÷ kVA',
    analogy: 'Like a beer mug with foam: you pay for the whole mug (kVA), but only the liquid (kW) quenches your thirst.',
    example: 'A motor draws 10A at 120V = 1,200 VA. With PF 0.8 it does 1,200 × 0.8 = 960W of real work.',
  },

  transformers: {
    id: 'transformers',
    title: 'Transformers',
    category: 'Grid',
    summary: 'A transformer raises or lowers AC voltage using two coils of wire, trading voltage for current.',
    body: [
      'A transformer has two coils wrapped on an iron core. AC in one coil creates a changing magnetic field that induces voltage in the other.',
      'The voltage ratio equals the turns ratio. More turns on the output means higher voltage, but proportionally lower current. Power stays (nearly) the same.',
      'Transformers only work with AC, because they need a changing magnetic field. This is the main reason the grid uses AC.',
    ],
    formula: 'V₁ ÷ V₂ = N₁ ÷ N₂',
    analogy: 'Like gears on a bike: trade speed for force or force for speed, but the work you put in is what comes out.',
    example: 'A 10:1 transformer turns 1,200V at 1A into 120V at 10A. Both sides carry 1,200W.',
  },

  'distribution-voltage': {
    id: 'distribution-voltage',
    title: 'Distribution Voltage',
    category: 'Grid',
    summary: 'Utilities move power at thousands of volts because high voltage means low current and far less wire loss.',
    body: [
      'Remember I²R losses: waste grows with the square of current. To carry lots of power far away, you want as little current as possible.',
      'Raising voltage lowers current for the same power. Cut current by 50 and losses drop by 50² = 2,500 times.',
      'US neighborhood lines commonly run around 12,470V between phases (7,200V to neutral). A pole or pad transformer steps it down to 120/240V for homes.',
    ],
    formula: 'I = P ÷ V, and P_loss = I² × R',
    analogy: 'Like shipping goods in a few big trucks instead of thousands of small cars: same cargo, far less traffic.',
    example: '1,000,000W at 240V needs about 4,167A. At 12,000V it needs about 83A, 50 times less current and 2,500 times less I²R loss.',
  },
};

export function concept(id: string): Concept | undefined {
  return CONCEPTS[id];
}
