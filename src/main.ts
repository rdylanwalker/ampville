import './styles.css';
import { footprint, part, rotOffset } from './engine/parts';
import { CHAPTERS } from './game/chapters';
import { Game, loadProgress, newState, wirePos } from './game/game';
import type { GameState } from './game/types';
import { Hud } from './ui/hud';
import { type Camera, type Hover, type Overlay, Renderer } from './ui/render';
import { esc, fmtV } from './ui/util';

declare global {
  interface Window {
    claude?: { hot?: { snapshot?(f: () => unknown): void; ready?(f: (d: unknown) => void): void; data?: unknown } };
  }
}

const SAVE = (ch: number) => `ampville-save-${ch}`;
const canvas = document.getElementById('world') as HTMLCanvasElement;
const cam: Camera = { x: 13, y: 9, scale: 40 };
const renderer = new Renderer(canvas, cam);
const ov: Overlay = { hover: {}, tool: 'select', probes: [], thermal: false, flow: true, highlight: new Set(), gauge: '14' };

let game: Game | null = null;
const host = {
  get game() { return game!; },
  ov,
  meterText: undefined as string | undefined,
  setTool,
  select,
  focus(x: number, y: number) { cam.x = x; cam.y = y; },
  thumb(partId: string, cv: HTMLCanvasElement) { renderer.thumb(game!, partId, cv); },
  menu: showMenu,
};
const hud = new Hud(host);

// ───────── save / load ─────────
function save() {
  if (!game) return;
  try { localStorage.setItem(SAVE(game.s.chapter), JSON.stringify(game.s)); } catch { /* storage may be unavailable */ }
}
function loadSave(ch: number): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE(ch));
    const s = raw ? (JSON.parse(raw) as GameState) : null;
    return s && s.chapter === ch && s.world ? s : null;
  } catch { return null; }
}
function start(ch: number, fresh: boolean, state?: GameState) {
  const s = state ?? (fresh ? null : loadSave(ch));
  game = s ? new Game(s) : new Game(newState(ch), true);
  game.onChange(() => { needFull = true; });
  const c = game.ch.camera;
  cam.x = c.x; cam.y = c.y; cam.scale = c.scale;
  fitCamera(c.scale);
  requestAnimationFrame(() => fitCamera(c.scale));
  ov.gauge = game.ch.gauges.includes('14') ? '14' : game.ch.gauges[0];
  setTool('select');
  select(undefined);
  hud.reset();
  document.getElementById('menu')!.hidden = true;
  document.body.classList.add('playing');
  needFull = true;
  save();
}
window.claude?.hot?.snapshot?.(() => (game ? { s: game.s } : {}));

function fitCamera(pref: number) {
  renderer.resize();
  const W = game!.ch.world;
  const fit = Math.min(renderer.W / (W.w + 2), renderer.H / (W.h + 2));
  // chapter cameras were tuned for a ~1000px-wide view; scale to this one
  cam.scale = Math.max(3, Math.min(pref * Math.max(0.6, Math.min(1.4, renderer.W / 1000)), fit * 2.2));
  if (fit >= cam.scale) { cam.x = W.w / 2; cam.y = W.h / 2; cam.scale = Math.min(fit, pref * 1.4); }
  // centre any axis that fits entirely on screen
  if (W.w * cam.scale <= renderer.W) cam.x = W.w / 2;
  if (W.h * cam.scale <= renderer.H) cam.y = W.h / 2;
}

function showMenu() {
  save();
  const prog = loadProgress();
  const m = document.getElementById('menu')!;
  m.hidden = false;
  document.body.classList.remove('playing');
  const cards = CHAPTERS.map((ch, k) => {
    const open = k <= prog.maxChapter || ch.sandbox || k === 0;
    const has = !!loadSave(k);
    const stars = prog.stars[k] ?? 0;
    return `<article class="ch ${open ? '' : 'closed'}" style="--k:${k}">
      <div class="art" data-k="${k}"></div>
      <div><small>${ch.sandbox ? 'Free build' : `Chapter ${ch.num}`}${stars ? ` · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}` : ''}</small>
      <h2>${esc(ch.title)}</h2><p>${esc(ch.subtitle)}</p>
      <div class="ctl">${open ? `${has ? `<button class="primary" data-go="${k}">Continue</button><button data-new="${k}">Restart</button>` : `<button class="primary" data-new="${k}">Start</button>`}` : '<span class="muted">Finish the previous chapter to unlock</span>'}</div></div></article>`;
  }).join('');
  document.getElementById('chapters')!.innerHTML = (game ? `<div class="resume"><button class="primary" data-close="1">Back to ${esc(game.ch.title)}</button></div>` : '') + cards;
}
document.getElementById('menu')!.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!b) return;
  if (b.dataset.go) start(+b.dataset.go, false);
  if (b.dataset.new) {
    const k = +b.dataset.new;
    if (loadSave(k) && b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Erase save?'; return; }
    start(k, true);
  }
  if (b.dataset.close && game) { document.getElementById('menu')!.hidden = true; document.body.classList.add('playing'); }
});

