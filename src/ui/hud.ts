// DOM HUD: top bar, parts catalog, objective card, tabbed side panel,
// modals (popups, dispatch briefing, concept cards) and toasts.

import { PARTS, compPart, part, termDef } from '../engine/parts';
import type { Comp, PartDef, Wire } from '../engine/types';
import { GAUGES, gauge } from '../engine/wire';
import { CONCEPTS, concept, type Concept } from '../game/concepts';
import { CONTRACT_MIN, CONTRACT_PAY, LEVEL_HIRE, LEVEL_WAGE, LOAN_RATE, SPEEDS, type Game } from '../game/game';
import { netOf } from '../game/ledger';
import type { Job, Popup } from '../game/types';
import { morphInner } from './morph';
import type { Overlay } from './render';
import { clean, clockStr, esc, fmtA, fmtMoney, fmtV, fmtW, fmtWh, ROLE_NAME } from './util';

export type Tab = 'inspect' | 'crew' | 'clients' | 'money' | 'advisor' | 'learn' | 'log';
const TABS: [Tab, string][] = [
  ['inspect', 'Inspect'],
  ['crew', 'Crew'],
  ['clients', 'Customers'],
  ['money', 'Money'],
  ['advisor', 'Advisor'],
  ['learn', 'Electropedia'],
  ['log', 'Log'],
];
const CATS = ['Storage', 'Sources', 'Conversion', 'Protection', 'Grounding', 'Loads'];
const LOCKABLE = new Set(['switch', 'breaker', 'inverter', 'panel120', 'dist240', 'genset', 'battery']);
const WEATHER: Record<string, string> = { clear: 'Clear', cloudy: 'Overcast', storm: 'Thunderstorm', heatwave: 'Heat wave', cold: 'Cold snap' };

export interface HudHost {
  game: Game;
  ov: Overlay;
  setTool(t: string, partId?: string): void;
  select(sel: { comp?: string; wire?: string } | undefined): void;
  focus(x: number, y: number): void;
  thumb(partId: string, cv: HTMLCanvasElement): void;
  menu(): void;
  meterText?: string;
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

export class Hud {
  tab: Tab = 'inspect';
  learnFilter = '';
  private last: Record<string, string> = {};
  private catalogKey = '';
  private shownPopup?: string;
  private briefingOpen = false;

