// Causal indicators: value at index i only uses bars 0..i.
// Bars are objects {t,o,h,l,c,v}.
import { ny, tradingDay, toMin } from './time.js';

export function ema(x, n) {
  const out = new Array(x.length).fill(NaN), k = 2 / (n + 1);
  let e = NaN;
  for (let i = 0; i < x.length; i++) {
    e = isNaN(e) ? x[i] : x[i] * k + e * (1 - k);
    out[i] = i >= n - 1 ? e : NaN;
  }
  return out;
}
export function sma(x, n) {
  const out = new Array(x.length).fill(NaN);
  let s = 0;
  for (let i = 0; i < x.length; i++) {
    s += x[i]; if (i >= n) s -= x[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}
export function stdev(x, n) {
  const out = new Array(x.length).fill(NaN);
  for (let i = n - 1; i < x.length; i++) {
    let m = 0; for (let j = i - n + 1; j <= i; j++) m += x[j]; m /= n;
    let v = 0; for (let j = i - n + 1; j <= i; j++) v += (x[j] - m) ** 2;
    out[i] = Math.sqrt(v / n);
  }
  return out;
}
export function atr(b, n = 14) {
  const out = new Array(b.length).fill(NaN);
  let a = NaN;
  for (let i = 0; i < b.length; i++) {
    const tr = i ? Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c)) : b[i].h - b[i].l;
    a = isNaN(a) ? tr : (a * (n - 1) + tr) / n;
    if (i >= n - 1) out[i] = a;
  }
  return out;
}
export function rsi(x, n = 14) {
  const out = new Array(x.length).fill(NaN);
  let g = 0, l = 0;
  for (let i = 1; i < x.length; i++) {
    const d = x[i] - x[i - 1];
    const up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= n) { g += up / n; l += dn / n; } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; }
    if (i >= n) out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}
export function adx(b, n = 14) {
  const out = new Array(b.length).fill(NaN);
  let trS = 0, pS = 0, mS = 0, ad = NaN, cnt = 0;
  for (let i = 1; i < b.length; i++) {
    const up = b[i].h - b[i - 1].h, dn = b[i - 1].l - b[i].l;
    const pdm = up > dn && up > 0 ? up : 0, mdm = dn > up && dn > 0 ? dn : 0;
    const tr = Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
    if (i <= n) { trS += tr; pS += pdm; mS += mdm; } else { trS = trS - trS / n + tr; pS = pS - pS / n + pdm; mS = mS - mS / n + mdm; }
    if (i >= n && trS > 0) {
      const pdi = 100 * pS / trS, mdi = 100 * mS / trS;
      const dx = pdi + mdi ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0;
      cnt++;
      ad = isNaN(ad) ? dx : (ad * (n - 1) + dx) / n;
      if (cnt >= n) out[i] = ad;
    }
  }
  return out;
}
export function highest(b, n, key = 'h') {
  const out = new Array(b.length).fill(NaN);
  for (let i = n - 1; i < b.length; i++) { let m = -Infinity; for (let j = i - n + 1; j <= i; j++) m = Math.max(m, b[j][key]); out[i] = m; }
  return out;
}
export function lowest(b, n, key = 'l') {
  const out = new Array(b.length).fill(NaN);
  for (let i = n - 1; i < b.length; i++) { let m = Infinity; for (let j = i - n + 1; j <= i; j++) m = Math.min(m, b[j][key]); out[i] = m; }
  return out;
}
// Session VWAP anchored at the 18:00 NY trading-day open, with σ bands.
export function vwap(b) {
  const v = [], sd = [];
  let day = null, pv = 0, vv = 0, p2v = 0;
  for (const x of b) {
    const d = tradingDay(x.t);
    if (d !== day) { day = d; pv = vv = p2v = 0; }
    const tp = (x.h + x.l + x.c) / 3, vol = x.v || 1;
    pv += tp * vol; vv += vol; p2v += tp * tp * vol;
    const m = pv / vv;
    v.push(m); sd.push(Math.sqrt(Math.max(p2v / vv - m * m, 0)));
  }
  return { v, sd };
}
// Fractal swing points; a pivot at j is only known at j + k.
export function swings(b, k = 2) {
  const hi = [], lo = [];
  for (let j = k; j < b.length - k; j++) {
    let isH = true, isL = true;
    for (let d = 1; d <= k; d++) {
      if (b[j - d].h >= b[j].h || b[j + d].h > b[j].h) isH = false;
      if (b[j - d].l <= b[j].l || b[j + d].l < b[j].l) isL = false;
    }
    if (isH) hi.push({ j, p: b[j].h, known: j + k });
    if (isL) lo.push({ j, p: b[j].l, known: j + k });
  }
  return { hi, lo };
}
export function lastKnown(list, i) { // most recent swing confirmed by bar i
  for (let n = list.length - 1; n >= 0; n--) if (list[n].known <= i) return list[n];
  return null;
}
export function resample(b, minutes) {
  const out = [], ms = minutes * 60e3;
  let cur = null;
  for (const x of b) {
    const k = Math.floor(x.t / ms) * ms;
    if (!cur || cur.t !== k) { cur = { t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v, last: x.t }; out.push(cur); }
    else { cur.h = Math.max(cur.h, x.h); cur.l = Math.min(cur.l, x.l); cur.c = x.c; cur.v += x.v; cur.last = x.t; }
  }
  return out;
}
// Per-trading-day ICT reference levels, each stamped with the time it becomes known.
export function dayLevels(b) {
  const days = new Map();
  const order = [];
  for (let i = 0; i < b.length; i++) {
    const x = b[i], td = tradingDay(x.t), n = ny(x.t);
    let d = days.get(td);
    if (!d) { d = { td, hi: -Infinity, lo: Infinity, asia: null, london: null, midOpen: null, nyOpen: null, first: i }; days.set(td, d); order.push(d); }
    d.hi = Math.max(d.hi, x.h); d.lo = Math.min(d.lo, x.l); d.last = i; d.close = x.c;
    const m = n.min;
    const span = (key, a, z) => {
      if (m >= toMin(a) && m < toMin(z) || (toMin(a) > toMin(z) && (m >= toMin(a) || m < toMin(z)))) {
        const s = d[key] || (d[key] = { h: -Infinity, l: Infinity, end: null });
        s.h = Math.max(s.h, x.h); s.l = Math.min(s.l, x.l); s.endIdx = i;
      }
    };
    span('asia', '20:00', '00:00');
    span('london', '02:00', '05:00');
    if (m === 0 && d.midOpen == null) d.midOpen = x.o;
    if (m >= 0 && m < 5 && d.midOpen == null) d.midOpen = x.o;
    if (m >= 570 && m < 575 && d.nyOpen == null) d.nyOpen = x.o;
  }
  for (let k = 0; k < order.length; k++) order[k].prev = order[k - 1] || null;
  return { days, order };
}
// Bullish FVG at i means bar i-2 high < bar i low (bar i-1 is the displacement candle).
export function fvgAt(b, i) {
  if (i < 2) return null;
  if (b[i - 2].h < b[i].l) return { dir: 'long', top: b[i].l, bot: b[i - 2].h, i };
  if (b[i - 2].l > b[i].h) return { dir: 'short', top: b[i - 2].l, bot: b[i].h, i };
  return null;
}
export const body = x => Math.abs(x.c - x.o);
