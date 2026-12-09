export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Strip pictographic emoji from engine text before it reaches the UI. */
export const clean = (s: string) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/^\s*[─]+\s*/, '').replace(/\s{2,}/g, ' ').trim();

export const fmtMoney = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n) >= 1000 ? Math.round(Math.abs(n)).toLocaleString('en-US') : Math.abs(n).toFixed(Math.abs(n) < 10 && n % 1 ? 2 : 0)}`;
export const fmtV = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' V';
export const fmtA = (a: number) => (Math.abs(a) < 0.1 ? `${(a * 1000).toFixed(0)} mA` : Math.abs(a) >= 100 ? `${a.toFixed(0)} A` : `${a.toFixed(Math.abs(a) >= 10 ? 1 : 2)} A`);
export const fmtW = (w: number) => (Math.abs(w) >= 1000 ? `${(w / 1000).toFixed(2)} kW` : `${w.toFixed(Math.abs(w) < 10 ? 1 : 0)} W`);
export const fmtWh = (wh: number) => (Math.abs(wh) >= 1000 ? `${(wh / 1000).toFixed(2)} kWh` : `${wh.toFixed(0)} Wh`);
export const clockStr = (t: number) => {
  const m = Math.floor(t % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export const ROLE_COLOR: Record<string, string> = {
  pos: '#d7263d',
  neg: '#1d1d1f',
  line: '#1d1d1f',
  line2: '#d7263d',
  neutral: '#f4f4f0',
  ground: '#2e9e5b',
  pass: '#b9873f',
};
export const ROLE_NAME: Record<string, string> = {
  pos: 'positive (+)',
  neg: 'negative (−)',
  line: 'hot / line',
  line2: 'hot leg 2',
  neutral: 'neutral',
  ground: 'equipment ground',
  pass: 'terminal',
};