  constructor(public host: HudHost) {
    $('#tabs').innerHTML = TABS.map(([id, l]) => `<button role="tab" data-tab="${id}" id="tab-${id}">${l}</button>`).join('');
    document.addEventListener('click', (e) => this.onClick(e));
    document.addEventListener('change', (e) => this.onChange(e));
    document.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.id === 'learn-q') {
        this.learnFilter = t.value;
        this.renderTab(true);
      }
    });
    document.addEventListener('mouseover', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-hl]');
      this.host.ov.highlight = new Set(el ? el.dataset.hl!.split(',').filter(Boolean) : []);
    });
  }
  get g() {
    return this.host.game;
  }

  /** Replace innerHTML only when it changed (keeps focus and scroll). */
  private put(id: string, html: string) {
    if (this.last[id] === html) return;
    this.last[id] = html;
    const el = document.getElementById(id);
    if (!el) return;
    morphInner(el, html);
    // Draw only part thumbnails that are new (kept canvases still show their picture).
    for (const cv of el.querySelectorAll<HTMLCanvasElement>('canvas[data-thumb]')) {
      if (cv.dataset.drawn === cv.dataset.thumb) continue;
      this.host.thumb(cv.dataset.thumb!, cv);
      cv.dataset.drawn = cv.dataset.thumb;
    }
  }
  reset() {
    this.last = {};
    this.catalogKey = '';
    this.shownPopup = undefined;
    this.briefingOpen = false;
    $('#modal').hidden = true;
  }

  update(full: boolean) {
    this.topbar();
    const h = document.getElementById('hint');
    const ht = this.toolHint();
    if (h && h.textContent !== ht) h.textContent = ht;
    this.popups();
    this.toast();
    if (!full) return;
    this.catalog();
    this.objective();
    for (const [id] of TABS) document.getElementById(`tab-${id}`)?.setAttribute('aria-selected', String(id === this.tab));
    this.renderTab();
    this.toolbar();
  }

  // ───────── top bar ─────────
  topbar() {
    const g = this.g;
    const s = g.s;
    const f = g.sol?.flows;
    const eff = f && f.generated + Math.max(0, f.batteryNet) > 1 ? f.delivered / (f.generated + Math.max(0, f.batteryNet)) : 0;
    const planned = g.plannedJobs().length;
    const working = s.jobs.length - planned;
    const html = `
      <div class="brand"><button class="ghost" data-act="menu" title="Chapters and saves">Ampville</button><span>Ch ${g.ch.num} · ${esc(g.ch.title)}</span></div>
      <div class="stat money ${s.cash < 0 ? 'neg' : ''}"><b>${fmtMoney(s.cash)}</b><small>cash</small></div>
      <div class="stat"><b>Day ${g.day + 1} · ${clockStr(s.t)}</b><small>${WEATHER[s.weather.kind]} · ${g.env().ambientC.toFixed(0)}°C</small></div>
      <div class="speeds" role="group" aria-label="Speed">${SPEEDS.map((v, k) => `<button data-speed="${k}" aria-pressed="${g.speedIdx === k}" title="${k ? `${v} game min per second` : 'Pause'} (key ${k})">${k ? '▶'.repeat(Math.min(k, 3)) + (k === 4 ? '+' : '') : '❚❚'}</button>`).join('')}</div>
      <div class="stat"><b>${f ? fmtW(f.delivered) : '—'}</b><small>delivered${eff ? ` · ${(eff * 100).toFixed(0)}% eff.` : ''}</small></div>
      <div class="stat"><b>${s.reputation.toFixed(0)}</b><small>reputation</small></div>
      ${s.loan && s.loan.balance > 0.5 ? `<div class="stat"><b class="neg">${fmtMoney(-s.loan.balance)}</b><small>bank loan</small></div>` : ''}
      <div class="acts">
        <button class="primary ${planned ? 'pulse' : ''}" data-act="brief" ${planned ? '' : 'disabled'}>Dispatch crew${planned ? ` (${planned})` : ''}</button>
        <button data-act="review" title="An engineer simulates your planned design before you build it ($25)">Engineer review</button>
        <button data-act="inspect" title="Ask the inspector to check your work against the electrical code">Request inspection</button>
      </div>
      <div class="stat small">${working ? `${working} job${working > 1 ? 's' : ''} in progress` : ''}</div>`;
    this.put('topbar', html);
  }

  toolbar() {
    const ov = this.host.ov;
    const g = this.g;
    const gauges = g.s.sandbox ? GAUGES.map((x) => x.id) : g.ch.gauges;
    const tools: [string, string, string][] = [
      ['select', 'Select', 'V'],
      ['wire', 'Wire', 'W'],
      ['meter', 'Meter', 'M'],
      ['lock', 'Lock out', 'L'],
      ['delete', 'Remove', 'X'],
    ];
    const gs = gauge(ov.gauge);
    this.put(
      'toolbar',
      `${tools.map(([id, l, k]) => `<button data-tool="${id}" aria-pressed="${ov.tool === id}" title="${l} (${k})">${l}<kbd>${k}</kbd></button>`).join('')}
      <label class="gauge" title="The number is the biggest fuse or breaker allowed on that wire (NEC 240.4). Size the wire for the load, then protect it with a fuse no bigger than this.">Wire <select id="gauge-pick">${gauges.map((id) => { const x = gauge(id); return `<option value="${id}" ${id === ov.gauge ? 'selected' : ''}>${x.label} · fuse ≤ ${x.maxOcp} A</option>`; }).join('')}</select></label>
      <span class="gauge-chip" style="--d:${Math.max(3, gs.diameterIn * 40)}px" title="Bigger wire = more current, less voltage drop, more cost"></span>
      <button data-act="thermal" aria-pressed="${ov.thermal}" title="Thermal camera (T)">Thermal<kbd>T</kbd></button>
      <button data-act="flow" aria-pressed="${ov.flow}" title="Show current flow (F)">Flow<kbd>F</kbd></button>
`,
    );
  }
  toolHint() {
    const ov = this.host.ov;
    if (ov.tool === 'place' && ov.ghost) return `Click to place ${part(ov.ghost.part).short} · Esc to stop`;
    if (ov.tool === 'wire') return ov.wireStart ? 'Click a second terminal to plan the wire · Esc cancels' : 'Click a terminal to start a wire. Red is +, black is −, green is ground.';
    if (ov.tool === 'meter') return this.host.meterText ?? (ov.probes.length === 1 ? 'Now click the black (COM) probe terminal' : 'Click two terminals for volts, or one wire for amps');
    if (ov.tool === 'lock') return 'Click a switch, breaker or panel that is OFF to apply your padlock';
    if (ov.tool === 'delete') return 'Click a part or wire. Planned items are refunded; built ones get a removal job.';
    return 'Drag to pan · wheel to zoom · drag planned (blue) parts to move them (arrow keys nudge, R rotates)';
  }

  // ───────── catalog ─────────
  catalog() {
    const g = this.g;
    const ids = g.s.sandbox ? PARTS.filter((p) => !p.hidden).map((p) => p.id) : g.ch.parts.filter((id) => !part(id).hidden);
    const key = ids.join() + '|' + g.s.unlocked.join() + '|' + Math.floor(g.s.cash / 50) + '|' + (this.host.ov.ghost?.part ?? '');
    if (key === this.catalogKey) return;
    this.catalogKey = key;
    const groups = CATS.map((cat) => [cat, ids.map(part).filter((p) => p.category === cat)] as [string, PartDef[]]).filter(([, ps]) => ps.length);
    const html = groups
      .map(
        ([cat, ps]) => `<h3>${cat}</h3>${ps
          .map((p) => {
            const locked = !g.canUse(p.id);
            const poor = !g.s.sandbox && g.s.cash < p.cost;
            const active = this.host.ov.ghost?.part === p.id;
            return `<div class="part ${locked ? 'locked' : ''} ${active ? 'on' : ''}" title="${esc(p.desc)}">
              <button class="pick" data-part="${p.id}" ${locked ? 'disabled' : ''}><canvas data-thumb="${p.id}" width="88" height="64"></canvas>
              <span><b>${esc(p.short)}</b><small>${esc(p.name)}</small></span><em class="${poor ? 'neg' : ''}">${fmtMoney(p.cost)}</em></button>
              ${locked && p.unlockCost ? `<button class="unlock" data-unlock="${p.id}" ${g.s.cash < p.unlockCost ? 'disabled' : ''}>Unlock ${fmtMoney(p.unlockCost)}</button>` : ''}
            </div>`;
          })
          .join('')}`,
      )
      .join('');
    $('#catalog').innerHTML = html;
    for (const cv of document.querySelectorAll<HTMLCanvasElement>('canvas[data-thumb]')) this.host.thumb(cv.dataset.thumb!, cv);
  }

  // ───────── objective ─────────
  objective() {
    const g = this.g;
    const o = g.objective;
    const n = g.ch.objectives.length;
    const dots = g.ch.objectives.map((x, k) => `<i class="${g.s.objectivesDone.includes(x.id) ? 'done' : k === g.s.objectiveIdx ? 'now' : ''}" title="${esc(x.title)}"></i>`).join('');
    const html = o
      ? `<div class="dots">${dots}<span>${g.s.objectiveIdx + 1} of ${n}</span></div>
         <h2>${esc(o.title)}</h2><p>${esc(o.text)}</p>
         ${g.s.objectiveNote ? `<p class="note">${esc(clean(g.s.objectiveNote))}</p>` : ''}
         <details><summary>Hint</summary><p>${esc(o.hint)}</p></details>
         ${o.concepts.length ? `<div class="chips">${o.concepts.map((c) => concept(c)).filter(Boolean).map((c) => `<button class="chip" data-concept="${c!.id}">${esc(c!.title)}</button>`).join('')}</div>` : ''}`
      : g.s.sandbox
        ? `<h2>Sandbox</h2><p>Every part, ${fmtMoney(100000)} and no objectives. Build anything; the physics and the code inspector still apply.</p>`
        : `<div class="dots">${dots}</div><h2>Chapter complete</h2><p>Keep running the system, or open the menu for the next chapter.</p><button class="primary" data-act="menu">Chapters</button>`;
    this.put('objective', html);
  }

  // ───────── tabs ─────────
  renderTab(force = false) {
    // Do not redraw under the player's cursor while they are typing in the panel.
    const ae = document.activeElement as HTMLElement | null;
    if (!force && ae?.matches('input[type="text"], input:not([type]), textarea') && ae.closest('#panel')) return;
    if (force) delete this.last.panel;
    const html =
      this.tab === 'inspect' ? this.inspectTab()
      : this.tab === 'crew' ? this.crewTab()
      : this.tab === 'clients' ? this.clientsTab()
      : this.tab === 'money' ? this.moneyTab()
      : this.tab === 'advisor' ? this.advisorTab()
      : this.tab === 'learn' ? this.learnTab()
      : this.logTab();
    this.put('panel', html);
  }

  inspectTab() {
    const sel = this.host.ov.sel;
    if (sel?.comp) {
      const c = this.g.comp(sel.comp);
      if (c) return this.compPanel(c);
    }
    if (sel?.wire) {
      const w = this.g.wire(sel.wire);
      if (w) return this.wirePanel(w);
    }
    const jobs = this.g.s.jobs;
    return `<p class="muted">Click a part or wire to see its live readings and controls. Hover a terminal to see what it is.</p>
      <h3>Work orders</h3>${jobs.length ? `<ul class="jobs">${jobs.map((j) => `<li class="${j.status}" data-hl="${j.compId ?? ''},${j.wireId ?? ''}">${this.jobText(j)}<em>${j.status === 'planned' ? 'planned' : j.status === 'active' ? `${Math.round(j.progress * 100)}%` : j.workerId ? 'starting' : 'queued'}</em>${this.jobCtl(j)}</li>`).join('')}</ul><p class="muted">Crews take jobs from the top. Use ↑ ↓ to change the order, ✕ to cancel a job that has not started (purchases are refunded).</p>` : '<p class="muted">None. Place parts and wires, then dispatch the crew.</p>'}
      <h3>Colour code</h3><ul class="legend">
        <li><i style="background:#d7263d"></i>DC positive (+), or 240 V second hot</li><li><i style="background:#1d1d1f"></i>DC negative (−); in AC wiring, black is a HOT wire</li>
        <li><i style="background:#f4f4f0;border:1px solid #888"></i>AC neutral (grounded conductor)</li><li><i style="background:#2e9e5b"></i>Equipment ground</li>
        <li><i class="dash"></i>Blue dashed: planned, not built yet</li></ul>`;
  }

  /** One chooser for any value a part can be ordered in: fuse/breaker amps, ohms, watts ... */
  choice(c: Comp, o: { label: string; attr: string; values: number[]; current: number | undefined; fmt: (v: number) => string; pending?: number; price?: (v: number) => number; help?: string }) {
    const opts = o.values.map((v) => `<option value="${v}" ${v === (o.pending ?? o.current) ? 'selected' : ''}>${esc(o.fmt(v))}${o.price ? ` · ${fmtMoney(o.price(v))}` : ''}</option>`).join('');
    const note = o.pending !== undefined && o.pending !== o.current
      ? `<small class="pending">Installed: ${esc(o.fmt(o.current ?? 0))} → swap to ${esc(o.fmt(o.pending))} ordered</small>`
      : c.built ? '<small>Changing it creates a paid swap job for the crew.</small>' : '<small>Planned: change it freely (price difference is settled).</small>';
    return `<div class="choice"><label>${esc(o.label)} <select ${o.attr}>${opts}</select></label>${note}${o.help ? `<small class="muted">${esc(o.help)}</small>` : ''}</div>`;
  }

  compPanel(c: Comp) {
    const g = this.g;
    const p = compPart(c);
    const r = g.reading(c.id);
    const m = p.model;
    const st = c.st;
    const rows: [string, string][] = [];
    if (r && c.built) {
      if (m !== 'house' && m !== 'rod' && m !== 'bus') {
        rows.push(['Voltage', fmtV(r.v)], ['Current', fmtA(r.i)], ['Power', fmtW(r.p)]);
      }
      for (const [k, v] of Object.entries(r.extra)) rows.push(extraRow(k, v));
    }
    const ctl: string[] = [];
    if (!c.built) ctl.push(`<button data-act="rotate" title="Turn it a quarter turn so its leads face another way (key R)">Rotate ⟳</button>`, `<button data-act="remove">Cancel (refund ${fmtMoney(p.cost)})</button>`);
    else {
      const locked = !!st.locked;
      if (['switch', 'inverter'].includes(m) || (m === 'breaker' && !st.blown)) ctl.push(`<button class="${st.on === false ? 'primary' : ''}" data-act="toggle" ${locked ? 'disabled' : ''}>${st.on === false ? 'Switch ON' : 'Switch OFF'}</button>`);
      if (m === 'battery') ctl.push(`<button class="${st.on === false ? 'primary' : ''}" data-act="toggle" ${locked ? 'disabled' : ''} title="Lifting the negative lead takes the battery out of the circuit so the crew can work on dead wires">${st.on === false ? 'Reconnect battery' : 'Disconnect (lift − lead)'}</button>`);
      if (m === 'breaker' && st.blown) ctl.push(`<button class="primary" data-act="toggle">Reset tripped breaker</button>`);
      if (m === 'genset') ctl.push(`<button data-act="toggle" ${locked ? 'disabled' : ''}>Mode: ${st.mode ?? 'auto'} → ${st.mode === 'auto' ? 'off' : st.mode === 'off' ? 'on' : 'auto'}</button>`, `<button data-act="refuel">Refuel</button>`, `<button data-act="service">Service ($180)</button>`);
      if (m === 'fuse') {
        ctl.push(`<button data-act="pull">${st.pulled ? 'Reinsert fuse' : 'Pull fuse (isolate)'}</button>`);
        if (st.blown) ctl.push(`<button class="primary" data-act="replace">Replace blown fuse</button>`);
      }
      if (LOCKABLE.has(m) || c.part === 'disconnect') ctl.push(`<button data-act="lock">${locked ? 'Remove my lock' : 'Apply lock (LOTO)'}</button>`);
      if (st.damaged) ctl.push(`<button class="primary" data-act="replace">Replace (${fmtMoney(p.cost)})</button>`);
      if (m === 'pv' && (st.dirt ?? 0) > 0.02) ctl.push(`<button data-act="clean">Clean panels</button>`);
      if (!c.fixed) ctl.push(`<button class="danger" data-act="remove" ${c.removing ? 'disabled' : ''} title="A crew removes it and you sell it used">${c.removing ? 'Sale ordered' : `Remove &amp; sell (+${fmtMoney(g.resaleValue(c))})`}</button>`);
    }
    let settings = '';
    if (p.ratings && (m === 'fuse' || m === 'breaker')) {
      const nr = (st as Record<string, unknown>).nextRating as number | undefined;
      settings += this.choice(c, { label: 'Rating', attr: 'id="rating"', values: p.ratings, current: st.rating, pending: nr, fmt: (v) => `${v} A`, help: 'The current at which it opens. Pick it for the WIRE it protects, not the load.' });
    }
    for (const o of p.options ?? []) {
      const cur = (st.opts?.[o.key] ?? part(c.part).params[o.key]) as number;
      const pend = st.nextOpts?.[o.key];
      const price = o.costs ? (v: number) => o.costs![o.values.indexOf(v)] : undefined;
      settings += this.choice(c, { label: o.label, attr: `data-opt="${o.key}"`, values: o.values, current: cur, pending: pend, fmt: o.fmt, price, help: o.help });
    }
    if (m === 'panel120' || m === 'dist240') {
      const rs = p.ratings ?? [15, 20, 30];
      settings += `<div class="breakers"><div class="br main"><span>Main ${st.main?.rating ?? ''} A</span>
        <button data-main="${st.main?.closed ? 0 : 1}" class="${st.main?.tripped ? 'tripped' : ''}">${st.main?.tripped ? 'Tripped · reset' : st.main?.closed ? 'ON' : 'OFF'}</button></div>
        ${(st.breakers ?? []).map((b, k) => `<div class="br"><span>${m === 'dist240' ? `Feeder ${k + 1}` : `Circuit ${k + 1}`}</span>
          <select data-brate="${k}">${rs.map((x) => `<option ${x === b.rating ? 'selected' : ''} value="${x}">${x} A</option>`).join('')}</select>
          <button data-br="${k}" data-closed="${b.closed ? 0 : 1}" class="${b.tripped ? 'tripped' : ''}">${b.tripped ? 'Tripped · reset' : b.closed ? 'ON' : 'OFF'}</button></div>`).join('')}</div>
        <label class="check"><input type="checkbox" id="bonded" ${st.bonded ? 'checked' : ''}> Neutral–ground bond (only at the first disconnect)</label>`;
    }
    const terms = p.terminals.map((t) => `<li><i style="background:${t.role === 'pass' ? '#b9873f' : `var(--r-${t.role})`}"></i><b>${esc(t.label === '•' ? t.id.toUpperCase() : t.label)}</b> ${esc(ROLE_NAME[t.role])}${t.hint ? ` · <span class="muted">${esc(t.hint)}</span>` : ''}</li>`).join('');
    const status = r && c.built ? clean(r.status) : c.built ? '—' : 'Planned: dispatch the crew to install it';
    const bad = !!st.damaged || /!|fault|BACK|REVER|OVER|blown|tripp/i.test(status);
    return `<div class="insp-head"><canvas data-thumb="${p.id}" width="88" height="64"></canvas><div><h2>${esc(c.name ?? p.name)}</h2><p class="tagline"><span class="tag">${esc(c.tag ?? '')}</span>${c.name ? ` ${esc(p.name)}` : ''} <input id="label" maxlength="24" placeholder="Rename (e.g. House bank)" value="${esc(c.name ?? '')}" aria-label="Label for this part"></p><p class="status ${bad ? 'bad' : r?.ok ? 'ok' : ''}">${esc(st.damaged ? `Damaged: ${clean(String(st.damaged))}` : status)}</p>${r?.warn ? `<p class="status bad">${esc(clean(r.warn))}</p>` : ''}</div></div>
      ${rows.length ? `<table class="kv">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : ''}
      ${settings ? `<div class="settings">${settings}</div>` : ''}
      ${ctl.length ? `<div class="ctl">${ctl.join('')}</div>` : ''}
      <p>${esc(p.desc)}</p>
      <table class="kv specs">${p.specs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
      <h3>Terminals</h3><ul class="terms">${terms}</ul>
      ${p.concept && concept(p.concept) ? `<button class="chip" data-concept="${p.concept}">Learn: ${esc(concept(p.concept)!.title)}</button>` : ''}`;
  }

  wirePanel(w: Wire) {
    const g = this.g;
    const gs = gauge(w.gauge);
    const r = g.sol?.wire.get(w.id);
    const end = (t: { c: string; t: string }) => { const c = g.comp(t.c); return c ? `${g.compLabel(c)} (${part(c.part).short}) ${g.termText(t)}` : '?'; };
    const amps = Math.abs(r?.i ?? 0);
    const pct = amps / gs.ampacity;
    const rows: [string, string][] = [
      ['From', end(w.a)],
      ['To', end(w.b)],
      ['Gauge', `${gs.label} (rated ${gs.ampacity} A, max fuse ${gs.maxOcp} A)`],
      ['Length', `${w.length} ft`],
      ['Resistance', `${((gs.ohmPerKft * w.length) / 1000 * 1000).toFixed(1)} mΩ`],
    ];
    if (w.built && r) rows.push(['Current', fmtA(r.i)], ['Voltage drop', fmtV(r.vDrop)], ['Heat lost', fmtW(r.pLoss)], ['Temperature', `${w.tempC.toFixed(0)}°C`]);
    if (w.loose) rows.push(['Connection', `LOOSE (+${(w.loose * 1000).toFixed(0)} mΩ)`]);
    const ctl: string[] = [];
    if (!w.built) ctl.push(`<button data-act="remove">Cancel (refund)</button>`);
    else {
      if (w.damaged) ctl.push(`<button class="primary" data-act="repair">Replace wire</button>`);
      ctl.push(`<button data-act="retorque">Re-torque lugs</button>`, `<button data-act="meterI">Clamp meter</button>`, `<button class="danger" data-act="remove" ${w.removing ? 'disabled' : ''}>${w.removing ? 'Removal ordered' : `Remove (scrap +${fmtMoney(g.scrapValue(w))})`}</button>`);
    }
    return `<h2>${gs.label} wire</h2>
      ${w.damaged ? `<p class="status bad">${esc(clean(String(w.damaged)))}</p>` : ''}
      ${w.built ? `<div class="meter"><div style="width:${Math.min(100, pct * 100)}%" class="${pct > 1 ? 'over' : pct > 0.8 ? 'warn' : ''}"></div><span>${(pct * 100).toFixed(0)}% of ampacity</span></div>` : ''}
      <table class="kv">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
      <div class="ctl">${ctl.join('')}</div>
      <p class="muted">Thicker wire (smaller AWG number) carries more current and wastes less voltage, but costs more. Every wire must be protected by a fuse or breaker no larger than its rating.</p>
      <button class="chip" data-concept="wire-gauge">Learn: wire gauge</button>`;
  }

  crewTab() {
    const g = this.g;
    const ws = g.s.workers;
    const job = (id?: string) => g.s.jobs.find((j) => j.id === id);
    return `<h3>Your crew</h3>${ws.length ? ws.map((w) => `<div class="card worker"><i style="background:hsl(${w.hue},55%,45%)"></i><div><b>${esc(w.name)}</b> <small>${w.level} · $${w.wage}/h</small>
      <p class="muted">${w.status === 'working' ? `Working: ${esc(clean(((j) => (j ? `${g.describeJob(j).verb.toLowerCase()} ${g.describeJob(j).text}` : ''))(job(w.jobId))))}` : w.status === 'walking' ? 'On the way' : w.status === 'injured' ? 'Injured, off work' : w.status === 'training' ? 'At training' : w.status === 'contract' ? `On a service call, back at ${clockStr(w.until ?? 0)}` : 'Idle at the truck'} · ${w.jobsDone} jobs · ${w.incidents} incidents</p></div>
      <div class="ctl">${w.status === 'idle' ? `<button data-contract="${w.id}" ${g.callsLeft() ? '' : 'disabled'} title="Earn money doing work for other customers; they are away for ${CONTRACT_MIN / 60} hours. ${g.callsLeft()} call(s) left today.">Service call (+${fmtMoney(CONTRACT_PAY[w.level])}) · ${g.callsLeft()} left today</button>` : ''}${w.level !== 'master' && w.status === 'idle' ? `<button data-train="${w.id}">Train (${fmtMoney(w.level === 'apprentice' ? 600 : 1500)})</button>` : ''}<button data-dismiss="${w.id}">Dismiss</button></div></div>`).join('') : '<p class="muted">No one hired yet.</p>'}
      <p class="muted">Short on cash? Idle workers can take paid service calls for other customers. Wages are still paid while they are away, but the fee covers them several times over.</p>
      <h3>Hiring</h3><p class="muted">Apprentices are cheap but slower, more likely to leave a loose lug, and more likely to get hurt on live work. Masters cost more and rarely slip.</p>
      ${g.s.candidates.map((c, k) => `<div class="card"><div><b>${esc(c.name)}</b> <small>${c.level} · $${LEVEL_WAGE[c.level]}/h</small></div><button data-hire="${k}">Hire${LEVEL_HIRE[c.level] ? ` (${fmtMoney(LEVEL_HIRE[c.level])} bonus)` : ''}</button></div>`).join('')}
      <h3>Safety record</h3><table class="kv"><tr><th>Injuries</th><td>${g.s.stats.injuries}</td></tr><tr><th>Fires</th><td>${g.s.stats.fires}</td></tr><tr><th>Shocks avoided by lockout</th><td>${g.s.stats.shocksAvoided}</td></tr></table>`;
  }

  clientsTab() {
    const cs = this.g.s.customers;
    if (!cs.length) return '<p class="muted">No paying customers yet. Customers arrive as you progress through the chapter.</p>';
    return cs
      .map((c) => `<div class="card cust"><div><b>${esc(c.name)}</b> <small>${c.active ? `$${c.rate}/h when served` : 'Not connected yet'}</small>
        <div class="meter"><div style="width:${c.satisfaction}%" class="${c.satisfaction < 40 ? 'over' : c.satisfaction < 70 ? 'warn' : 'good'}"></div><span>Satisfaction ${c.satisfaction.toFixed(0)}%</span></div>
        <p class="muted">${c.outage ? '<b class="neg">Outage now</b>' : c.active ? `Service quality ${(c.quality * 100).toFixed(0)}%` : ''} · ${c.outageCount} outages · ${c.totalMin ? ((c.servedMin / c.totalMin) * 100).toFixed(1) : '100'}% uptime · today ${fmtMoney(c.earnedToday)}${c.pausedUntil && c.pausedUntil > this.g.s.t ? ' · <b class="neg">withholding payment</b>' : ''}</p></div></div>`)
      .join('');
  }

  moneyTab() {
    const L = this.g.s.ledger;
    const today = L[L.length - 1];
    const items = Object.entries(today?.items ?? {}).sort((a, b) => b[1] - a[1]);
    const nets = L.slice(-8).map((l) => ({ d: l.day, n: netOf(l.items) }));
    const mx = Math.max(1, ...nets.map((x) => Math.abs(x.n)));
    const f = this.g.sol?.flows;
    const g = this.g;
    const loan = g.s.loan?.balance ?? 0;
    const room = g.loanRoom();
    const need = Math.max(0, -g.s.cash);
    const bank = g.s.sandbox ? '' : `<h3>Bank</h3><div class="card"><div>
        <table class="kv num"><tr><th>Owed</th><td class="${loan > 0 ? 'neg' : ''}">${fmtMoney(loan)}</td></tr><tr><th>Credit available</th><td>${fmtMoney(room)}</td></tr><tr><th>Interest</th><td>${(LOAN_RATE * 100).toFixed(0)}% per day</td></tr></table>
        <div class="ctl">${[need > 0 ? Math.min(room, Math.ceil((need + 50) / 50) * 50) : 0, 100, 500, 2000].filter((x, k, a) => x > 0 && x <= room && a.indexOf(x) === k).map((x) => `<button data-borrow="${x}">Borrow ${fmtMoney(x)}</button>`).join('')}
        ${loan > 0 ? `<button data-repay="${loan}" ${g.s.cash < 1 ? 'disabled' : ''}>Repay ${g.s.cash >= loan ? 'all' : fmtMoney(Math.max(0, Math.floor(g.s.cash)))}</button>` : ''}</div>
        <p class="muted">Your credit line grows with reputation. Interest is added at midnight. A chapter can be finished with a loan outstanding, but it is cheaper to pay it off.</p></div></div>`;
    return `${bank}<h3>Today</h3><table class="kv num">${items.length ? items.map(([k, v]) => `<tr><th>${esc(k)}</th><td class="${v < 0 ? 'neg' : 'pos'}">${fmtMoney(v)}</td></tr>`).join('') : '<tr><td class="muted">No transactions yet</td></tr>'}</table>
      <h3>Net by day</h3><div class="bars">${nets.map((x) => `<div><span>Day ${x.d + 1}</span><div class="bar"><i class="${x.n < 0 ? 'neg' : ''}" style="width:${(Math.abs(x.n) / mx) * 100}%"></i></div><em class="${x.n < 0 ? 'neg' : 'pos'}">${fmtMoney(x.n)}</em></div>`).join('')}</div>
      ${f ? `<h3>Power right now</h3><table class="kv num"><tr><th>Generated</th><td>${fmtW(f.generated)}</td></tr><tr><th>Battery</th><td>${f.batteryNet >= 0 ? 'discharging' : 'charging'} ${fmtW(Math.abs(f.batteryNet))}</td></tr><tr><th>Delivered to loads</th><td>${fmtW(f.delivered)}</td></tr><tr><th>Lost in wires</th><td>${fmtW(f.wireLoss)}</td></tr><tr><th>Lost in conversion</th><td>${fmtW(f.convLoss + f.idleLoss)}</td></tr><tr><th>Battery losses</th><td>${fmtW(f.batteryLoss)}</td></tr>${f.fuelGph ? `<tr><th>Diesel burn</th><td>${f.fuelGph.toFixed(2)} gal/h</td></tr>` : ''}</table>` : ''}`;
  }

  advisorTab() {
    const g = this.g;
    const adv = g.advice();
    const viol = g.lastViolations;
    const hl = (a: { comps?: string[]; wires?: string[] }) => [...(a.comps ?? []), ...(a.wires ?? [])].join(',');
    return `<p class="muted">Your advisor watches the live system for wasted money and early warning signs. Hover an item to highlight it on the map.</p>
      ${adv.length ? adv.map((a) => `<div class="card adv ${a.kind}" data-hl="${hl(a)}"><div><b>${esc(clean(a.title))}</b><p>${esc(clean(a.detail))}</p>${a.concept ? `<button class="chip" data-concept="${a.concept}">Why?</button>` : ''}</div></div>`).join('') : '<p class="ok">Nothing to flag right now.</p>'}
      <h3>Last inspection</h3>${viol.length ? viol.map((v) => `<div class="card adv safety" data-hl="${hl(v)}"><div><b>${esc(clean(v.title))}</b> <small>${esc(v.ref)}</small><p>${esc(clean(v.detail))}</p></div></div>`).join('') : '<p class="muted">No open violations from the last inspection.</p>'}`;
  }

  learnTab() {
    const q = this.learnFilter.toLowerCase();
    const seen = new Set(this.g.s.conceptsSeen);
    const all = Object.values(CONCEPTS).filter((c) => !q || (c.title + c.summary + c.category).toLowerCase().includes(q));
    const cats = [...new Set(all.map((c) => c.category))];
    return `<input id="learn-q" type="search" placeholder="Search ohm, ground, inverter…" value="${esc(this.learnFilter)}">
      <p class="muted">${seen.size} of ${Object.keys(CONCEPTS).length} concepts met so far.</p>
      ${cats.map((cat) => `<h3>${esc(cat)}</h3>${all.filter((c) => c.category === cat).map((c) => `<button class="concept-row ${seen.has(c.id) ? 'seen' : ''}" data-concept="${c.id}"><b>${esc(c.title)}</b><small>${esc(c.summary)}</small></button>`).join('')}`).join('')}`;
  }

  logTab() {
    const L = this.g.s.log.slice(-120).reverse();
    return `<ul class="log">${L.map((l) => `<li class="${l.severity}" ${l.compId || l.wireId ? `data-ref="${l.compId ?? ''}|${l.wireId ?? ''}"` : ''}><time>D${Math.floor(l.t / 1440) + 1} ${clockStr(l.t)}</time>${esc(clean(l.text))}</li>`).join('')}</ul>`;
  }

  // ───────── modals ─────────
  conceptHtml(c: Concept) {
    return `<div class="concept"><small>${esc(c.category)}</small><h2>${esc(c.title)}</h2><p class="lead">${esc(c.summary)}</p>
      ${c.formula ? `<div class="formula">${esc(c.formula)}</div>` : ''}
      ${c.body.map((b) => `<p>${esc(b)}</p>`).join('')}
      ${c.analogy ? `<p class="aside"><b>Think of it like:</b> ${esc(c.analogy)}</p>` : ''}
      ${c.example ? `<p class="aside"><b>Worked example:</b> ${esc(c.example)}</p>` : ''}
      ${c.codeRef ? `<p class="muted">Code: ${esc(c.codeRef)}</p>` : ''}</div>`;
  }
  showModal(html: string, kind = '') {
    const m = $('#modal');
    $('#modal-box').className = `box ${kind}`;
    $('#modal-box').innerHTML = html;
    m.hidden = false;
    ($('#modal-box').querySelector('[data-close], button.primary') as HTMLElement | null)?.focus();
  }
  closeModal() {
    $('#modal').hidden = true;
    this.briefingOpen = false;
    if (this.shownPopup) {
      this.g.s.pendingPopups = this.g.s.pendingPopups.filter((p) => p.id !== this.shownPopup);
      this.shownPopup = undefined;
      this.g.changed();
    }
  }
  popups() {
    if (this.briefingOpen || !$('#modal').hidden) return;
    const p: Popup | undefined = this.g.s.pendingPopups[0];
    if (!p) return;
    this.shownPopup = p.id;
    const c = p.concept ? concept(p.concept) : undefined;
    const sev = p.severity ?? (p.kind === 'incident' ? 'bad' : 'info');
    const html = `<header class="${sev} ${p.kind}"><h2>${esc(clean(p.title))}</h2>${p.cost ? `<b class="cost">${fmtMoney(-Math.abs(p.cost))}</b>` : ''}</header>
      <div class="body">${p.body.map((b) => `<p>${esc(clean(b))}</p>`).join('')}
      ${p.list?.length ? `<ul class="viol">${p.list.map((x) => `<li><b>${esc(clean(x.title))}</b>${x.ref ? ` <small>${esc(x.ref)}</small>` : ''}${x.fine ? ` <em class="neg">${fmtMoney(-x.fine)}</em>` : ''}<p>${esc(clean(x.detail))}</p></li>`).join('')}</ul>` : ''}
      ${c ? `<details ${p.kind === 'lesson' || p.kind === 'incident' ? 'open' : ''}><summary>The idea behind it: ${esc(c.title)}</summary>${this.conceptHtml(c)}</details>` : ''}</div>
      <footer>${this.g.s.pendingPopups.length > 1 ? `<span class="muted">${this.g.s.pendingPopups.length - 1} more</span>` : ''}${p.kind === 'chapter' && this.g.s.completed ? '<button data-act="menu">Chapters</button>' : ''}${(p.actions ?? []).map((a) => `<button class="${a.primary ? 'primary' : ''}" data-popact="${a.id}">${esc(a.label)}</button>`).join('')}<button class="${p.actions?.some((a) => a.primary) ? '' : 'primary'}" data-close>${p.actions?.length ? 'Not now' : 'Continue'}</button></footer>`;
    this.showModal(html, p.kind);
  }
  briefing() {
    const b = this.g.briefing();
    if (!b.length) return;
    this.briefingOpen = true;
    const live = b.filter((x) => x.live >= 50);
    const mild = b.filter((x) => x.live > 1 && x.live < 50);
    const idle = this.g.s.workers.filter((w) => w.status !== 'injured' && w.status !== 'training').length;
    this.showModal(
      `<header class="${live.length ? 'bad' : 'info'}"><h2>Job briefing</h2></header>
      <div class="body"><p>${b.length} job${b.length > 1 ? 's' : ''} for ${idle} available worker${idle === 1 ? '' : 's'}. Before you send anyone, check which jobs touch <b>energized</b> conductors.</p>
      <ul class="brief">${b.map(({ job, live, short }) => `<li class="${short || live >= 50 ? 'live' : live > 1 ? 'warm' : ''}" data-hl="${job.compId ?? ''},${job.wireId ?? ''}">${this.jobText(job)}<em>${short ? 'SHORT CIRCUIT' : live >= 50 ? `LIVE ${live.toFixed(0)} V` : live > 1 ? `ENERGIZED ${live.toFixed(1)} V` : 'de-energized'}</em>${this.jobCtl(job)}</li>`).join('')}</ul>
      <p class="muted">Crews work from the top of the list. ↑ ↓ change the order; ✕ cancels a step (and refunds it). Cancelling a new part also cancels the wires planned to it.</p>
      ${b.some((x) => x.short) ? `<p class="warnbox"><b>This plan contains a short circuit.</b> When the marked wire is connected, + and − (or hot and neutral) will be joined with nothing in between. Hundreds of amps will flow: the crew member landing it can be burned, and the wire can catch fire. Check that every load sits BETWEEN the two sides.</p>` : ''}
      ${live.length ? `<p class="warnbox"><b>${live.length} job${live.length > 1 ? 's are' : ' is'} live at 50 V or more.</b> A worker touching it risks shock or arc flash, and you pay medical bills and workers' comp. Switch off the upstream disconnect or breaker and apply your lock (Lock tool) first.</p>` : ''}
      ${mild.length ? `<p class="muted"><b>ENERGIZED</b> jobs (under 50 V) cannot shock through skin, so you <b>may</b> send the crew. But a slipped wrench can still short a battery and cause an arc. The professional habit: ${this.g.ofModel('battery').length ? 'select the battery → <b>Disconnect</b>, then Lock it' : 'switch off and lock the device that feeds the circuit'}, and reconnect when the work is done.</p>` : ''}
      <button class="chip" data-concept="lockout-tagout">Learn: lockout/tagout</button></div>
      <footer><button data-close>Not yet</button><button class="primary ${live.length ? 'danger' : ''}" data-act="dispatch">${live.length ? 'Send anyway' : 'Send the crew'}</button></footer>`,
      'brief',
    );
  }
  /** Job line: a coloured verb chip plus a description using the parts' tags. */
  jobText(j: Job) {
    const d = this.g.describeJob(j);
    return `<span><b class="verb v-${d.verb.toLowerCase()}">${d.verb}</b> ${esc(clean(d.text))}</span>`;
  }
  /** Reorder / cancel buttons for a job that has not started yet. */
  jobCtl(j: Job) {
    if (!this.g.jobEditable(j)) return '';
    return `<span class="jobctl"><button title="Do this earlier" aria-label="Move up" data-jobup="${j.id}">↑</button><button title="Do this later" aria-label="Move down" data-jobdown="${j.id}">↓</button><button class="x" title="Cancel this step" aria-label="Cancel" data-jobx="${j.id}">✕</button></span>`;
  }
  openConcept(id: string) {
    const c = concept(id);
    if (!c) return;
    this.g.learn(id);
    // An open popup stays queued and comes back after this card is closed.
    this.shownPopup = undefined;
    this.briefingOpen = false;
    this.showModal(`<div class="body">${this.conceptHtml(c)}</div><footer><button class="primary" data-close>Close</button></footer>`, 'concept');
  }

  toast() {
    const f = this.g.s.flags;
    const el = $('#toast');
    const on = typeof f.toast === 'string' && performance.now() - ((f.toastAt as number) || 0) < 3500;
    el.hidden = !on;
    if (on) el.textContent = clean(String(f.toast));
  }

  // ───────── events ─────────
  onClick(e: MouseEvent) {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button, [data-ref], .modal');
    if (!t) return;
    const g = this.g;
    const d = t.dataset;
    const sel = this.host.ov.sel;
    if (t.id === 'modal' && e.target === t) return this.closeModal();
    if (d.close !== undefined) return this.closeModal();
    if (d.tab) { this.tab = d.tab as Tab; return this.update(true); }
    if (d.speed) { g.speedIdx = +d.speed; return this.topbar(); }
    if (d.tool) return this.host.setTool(d.tool);
    if (d.part) return this.host.setTool('place', d.part);
    if (d.unlock) return g.unlock(d.unlock);
    if (d.concept) return this.openConcept(d.concept);
    if (d.hire) return g.hire(+d.hire);
    if (d.contract) return g.sendOnContract(d.contract);
    if (d.jobup || d.jobdown || d.jobx) {
      if (d.jobup) g.moveJob(d.jobup, -1);
      else if (d.jobdown) g.moveJob(d.jobdown, 1);
      else g.cancelJob(d.jobx!);
      // keep the briefing open and up to date
      if (this.briefingOpen) {
        this.briefingOpen = false;
        if (g.plannedJobs().length) this.briefing();
        else this.closeModal();
      }
      return;
    }
    if (d.borrow) return g.borrow(+d.borrow);
    if (d.repay) return g.repay(+d.repay);
    if (d.popact) {
      const id = d.popact;
      this.closeModal();
      if (id === 'menu') return this.host.menu();
      return g.popupAction(id);
    }
    if (d.train) return g.train(d.train);
    if (d.dismiss) return g.dismiss(d.dismiss);
    if (d.ref !== undefined) {
      const [c, w] = d.ref.split('|');
      const x = c ? g.comp(c) : undefined;
      this.host.select(c ? { comp: c } : w ? { wire: w } : undefined);
      if (x) this.host.focus(x.x, x.y);
      return;
    }
    if (d.main !== undefined && sel?.comp) return g.setMain(sel.comp, d.main === '1');
    if (d.br !== undefined && sel?.comp) return g.setBranch(sel.comp, +d.br, { closed: d.closed === '1' });
    switch (d.act) {
      case 'menu': this.closeModal(); return this.host.menu();
      case 'brief': return this.briefing();
      case 'dispatch': g.dispatch(); return this.closeModal();
      case 'review': return g.engineerReview();
      case 'inspect': return g.requestInspection();
      case 'thermal': this.host.ov.thermal = !this.host.ov.thermal; return this.toolbar();
      case 'flow': this.host.ov.flow = !this.host.ov.flow; return this.toolbar();
    }
    const id = sel?.comp;
    const wid = sel?.wire;
    switch (d.act) {
      case 'toggle': return id && g.toggle(id);
      case 'lock': return id && g.toggleLock(id);
      case 'rotate': { const err = id && g.rotate(id); if (err) g.toast(err); return; }
      case 'pull': return id && g.pullFuse(id);
      case 'replace': return id && g.orderReplace(id);
      case 'refuel': return id && g.orderRefuel(id);
      case 'service': return id && g.orderService(id);
      case 'clean': return g.orderClean();
      case 'repair': return wid && g.orderRepair(wid);
      case 'retorque': return wid && g.orderRetorque(wid);
      case 'meterI': {
        if (!wid) return;
        const i = g.meterCurrent(wid);
        this.host.meterText = i === null ? 'No reading' : `Clamp meter: ${fmtA(i)}`;
        g.toast(this.host.meterText);
        return;
      }
      case 'remove':
        g.remove({ compId: id, wireId: wid });
        if ((id && !g.comp(id)) || (wid && !g.wire(wid))) this.host.select(undefined);
        return;
    }
  }
  onChange(e: Event) {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    const g = this.g;
    const id = this.host.ov.sel?.comp;
    if (t.id === 'gauge-pick') { this.host.ov.gauge = t.value; return this.toolbar(); }
    if (!id) return;
    if (t.id === 'label') { g.setLabel(id, t.value); (t as HTMLInputElement).blur(); return this.renderTab(true); }
    if (t.id === 'rating') return g.setRating(id, +t.value);
    if ((t as HTMLElement).dataset.opt) return g.setOption(id, (t as HTMLElement).dataset.opt!, +t.value);
    if (t.id === 'bonded') return g.setBonded(id, (t as HTMLInputElement).checked);
    if ((t as HTMLElement).dataset.brate !== undefined) return g.setBranch(id, +(t as HTMLElement).dataset.brate!, { rating: +t.value });
  }
}

const PCT = (v: number) => `${v.toFixed(0)}%`;
const EXTRA: Record<string, [string, (v: number) => string]> = {
  soc: ['State of charge', PCT], wh: ['Energy stored', fmtWh], temp: ['Temperature', (v) => `${v.toFixed(0)}°C`], health: ['Health', PCT],
  vpv: ['Panel voltage', fmtV], ipv: ['Panel current', fmtA], ppv: ['Solar power in', fmtW], ichg: ['Charge current', fmtA], sys: ['Battery system', fmtV],
  pct: ['Supply vs rated voltage', PCT], mA: ['LED current', (v) => `${v} mA`], irr: ['Sunlight on panel', PCT], voc: ['Open-circuit voltage', fmtV], pmax: ['Max power available', fmtW], dirt: ['Dirt loss', PCT],
  imain: ['Main breaker current', fmtA], vbus: ['Bus voltage', fmtV], v1: ['L1 to neutral', fmtV], v2: ['L2 to neutral', fmtV], v12: ['L1 to L2', fmtV], imA: ['Main current', fmtA],
  w: ['Charging power', fmtW], kw: ['Output', (v) => `${v.toFixed(2)} kW`], fuel: ['Fuel', (v) => `${v.toFixed(1)} gal`], hours: ['Hours since service', (v) => `${v.toFixed(1)} h`],
  vn: ['Normal source', fmtV], ve: ['Generator source', fmtV], va: ['Leg A voltage', fmtV], vb: ['Leg B voltage', fmtV], ia: ['Leg A current', fmtA], ib: ['Leg B current', fmtA], in: ['Neutral current', fmtA], demandKw: ['House demand', (v) => `${v.toFixed(2)} kW`],
};
function extraRow(k: string, v: number | string): [string, string] {
  const e = EXTRA[k];
  if (typeof v === 'string') return [e?.[0] ?? k, v];
  return e ? [e[0], e[1](v)] : [k, Number.isInteger(v) ? String(v) : v.toFixed(2)];
}
