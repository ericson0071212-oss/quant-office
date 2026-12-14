// Floor 1: quant desks. Each returns signals found anywhere in the loaded history
// (so the desk can show its own research stats) using only data known at that bar.
import { ema, sma, stdev, atr, rsi, adx, highest, lowest, vwap, resample } from './indicators.js';
import { sessionAt, ny, toMin, tradingDay, inWin } from './time.js';
import { INSTR } from './config.js';

export function sig(desk, ctx, i, dir, entry, stop, tp1, tp2, extra = {}) {
  const tk = ctx.inst.tick, r = v => (v == null ? v : Math.round(v / tk) * tk);
  return { desk, sym: ctx.sym, i, t: ctx.b[i].t, dir, entry: r(entry), stop: r(stop), tp1: r(tp1), tp2: r(tp2), type: 'market', ...extra,
    session: extra.session || sessionAt(ctx.b[i].t, ctx.sessions)?.name || '' };
}
const closes = b => b.map(x => x.c);

export function turtle(ctx) {
  const out = [];
  const b15 = resample(ctx.b, 15);
  const hh = highest(b15, 20), ll = lowest(b15, 20), a = atr(b15, 20), dx = adx(b15, 14);
  for (let i = 21; i < b15.length; i++) {
    const x = b15[i];
    if (x.last !== x.t + 10 * 60e3) continue; // 15-min bar not finished yet
    const s = sessionAt(x.last, ctx.sessions);
    if (!s || !(dx[i] > 20) || !(a[i] > 0)) continue;
    const j = ctx.idx.get(x.last);
    if (j == null) continue;
    const up = x.c > hh[i - 1] && b15[i - 1].c <= hh[i - 2];
    const dn = x.c < ll[i - 1] && b15[i - 1].c >= ll[i - 2];
    if (up) out.push(sig('turtle', ctx, j, 'long', x.c, x.c - 2 * a[i], x.c + 2 * a[i], x.c + 4 * a[i],
      { why: [`Closed above the 20-bar high ${ctx.f(hh[i - 1])}`, `ADX ${dx[i].toFixed(0)}`, 'Trail the stop on the 10-bar low'], session: s.name }));
    if (dn) out.push(sig('turtle', ctx, j, 'short', x.c, x.c + 2 * a[i], x.c - 2 * a[i], x.c - 4 * a[i],
      { why: [`Closed below the 20-bar low ${ctx.f(ll[i - 1])}`, `ADX ${dx[i].toFixed(0)}`, 'Trail the stop on the 10-bar high'], session: s.name }));
  }
  const last = b15.length - 1;
  ctx.read.turtle = { ADX: dx[last]?.toFixed(0), 'Chan hi': ctx.f(hh[last]), 'Chan lo': ctx.f(ll[last]) };
  return out;
}

function dailyMomentum(ctx) {
  const d = ctx.d || [];
  return t => {
    let k = -1;
    for (let n = d.length - 1; n >= 0; n--) if (d[n].t <= t - 86400e3) { k = n; break; }
    if (k < 60) return 0;
    return Math.sign(d[k].c - d[k - 60].c);
  };
}

export function trend(ctx) {
  const out = [], b = ctx.b, c = closes(b);
  const e9 = ema(c, 9), e21 = ema(c, 21), e200 = ema(c, 200), a = atr(b, 14);
  const mom = dailyMomentum(ctx);
  for (let i = 201; i < b.length; i++) {
    if (!ctx.inSession(i) || !(a[i] > 0)) continue;
    const m = mom(b[i].t);
    const r = 1.5 * a[i];
    if (e9[i - 1] <= e21[i - 1] && e9[i] > e21[i] && c[i] > e200[i] && m >= 0)
      out.push(sig('trend', ctx, i, 'long', c[i], c[i] - r, c[i] + 1.5 * r, c[i] + 3 * r,
        { why: ['EMA 9 crossed above EMA 21', 'Price above 200-EMA', m > 0 ? '60-day momentum positive' : 'Daily momentum flat'] }));
    if (e9[i - 1] >= e21[i - 1] && e9[i] < e21[i] && c[i] < e200[i] && m <= 0)
      out.push(sig('trend', ctx, i, 'short', c[i], c[i] + r, c[i] - 1.5 * r, c[i] - 3 * r,
        { why: ['EMA 9 crossed below EMA 21', 'Price below 200-EMA', m < 0 ? '60-day momentum negative' : 'Daily momentum flat'] }));
  }
  const L = b.length - 1, m = mom(Date.now());
  ctx.read.trend = { 'EMA9−21': ctx.f(e9[L] - e21[L]), '200-EMA': c[L] > e200[L] ? 'above' : 'below', '60d mom': m > 0 ? 'up' : m < 0 ? 'down' : 'n/a' };
  return out;
}

