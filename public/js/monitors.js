// Live trading screens on every desk: candles, the desk's own overlay, and a scan sweep.
import { ema, sma, stdev, vwap, highest, lowest } from './indicators.js';

const cache = new WeakMap();
function overlays(c) {
  let o = cache.get(c);
  if (o) return o;
  const cl = c.b.map(x => x.c), m = sma(cl, 20), s = stdev(cl, 20), vw = vwap(c.b);
  o = { e9: ema(cl, 9), e21: ema(cl, 21), bbU: m.map((v, i) => v + 2 * s[i]), bbL: m.map((v, i) => v - 2 * s[i]), mid: m,
    hh: highest(c.b, 60), ll: lowest(c.b, 60), vw: vw.v, vwU: vw.v.map((v, i) => v + 2 * vw.sd[i]), vwL: vw.v.map((v, i) => v - 2 * vw.sd[i]) };
  cache.set(c, o);
  return o;
}
const SETS = {
  turtle: o => [[o.hh, '#e9b949'], [o.ll, '#e9b949']],
  trend: o => [[o.e9, '#5bd1ff'], [o.e21, '#ff9f43']],
  meanrev: o => [[o.bbU, '#b48cff'], [o.mid, '#6b6f78'], [o.bbL, '#b48cff']],
  vwap: o => [[o.vw, '#f2f2f2'], [o.vwU, '#3fbf9f'], [o.vwL, '#3fbf9f']],
};
export function drawMonitor(cv, c, desk, phase, levels, hot) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = hot ? '#1a0b0e' : '#07111d'; g.fillRect(0, 0, W, H);
  if (!c) return;
  const N = Math.max(24, Math.min(60, Math.floor(W / 4))), b = c.b.slice(-N), off = c.b.length - b.length;
  const o = overlays(c), sets = (SETS[desk] || (() => []))(o);
  let lo = Math.min(...b.map(x => x.l)), hi = Math.max(...b.map(x => x.h));
  for (const [arr] of sets) for (let i = off; i < c.b.length; i++) if (isFinite(arr[i])) { lo = Math.min(lo, arr[i]); hi = Math.max(hi, arr[i]); }
  for (const v of levels || []) if (Math.abs(v.p - b.at(-1).c) < (hi - lo) * 1.2) { lo = Math.min(lo, v.p); hi = Math.max(hi, v.p); }
  const top = 14, bot = H - 4, y = p => top + (hi - p) / (hi - lo || 1) * (bot - top), cw = (W - 4) / b.length;
  g.strokeStyle = 'rgba(120,160,220,.08)'; g.lineWidth = 1;
  for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(0, top + (bot - top) * k / 4); g.lineTo(W, top + (bot - top) * k / 4); g.stroke(); }
  for (const v of levels || []) { g.strokeStyle = v.c; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, y(v.p)); g.lineTo(W, y(v.p)); g.stroke(); g.setLineDash([]); }
  const sweep = Math.floor(phase * b.length);
  b.forEach((x, k) => {
    const up = x.c >= x.o, cx = 2 + k * cw + cw / 2;
    g.globalAlpha = k <= sweep ? 1 : 0.45;
    g.strokeStyle = g.fillStyle = up ? '#2fd39a' : '#ff5d5d';
    g.beginPath(); g.moveTo(cx, y(x.h)); g.lineTo(cx, y(x.l)); g.stroke();
    g.fillRect(cx - Math.max(1, cw * 0.3), y(Math.max(x.o, x.c)), Math.max(1.5, cw * 0.6), Math.max(1, Math.abs(y(x.o) - y(x.c))));
  });
  g.globalAlpha = 1;
  for (const [arr, col] of sets) {
    g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath(); let st = false;
    for (let k = 0; k < b.length; k++) { const v = arr[off + k]; if (!isFinite(v)) continue; const px = 2 + k * cw + cw / 2; st ? g.lineTo(px, y(v)) : g.moveTo(px, y(v)); st = true; }
    g.stroke();
  }
  // scan sweep
  const sx = 2 + phase * (W - 4);
  const gr = g.createLinearGradient(sx - 30, 0, sx, 0); gr.addColorStop(0, 'rgba(91,140,255,0)'); gr.addColorStop(1, hot ? 'rgba(255,80,80,.35)' : 'rgba(91,180,255,.3)');
  g.fillStyle = gr; g.fillRect(sx - 30, 0, 30, H);
  g.fillStyle = hot ? '#ff6b6b' : '#7fd0ff'; g.fillRect(sx, 0, 1.5, H);
  // header
  const last = c.b.at(-1), first = c.b[Math.max(0, c.b.length - 78)];
  const chg = (last.c - first.c) / first.c * 100;
  g.font = '600 10px "JetBrains Mono", monospace'; g.textBaseline = 'top';
  g.fillStyle = '#cfe0ff'; g.fillText(c.sym, 4, 2);
  g.fillStyle = chg >= 0 ? '#2fd39a' : '#ff5d5d'; g.textAlign = 'right'; g.fillText(`${c.f(last.c)} ${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`, W - 4, 2); g.textAlign = 'left';
}
