// Time-stepping simulator. Advances the world by `dt` game-minutes, splitting the
// step at the exact moment the first protective device trips, wire ignites or
// part fails, so a fast fuse always beats a slow wire (just like reality).

import { solveWorld, type Solution } from './circuit';
import { MODELS, type SimEvent, type Signals, type StepCtx } from './models';
import { part } from './parts';
import type { Env, Hazard, World } from './types';
import { WIRE_FIRE_C, WIRE_SMOKE_C, WIRE_TAU_MIN, gauge, wireSteadyTemp } from './wire';

export interface EnergyTotals {
  generated: number;
  delivered: number;
  wireLoss: number;
  convLoss: number;
  idleLoss: number;
  batteryLoss: number;
  purchased: number;
  fuel: number; // gallons
}
export const zeroEnergy = (): EnergyTotals => ({ generated: 0, delivered: 0, wireLoss: 0, convLoss: 0, idleLoss: 0, batteryLoss: 0, purchased: 0, fuel: 0 });

export class Simulator {
  sol: Solution | null = null;
  events: SimEvent[] = [];
  signals: Signals = { genRequest: false, genRequestNext: false };
  energy: EnergyTotals = zeroEnergy();

  constructor(public world: World) {}

  emit(e: SimEvent) {
    this.events.push(e);
  }

  solve(env: Env) {
    this.sol = solveWorld(this.world, env);
    return this.sol;
  }

  advance(env: Env, dt: number) {
    let remaining = Math.max(0, dt);
    for (let loop = 0; loop < 20; loop++) {
      const sol = this.solve(env);
      if (this.crossChecks(sol)) continue;
      if (remaining <= 1e-9) break;

      const ctxs = this.stepContexts(sol, env, 0);
      const hazards: Hazard[] = [];
      // An unsettled solve can show absurd voltages: never break things because of it.
      if (sol.converged) {
        for (const c of ctxs) MODELS[c.part.model].hazards?.(c, hazards);
        this.wireHazards(sol, env, hazards);
      }
      let tmin = Infinity;
      for (const h of hazards) tmin = Math.min(tmin, h.t);
      const h = Math.min(remaining, Math.max(0, tmin));
      if (h > 0) this.integrate(sol, env, ctxs, h);
      let applied = false;
      for (const hz of hazards) {
        if (hz.t <= h + 1e-9) {
          hz.apply();
          applied = true;
        }
      }
      remaining -= h;
      if (!applied && remaining <= 1e-9) break;
    }
    return this.sol!;
  }

  private stepContexts(sol: Solution, env: Env, dt: number): StepCtx[] {
    const out: StepCtx[] = [];
    for (const [id, rc] of sol.readCtx) {
      const r = sol.comp.get(id)!;
      out.push({
        ...rc,
        r,
        dt,
        signals: this.signals,
        emit: (e) => this.emit({ ...e, compId: e.compId ?? id }),
      });
    }
    return out;
  }

  private integrate(sol: Solution, env: Env, ctxs: StepCtx[], h: number) {
    for (const c of ctxs) {
      c.dt = h;
      MODELS[c.part.model].step?.(c);
    }
    this.signals.genRequest = this.signals.genRequestNext;
    this.signals.genRequestNext = false;
    // wires
    for (const w of this.world.wires) {
      if (!w.built) continue;
      const r = sol.wire.get(w.id);
      const i = r ? r.i : 0;
      const Tss = w.damaged ? env.ambientC : wireSteadyTemp(i, w.gauge, env.ambientC, i * i * (w.loose ?? 0));
      const T0 = w.tempC ?? env.ambientC;
      w.tempC = Tss + (T0 - Tss) * Math.exp(-h / WIRE_TAU_MIN);
      if (!w.damaged && w.tempC > WIRE_SMOKE_C) {
        w.ins = Math.min(1, (w.ins ?? 0) + (h * (w.tempC - WIRE_SMOKE_C)) / 200);
        if ((w.ins ?? 0) >= 1) {
          w.damaged = 'Insulation melted';
          this.emit({ kind: 'damage', severity: 'bad', title: 'Wire insulation melted', msg: `This ${gauge(w.gauge).label} wire ran too hot for too long. It must be replaced.`, wireId: w.id, concept: 'wire-gauge-ampacity' });
        }
      }
    }
    const f = sol.flows;
    const k = h / 60;
    this.energy.generated += f.generated * k;
    this.energy.delivered += f.delivered * k;
    this.energy.wireLoss += f.wireLoss * k;
    this.energy.convLoss += f.convLoss * k;
    this.energy.idleLoss += f.idleLoss * k;
    this.energy.batteryLoss += f.batteryLoss * k;
    this.energy.purchased += f.purchasedW * k;
    this.energy.fuel += f.fuelGph * k;
  }