export function meanrev(ctx) {
  const out = [], b = ctx.b, c = closes(b);
  const r2 = rsi(c, 2), m = sma(c, 20), s = stdev(c, 20), e200 = ema(c, 200);
  for (let i = 201; i < b.length; i++) {
    if (!ctx.inSession(i) || !(s[i] > 0)) continue;
    const z = (c[i] - m[i]) / s[i], zp = (c[i - 1] - m[i - 1]) / s[i - 1];
    if (r2[i] < 10 && z < -2 && zp >= -2 && c[i] > e200[i] && z > -3.5)
      out.push(sig('meanrev', ctx, i, 'long', c[i], m[i] - 3.5 * s[i], m[i], m[i] + s[i],
        { why: [`RSI(2) ${r2[i].toFixed(1)}`, `z-score ${z.toFixed(2)}`, 'Dip inside an uptrend (above 200-EMA)'] }));
    if (r2[i] > 90 && z > 2 && zp <= 2 && c[i] < e200[i] && z < 3.5)
      out.push(sig('meanrev', ctx, i, 'short', c[i], m[i] + 3.5 * s[i], m[i], m[i] - s[i],
        { why: [`RSI(2) ${r2[i].toFixed(1)}`, `z-score ${z.toFixed(2)}`, 'Rally inside a downtrend (below 200-EMA)'] }));
  }
  const L = b.length - 1;
  ctx.read.meanrev = { 'RSI(2)': r2[L]?.toFixed(0), z: ((c[L] - m[L]) / s[L]).toFixed(2) };
  return out;
}

export function vwapDesk(ctx) {
  const out = [], b = ctx.b, { v, sd } = vwap(b), a = atr(b, 14);
  let day = null, n = 0;
  for (let i = 1; i < b.length; i++) {
    const td = tradingDay(b[i].t); if (td !== day) { day = td; n = 0; } n++;
    if (n < 24 || !ctx.inSession(i) || !(sd[i] > 0)) continue;
    const lo = v[i] - 2 * sd[i], hi = v[i] + 2 * sd[i];
    if (b[i - 1].c < v[i - 1] - 2 * sd[i - 1] && b[i].c > lo) {
      const stop = Math.min(b[i].l, b[i - 1].l) - 0.25 * a[i];
      if (v[i] - b[i].c > 0.5 * (b[i].c - stop))
        out.push(sig('vwap', ctx, i, 'long', b[i].c, stop, v[i], v[i] + sd[i], { why: ['Closed back inside the −2σ VWAP band', `VWAP ${ctx.f(v[i])}`] }));
    }
    if (b[i - 1].c > v[i - 1] + 2 * sd[i - 1] && b[i].c < hi) {
      const stop = Math.max(b[i].h, b[i - 1].h) + 0.25 * a[i];
      if (b[i].c - v[i] > 0.5 * (stop - b[i].c))
        out.push(sig('vwap', ctx, i, 'short', b[i].c, stop, v[i], v[i] - sd[i], { why: ['Closed back inside the +2σ VWAP band', `VWAP ${ctx.f(v[i])}`] }));
    }
  }
  const L = b.length - 1;
  ctx.read.vwap = { VWAP: ctx.f(v[L]), 'σ dist': sd[L] ? ((b[L].c - v[L]) / sd[L]).toFixed(2) : '—' };
  ctx.vwapSeries = { v, sd };
  return out;
}

