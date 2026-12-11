// Small canvas candlestick chart with trade levels.
import { hhmm } from './time.js';

export function drawChart(cv, bars, s, f) {
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const css = getComputedStyle(document.documentElement);
  const col = k => css.getPropertyValue(k).trim();
  const up = col('--long'), dn = col('--short'), ink = col('--ink-2'), grid = col('--line');
  const i0 = Math.max(0, (s ? s.i : bars.length) - (W < 500 ? 50 : 90)), i1 = Math.min(bars.length, (s ? s.i + (W < 500 ? 25 : 45) : bars.length));
  const view = bars.slice(i0, i1);
  if (!view.length) return;
  const lv = s && !s.zPath ? [s.entry, s.stop, s.tp1, s.tp2].filter(v => v != null) : [];
  let lo = Math.min(...view.map(x => x.l), ...lv), hi = Math.max(...view.map(x => x.h), ...lv);
  const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
  const R = 64, B = 22, cw = (W - R) / view.length;
  const y = p => (hi - p) / (hi - lo) * (H - B);
  g.font = '11px "JetBrains Mono", ui-monospace, monospace'; g.textBaseline = 'middle';
  // grid and price labels
  for (let k = 0; k <= 4; k++) {
    const p = lo + (hi - lo) * k / 4, yy = y(p);
    g.strokeStyle = grid; g.lineWidth = 1; g.beginPath(); g.moveTo(0, yy); g.lineTo(W - R, yy); g.stroke();
    if (yy > 8 && yy < H - B - 8 && !lv.some(v => Math.abs(y(v) - yy) < 16)) { g.fillStyle = ink; g.fillText(f(p), W - R + 6, yy); }
  }
  // time labels
  g.textAlign = 'center';
  const every = Math.ceil(70 / cw);
  view.forEach((x, k) => { if (k % every === 0) { g.fillStyle = ink; g.fillText(hhmm(x.t), k * cw + cw / 2, H - 10); } });
  g.textAlign = 'left';
  // fvg box
  if (s?.fvg) {
    const k = s.fvg.i - 2 - i0;
    g.fillStyle = s.dir === 'long' ? 'rgba(47,191,143,.16)' : 'rgba(239,83,80,.16)';
    g.fillRect(Math.max(0, k * cw), y(s.fvg.top), W - R - Math.max(0, k * cw), y(s.fvg.bot) - y(s.fvg.top));
  }
  // candles
  view.forEach((x, k) => {
    const cx = k * cw + cw / 2, c = x.c >= x.o ? up : dn;
    g.strokeStyle = c; g.fillStyle = c; g.lineWidth = 1;
    g.beginPath(); g.moveTo(cx, y(x.h)); g.lineTo(cx, y(x.l)); g.stroke();
    const bw = Math.max(1, cw * 0.62), top = y(Math.max(x.o, x.c)), h = Math.max(1, Math.abs(y(x.o) - y(x.c)));
    g.fillRect(cx - bw / 2, top, bw, h);
  });
  if (!s) return;
  // signal marker
  const sk = s.i - i0, sx = sk * cw + cw / 2;
  g.strokeStyle = col('--accent'); g.setLineDash([2, 3]); g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, H - B); g.stroke(); g.setLineDash([]);
  const line = (p, color, label, dash) => {
    if (p == null) return;
    const yy = y(p); g.strokeStyle = color; g.lineWidth = 1.4; g.setLineDash(dash || []);
    g.beginPath(); g.moveTo(Math.max(0, sx - cw * 4), yy); g.lineTo(W - R, yy); g.stroke(); g.setLineDash([]);
    g.fillStyle = color; g.fillRect(W - R, yy - 9, R, 18); g.fillStyle = '#0b0c0e'; g.fillText(f(p), W - R + 5, yy);
    g.fillStyle = color; g.textAlign = 'right'; g.fillText(label, W - R - 6, yy - 9); g.textAlign = 'left';
  };
  if (!s.zPath) {
    line(s.tp2, up, 'TP2', [4, 4]); line(s.tp1, up, 'TP1'); line(s.stop, dn, 'Stop'); line(s.entry, col('--ink'), s.type === 'limit' ? 'Limit' : 'Entry');
  } else line(s.entry, col('--ink'), 'Entry');
}