// ───────── tools & selection ─────────
function setTool(t: string, partId?: string) {
  ov.tool = t;
  ov.wireStart = undefined;
  ov.probes = [];
  host.meterText = undefined;
  ov.ghost = t === 'place' && partId ? { part: partId, x: 0, y: 0, ok: false, rot: 0 } : undefined;
  canvas.dataset.tool = t;
  needFull = true;
}
function select(sel: { comp?: string; wire?: string } | undefined) {
  ov.sel = sel;
  if (sel) hud.tab = 'inspect';
  needFull = true;
}

function hitTest(px: number, py: number): Hover {
  const g = game!;
  const p = renderer.toWorld(px, py);
  const s = cam.scale;
  const showTerms = s >= 14 || ov.tool === 'wire' || ov.tool === 'meter';
  const comps = [...g.world.comps].reverse();
  if (showTerms) {
    let best: Hover['term'];
    let bd = Math.max(8, renderer.termRadius() + 5);
    for (const c of comps) {
      const P = part(c.part);
      const F = footprint(c);
      for (const t of P.terminals) {
        if (P.model === 'bus') {
          if (Math.abs(p.x - c.x) <= F.w / 2 + 4 / s && Math.abs(p.y - c.y) <= F.h / 2 + 4 / s) return { term: { c: c.id, t: t.id }, comp: c.id };
          continue;
        }
        const o = rotOffset(t.dx, t.dy, c.rot);
        const d = Math.hypot(renderer.sx(c.x + o.dx) - px, renderer.sy(c.y + o.dy) - py);
        if (d < bd) { bd = d; best = { c: c.id, t: t.id }; }
      }
    }
    if (best) return { term: best, comp: best.c };
  }
  for (const c of comps) {
    const P = footprint(c);
    const pad = Math.max(0, 6 / s);
    if (Math.abs(p.x - c.x) <= P.w / 2 + pad && Math.abs(p.y - c.y) <= P.h / 2 + pad) return { comp: c.id };
  }
  let wb: string | undefined;
  let wd = 7;
  for (const w of g.world.wires) {
    const a = wirePos(g.world, w.a);
    const b = wirePos(g.world, w.b);
    const ax = renderer.sx(a.x), ay = renderer.sy(a.y), bx = renderer.sx(b.x), by = renderer.sy(b.y);
    const L = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
    const u = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / L));
    const d = Math.hypot(ax + (bx - ax) * u - px, ay + (by - ay) * u - py);
    if (d < wd) { wd = d; wb = w.id; }
  }
  return wb ? { wire: wb } : {};
}