  private wireHazards(sol: Solution, env: Env, out: Hazard[]) {
    for (const w of this.world.wires) {
      if (!w.built || w.damaged) continue;
      const r = sol.wire.get(w.id);
      if (!r) continue;
      const Tss = wireSteadyTemp(r.i, w.gauge, env.ambientC, r.i * r.i * (w.loose ?? 0));
      const T0 = w.tempC ?? env.ambientC;
      if (Tss <= WIRE_FIRE_C && T0 < WIRE_FIRE_C) continue;
      const t = T0 >= WIRE_FIRE_C ? 0 : WIRE_TAU_MIN * Math.log((Tss - T0) / (Tss - WIRE_FIRE_C));
      const amps = Math.abs(r.i);
      out.push({
        t,
        kind: 'wire-fire',
        wireId: w.id,
        apply: () => {
          w.damaged = 'Burned';
          w.tempC = env.ambientC;
          const g = gauge(w.gauge);
          const loose = (w.loose ?? 0) > 0.02;
          this.emit({
            kind: 'fire',
            severity: 'critical',
            title: loose ? 'FIRE — loose connection overheated' : 'FIRE — wire overheated',
            msg: loose
              ? `A loose lug on this wire had extra resistance. ${amps.toFixed(1)} A through it made heat right at the terminal (P = I²R) until the insulation caught fire. Torque every connection and inspect with a thermal camera.`
              : `${amps.toFixed(0)} A flowed through ${g.label} wire, which is only good for ${g.ampacity} A. Nothing stopped it, so the copper heated until the insulation ignited. A fuse sized for the wire (≤ ${g.maxOcp} A) would have opened first.`,
            wireId: w.id,
            concept: loose ? 'workmanship-loose' : 'wire-gauge-ampacity',
            code: 'fire',
          });
        },
      });
    }
  }

  /** Physically impossible interconnections are resolved immediately (and destructively). */
  private crossChecks(sol: Solution): boolean {
    let acted = false;
    const comps = new Map(this.world.comps.map((c) => [c.id, c]));
    for (const id of sol.dcOnAc) {
      const c = comps.get(id);
      if (!c || c.st.damaged || c.st.fault) continue;
      if (part(c.part).model === 'inverter') {
        c.st.damaged = 'DC source connected to AC output';
        this.emit({ kind: 'damage', severity: 'bad', title: 'Inverter destroyed — DC on its AC output', msg: 'A battery or DC source was wired onto the 120 V AC side. The inverter tried to drive its sine wave into a solid DC voltage and its output stage failed. DC and AC are separate systems — they only meet THROUGH the inverter.', compId: c.id, concept: 'dc-vs-ac' });
      } else {
        c.st.fault = 'Tripped: DC on AC output';
        this.emit({ kind: 'trip', severity: 'bad', title: 'Generator tripped', msg: 'A DC source was connected to the generator output.', compId: c.id, concept: 'dc-vs-ac' });
      }
      acted = true;
    }
    for (const ids of sol.acParallel) {
      const ac = ids.map((id) => comps.get(id)!).filter((c) => c && !c.st.damaged && !c.st.fault);
      if (ac.length < 2) continue;
      for (const c of ac) {
        if (part(c.part).model === 'inverter') c.st.damaged = 'Paralleled with another AC source';
        else c.st.fault = 'Tripped: out-of-phase paralleling';
      }
      this.emit({ kind: 'damage', severity: 'critical', title: 'Two AC sources connected together!', msg: `${ac.map((c) => part(c.part).short).join(' and ')} had their HOT wires tied directly together. Their sine waves were not synchronized, so at times one pushed +170 V while the other pushed −170 V — a dead short between them. Sharing a neutral is fine; sharing hots is not. This is exactly what a transfer switch prevents (NEC 702.5), and how line workers get killed by "back-feed".`, compId: ac[0].id, concept: 'transfer-switch' });
      acted = true;
    }
    return acted;
  }
}

/** Metal cases sitting at a dangerous voltage relative to earth. */
export function energizedChassis(world: World, sol: Solution): { compId: string; v: number }[] {
  const out: { compId: string; v: number }[] = [];
  for (const c of world.comps) {
    if (!c.built) continue;
    const p = part(c.part);
    if (!p.chassis || !p.terminals.some((t) => t.id === 'G')) continue;
    const n = sol.nodeOf.get(`${c.id}.G`);
    if (n === undefined) continue;
    const v = Math.abs(sol.v[n]);
    if (v > 50) out.push({ compId: c.id, v });
  }
  return out;
}