export function orb(ctx) {
  const out = [], b = ctx.b, a = atr(b, 14);
  const ranges = new Map(), fired = new Set();
  for (let i = 0; i < b.length; i++) {
    const t = b[i].t, m = ny(t).min, td = tradingDay(t);
    for (const s of ctx.sessions) {
      if (s.extra) continue; // all-day windows have no opening range
      const o = toMin(s.open), key = td + s.id;
      if (m >= o && m < o + 15) {
        const r = ranges.get(key) || { h: -Infinity, l: Infinity, n: 0 };
        r.h = Math.max(r.h, b[i].h); r.l = Math.min(r.l, b[i].l); r.n++; ranges.set(key, r);
        continue;
      }
      const r = ranges.get(key);
      if (!r || r.n < 2 || !inWin(m, s.open, s.end) || m < o + 15) continue;
      if (r.h - r.l < 0.2 * a[i]) continue;
      const mid = (r.h + r.l) / 2;
      if (b[i].c > r.h && !fired.has(key + 'L')) {
        fired.add(key + 'L'); const R = b[i].c - mid;
        out.push(sig('orb', ctx, i, 'long', b[i].c, mid, b[i].c + R, b[i].c + 2 * R, { why: [`Broke the ${s.name} 15-min range high ${ctx.f(r.h)}`, `Range ${ctx.f(r.l)} – ${ctx.f(r.h)}`], session: s.name }));
      }
      if (b[i].c < r.l && !fired.has(key + 'S')) {
        fired.add(key + 'S'); const R = mid - b[i].c;
        out.push(sig('orb', ctx, i, 'short', b[i].c, mid, b[i].c - R, b[i].c - 2 * R, { why: [`Broke the ${s.name} 15-min range low ${ctx.f(r.l)}`, `Range ${ctx.f(r.l)} – ${ctx.f(r.h)}`], session: s.name }));
      }
    }
  }
  const last = [...ranges.entries()].pop();
  ctx.read.orb = last ? { 'Last OR': `${ctx.f(last[1].l)}–${ctx.f(last[1].h)}` } : {};
  return out;
}

// Pairs: called once per pair with both contexts.
export function pairs(A, B) {
  const out = [], W = 120;
  const mapB = new Map(B.b.map(x => [x.t, x.c]));
  const rows = [];
  for (let i = 0; i < A.b.length; i++) { const cb = mapB.get(A.b[i].t); if (cb) rows.push({ i, la: Math.log(A.b[i].c), lb: Math.log(cb), pa: A.b[i].c, pb: cb }); }
  const z = new Array(rows.length).fill(NaN), beta = new Array(rows.length).fill(NaN);
  for (let k = W; k < rows.length; k++) {
    let sa = 0, sb = 0, sab = 0, sbb = 0;
    for (let j = k - W + 1; j <= k; j++) { sa += rows[j].la; sb += rows[j].lb; sab += rows[j].la * rows[j].lb; sbb += rows[j].lb ** 2; }
    const ma = sa / W, mb = sb / W, vb = sbb / W - mb * mb;
    if (vb <= 0) continue;
    const be = (sab / W - ma * mb) / vb, al = ma - be * mb;
    let sm = 0, s2 = 0;
    for (let j = k - W + 1; j <= k; j++) { const e = rows[j].la - al - be * rows[j].lb; sm += e; s2 += e * e; }
    const mu = sm / W, sd = Math.sqrt(Math.max(s2 / W - mu * mu, 0));
    if (!sd) continue;
    z[k] = (rows[k].la - al - be * rows[k].lb - mu) / sd; beta[k] = be;
  }
  const iA = INSTR[A.sym], iB = INSTR[B.sym];
  for (let k = W + 1; k < rows.length; k++) {
    const i = rows[k].i;
    if (!A.inSession(i)) continue;
    const up = z[k - 1] < 2 && z[k] >= 2, dn = z[k - 1] > -2 && z[k] <= -2;
    if (!up && !dn) continue;
    const nB = beta[k] * (rows[k].pa * iA.pv) / (rows[k].pb * iB.pv);
    const dir = up ? 'short' : 'long';
    const legs = `${up ? 'Sell' : 'Buy'} 1 ${A.sym}, ${up ? 'buy' : 'sell'} ${nB.toFixed(2)} ${B.sym}`;
    out.push(sig('pairs', A, i, dir, rows[k].pa, null, null, null, {
      pair: `${A.sym}/${B.sym}`, legs, zEntry: z[k], zPath: { z, k }, ref: B.sym,
      why: [`Spread z-score ${z[k].toFixed(2)} vs ${B.sym}`, `Hedge ratio β ${beta[k].toFixed(2)}`, legs, 'Exit at z = 0, stop at |z| = 3.5'] }));
  }
  const L = rows.length - 1;
  A.read.pairs = { ...(A.read.pairs || {}), [`z vs ${B.sym}`]: isNaN(z[L]) ? '—' : z[L].toFixed(2) };
  return out;
}