let drag: { kind: 'pan' | 'move'; sx: number; sy: number; cx: number; cy: number; id?: string; moved: boolean } | null = null;
const snap = (v: number) => Math.round(v * 4) / 4;

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (!game) return;
  canvas.setPointerCapture(e.pointerId);
  const r = canvas.getBoundingClientRect();
  const px = e.clientX - r.left, py = e.clientY - r.top;
  const h = hitTest(px, py);
  if (e.button === 1 || e.button === 2) {
    if (e.button === 2 && (ov.wireStart || ov.tool === 'place' || ov.probes.length)) return setTool('select');
    drag = { kind: 'pan', sx: px, sy: py, cx: cam.x, cy: cam.y, moved: false };
    return;
  }
  const g = game;
  if (ov.tool === 'place' && ov.ghost) {
    const res = g.place(ov.ghost.part, ov.ghost.x, ov.ghost.y, ov.ghost.rot);
    if (typeof res === 'string') g.toast(res);
    else if (!e.shiftKey) { setTool('select'); select({ comp: res.id }); } // Shift-click keeps placing
    return;
  }
  if (ov.tool === 'wire') {
    if (h.term) {
      if (!ov.wireStart) ov.wireStart = h.term;
      else {
        const res = g.addWire(ov.wireStart, h.term, ov.gauge);
        if (typeof res === 'string') g.toast(res);
        else ov.wireStart = e.shiftKey ? h.term : undefined;
      }
      needFull = true;
      return;
    }
    if (h.wire) { select({ wire: h.wire }); return; }
    ov.wireStart = undefined;
    drag = { kind: 'pan', sx: px, sy: py, cx: cam.x, cy: cam.y, moved: false };
    return;
  }
  if (ov.tool === 'meter') {
    if (h.term) {
      ov.probes.push(h.term);
      if (ov.probes.length > 2) ov.probes = [h.term];
      if (ov.probes.length === 2) {
        const v = g.meterVoltage(ov.probes[0], ov.probes[1]);
        const n = g.sol?.nodeOf.get(`${ov.probes[0].c}.${ov.probes[0].t}`);
        const ac = n !== undefined && !!g.sol!.groupInfo[g.sol!.group[n]]?.acSources.size;
        // An AC meter reads RMS magnitude: there is no + or − on alternating current.
        host.meterText = v === null ? 'Meter: no reading (one probe on an unbuilt part)' : ac ? `Meter reads ${fmtV(Math.abs(v))} AC (RMS)${Math.abs(v) < 0.5 ? ' — no voltage between these points' : ''}` : `Meter reads ${fmtV(v)} DC${Math.abs(v) < 0.05 ? ' (no voltage between these points)' : v < 0 ? ' (negative: the red probe is on the lower potential)' : ''}`;
      } else host.meterText = undefined;
      needFull = true;
      return;
    }
    if (h.wire) {
      const i = g.meterCurrent(h.wire);
      host.meterText = i === null ? 'Clamp meter: wire not built yet' : `Clamp meter: ${Math.abs(i) < 0.1 ? `${(Math.abs(i) * 1000).toFixed(0)} mA` : `${Math.abs(i).toFixed(2)} A`}`;
      ov.probes = [];
      needFull = true;
      return;
    }
  }
  if (ov.tool === 'lock' && h.comp) { g.toggleLock(h.comp); return; }
  if (ov.tool === 'delete') {
    if (h.wire) g.remove({ wireId: h.wire });
    else if (h.comp) g.remove({ compId: h.comp });
    return;
  }
  if (h.comp) {
    select({ comp: h.comp });
    const c = g.comp(h.comp)!;
    drag = { kind: 'move', sx: px, sy: py, cx: c.x, cy: c.y, id: c.id, moved: false };
    return;
  }
  if (h.wire) { select({ wire: h.wire }); return; }
  drag = { kind: 'pan', sx: px, sy: py, cx: cam.x, cy: cam.y, moved: false };
});
canvas.addEventListener('pointermove', (e) => {
  if (!game) return;
  const r = canvas.getBoundingClientRect();
  const px = e.clientX - r.left, py = e.clientY - r.top;
  const w = renderer.toWorld(px, py);
  ov.mouse = w;
  if (drag) {
    const dx = px - drag.sx, dy = py - drag.sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.kind === 'pan') { cam.x = drag.cx - dx / cam.scale; cam.y = drag.cy - dy / cam.scale; }
    else if (drag.moved && drag.id) {
      const c = game.comp(drag.id)!;
      if (!c.built) {
        const err = game.movePlanned(c.id, snap(drag.cx + dx / cam.scale), snap(drag.cy + dy / cam.scale));
        if (err && err.startsWith('Only')) drag = null;
      }
    }
    return;
  }
  ov.hover = hitTest(px, py);
  if (ov.ghost) {
    ov.ghost.x = snap(w.x);
    ov.ghost.y = snap(w.y);
    ov.ghost.ok = !game.placeCheck(ov.ghost.part, ov.ghost.x, ov.ghost.y, undefined, ov.ghost.rot);
  }
});
// The tooltip is redrawn every frame (see updateTooltip): it follows the map when you pan
// or zoom, and disappears when the map is not the screen you are looking at.
let pointer: { x: number; y: number } | undefined;
canvas.addEventListener('pointermove', (e) => { pointer = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('pointerleave', () => { ov.hover = {}; ov.mouse = undefined; pointer = undefined; hideTip(); });
window.addEventListener('blur', () => { pointer = undefined; hideTip(); });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  const px = e.clientX - r.left, py = e.clientY - r.top;
  const before = renderer.toWorld(px, py);
  cam.scale = Math.max(3, Math.min(160, cam.scale * Math.exp(-e.deltaY * 0.0015)));
  const after = renderer.toWorld(px, py);
  cam.x += before.x - after.x;
  cam.y += before.y - after.y;
}, { passive: false });

