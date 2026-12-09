// Canvas renderer: the Sims-like world (zones, trees, buildings, workers,
// weather, night lighting) and the wiring bench (components, terminals, wires).

import { compPart, footprint, part, rotOffset, termDef } from '../engine/parts';
import type { Comp, CompReading, Wire } from '../engine/types';
import { gauge } from '../engine/wire';
import { type Game, wirePos } from '../game/game';
import { ROLE_COLOR } from './util';

export interface Camera {
  x: number;
  y: number;
  scale: number;
}
export interface Hover {
  comp?: string;
  term?: { c: string; t: string };
  wire?: string;
}
export interface Overlay {
  sel?: { comp?: string; wire?: string };
  hover: Hover;
  tool: string;
  wireStart?: { c: string; t: string };
  ghost?: { part: string; x: number; y: number; ok: boolean; rot?: number };
  mouse?: { x: number; y: number };
  probes: { c: string; t: string }[];
  clamp?: string;
  thermal: boolean;
  flow: boolean;
  highlight: Set<string>;
  gauge: string;
}

const BLUE = '#2a6fdb';
type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; kind: 'smoke' | 'spark' | 'rain' | 'fire' | 'exhaust'; size: number };

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
function tempColor(t: number) {
  // 20°C blue → 60 yellow → 105 orange → 150 red/white
  const k = Math.max(0, Math.min(1, (t - 20) / 130));
  const stops = [
    [40, 70, 200],
    [40, 200, 210],
    [250, 220, 40],
    [250, 120, 20],
    [240, 30, 30],
  ];
  const f = k * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(f));
  const u = f - i;
  const c = stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * u));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export class Renderer {
  ctx: CanvasRenderingContext2D;
  W = 0;
  H = 0;
  dpr = 1;
  particles: P[] = [];
  light: HTMLCanvasElement;
  grass: CanvasPattern | null = null;
  wood: CanvasPattern | null = null;
  time = 0;
  fan = new Map<string, number>();
  nameLabels: { txt: string; short: string; x: number; y: number; size: number; prio: number }[] = [];
  /** Draw the queued part labels, greedily skipping any that would overlap one already drawn
   *  (selected/hovered first). A long label that collides falls back to just the tag. */
  flushNameLabels() {
    const ctx = this.ctx;
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const fits = (r: { x0: number; y0: number; x1: number; y1: number }) => !placed.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0);
    const items = this.nameLabels.sort((a, b) => a.prio - b.prio);
    for (const it of items) {
      for (const txt of it.txt === it.short ? [it.txt] : [it.txt, it.short]) {
        if (!txt) continue;
        ctx.font = `600 ${it.size}px Barlow, system-ui, sans-serif`;
        const m = ctx.measureText(txt).width;
        const r = { x0: it.x - m / 2 - 5, y0: it.y - 3, x1: it.x + m / 2 + 5, y1: it.y + it.size + 4 };
        if (it.prio === 0 || fits(r)) {
          placed.push(r);
          this.label(txt, it.x, it.y, '#1e2418', 'center', it.size, true, 'rgba(255,255,255,.72)');
          break;
        }
      }
    }
    this.nameLabels = [];
  }

  constructor(public canvas: HTMLCanvasElement, public cam: Camera) {
    this.ctx = canvas.getContext('2d')!;
    this.light = document.createElement('canvas');
    this.makePatterns();
  }

  makePatterns() {
    const g = document.createElement('canvas');
    g.width = g.height = 96;
    const c = g.getContext('2d')!;
    c.fillStyle = '#7fae5a';
    c.fillRect(0, 0, 96, 96);
    let s = 7;
    for (let i = 0; i < 420; i++) {
      s = (s * 16807) % 2147483647;
      const x = s % 96;
      s = (s * 16807) % 2147483647;
      const y = s % 96;
      c.fillStyle = i % 3 ? 'rgba(60,110,40,.22)' : 'rgba(170,210,110,.25)';
      c.fillRect(x, y, 2, 3);
    }
    this.grass = this.ctx.createPattern(g, 'repeat');
    const w = document.createElement('canvas');
    w.width = 64;
    w.height = 64;
    const d = w.getContext('2d')!;
    d.fillStyle = '#d9c39a';
    d.fillRect(0, 0, 64, 64);
    d.strokeStyle = 'rgba(120,90,50,.25)';
    for (let y = 0; y < 64; y += 8) {
      d.beginPath();
      d.moveTo(0, y + 0.5);
      d.lineTo(64, y + 0.5);
      d.stroke();
      const off = (y / 8) % 2 ? 20 : 44;
      d.beginPath();
      d.moveTo(off + 0.5, y);
      d.lineTo(off + 0.5, y + 8);
      d.stroke();
    }
    this.wood = this.ctx.createPattern(w, 'repeat');
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = Math.max(1, r.width);
    this.H = Math.max(1, r.height);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.light.width = this.canvas.width;
    this.light.height = this.canvas.height;
  }

  sx(x: number) {
    return (x - this.cam.x) * this.cam.scale + this.W / 2;
  }
  sy(y: number) {
    return (y - this.cam.y) * this.cam.scale + this.H / 2;
  }
  toWorld(px: number, py: number) {
    return { x: (px - this.W / 2) / this.cam.scale + this.cam.x, y: (py - this.H / 2) / this.cam.scale + this.cam.y };
  }

  draw(g: Game, ov: Overlay, dt: number) {
    this.time += dt;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#5d8a43';
    ctx.fillRect(0, 0, this.W, this.H);
    const s = this.cam.scale;
    // ground
    ctx.save();
    ctx.translate(this.sx(0), this.sy(0));
    const W = g.ch.world;
    ctx.fillStyle = this.grass!;
    const gs = Math.max(0.35, Math.min(2.5, s / 12));
    ctx.scale(gs, gs);
    ctx.fillRect(0, 0, (W.w * s) / gs, (W.h * s) / gs);
    ctx.restore();
    ctx.strokeStyle = 'rgba(40,60,30,.5)';
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(this.sx(0), this.sy(0), W.w * s, W.h * s);
    ctx.setLineDash([]);

    this.drawZones(g);
    this.drawDepot(g);
    for (const t of g.ch.trees ?? []) this.drawTreeShadow(t);
    // wires under components
    const sol = g.sol;
    // Wires joining the same two parts are fanned out so each stays visible.
    this.fan.clear();
    const pairs = new Map<string, Wire[]>();
    for (const w of g.world.wires) {
      const k = [w.a.c, w.b.c].sort().join('|');
      (pairs.get(k) ?? pairs.set(k, []).get(k)!).push(w);
    }
    for (const ws of pairs.values()) if (ws.length > 1) ws.forEach((w, i) => this.fan.set(w.id, i - (ws.length - 1) / 2));
    for (const w of g.world.wires) this.drawWire(g, w, ov, sol?.wire.get(w.id)?.i ?? 0);
    for (const c of g.world.comps) this.drawComp(g, c, ov, sol?.comp.get(c.id));
    this.flushNameLabels();
    for (const c of g.world.comps) this.drawTerminals(g, c, ov);
    for (const t of g.ch.trees ?? []) this.drawTree(t);
    this.drawWorkers(g);
    this.drawFires(g);
    this.updateParticles(g, dt);
    this.drawWeatherAndNight(g, ov);
    if (ov.thermal) this.drawThermalLegend();
    this.drawToolOverlay(g, ov);
    this.drawLoupe(g, ov);
  }

  /** With the wire or meter tool, when several terminals crowd the cursor, show a magnified
   *  view beside it so the player can see exactly which terminal will be picked. */
  drawLoupe(g: Game, ov: Overlay) {
    if ((ov.tool !== 'wire' && ov.tool !== 'meter') || !ov.mouse) return;
    const mx = this.sx(ov.mouse.x), my = this.sy(ov.mouse.y);
    const near: { x: number; y: number }[] = [];
    for (const c of g.world.comps) {
      if (part(c.part).model === 'bus' || part(c.part).model === 'house') continue;
      for (const t of part(c.part).terminals) {
        const o = rotOffset(t.dx, t.dy, c.rot);
        const x = this.sx(c.x + o.dx), y = this.sy(c.y + o.dy);
        if (Math.hypot(x - mx, y - my) < 34) near.push({ x, y });
      }
    }
    if (near.length < 2) return;
    let dmin = Infinity;
    for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) dmin = Math.min(dmin, Math.hypot(near[i].x - near[j].x, near[i].y - near[j].y));
    if (dmin > 22) return; // roomy enough to aim at directly
    const R = 70, Z = 3;
    let lx = mx + R + 30, ly = my + R + 30;
    if (lx + R > this.W - 4) lx = mx - R - 30;
    if (ly + R > this.H - 4) ly = my - R - 30;
    const ctx = this.ctx, d = this.dpr;
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, R, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.clip();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.canvas, (mx - R / Z) * d, (my - R / Z) * d, ((2 * R) / Z) * d, ((2 * R) / Z) * d, (lx - R) * d, (ly - R) * d, 2 * R * d, 2 * R * d);
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = '#1e2418';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(lx, ly, R, 0, Math.PI * 2);
    ctx.stroke();
    // cursor position inside the loupe
    ctx.strokeStyle = 'rgba(30,36,24,.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(lx - 8, ly); ctx.lineTo(lx + 8, ly); ctx.moveTo(lx, ly - 8); ctx.lineTo(lx, ly + 8);
    ctx.stroke();
    ctx.restore();
  }

  /** Draw a part icon into a small catalog/inspector canvas. */
  thumb(g: Game, partId: string, cv: HTMLCanvasElement) {
    const p = part(partId);
    const keep = this.ctx;
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, cv.width, cv.height);
    const k = Math.min((cv.width - 16) / p.w, (cv.height - 14) / p.h);
    c.save();
    c.translate(cv.width / 2, cv.height / 2);
    this.ctx = c;
    try {
      const st = { soc: 0.8, rating: p.defaultRating, on: true, breakers: [{ rating: 20, closed: true, heat: 0 }, { rating: 20, closed: true, heat: 0 }, { rating: 15, closed: true, heat: 0 }], main: { rating: 60, closed: true, heat: 0 } };
      const fake = { v: 0, i: 0, p: 0, status: '', ok: true, demand: true, level: 0.8, extra: {} };
      this.icon({ id: `thumb-${partId}`, part: partId, x: 0, y: 0, built: true, st }, p.icon, p.w * k, p.h * k, fake, g);
      c.fillStyle = '#fff';
      for (const t of p.terminals) {
        if (p.model === 'bus' || p.model === 'house') continue;
        c.fillStyle = ROLE_COLOR[t.role];
        c.strokeStyle = '#fff';
        c.lineWidth = 1;
        c.beginPath();
        c.arc(t.dx * k, t.dy * k, 3, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }
    } finally {
      this.ctx = keep;
      c.restore();
    }
  }

  // ───────── world ─────────
  drawZones(g: Game) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    for (const z of g.ch.zones) {
      const x = this.sx(z.x);
      const y = this.sy(z.y);
      const w = z.w * s;
      const h = z.h * s;
      if (z.kind === 'road') {
        ctx.fillStyle = z.label ? '#5b5f63' : '#c9b48d';
        ctx.fillRect(x, y, w, h);
        if (z.label) {
          ctx.strokeStyle = '#f2d24b';
          ctx.lineWidth = Math.max(1, s * 0.25);
          ctx.setLineDash([s * 4, s * 3]);
          ctx.beginPath();
          if (w > h) { ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); }
          else { ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); }
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else if (z.kind === 'yard') {
        ctx.fillStyle = 'rgba(214,205,170,.55)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = 'rgba(120,100,60,.6)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.strokeRect(x, y, w, h);
        ctx.setLineDash([]);
      } else if (z.kind === 'sunny') {
        ctx.fillStyle = 'rgba(255,236,140,.22)';
        ctx.fillRect(x, y, w, h);
      } else if (z.kind === 'bench') {
        ctx.fillStyle = 'rgba(0,0,0,.18)';
        ctx.fillRect(x + s * 0.3, y + s * 0.3, w, h);
        ctx.fillStyle = '#b07a46';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = 'rgba(80,45,15,.35)';
        ctx.lineWidth = 1;
        for (let k = 1; k < 6; k++) {
          ctx.beginPath();
          ctx.moveTo(x, y + (h * k) / 6);
          ctx.lineTo(x + w, y + (h * k) / 6);
          ctx.stroke();
        }
        ctx.strokeStyle = '#6e4521';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, w, h);
      } else if (z.kind === 'building') {
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = this.wood!;
        const ws = Math.max(0.4, Math.min(2, s / 20));
        ctx.scale(ws, ws);
        ctx.fillRect(0, 0, w / ws, h / ws);
        ctx.restore();
        ctx.strokeStyle = '#3d3a36';
        ctx.lineWidth = Math.max(3, s * 0.5);
        ctx.strokeRect(x, y, w, h);
        // door gap
        ctx.strokeStyle = '#d9c39a';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.45, y + h);
        ctx.lineTo(x + w * 0.45 + Math.min(w * 0.15, s * 3.5), y + h);
        ctx.stroke();
      }
      if (z.label && z.kind !== 'road' && w > 60) this.label(z.label, x + 6, y + (z.kind === 'building' ? 8 + Math.max(3, s * 0.5) : 6), z.kind === 'building' ? '#4b3a26' : '#3a4a2a', 'left', 13, true);
      if (z.label && z.kind === 'road' && w > 120) this.label(z.label, x + 12, y + 4, '#f5f5f0', 'left', 12, true);
    }
  }

  label(text: string, x: number, y: number, color: string, align: CanvasTextAlign = 'center', size = 12, bold = false, bg?: string) {
    const ctx = this.ctx;
    ctx.font = `${bold ? 600 : 500} ${size}px Barlow, system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    if (bg) {
      const m = ctx.measureText(text).width;
      const bx = align === 'center' ? x - m / 2 - 4 : align === 'right' ? x - m - 4 : x - 4;
      ctx.fillStyle = bg;
      rr(ctx, bx, y - 2, m + 8, size + 5, 4);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  drawTreeShadow(t: { x: number; y: number; r: number }) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(20,50,20,.25)';
    ctx.beginPath();
    ctx.ellipse(this.sx(t.x + t.r * 0.25), this.sy(t.y + t.r * 0.8), t.r * 1.35 * this.cam.scale, t.r * 1.0 * this.cam.scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  drawTree(t: { x: number; y: number; r: number }) {
    const ctx = this.ctx;
    const x = this.sx(t.x);
    const y = this.sy(t.y);
    const r = t.r * this.cam.scale;
    const grd = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    grd.addColorStop(0, '#6fae4f');
    grd.addColorStop(1, '#2f6b2c');
    ctx.globalAlpha = 0.93;
    ctx.fillStyle = grd;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + t.x;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * r * 0.35, y + Math.sin(a) * r * 0.35, r * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawDepot(g: Game) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    const x = this.sx(g.ch.depot.x);
    const y = this.sy(g.ch.depot.y);
    const w = 6.5 * s;
    const h = 3 * s;
    if (w < 8) return;
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    rr(ctx, x - w / 2 + s * 0.3, y - h / 2 + s * 0.3, w, h, s * 0.6);
    ctx.fill();
    ctx.fillStyle = '#f4f4f0';
    rr(ctx, x - w / 2, y - h / 2, w, h, s * 0.6);
    ctx.fill();
    ctx.fillStyle = '#ffcf1a';
    ctx.fillRect(x - w / 2, y - h * 0.12, w, h * 0.24);
    ctx.fillStyle = '#9fb7c9';
    rr(ctx, x + w / 2 - s * 1.6, y - h / 2 + s * 0.35, s * 1.2, h - s * 0.7, s * 0.3);
    ctx.fill();
    if (w > 70) this.label('Crew truck', x, y + h / 2 + 3, '#24301c', 'center', 11, true);
  }

  // ───────── wires ─────────
  wireEnds(g: Game, w: Wire) {
    return { a: wirePos(g.world, w.a), b: wirePos(g.world, w.b) };
  }
  wireColor(g: Game, w: Wire) {
    const ta = termDef(g.comp(w.a.c)?.part ?? '', w.a.t);
    const tb = termDef(g.comp(w.b.c)?.part ?? '', w.b.t);
    const roles = [ta?.role, tb?.role];
    if (roles.includes('ground')) return ROLE_COLOR.ground;
    if (roles.includes('neutral')) return ROLE_COLOR.neutral;
    if (roles.includes('line2')) return ROLE_COLOR.line2;
    if (roles.includes('line')) return ROLE_COLOR.line;
    if (roles.includes('pos')) return roles.includes('neg') && roles[0] === 'neg' ? ROLE_COLOR.neg : ROLE_COLOR.pos;
    if (roles.includes('neg')) return ROLE_COLOR.neg;
    return '#8a6a3a';
  }
  drawWire(g: Game, w: Wire, ov: Overlay, amps: number) {
    const ctx = this.ctx;
    const { a, b } = this.wireEnds(g, w);
    const ax = this.sx(a.x);
    const ay = this.sy(a.y);
    const bx = this.sx(b.x);
    const by = this.sy(b.y);
    // Polyline: straight, or a dog-leg when fanned out from a parallel wire.
    const pts: [number, number][] = [[ax, ay]];
    const off = this.fan.get(w.id);
    const L0 = Math.hypot(bx - ax, by - ay) || 1;
    if (off && L0 > 40) {
      const k = off * Math.max(6, Math.min(16, this.cam.scale * 0.25));
      const nx = (-(by - ay) / L0) * k;
      const ny = ((bx - ax) / L0) * k;
      const e = Math.min(0.2, 18 / L0);
      pts.push([ax + (bx - ax) * e + nx, ay + (by - ay) * e + ny], [bx - (bx - ax) * e + nx, by - (by - ay) * e + ny]);
    }
    pts.push([bx, by]);
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let q = 1; q < pts.length; q++) ctx.lineTo(pts[q][0], pts[q][1]);
    };
    const gs = gauge(w.gauge);
    const zoomK = Math.max(0.5, Math.min(1.6, this.cam.scale / 30));
    const width = (1.6 + gs.diameterIn * 22) * zoomK;
    const sel = ov.sel?.wire === w.id;
    const hov = ov.hover.wire === w.id;
    const hl = ov.highlight.has(w.id);
    const col = this.wireColor(g, w);
    ctx.lineCap = 'round';
    if (!w.built) {
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = Math.max(2, width);
      ctx.setLineDash([7, 5]);
      trace();
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1, width * 0.4);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    if (sel || hov || hl) {
      ctx.strokeStyle = sel ? 'rgba(42,111,219,.55)' : hl ? 'rgba(255,190,0,.7)' : 'rgba(255,255,255,.55)';
      ctx.lineWidth = width + 8;
      trace();
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,.55)';
    ctx.lineWidth = width + 2;
    trace();
    ctx.stroke();
    ctx.strokeStyle = w.damaged ? '#2b2522' : col;
    ctx.lineWidth = width;
    ctx.stroke();
    const temp = w.tempC ?? 20;
    if (ov.thermal) {
      ctx.strokeStyle = tempColor(temp);
      ctx.lineWidth = width + 2;
      ctx.stroke();
      if ((w.loose ?? 0) > 0.02 && Math.abs(amps) > 0.5) {
        const r = 4 + Math.min(14, amps * amps * (w.loose ?? 0) * 0.8);
        const grd = ctx.createRadialGradient(bx, by, 0, bx, by, r * 2);
        grd.addColorStop(0, 'rgba(255,255,200,.95)');
        grd.addColorStop(0.4, 'rgba(255,80,20,.8)');
        grd.addColorStop(1, 'rgba(255,0,0,0)');
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(bx, by, r * 2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (temp > 60 && !w.damaged) {
      ctx.strokeStyle = `rgba(255,${Math.max(0, 200 - (temp - 60) * 2)},0,${Math.min(0.85, (temp - 60) / 80)})`;
      ctx.lineWidth = width + 3;
      ctx.stroke();
      if (temp > 105 && Math.random() < 0.3) this.spawn('smoke', (a.x + b.x) / 2 + (Math.random() - 0.5) * 1.5, (a.y + b.y) / 2);
    }
    if (w.damaged) {
      const mx = pts.length > 2 ? (pts[1][0] + pts[2][0]) / 2 : (ax + bx) / 2;
      const my = pts.length > 2 ? (pts[1][1] + pts[2][1]) / 2 : (ay + by) / 2;
      ctx.strokeStyle = '#e8251a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(mx - 6, my - 6);
      ctx.lineTo(mx + 6, my + 6);
      ctx.moveTo(mx + 6, my - 6);
      ctx.lineTo(mx - 6, my + 6);
      ctx.stroke();
    }
    if (w.removing || w.repairing) {
      ctx.strokeStyle = w.removing ? '#e8251a' : '#f2a900';
      ctx.setLineDash([7, 5]);
      ctx.lineWidth = 4;
      trace();
      ctx.stroke();
      ctx.setLineDash([]);
      const q = pts.length > 2 ? 1 : 0;
      const mx = (pts[q][0] + pts[q + 1][0]) / 2;
      const my = (pts[q][1] + pts[q + 1][1]) / 2;
      this.label(w.removing ? '✕ REMOVE' : 'REPLACE', mx, my - 8, '#fff', 'center', 11, true, w.removing ? '#e8251a' : '#b57d00');
    }
    // current flow: dots marching in the direction of conventional current
    if (ov.flow && !w.damaged && Math.abs(amps) > 0.003) {
      const segs = pts.slice(1).map((p, q) => ({ x0: pts[q][0], y0: pts[q][1], dx: p[0] - pts[q][0], dy: p[1] - pts[q][1], l: Math.hypot(p[0] - pts[q][0], p[1] - pts[q][1]) }));
      const len = segs.reduce((acc, sg) => acc + sg.l, 0);
      if (len < 4) return;
      const at = (d: number): [number, number] => {
        for (const sg of segs) { if (d <= sg.l) return [sg.x0 + (sg.dx * d) / (sg.l || 1), sg.y0 + (sg.dy * d) / (sg.l || 1)]; d -= sg.l; }
        return [bx, by];
      };
      const ratio = Math.min(3, Math.abs(amps) / gs.ampacity);
      const speed = 12 + 140 * Math.sqrt(ratio);
      const gap = 16;
      const off = ((this.time * speed) % gap) * Math.sign(amps);
      ctx.fillStyle = ratio > 1 ? '#ff3b1f' : 'rgba(255,240,120,.95)';
      const r = Math.max(1.5, width * 0.32);
      for (let d = (off + gap) % gap; d < len; d += gap) {
        const [px, py] = at(d);
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // ───────── components ─────────
  drawComp(g: Game, c: Comp, ov: Overlay, r: CompReading | undefined) {
    const ctx = this.ctx;
    const p = compPart(c);
    const s = this.cam.scale;
    const x = this.sx(c.x);
    const y = this.sy(c.y);
    const w = p.w * s;
    const h = p.h * s;
    const F = footprint(c);
    const fh = F.h * s;
    if (x + w < -50 || x - w > this.W + 50 || y + h < -50 || y - h > this.H + 50) return;
    ctx.save();
    ctx.translate(x, y);
    if (c.rot) ctx.rotate((c.rot * Math.PI) / 2);
    if (!c.built) ctx.globalAlpha = 0.55;
    // drop shadow
    if (p.model !== 'house' && p.model !== 'rod') {
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      rr(ctx, -w / 2 + s * 0.12, -h / 2 + s * 0.15, w, h, Math.min(w, h) * 0.15);
      ctx.fill();
    }
    this.icon(c, p.icon, w, h, r, g);
    if (ov.thermal && c.built) {
      const t = c.st.tempC ?? (r && r.p > 0 && p.model === 'load' ? 25 + (r.p / (p.params.p as number || 1)) * 15 : 22);
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = tempColor(t);
      rr(ctx, -w / 2, -h / 2, w, h, 4);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (c.st.damaged) {
      ctx.fillStyle = 'rgba(30,25,20,.55)';
      rr(ctx, -w / 2, -h / 2, w, h, 4);
      ctx.fill();
      this.warnTri(0, 0, Math.min(18, Math.max(8, Math.min(w, h) * 0.45)));
    }
    ctx.globalAlpha = 1;
    const sel = ov.sel?.comp === c.id;
    const hov = ov.hover.comp === c.id;
    if (!c.built) {
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      rr(ctx, -w / 2 - 2, -h / 2 - 2, w + 4, h + 4, 5);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (c.removing || c.replacing) {
      ctx.strokeStyle = c.removing ? '#e8251a' : '#f2a900';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      rr(ctx, -w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 5);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (sel || hov || ov.highlight.has(c.id)) {
      ctx.strokeStyle = sel ? BLUE : ov.highlight.has(c.id) ? '#ffb400' : 'rgba(255,255,255,.9)';
      ctx.lineWidth = sel ? 3 : 2;
      rr(ctx, -w / 2 - 4, -h / 2 - 4, w + 8, h + 8, 6);
      ctx.stroke();
    }
    if (c.st.locked) this.padlock(w / 2 - 2, -h / 2 - 2, Math.max(9, Math.min(16, s * 0.5)));
    ctx.restore();
    if (p.model !== 'house') {
      // Tag (or the player's own label) so identical parts can be told apart.
      const full = c.name ?? `${c.tag ?? ''} · ${p.short}`;
      const txt = s * Math.max(p.w, 1) > 34 ? full : s > 12 ? (c.name ?? c.tag ?? '') : '';
      // Queued, not drawn: flushNameLabels() places them so they never pile up on each other.
      if (txt) this.nameLabels.push({ txt, short: c.name ?? c.tag ?? '', x, y: y + fh / 2 + 4, size: s > 50 ? 12 : 11, prio: ov.sel?.comp === c.id || ov.hover.comp === c.id ? 0 : 1 });
    }
    if (c.removing || c.replacing || c.st.nextOpts) this.label(c.removing ? '✕ REMOVE & SELL' : 'SWAP', x, y - fh / 2 - 16, '#fff', 'center', 11, true, c.removing ? '#e8251a' : '#b57d00');
    if (p.model === 'house') this.label(c.name ?? 'House', x, y - h / 2 - 18, '#fff', 'center', 13, true, 'rgba(20,24,18,.75)');
  }

  warnTri(x: number, y: number, r: number) {
    const ctx = this.ctx;
    ctx.fillStyle = '#ffcf1a';
    ctx.strokeStyle = '#1d1d1f';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.95, y + r * 0.7);
    ctx.lineTo(x - r * 0.95, y + r * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1d1d1f';
    ctx.fillRect(x - r * 0.08, y - r * 0.45, r * 0.16, r * 0.6);
    ctx.fillRect(x - r * 0.08, y + r * 0.3, r * 0.16, r * 0.16);
  }
  padlock(x: number, y: number, r: number) {
    const ctx = this.ctx;
    ctx.strokeStyle = '#1d1d1f';
    ctx.lineWidth = Math.max(1.5, r * 0.18);
    ctx.beginPath();
    ctx.arc(x, y - r * 0.15, r * 0.38, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#e8251a';
    rr(ctx, x - r * 0.55, y - r * 0.15, r * 1.1, r * 0.85, r * 0.15);
    ctx.fill();
    ctx.stroke();
  }

  icon(c: Comp, icon: string, w: number, h: number, r: CompReading | undefined, g: Game) {
    const ctx = this.ctx;
    const p = compPart(c);
    const lvl = r?.level ?? 0;
    const box = (fill: string, stroke = 'rgba(0,0,0,.55)', rad = Math.min(w, h) * 0.12) => {
      ctx.fillStyle = fill;
      rr(ctx, -w / 2, -h / 2, w, h, rad);
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    };
    const text = (t: string, yy: number, size: number, color = '#fff') => {
      if (size < 7) return;
      ctx.font = `600 ${size}px Barlow, system-ui, sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t, 0, yy);
    };
    const statusDot = (ok: boolean, warn = false) => {
      ctx.fillStyle = warn ? '#ff3b1f' : ok ? '#3ee07a' : '#59606a';
      ctx.beginPath();
      ctx.arc(w / 2 - Math.min(w, h) * 0.14, -h / 2 + Math.min(w, h) * 0.14, Math.max(2, Math.min(w, h) * 0.06), 0, Math.PI * 2);
      ctx.fill();
    };
    switch (icon) {
      case 'battery': {
        box(p.color ?? '#30343a');
        ctx.fillStyle = 'rgba(255,255,255,.12)';
        ctx.fillRect(-w / 2 + 2, -h / 2 + 2, w - 4, h * 0.22);
        const soc = Math.max(0, Math.min(1, c.st.soc ?? 0));
        const bw = w * 0.7;
        ctx.fillStyle = 'rgba(0,0,0,.4)';
        ctx.fillRect(-bw / 2, h * 0.18, bw, h * 0.16);
        ctx.fillStyle = soc > 0.5 ? '#3ee07a' : soc > 0.25 ? '#ffcf1a' : '#ff3b1f';
        ctx.fillRect(-bw / 2, h * 0.18, bw * soc, h * 0.16);
        text(`${p.params.vNom}V`, -h * 0.06, Math.min(h * 0.32, w * 0.22));
        if (c.st.on === false) {
          // − lead lifted for service: grey it out and show the open lead
          ctx.fillStyle = 'rgba(20,20,22,.55)';
          ctx.fillRect(-w / 2, -h / 2, w, h);
          ctx.fillStyle = '#ffcf1a';
          ctx.font = `700 ${Math.max(8, Math.min(h * 0.22, 14))}px Barlow, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText('DISCONNECTED', 0, h * 0.42);
        }
        break;
      }
      case 'pv': {
        ctx.fillStyle = '#c8ced4';
        rr(ctx, -w / 2, -h / 2, w, h, 2);
        ctx.fill();
        ctx.fillStyle = '#1c3a6e';
        ctx.fillRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4);
        ctx.strokeStyle = 'rgba(160,190,240,.45)';
        ctx.lineWidth = 1;
        const cols = Math.max(2, Math.round(p.w * 1.7));
        const rows = Math.max(2, Math.round(p.h * 1.7));
        for (let i = 1; i < cols; i++) { ctx.beginPath(); ctx.moveTo(-w / 2 + 2 + ((w - 4) * i) / cols, -h / 2 + 2); ctx.lineTo(-w / 2 + 2 + ((w - 4) * i) / cols, h / 2 - 2); ctx.stroke(); }
        for (let i = 1; i < rows; i++) { ctx.beginPath(); ctx.moveTo(-w / 2 + 2, -h / 2 + 2 + ((h - 4) * i) / rows); ctx.lineTo(w / 2 - 2, -h / 2 + 2 + ((h - 4) * i) / rows); ctx.stroke(); }
        if (lvl > 0.05) {
          const grd = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
          grd.addColorStop(0, `rgba(255,255,255,${0.25 * lvl})`);
          grd.addColorStop(0.5, 'rgba(255,255,255,0)');
          ctx.fillStyle = grd;
          ctx.fillRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4);
        }
        if ((c.st.dirt ?? 0) > 0.05) {
          ctx.fillStyle = `rgba(140,110,60,${Math.min(0.5, c.st.dirt! * 1.5)})`;
          ctx.fillRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4);
        }
        break;
      }
      case 'charger': {
        box('#e9e7e1');
        ctx.strokeStyle = '#333';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-w / 2, 0);
        ctx.lineTo(-w / 2 - w * 0.4, h * 0.3);
        ctx.stroke();
        this.bolt(0, 0, Math.min(w, h) * 0.32, (r?.i ?? 0) > 0.2 ? '#f2a900' : '#888');
        break;
      }
      case 'genset': {
        box('#f2c14e');
        ctx.fillStyle = 'rgba(0,0,0,.35)';
        for (let k = 0; k < 5; k++) ctx.fillRect(-w * 0.4 + k * w * 0.12, -h * 0.3, w * 0.06, h * 0.6);
        text('GEN', 0, h * 0.32, '#3a2a00');
        statusDot(!!r?.ok, !!c.st.fault);
        if (r?.ok && Math.random() < 0.25) this.spawn('exhaust', c.x - p.w / 2, c.y - p.h / 2);
        break;
      }
      case 'cc': {
        box(p.color ?? '#e9e7e1', 'rgba(0,0,0,.55)');
        ctx.fillStyle = '#163a24';
        ctx.fillRect(-w * 0.32, -h * 0.3, w * 0.64, h * 0.22);
        ctx.fillStyle = (r?.i ?? 0) > 0.2 ? '#7dff9e' : '#2a5a3a';
        ctx.fillRect(-w * 0.28, -h * 0.26, w * 0.56 * Math.min(1, lvl + 0.05), h * 0.14);
        this.sun(0, h * 0.15, Math.min(w, h) * 0.16, (r?.p ?? 0) > 1 ? '#f2a900' : '#888');
        break;
      }
      case 'inverter': {
        box(p.color ?? '#5d6770');
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = Math.max(1, h * 0.06);
        ctx.beginPath();
        for (let k = 0; k <= 20; k++) {
          const xx = -w * 0.3 + (w * 0.6 * k) / 20;
          const yy = -Math.sin((k / 20) * Math.PI * 2) * h * 0.18;
          if (k) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy);
        }
        ctx.stroke();
        statusDot(!!r?.ok, !!c.st.fault || !!c.st.damaged);
        if (c.st.on === false) text('OFF', h * 0.32, Math.min(h * 0.22, 11));
        break;
      }
      case 'fuse': {
        ctx.fillStyle = 'rgba(220,235,245,.9)';
        rr(ctx, -w / 2, -h / 2, w, h, h * 0.45);
        ctx.fill();
        ctx.fillStyle = '#b9873f';
        ctx.fillRect(-w / 2, -h / 2, w * 0.2, h);
        ctx.fillRect(w / 2 - w * 0.2, -h / 2, w * 0.2, h);
        ctx.strokeStyle = c.st.blown ? '#333' : '#8a6a3a';
        ctx.lineWidth = Math.max(1, h * 0.12);
        ctx.beginPath();
        ctx.moveTo(-w * 0.3, 0);
        if (c.st.blown) { ctx.lineTo(-w * 0.05, h * 0.15); ctx.moveTo(w * 0.05, -h * 0.15); }
        ctx.lineTo(w * 0.3, 0);
        ctx.stroke();
        if (c.st.pulled) { ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(-w * 0.3, -h / 2, w * 0.6, h); }
        if (w > 30) text(`${c.st.rating}A`, -h * 0.95, Math.min(11, h * 0.8), '#222');
        break;
      }
      case 'breaker': {
        box('#2b2f34');
        const on = c.st.on !== false && !c.st.blown;
        ctx.fillStyle = c.st.blown ? '#ff8a1f' : on ? '#e9e7e1' : '#9aa0a6';
        ctx.fillRect(-w * 0.2, on ? -h * 0.32 : c.st.blown ? -h * 0.08 : h * 0.05, w * 0.4, h * 0.27);
        if (w > 18) text(`${c.st.rating}`, h * 0.3, Math.min(10, w * 0.35));
        break;
      }
      case 'disconnect': {
        box('#8d969e');
        const on = c.st.on !== false;
        ctx.save();
        ctx.rotate(on ? 0 : -Math.PI / 2);
        ctx.fillStyle = on ? '#e8251a' : '#555';
        ctx.fillRect(-w * 0.08, -h * 0.35, w * 0.16, h * 0.45);
        ctx.restore();
        text(on ? 'ON' : 'OFF', h * 0.32, Math.min(10, w * 0.25));
        break;
      }
      case 'switch': {
        box('#f4f4f0', 'rgba(0,0,0,.4)');
        const on = c.st.on !== false;
        ctx.fillStyle = '#d8d6d0';
        rr(ctx, -w * 0.14, -h * 0.3, w * 0.28, h * 0.6, 3);
        ctx.fill();
        ctx.fillStyle = on ? '#2e9e5b' : '#666';
        rr(ctx, -w * 0.1, on ? -h * 0.28 : 0, w * 0.2, h * 0.28, 2);
        ctx.fill();
        break;
      }
      case 'panel': {
        box('#a7aeb5');
        ctx.fillStyle = '#7d858c';
        ctx.fillRect(-w * 0.38, -h * 0.42, w * 0.76, h * 0.84);
        const brs = c.st.breakers ?? [];
        const n = brs.length + 1;
        for (let k = 0; k < n; k++) {
          const b = k === 0 ? c.st.main : brs[k - 1];
          const yy = -h * 0.36 + (h * 0.72 * k) / n;
          const bh = (h * 0.72) / n - 3;
          ctx.fillStyle = k === 0 ? '#1d1d1f' : '#2b2f34';
          ctx.fillRect(-w * 0.3, yy, w * 0.6, bh);
          ctx.fillStyle = b?.tripped ? '#ff8a1f' : b?.closed ? '#e9e7e1' : '#666';
          ctx.fillRect(b?.closed ? w * 0.02 : -w * 0.18, yy + bh * 0.25, w * 0.16, bh * 0.5);
        }
        if (c.st.bonded) {
          ctx.strokeStyle = '#2e9e5b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-w / 2 + 3, h * 0.1);
          ctx.lineTo(-w / 2 + 3, h * 0.4);
          ctx.stroke();
        }
        break;
      }
      case 'ats': {
        box('#9aa3ab');
        const em = c.st.pos === 'emergency';
        text(em ? 'GEN' : 'NORM', 0, Math.min(h * 0.22, 12), em ? '#ffcf1a' : '#fff');
        statusDot(true, em);
        break;
      }
      case 'spd': {
        box('#3a4048');
        this.bolt(0, 0, Math.min(w, h) * 0.32, c.st.damaged ? '#777' : '#ffcf1a');
        break;
      }
      case 'rod': {
        const k = Math.min(w, h) / 2;
        ctx.fillStyle = '#c8742c';
        ctx.beginPath();
        ctx.arc(0, 0, k * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2e9e5b';
        ctx.lineWidth = Math.max(1.5, k * 0.14);
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(-k * (0.9 - i * 0.28), k * (0.62 + i * 0.22));
          ctx.lineTo(k * (0.9 - i * 0.28), k * (0.62 + i * 0.22));
          ctx.stroke();
        }
        break;
      }
      case 'bus': {
        ctx.fillStyle = '#c8742c';
        rr(ctx, -w / 2, -h / 2, w, h, h * 0.3);
        ctx.fill();
        ctx.fillStyle = p.color ?? '#333';
        ctx.fillRect(-w / 2, -h / 2, w * 0.12, h);
        ctx.fillStyle = 'rgba(80,50,20,.6)';
        for (let k = 1; k < 6; k++) { ctx.beginPath(); ctx.arc(-w / 2 + (w * k) / 6, 0, Math.max(1, h * 0.15), 0, Math.PI * 2); ctx.fill(); }
        break;
      }
      case 'bulb': {
        const on = lvl > 0.02 && !c.st.damaged;
        const rad = Math.min(w, h) * 0.42;
        if (on) {
          const grd = ctx.createRadialGradient(0, 0, 0, 0, 0, rad * 2.4);
          grd.addColorStop(0, `rgba(255,240,170,${Math.min(0.9, lvl)})`);
          grd.addColorStop(1, 'rgba(255,220,120,0)');
          ctx.fillStyle = grd;
          ctx.beginPath();
          ctx.arc(0, 0, rad * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = on ? `rgb(255,${Math.round(200 + 50 * Math.min(1, lvl))},${Math.round(90 + 100 * Math.min(1, lvl))})` : '#e8e6df';
        ctx.strokeStyle = '#7a776e';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, -h * 0.05, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = on ? '#c86400' : '#888';
        ctx.beginPath();
        ctx.moveTo(-rad * 0.4, 0);
        ctx.quadraticCurveTo(0, -rad * 0.7, rad * 0.4, 0);
        ctx.stroke();
        break;
      }
      case 'led': {
        const i = Math.max(0, lvl);
        const rad = Math.min(w, h) * 0.42;
        if (i > 0.02 && !c.st.damaged) {
          const grd = ctx.createRadialGradient(0, 0, 0, 0, 0, rad * 3);
          grd.addColorStop(0, `rgba(255,60,60,${Math.min(0.9, i)})`);
          grd.addColorStop(1, 'rgba(255,0,0,0)');
          ctx.fillStyle = grd;
          ctx.beginPath();
          ctx.arc(0, 0, rad * 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = i > 0.02 ? `rgb(255,${Math.round(60 + 120 * Math.min(1, i))},${Math.round(60 + 80 * Math.min(1, i))})` : '#7a1f1f';
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ddd';
        ctx.fillRect(rad * 0.55, -rad * 0.2, rad * 0.25, rad * 0.4);
        break;
      }
      case 'resistor': {
        ctx.fillStyle = '#d8c39a';
        rr(ctx, -w * 0.32, -h / 2, w * 0.64, h, h * 0.4);
        ctx.fill();
        const bands: Record<string, string[]> = { r47: ['#e8d21a', '#8a2be2', '#111'], r470: ['#e8d21a', '#8a2be2', '#7a4a1a'], r4k7: ['#e8d21a', '#8a2be2', '#d7263d'] };
        (bands[p.id] ?? []).forEach((col, k) => { ctx.fillStyle = col; ctx.fillRect(-w * 0.2 + k * w * 0.12, -h / 2, w * 0.06, h); });
        ctx.fillStyle = '#c9a227';
        ctx.fillRect(w * 0.18, -h / 2, w * 0.05, h);
        if ((r?.p ?? 0) > (p.params.pMax as number) && Math.random() < 0.3) this.spawn('smoke', c.x, c.y);
        break;
      }
      case 'lightbar': {
        box('#202326');
        const on = lvl > 0.1 && !c.st.damaged;
        const n = 6;
        for (let k = 0; k < n; k++) {
          ctx.fillStyle = on ? `rgba(255,255,235,${0.5 + 0.5 * Math.min(1, lvl)})` : '#4a4f55';
          ctx.fillRect(-w * 0.42 + (w * 0.84 * k) / n + 2, -h * 0.25, (w * 0.84) / n - 4, h * 0.5);
        }
        break;
      }
      case 'fan': {
        const rad = Math.min(w, h) * 0.46;
        ctx.fillStyle = '#d6dadd';
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#555';
        ctx.stroke();
        const dir = r && r.v < 0 ? -1 : 1;
        const fs = c.st as { fanAng?: number };
        const spin = (fs.fanAng = (fs.fanAng ?? 0) + dir * Math.min(1, lvl) * 0.5);
        ctx.fillStyle = '#6a7680';
        for (let k = 0; k < 3; k++) {
          ctx.save();
          ctx.rotate(spin + (k * Math.PI * 2) / 3);
          ctx.beginPath();
          ctx.ellipse(rad * 0.45, 0, rad * 0.42, rad * 0.16, 0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = '#333';
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.14, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'fridge': {
        box('#f4f6f7', 'rgba(0,0,0,.4)', 4);
        ctx.strokeStyle = 'rgba(0,0,0,.3)';
        ctx.beginPath();
        ctx.moveTo(-w / 2, -h * 0.12);
        ctx.lineTo(w / 2, -h * 0.12);
        ctx.stroke();
        ctx.fillStyle = '#9aa';
        ctx.fillRect(w * 0.3, -h * 0.4, w * 0.05, h * 0.2);
        ctx.fillRect(w * 0.3, 0, w * 0.05, h * 0.3);
        statusDot(!!r?.ok && lvl > 0.1, !!r?.warn);
        break;
      }
      case 'aclight': {
        const on = lvl > 0.1 && !c.st.damaged;
        box(on ? '#fff6d8' : '#dedcd5', 'rgba(0,0,0,.4)', h * 0.4);
        break;
      }
      case 'pump': {
        ctx.fillStyle = '#2f6fa8';
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(w, h) * 0.44, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#123';
        ctx.stroke();
        ctx.fillStyle = '#9cc8ea';
        ctx.beginPath();
        ctx.arc(0, 0, Math.min(w, h) * 0.18, 0, Math.PI * 2);
        ctx.fill();
        statusDot(lvl > 0.1);
        break;
      }
      case 'microwave': {
        box('#ececec');
        ctx.fillStyle = lvl > 0.1 ? '#ffd36b' : '#333';
        ctx.fillRect(-w * 0.4, -h * 0.32, w * 0.55, h * 0.64);
        break;
      }
      case 'tv': {
        box('#111');
        ctx.fillStyle = lvl > 0.1 ? '#4aa3ff' : '#222';
        ctx.fillRect(-w * 0.45, -h * 0.35, w * 0.9, h * 0.7);
        break;
      }
      case 'heater': {
        box('#ddd');
        ctx.strokeStyle = lvl > 0.1 ? '#ff6a1f' : '#888';
        ctx.lineWidth = 2;
        for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(-w * 0.35, -h * 0.3 + k * h * 0.2); ctx.lineTo(w * 0.35, -h * 0.3 + k * h * 0.2); ctx.stroke(); }
        break;
      }
      case 'house': {
        this.house(c, w, h, r, g);
        break;
      }
      default:
        box('#ccc');
    }
  }

  house(c: Comp, w: number, h: number, r: CompReading | undefined, g: Game) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.fillRect(-w / 2 + s, -h / 2 + s, w, h);
    const hue = 15 + Math.round(hash(c.id) * 30);
    ctx.fillStyle = `hsl(${hue},38%,46%)`;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    // hip roof planes
    ctx.fillStyle = `hsl(${hue},32%,38%)`;
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h / 2);
    ctx.lineTo(-w * 0.2, 0);
    ctx.lineTo(-w / 2, h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `hsl(${hue},40%,54%)`;
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h / 2);
    ctx.lineTo(w / 2, -h / 2);
    ctx.lineTo(w * 0.2, 0);
    ctx.lineTo(-w * 0.2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-w * 0.2, 0);
    ctx.lineTo(w * 0.2, 0);
    ctx.stroke();
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    // windows glow when powered
    const lit = !!r?.ok;
    const night = g.hour < 7 || g.hour > 18;
    ctx.fillStyle = lit ? (night ? '#ffe28a' : '#cfe3f2') : '#3b4652';
    for (const [fx, fy] of [[-0.35, -0.42], [0.1, -0.42], [0.35, 0.42], [-0.1, 0.42]]) ctx.fillRect(w * fx - s * 1.2, h * fy - s * 0.5, s * 2.4, s * 1);
    // service mast / meter
    ctx.fillStyle = '#ddd';
    ctx.fillRect(-w / 2 - s * 0.6, h * 0.25 - s * 0.4, s * 1.2, s * 3.4);
    ctx.fillStyle = lit ? '#3ee07a' : '#ff3b1f';
    ctx.beginPath();
    ctx.arc(-w / 2, h * 0.25 - s * 0.9, Math.max(2, s * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }

  bolt(x: number, y: number, r: number, color: string) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + r * 0.2, y - r);
    ctx.lineTo(x - r * 0.5, y + r * 0.1);
    ctx.lineTo(x - r * 0.05, y + r * 0.1);
    ctx.lineTo(x - r * 0.25, y + r);
    ctx.lineTo(x + r * 0.5, y - r * 0.15);
    ctx.lineTo(x + r * 0.05, y - r * 0.15);
    ctx.closePath();
    ctx.fill();
  }
  sun(x: number, y: number, r: number, color: string) {
    const ctx = this.ctx;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.15);
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7);
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      ctx.stroke();
    }
  }

  termRadius() {
    return Math.max(3.5, Math.min(9, this.cam.scale * 0.13));
  }
  drawTerminals(g: Game, c: Comp, ov: Overlay) {
    const s = this.cam.scale;
    const p = part(c.part);
    const show = s >= 14 || ov.tool === 'wire' || ov.tool === 'meter';
    if (!show && p.model !== 'house') return;
    if (p.model === 'house' && s < 5) return;
    const ctx = this.ctx;
    const rad = this.termRadius();
    const F = footprint(c);
    for (const t0 of p.terminals) {
      const t = { ...t0, ...rotOffset(t0.dx, t0.dy, c.rot) };
      const x = this.sx(c.x + t.dx);
      const y = this.sy(c.y + t.dy);
      const hov = ov.hover.term?.c === c.id && ov.hover.term.t === t.id;
      const start = ov.wireStart?.c === c.id && ov.wireStart.t === t.id;
      const probe = ov.probes.findIndex((q) => q.c === c.id && q.t === t.id);
      const hl = ov.highlight.has(`${c.id}.${t.id}`);
      if (p.model === 'bus') {
        if (hov || start) {
          ctx.strokeStyle = BLUE;
          ctx.lineWidth = 3;
          rr(ctx, this.sx(c.x - F.w / 2) - 3, this.sy(c.y - F.h / 2) - 3, F.w * s + 6, F.h * s + 6, 4);
          ctx.stroke();
        }
        continue;
      }
      const R = rad * (hov || start ? 1.45 : 1);
      ctx.fillStyle = ROLE_COLOR[t.role];
      ctx.strokeStyle = t.role === 'neutral' ? '#555' : '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (t.role === 'pass') {
        ctx.fillStyle = '#e7c98f';
        ctx.beginPath();
        ctx.arc(x, y, R * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      if (start || hl) {
        ctx.strokeStyle = start ? BLUE : '#ffb400';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, R + 4 + (hl ? Math.sin(this.time * 6) * 2 : 0), 0, Math.PI * 2);
        ctx.stroke();
      }
      if (probe >= 0) {
        ctx.fillStyle = probe === 0 ? '#d7263d' : '#111';
        ctx.beginPath();
        ctx.moveTo(x, y - R);
        ctx.lineTo(x - R * 0.8, y - R * 3.2);
        ctx.lineTo(x + R * 0.8, y - R * 3.2);
        ctx.closePath();
        ctx.fill();
      }
      if (s >= 26 && t.label !== '•') {
        const lx = x + (t.dx >= (F.w / 2 - 0.01) ? R + 3 : t.dx <= -(F.w / 2 - 0.01) ? -R - 3 : 0);
        const align: CanvasTextAlign = t.dx >= F.w / 2 - 0.01 ? 'left' : t.dx <= -(F.w / 2 - 0.01) ? 'right' : 'center';
        const ly = align === 'center' ? (t.dy < 0 ? y - R - 14 : y + R + 2) : y - 6;
        this.label(t.label, lx, ly, '#111', align, 10, true, 'rgba(255,255,255,.8)');
      }
    }
  }

  // ───────── crew ─────────
  drawWorkers(g: Game) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    const k = Math.max(5, Math.min(14, s * 0.55));
    for (const w of g.s.workers) {
      if (w.status === 'injured' || w.status === 'training' || w.status === 'contract') continue;
      const x = this.sx(w.x);
      const y = this.sy(w.y);
      const bob = w.status === 'walking' ? Math.sin(this.time * 12 + w.hue) * k * 0.12 : 0;
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.beginPath();
      ctx.ellipse(x, y + k * 0.9, k * 0.8, k * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `hsl(${w.hue},55%,45%)`;
      rr(ctx, x - k * 0.6, y - k * 0.4 + bob, k * 1.2, k * 1.2, k * 0.4);
      ctx.fill();
      ctx.fillStyle = '#ffcf1a';
      ctx.fillRect(x - k * 0.6, y + k * 0.1 + bob, k * 1.2, k * 0.18);
      ctx.fillStyle = '#e0b48a';
      ctx.beginPath();
      ctx.arc(x, y - k * 0.75 + bob, k * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffcf1a';
      ctx.beginPath();
      ctx.arc(x, y - k * 0.85 + bob, k * 0.5, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(x - k * 0.62, y - k * 0.88 + bob, k * 1.24, k * 0.12);
      if (w.status === 'working') {
        const job = g.s.jobs.find((j) => j.id === w.jobId);
        if (job) {
          ctx.strokeStyle = 'rgba(0,0,0,.4)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(x, y - k * 2.2, k * 0.55, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#3ee07a';
          ctx.beginPath();
          ctx.arc(x, y - k * 2.2, k * 0.55, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, job.progress));
          ctx.stroke();
          if (Math.random() < 0.08) this.spawn('spark', w.x + 0.3, w.y - 0.3);
        }
      }
      if (s > 18) this.label(w.name.split(' ')[0], x, y + k * 1.1, '#fff', 'center', 10, true, 'rgba(20,24,18,.65)');
    }
  }

  drawFires(g: Game) {
    for (const f of g.s.fires) {
      const n = f.big ? 4 : 2;
      for (let k = 0; k < n; k++) this.spawn('fire', f.x + (Math.random() - 0.5) * (f.big ? 3 : 1.5), f.y + (Math.random() - 0.5) * 1.5);
      if (Math.random() < 0.5) this.spawn('smoke', f.x, f.y);
    }
  }

  spawn(kind: P['kind'], x: number, y: number) {
    if (this.particles.length > 600) return;
    const base = { x, y, life: 0, kind } as P;
    if (kind === 'smoke' || kind === 'exhaust') Object.assign(base, { vx: (Math.random() - 0.5) * 0.6, vy: -0.8 - Math.random() * 0.6, max: 1.6 + Math.random(), size: 0.5 + Math.random() * 0.5 });
    if (kind === 'spark') Object.assign(base, { vx: (Math.random() - 0.5) * 6, vy: -Math.random() * 6, max: 0.35, size: 0.12 });
    if (kind === 'fire') Object.assign(base, { vx: (Math.random() - 0.5) * 0.8, vy: -1.6 - Math.random(), max: 0.7 + Math.random() * 0.4, size: 0.45 + Math.random() * 0.5 });
    if (kind === 'rain') Object.assign(base, { vx: -2, vy: 30, max: 0.5, size: 1 });
    this.particles.push(base);
  }
  updateParticles(_g: Game, dt: number) {
    const ctx = this.ctx;
    const s = this.cam.scale;
    this.particles = this.particles.filter((p) => (p.life += dt) < p.max);
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'spark') p.vy += 18 * dt;
      const u = p.life / p.max;
      const x = this.sx(p.x);
      const y = this.sy(p.y);
      if (p.kind === 'smoke' || p.kind === 'exhaust') {
        ctx.fillStyle = p.kind === 'smoke' ? `rgba(70,70,70,${0.45 * (1 - u)})` : `rgba(120,120,120,${0.3 * (1 - u)})`;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(2, (p.size + u) * s), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'fire') {
        ctx.fillStyle = `rgba(255,${Math.round(220 - 180 * u)},40,${0.85 * (1 - u)})`;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(2, p.size * s * (1 - u * 0.5)), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.fillStyle = `rgba(255,240,140,${1 - u})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  drawWeatherAndNight(g: Game, ov: Overlay) {
    const ctx = this.ctx;
    const env = g.env();
    const h = g.hour;
    const daylight = h > 6 && h < 18 ? Math.min(1, Math.sin((Math.PI * (h - 6)) / 12) * 2.2) : 0;
    const wk = g.s.weather.kind;
    let dark = (1 - daylight) * 0.62;
    if (wk === 'cloudy') dark = Math.max(dark, 0.12);
    if (wk === 'storm') dark = Math.max(dark, 0.32);
    if (ov.thermal) dark = 0.45;
    if (dark > 0.01) {
      const L = this.light.getContext('2d')!;
      L.setTransform(1, 0, 0, 1, 0, 0);
      L.globalCompositeOperation = 'source-over';
      L.clearRect(0, 0, this.light.width, this.light.height);
      L.fillStyle = ov.thermal ? `rgba(8,12,40,${dark})` : `rgba(10,16,40,${dark})`;
      L.fillRect(0, 0, this.light.width, this.light.height);
      if (!ov.thermal) {
        L.globalCompositeOperation = 'destination-out';
        L.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        for (const c of g.world.comps) {
          if (!c.built) continue;
          const r = g.reading(c.id);
          const p = part(c.part);
          let rad = 0;
          let k = 0;
          if (['bulb', 'aclight', 'lightbar'].includes(p.icon) && r && r.level > 0.05 && !c.st.damaged) { rad = (p.icon === 'aclight' ? 14 : p.icon === 'lightbar' ? 12 : 7) * Math.min(1.3, r.level); k = 0.95; }
          if (p.icon === 'led' && r && r.level > 0.05) { rad = 1.5; k = 0.6; }
          if (p.icon === 'house' && r?.ok) { rad = 16; k = 0.8; }
          if (p.icon === 'tv' && r && r.level > 0.1) { rad = 5; k = 0.5; }
          if (!rad) continue;
          const x = this.sx(c.x);
          const y = this.sy(c.y);
          const R = rad * this.cam.scale;
          const grd = L.createRadialGradient(x, y, 0, x, y, R);
          grd.addColorStop(0, `rgba(0,0,0,${k})`);
          grd.addColorStop(1, 'rgba(0,0,0,0)');
          L.fillStyle = grd;
          L.beginPath();
          L.arc(x, y, R, 0, Math.PI * 2);
          L.fill();
        }
        for (const f of g.s.fires) {
          const x = this.sx(f.x);
          const y = this.sy(f.y);
          const R = 10 * this.cam.scale;
          const grd = L.createRadialGradient(x, y, 0, x, y, R);
          grd.addColorStop(0, 'rgba(0,0,0,1)');
          grd.addColorStop(1, 'rgba(0,0,0,0)');
          L.fillStyle = grd;
          L.beginPath();
          L.arc(x, y, R, 0, Math.PI * 2);
          L.fill();
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.light, 0, 0);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (ov.thermal) {
        for (const w of g.world.wires) if (w.built) this.drawWire(g, w, { ...ov, flow: false }, g.sol?.wire.get(w.id)?.i ?? 0);
      }
    }
    if (wk === 'storm' || (wk === 'cloudy' && Math.random() < 0.02)) {
      if (wk === 'storm') for (let k = 0; k < 6; k++) this.spawn('rain', this.cam.x + ((Math.random() - 0.5) * this.W) / this.cam.scale, this.cam.y + ((Math.random() - 0.5) * this.H) / this.cam.scale - 5);
      ctx.strokeStyle = 'rgba(200,215,235,.5)';
      ctx.lineWidth = 1;
      for (const p of this.particles) {
        if (p.kind !== 'rain') continue;
        const x = this.sx(p.x);
        const y = this.sy(p.y);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 2, y + 12);
        ctx.stroke();
      }
    }
    const flash = g.s.flags.flash as number | undefined;
    if (flash && performance.now() - flash < 260) {
      ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - (performance.now() - flash) / 260)})`;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    void env;
  }

  drawThermalLegend() {
    const ctx = this.ctx;
    const x = this.W - 190;
    const y = this.H - 46;
    ctx.fillStyle = 'rgba(10,14,30,.8)';
    rr(ctx, x - 10, y - 22, 190, 54, 8);
    ctx.fill();
    for (let k = 0; k < 160; k++) {
      ctx.fillStyle = tempColor(20 + (k / 160) * 130);
      ctx.fillRect(x + k, y, 1, 10);
    }
    this.label('Thermal camera', x, y - 18, '#fff', 'left', 11, true);
    this.label('20°C', x, y + 13, '#cfd6ff', 'left', 10);
    this.label('105°C', x + 104, y + 13, '#ffcf9a', 'center', 10);
    this.label('150°C', x + 160, y + 13, '#ff8a8a', 'right', 10);
  }

  drawToolOverlay(g: Game, ov: Overlay) {
    const ctx = this.ctx;
    if (ov.wireStart && ov.mouse) {
      const a = wirePos(g.world, ov.wireStart);
      const end = ov.hover.term ? wirePos(g.world, ov.hover.term) : ov.mouse;
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.moveTo(this.sx(a.x), this.sy(a.y));
      ctx.lineTo(this.sx(end.x), this.sy(end.y));
      ctx.stroke();
      ctx.setLineDash([]);
      const len = Math.max(1, Math.round((Math.hypot(end.x - a.x, end.y - a.y) * 1.15 + 0.5) * 2) / 2);
      const gs = gauge(ov.gauge);
      this.label(`${gs.label} · ${len} ft · $${(gs.costPerFt * len).toFixed(2)} · ${((gs.ohmPerKft * len) / 1000 * 1000).toFixed(1)} mΩ`, this.sx(end.x) + 14, this.sy(end.y) + 10, '#fff', 'left', 12, true, 'rgba(20,40,90,.85)');
    }
    if (ov.ghost) {
      const p = part(ov.ghost.part);
      const s = this.cam.scale;
      const x = this.sx(ov.ghost.x);
      const y = this.sy(ov.ghost.y);
      ctx.save();
      ctx.translate(x, y);
      if (ov.ghost.rot) ctx.rotate((ov.ghost.rot * Math.PI) / 2);
      ctx.globalAlpha = 0.6;
      this.icon({ id: 'ghost', part: p.id, x: 0, y: 0, built: false, st: { soc: 0.8, rating: p.defaultRating, breakers: [], main: { rating: 60, closed: true, heat: 0 } } }, p.icon, p.w * s, p.h * s, undefined, g);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ov.ghost.ok ? BLUE : '#e8251a';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      rr(ctx, (-p.w * s) / 2 - 3, (-p.h * s) / 2 - 3, p.w * s + 6, p.h * s + 6, 5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }
}
