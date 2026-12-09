// Copper conductor data (US / NEC).
// Resistance: NEC Chapter 9, Table 8 (uncoated copper, ohms per 1000 ft @ 75°C).
// Ampacity: NEC 310.16, 75°C column (14 AWG and larger); NEC 402.5 for 18/16 AWG fixture wire.
// maxOcp: NEC 240.4(D) small-conductor rule (14→15A, 12→20A, 10→30A, 16→10A, 18→7A).

export interface GaugeSpec {
  id: string;
  label: string;
  ohmPerKft: number;
  ampacity: number;
  maxOcp: number;
  costPerFt: number;
  /** Drawing width hint (inches of conductor diameter). */
  diameterIn: number;
}

export const GAUGES: GaugeSpec[] = [
  { id: '18', label: '18 AWG', ohmPerKft: 7.77, ampacity: 6, maxOcp: 7, costPerFt: 0.08, diameterIn: 0.040 },
  { id: '16', label: '16 AWG', ohmPerKft: 4.89, ampacity: 8, maxOcp: 10, costPerFt: 0.12, diameterIn: 0.051 },
  { id: '14', label: '14 AWG', ohmPerKft: 3.07, ampacity: 20, maxOcp: 15, costPerFt: 0.22, diameterIn: 0.064 },
  { id: '12', label: '12 AWG', ohmPerKft: 1.93, ampacity: 25, maxOcp: 20, costPerFt: 0.35, diameterIn: 0.081 },
  { id: '10', label: '10 AWG', ohmPerKft: 1.21, ampacity: 35, maxOcp: 30, costPerFt: 0.55, diameterIn: 0.102 },
  { id: '8', label: '8 AWG', ohmPerKft: 0.764, ampacity: 50, maxOcp: 50, costPerFt: 0.95, diameterIn: 0.128 },
  { id: '6', label: '6 AWG', ohmPerKft: 0.491, ampacity: 65, maxOcp: 65, costPerFt: 1.45, diameterIn: 0.162 },
  { id: '4', label: '4 AWG', ohmPerKft: 0.308, ampacity: 85, maxOcp: 85, costPerFt: 2.25, diameterIn: 0.204 },
  { id: '2', label: '2 AWG', ohmPerKft: 0.194, ampacity: 115, maxOcp: 115, costPerFt: 3.4, diameterIn: 0.258 },
  { id: '1/0', label: '1/0 AWG', ohmPerKft: 0.122, ampacity: 150, maxOcp: 150, costPerFt: 5.2, diameterIn: 0.325 },
  { id: '2/0', label: '2/0 AWG', ohmPerKft: 0.0967, ampacity: 175, maxOcp: 175, costPerFt: 6.4, diameterIn: 0.365 },
  { id: '4/0', label: '4/0 AWG', ohmPerKft: 0.0608, ampacity: 230, maxOcp: 230, costPerFt: 9.8, diameterIn: 0.46 },
];

const BY_ID = new Map(GAUGES.map((g) => [g.id, g]));

export function gauge(id: string): GaugeSpec {
  const g = BY_ID.get(id);
  if (!g) throw new Error(`unknown gauge ${id}`);
  return g;
}

/** Each terminal lug adds a tiny contact resistance (ohms). */
export const LUG_RESISTANCE = 0.0005;

export function wireResistance(gaugeId: string, lengthFt: number): number {
  return (gauge(gaugeId).ohmPerKft * lengthFt) / 1000 + 2 * LUG_RESISTANCE;
}

/** Ambient correction: ampacity derates in heat (NEC 310.15(B)(1), 75°C insulation, simplified). */
export function ambientFactor(ambientC: number): number {
  if (ambientC <= 30) return 1;
  // Linear approximation of the 75°C column: 40°C → 0.88, 50°C → 0.75
  return Math.max(0.3, 1 - (ambientC - 30) * 0.0125);
}

// Thermal model: steady-state conductor temp rises with the square of current.
// At 100% of ampacity the conductor reaches its 75°C rating in a 30°C ambient.
export const WIRE_RATED_RISE = 45;
export const WIRE_SMOKE_C = 105; // insulation starts to degrade
export const WIRE_FIRE_C = 150; // insulation ignites (game threshold)
export const WIRE_TAU_MIN = 4; // thermal time constant, game minutes

export function wireSteadyTemp(amps: number, gaugeId: string, ambientC: number, extraHeatW = 0): number {
  const amp = gauge(gaugeId).ampacity * ambientFactor(ambientC);
  const ratio = Math.abs(amps) / amp;
  return ambientC + WIRE_RATED_RISE * ratio * ratio + extraHeatW * 6;
}

export function wireCost(gaugeId: string, lengthFt: number): number {
  return Math.round(gauge(gaugeId).costPerFt * lengthFt * 100) / 100;
}