const tip = document.getElementById('tip')!;
function hideTip() {
  tip.hidden = true;
}
/** Called every frame. Hover is recomputed from the last mouse position, because the map can
 *  move under a still mouse (panning, zooming, parts moving). */
function updateTooltip() {
  const modalOpen = !document.getElementById('modal')!.hidden;
  const menuOpen = !document.getElementById('menu')!.hidden;
  if (!game || !pointer || modalOpen || menuOpen || drag?.kind === 'move') return hideTip();
  const r = canvas.getBoundingClientRect();
  const px = pointer.x - r.left, py = pointer.y - r.top;
  if (px < 0 || py < 0 || px > r.width || py > r.height) return hideTip();
  ov.hover = hitTest(px, py);
  tooltip(pointer.x, pointer.y, r);
}
function tooltip(mx: number, my: number, rect: DOMRect) {
  const g = game!;
  const h = ov.hover;
  let html = '';
  // Anchor above the thing described (so it moves with the map and does not cover the leads
  // beside it), else next to the mouse. `box` is the described thing's screen box.
  let box: { cx: number; top: number; bottom: number } | undefined;
  if (h.term) {
    const c = g.comp(h.term.c)!;
    const P = part(c.part);
    const t = P.terminals.find((q) => q.id === h.term!.t)!;
    const role: Record<string, string> = { pos: 'Positive (+)', neg: 'Negative (−)', line: 'Hot (line)', line2: 'Hot leg 2', neutral: 'Neutral', ground: 'Equipment ground', pass: 'Terminal' };
    const n = g.sol?.nodeOf.get(`${c.id}.${t.id}`);
    const grp = n !== undefined && g.sol ? g.sol.group[n] : -1;
    const vtxt = !c.built || n === undefined || !g.sol || grp < 0 ? '' : g.sol.grounded.has(grp) ? `${fmtV(g.sol.v[n])} to earth` : 'Floating system (not connected to earth)';
    html = `<b>${c.tag ? `${esc(c.name ?? c.tag)} · ` : ''}${esc(P.short)} · ${esc(t.label === '•' ? `terminal ${t.id.toUpperCase()}` : t.label)}</b><span>${role[t.role]}${t.hint ? ` · ${esc(t.hint)}` : ''}</span>${vtxt ? `<span>${vtxt}</span>` : ''}`;
    const tp = wirePos(g.world, h.term);
    const R = renderer.termRadius() + 4;
    box = { cx: rect.left + renderer.sx(tp.x), top: rect.top + renderer.sy(tp.y) - R, bottom: rect.top + renderer.sy(tp.y) + R };
  } else if (h.comp) {
    const c = g.comp(h.comp)!;
    const r = g.reading(c.id);
    html = `<b>${c.tag && !c.name ? `${esc(c.tag)} · ` : ''}${esc(c.name ?? part(c.part).name)}</b>${r && c.built ? `<span>${esc(r.status)}</span>` : c.built ? '' : '<span>Planned</span>'}`;
    const F = footprint(c);
    box = { cx: rect.left + renderer.sx(c.x), top: rect.top + renderer.sy(c.y - F.h / 2) - 4, bottom: rect.top + renderer.sy(c.y + F.h / 2) + 22 };
  } else if (h.wire) {
    const w = g.wire(h.wire)!;
    const r = g.sol?.wire.get(w.id);
    html = `<b>${w.gauge} AWG · ${w.length} ft</b><span>${esc(`${g.endText(w.a)} → ${g.endText(w.b)}`)}</span>${w.built && r ? `<span>${Math.abs(r.i).toFixed(2)} A · ${w.tempC.toFixed(0)}°C</span>` : '<span>Planned</span>'}`;
  }
  if (!html) return hideTip();
  if (tip.innerHTML !== html) tip.innerHTML = html;
  tip.hidden = false;
  // keep it on screen
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let ax = mx + 14, ay = my + 14;
  if (box) {
    ax = box.cx - tw / 2;
    ay = box.top - th - 6 >= rect.top ? box.top - th - 6 : box.bottom + 6;
  }
  ax = Math.max(8, Math.min(ax, window.innerWidth - tw - 8));
  if (ay + th > window.innerHeight - 8) ay = Math.max(8, window.innerHeight - th - 8);
  tip.style.left = `${Math.round(ax)}px`;
  tip.style.top = `${Math.round(ay)}px`;
}

window.addEventListener('keydown', (e) => {
  if (!game || (e.target as HTMLElement).matches('input, select, textarea')) return;
  const modalOpen = !document.getElementById('modal')!.hidden;
  if (modalOpen) {
    if (e.key === 'Escape' || e.key === 'Enter') { hud.closeModal(); e.preventDefault(); }
    return;
  }
  const k = e.key.toLowerCase();
  const map: Record<string, string> = { v: 'select', w: 'wire', m: 'meter', l: 'lock', x: 'delete' };
  if (map[k]) setTool(map[k]);
  else if (k === 'escape') { setTool('select'); select(undefined); }
  else if (k === 'r') {
    // R turns the part you are about to place, or the selected planned part.
    if (ov.ghost) { ov.ghost.rot = ((ov.ghost.rot ?? 0) + 1) % 4; ov.ghost.ok = !game.placeCheck(ov.ghost.part, ov.ghost.x, ov.ghost.y, undefined, ov.ghost.rot); }
    else if (ov.sel?.comp) { const err = game.rotate(ov.sel.comp); if (err) game.toast(err); }
  }
  else if (k.startsWith('arrow') && ov.sel?.comp) {
    // Nudge a planned part one grid step (Shift: a whole foot) — easier than dragging in a tight spot.
    const c = game.comp(ov.sel.comp);
    if (!c) return;
    const d = e.shiftKey ? 1 : 0.25;
    const dx = k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0, dy = k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0;
    const err = game.movePlanned(c.id, snap(c.x + dx), snap(c.y + dy));
    if (err) game.toast(err);
    e.preventDefault();
  }
  else if (k === 't') ov.thermal = !ov.thermal;
  else if (k === 'f') ov.flow = !ov.flow;
  else if (k === ' ') { game.speedIdx = game.speedIdx ? 0 : 1; e.preventDefault(); }
  else if (/^[0-4]$/.test(k)) game.speedIdx = +k;
  else if ((k === 'delete' || k === 'backspace') && ov.sel) game.remove({ compId: ov.sel.comp, wireId: ov.sel.wire });
  else if (k === 'd' && game.plannedJobs().length) hud.briefing();
  else return;
  needFull = true;
});

// ───────── loop ─────────
let needFull = true;
let lastT = performance.now();
let fullT = 0;
let saveT = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  if (game && document.body.classList.contains('playing')) {
    game.tick(dt);
    if (ov.sel?.comp && !game.comp(ov.sel.comp)) select(undefined);
    if (ov.sel?.wire && !game.wire(ov.sel.wire)) select(undefined);
    renderer.draw(game, ov, dt);
    fullT += dt;
    if (needFull || fullT > 0.4) { hud.update(true); needFull = false; fullT = 0; } else hud.update(false);
    saveT += dt;
    if (saveT > 15) { saveT = 0; save(); }
    updateTooltip();
  } else hideTip();
  requestAnimationFrame(frame);
}
new ResizeObserver(() => renderer.resize()).observe(canvas);
window.addEventListener('beforeunload', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

function boot(data: unknown) {
  renderer.resize();
  const d = data as { s?: GameState } | undefined;
  if (d?.s?.world) start(d.s.chapter, false, d.s);
  else showMenu();
  requestAnimationFrame(frame);
}
if (window.claude?.hot?.ready) window.claude.hot.ready(boot);
else boot(window.claude?.hot?.data ?? {});
// Handy for debugging from the browser console.
(window as unknown as { ampville: unknown }).ampville = { host, cam, renderer, wirePos };
