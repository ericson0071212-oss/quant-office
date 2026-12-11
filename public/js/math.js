// Floor 4: the quant research lab. Math-model desks adapted from published research.
// Each is a faithful, simplified intraday version of the paper's idea, using only data known at each bar.
import { ema, sma, stdev, atr, highest, lowest } from './indicators.js';
import { ny, tradingDay } from './time.js';
import { INSTR } from './config.js';
import { sig } from './quant.js';

const logret = b => b.map((x, i) => (i ? Math.log(x.c / b[i - 1].c) : 0));
const gapBefore = (b, i) => b[i].t - b[i - 1].t > 10 * 60e3; // halt / weekend gap

// ---------- Oxford-Man trend (Lim, Zohren & Roberts 2019; Baz et al. 2015 signal) ----------
// Volatility-normalised MACD at three speeds, passed through the response function
// phi(y) = y·exp(−y²/4)/0.89, averaged. CUSUM changepoint detector stands in for the
// "slow momentum, fast reversion" changepoint module (Wood, Roberts & Zohren 2021).
export function oxfordSeries(b) {
  const c = b.map(x => x.c), ps = stdev(c, 63), comp = new Array(b.length).fill(NaN);
  const ys = [[8, 24], [16, 48], [32, 96]].map(([s, l]) => {
    const es = ema(c, s), el = ema(c, l), q = c.map((_, i) => (es[i] - el[i]) / ps[i]);
    const qs = stdev(q.map(v => (isFinite(v) ? v : 0)), 252);
    return q.map((v, i) => { const y = v / qs[i]; return y * Math.exp(-y * y / 4) / 0.89; });
  });
  for (let i = 0; i < b.length; i++) { const v = (ys[0][i] + ys[1][i] + ys[2][i]) / 3; if (isFinite(v)) comp[i] = v; }
  // CUSUM on standardised returns
  const r = logret(b), rs = stdev(r, 60), brk = new Array(b.length).fill(-1e9);
  let sp = 0, sn = 0, lastBrk = -1e9;
  for (let i = 61; i < b.length; i++) {
    const z = rs[i - 1] > 0 ? r[i] / rs[i - 1] : 0;
    sp = Math.max(0, sp + z - 0.5); sn = Math.min(0, sn + z + 0.5);
    if (sp > 5 || sn < -5) { lastBrk = i; sp = sn = 0; }
    brk[i] = lastBrk;
  }
  return { comp, brk };
}
export function oxford(ctx) {
  const out = [], b = ctx.b, a = atr(b, 14), { comp, brk } = oxfordSeries(b);
  for (let i = 1; i < b.length; i++) {
    if (!ctx.inSession(i) || !(a[i] > 0) || !isFinite(comp[i - 1])) continue;
    const up = comp[i - 1] < 0.5 && comp[i] >= 0.5, dn = comp[i - 1] > -0.5 && comp[i] <= -0.5;
    if (!up && !dn) continue;
    if (i - brk[i] <= 6) continue; // fresh changepoint: momentum unreliable, stand aside
    const c = b[i].c, R = 1.5 * a[i], d = up ? 1 : -1;
    out.push(sig('oxford', ctx, i, up ? 'long' : 'short', c, c - d * R, c + d * 1.5 * R, c + d * 3 * R, {
      why: [`Blended vol-scaled MACD ${comp[i].toFixed(2)} crossed ${up ? '+' : '−'}0.5`, `No CUSUM changepoint in ${Math.min(99, i - brk[i])} bars`, 'Stop 1.5 × ATR, targets 1.5R / 3R'] }));
  }
  const L = b.length - 1;
  ctx.read.oxford = { Signal: isFinite(comp[L]) ? comp[L].toFixed(2) : '—', 'Bars since break': L - brk[L] > 500 ? '500+' : String(L - brk[L]) };
  ctx.oxSeries = comp;
  return out;
}

// ---------- Variance ratio (Lo & MacKinlay 1988) ----------
export function vrSeries(b, N = 120, q = 4) {
  const r = logret(b), vr = new Array(b.length).fill(NaN), z = new Array(b.length).fill(NaN);
  const se = Math.sqrt((2 * (2 * q - 1) * (q - 1)) / (3 * q * N));
  for (let i = N + q; i < b.length; i++) {
    let mu = 0; for (let j = i - N + 1; j <= i; j++) mu += r[j]; mu /= N;
    let v1 = 0; for (let j = i - N + 1; j <= i; j++) v1 += (r[j] - mu) ** 2; v1 /= N;
    let vq = 0, n = 0;
    for (let j = i - N + q; j <= i; j++) { let s = 0; for (let k = 0; k < q; k++) s += r[j - k]; vq += (s - q * mu) ** 2; n++; }
    vq /= n * q;
    if (v1 > 0) { vr[i] = vq / v1; z[i] = (vr[i] - 1) / se; }
  }
  return { vr, z };
}
export function vratio(ctx) {
  const out = [], b = ctx.b, c = b.map(x => x.c), a = atr(b, 14), m = sma(c, 20), s = stdev(c, 20);
  const hh = highest(b, 20), ll = lowest(b, 20), { vr, z } = vrSeries(b);
  let cool = -99;
  for (let i = 140; i < b.length; i++) {
    if (!ctx.inSession(i) || !(a[i] > 0) || !(s[i] > 0) || i - cool < 6) continue;
    const zz = (c[i] - m[i]) / s[i], zp = (c[i - 1] - m[i - 1]) / s[i - 1];
    if (z[i] < -2) { // mean-reverting regime: fade 2σ stretches
      if (zz < -2 && zp >= -2) { cool = i; out.push(sig('vratio', ctx, i, 'long', c[i], c[i] - 1.5 * a[i], m[i], m[i] + s[i], { why: [`VR(4) ${vr[i].toFixed(2)}, z ${z[i].toFixed(1)}: returns mean-revert`, `Price ${zz.toFixed(2)}σ below the 20-bar mean`, 'Target the mean'] })); }
      if (zz > 2 && zp <= 2) { cool = i; out.push(sig('vratio', ctx, i, 'short', c[i], c[i] + 1.5 * a[i], m[i], m[i] - s[i], { why: [`VR(4) ${vr[i].toFixed(2)}, z ${z[i].toFixed(1)}: returns mean-revert`, `Price ${zz.toFixed(2)}σ above the 20-bar mean`, 'Target the mean'] })); }
    } else if (z[i] > 2) { // trending regime: follow breakouts
      const R = 1.5 * a[i];
      if (c[i] > hh[i - 1] && c[i - 1] <= hh[i - 2]) { cool = i; out.push(sig('vratio', ctx, i, 'long', c[i], c[i] - R, c[i] + 1.5 * R, c[i] + 3 * R, { why: [`VR(4) ${vr[i].toFixed(2)}, z ${z[i].toFixed(1)}: returns trend`, `Broke the 20-bar high ${ctx.f(hh[i - 1])}`] })); }
      if (c[i] < ll[i - 1] && c[i - 1] >= ll[i - 2]) { cool = i; out.push(sig('vratio', ctx, i, 'short', c[i], c[i] + R, c[i] - 1.5 * R, c[i] - 3 * R, { why: [`VR(4) ${vr[i].toFixed(2)}, z ${z[i].toFixed(1)}: returns trend`, `Broke the 20-bar low ${ctx.f(ll[i - 1])}`] })); }
    }
  }
  const L = b.length - 1;
  ctx.read.vratio = { 'VR(4)': isFinite(vr[L]) ? vr[L].toFixed(2) : '—', z: isFinite(z[L]) ? z[L].toFixed(1) : '—', Regime: z[L] < -2 ? 'reverting' : z[L] > 2 ? 'trending' : 'random walk' };
  ctx.vrSeries = z;
  return out;
}

// ---------- Market intraday momentum (Gao, Han, Li & Zhou 2018) ----------
export function intramomState(ctx, i) {
  const b = ctx.b, d = ctx.d || [], td = tradingDay(b[i].t), date = ny(b[i].t).date;
  let prevClose = null, open10 = null;
  for (let j = i; j >= 0 && j > i - 400; j--) {
    const n = ny(b[j].t);
    if (open10 == null && n.date === date && n.min === 9 * 60 + 55) open10 = b[j].c;
    if (n.date !== date && n.min === 15 * 60 + 55) { prevClose = b[j].c; break; }
  }
  // daily ATR as % of price from completed daily bars
  const dd = d.filter(x => x.t < b[i].t - 12 * 3600e3), da = atr(dd, 14), k = dd.length - 1;
  const atrPct = k >= 14 ? da[k] / dd[k].c : null;
  const r1 = prevClose && open10 ? Math.log(open10 / prevClose) : null;
  return { r1, atrPct, td };
}
export function intramom(ctx) {
  const out = [], b = ctx.b, a = atr(b, 14);
  for (let i = 20; i < b.length; i++) {
    if (ny(b[i].t).min !== 15 * 60 + 25) continue; // bar that closes at 15:30
    const { r1, atrPct } = intramomState(ctx, i);
    if (r1 == null || !atrPct || !(a[i] > 0) || Math.abs(r1) < 0.3 * atrPct) continue;
    const up = r1 > 0, c = b[i].c, R = 1.5 * a[i], d = up ? 1 : -1;
    out.push(sig('intramom', ctx, i, up ? 'long' : 'short', c, c - d * R, c + d * R, c + d * 2 * R, {
      session: 'NY close', why: [`Overnight-to-10:00 return ${(r1 * 100).toFixed(2)}%`, `${(Math.abs(r1) / atrPct).toFixed(1)} × daily ATR, above the 0.3 filter`, 'Ride the last half hour, flat by 16:00'] }));
  }
  const s = intramomState(ctx, b.length - 1);
  ctx.read.intramom = { 'Morning move': s.r1 == null ? '—' : (s.r1 * 100).toFixed(2) + '%', Filter: s.atrPct ? (0.3 * s.atrPct * 100).toFixed(2) + '%' : '—' };
  return out;
}

// ---------- Jump detector (Lee & Mykland 2008; Aït-Sahalia & Jacod 2009) ----------
export function jumpStats(b, K = 78) {
  const r = logret(b), L = new Array(b.length).fill(NaN);
  for (let i = K + 1; i < b.length; i++) {
    let bv = 0, n = 0;
    for (let j = i - K + 1; j < i; j++) { if (gapBefore(b, j) || gapBefore(b, j - 1)) continue; bv += Math.abs(r[j]) * Math.abs(r[j - 1]); n++; }
    if (n < K / 2) continue;
    const sd = Math.sqrt((Math.PI / 2) * bv / n);
    if (sd > 0 && !gapBefore(b, i)) L[i] = r[i] / sd;
  }
  return L;
}
export function jumps(ctx) {
  const out = [], b = ctx.b, Ls = jumpStats(b);
  for (let i = 80; i < b.length - 1; i++) {
    if (!(Math.abs(Ls[i]) > 4.6)) continue;
    const j = i + 1;
    if (!ctx.inSession(j)) continue;
    const up = Ls[i] > 0, c = b[j].c;
    if (up ? c <= b[i].h : c >= b[i].l) continue; // needs continuation
    const stop = up ? b[i].l : b[i].h, R = Math.abs(c - stop), d = up ? 1 : -1;
    if (!(R > 0)) continue;
    out.push(sig('jumps', ctx, j, up ? 'long' : 'short', c, stop, c + d * R, c + d * 2 * R, {
      why: [`Jump statistic L = ${Ls[i].toFixed(1)} (threshold 4.6)`, `Next bar closed ${up ? 'above' : 'below'} the jump bar`, 'Stop beyond the jump bar'] }));
  }
  const n = b.length - 1;
  let mx = 0; for (let i = Math.max(0, n - 12); i <= n; i++) if (Math.abs(Ls[i]) > Math.abs(mx)) mx = Ls[i];
  ctx.read.jumps = { 'Last |L|': isFinite(Ls[n]) ? Math.abs(Ls[n]).toFixed(1) : '—', 'Max 1h': mx ? mx.toFixed(1) : '—' };
  ctx.jumpSeries = Ls;
  return out;
}

// ---------- OU s-score stat-arb (Avellaneda & Lee 2010) ----------
export function ouSeries(A, B, W = 60) {
  const mapB = new Map(B.b.map(x => [x.t, x.c])), rows = [];
  for (let i = 0; i < A.b.length; i++) { const cb = mapB.get(A.b[i].t); if (cb) rows.push({ i, la: Math.log(A.b[i].c), lb: Math.log(cb), pa: A.b[i].c, pb: cb }); }
  const s = new Array(rows.length).fill(NaN), hl = new Array(rows.length).fill(NaN), beta = new Array(rows.length).fill(NaN);
  for (let k = W; k < rows.length; k++) {
    let sa = 0, sb = 0, sab = 0, sbb = 0;
    for (let j = k - W + 1; j <= k; j++) { sa += rows[j].la; sb += rows[j].lb; sab += rows[j].la * rows[j].lb; sbb += rows[j].lb ** 2; }
    const ma = sa / W, mb = sb / W, vb = sbb / W - mb * mb;
    if (vb <= 0) continue;
    const be = (sab / W - ma * mb) / vb, al = ma - be * mb;
    const X = []; for (let j = k - W + 1; j <= k; j++) X.push(rows[j].la - al - be * rows[j].lb);
    // AR(1): X[t+1] = a + b X[t] + e
    const n = X.length - 1; let mx = 0, my = 0;
    for (let t = 0; t < n; t++) { mx += X[t]; my += X[t + 1]; } mx /= n; my /= n;
    let cxy = 0, cxx = 0; for (let t = 0; t < n; t++) { cxy += (X[t] - mx) * (X[t + 1] - my); cxx += (X[t] - mx) ** 2; }
    if (!(cxx > 0)) continue;
    const bb = cxy / cxx, aa = my - bb * mx;
    if (!(bb > 0 && bb < 1)) continue;
    let ve = 0; for (let t = 0; t < n; t++) ve += (X[t + 1] - aa - bb * X[t]) ** 2; ve /= n;
    const m = aa / (1 - bb), seq = Math.sqrt(ve / (1 - bb * bb));
    if (!(seq > 0)) continue;
    s[k] = (X[n] - m) / seq; hl[k] = -Math.LN2 / Math.log(bb); beta[k] = be;
  }
  return { rows, s, hl, beta };
}
export function ou(A, B) {
  const out = [], { rows, s, hl, beta } = ouSeries(A, B), E = 1.25;
  const iA = INSTR[A.sym], iB = INSTR[B.sym];
  for (let k = 61; k < rows.length; k++) {
    const i = rows[k].i;
    if (!A.inSession(i) || !(hl[k] < 30)) continue;
    const up = s[k - 1] < E && s[k] >= E, dn = s[k - 1] > -E && s[k] <= -E;
    if (!up && !dn) continue;
    const nB = beta[k] * (rows[k].pa * iA.pv) / (rows[k].pb * iB.pv);
    const legs = `${up ? 'Sell' : 'Buy'} 1 ${A.sym}, ${up ? 'buy' : 'sell'} ${nB.toFixed(2)} ${B.sym}`;
    out.push(sig('ou', A, i, up ? 'short' : 'long', rows[k].pa, null, null, null, {
      pair: `${A.sym}/${B.sym}`, legs, ref: B.sym, zEntry: s[k], zExit: 0.5, zStop: 2.5, zPath: { z: s, k },
      why: [`OU s-score ${s[k].toFixed(2)} vs ${B.sym}`, `Mean-reversion half-life ${hl[k].toFixed(0)} bars (${(hl[k] * 5).toFixed(0)} min)`, legs, 'Exit at |s| 0.5, stop at |s| 2.5'] }));
  }
  const L = rows.length - 1;
  A.read.ou = { ...(A.read.ou || {}), [`s vs ${B.sym}`]: isFinite(s[L]) ? s[L].toFixed(2) : '—', 'Half-life': isFinite(hl[L]) ? hl[L].toFixed(0) + ' bars' : '—' };
  return out;
}

// ---------- Under/overreaction (Hong & Stein 1999) with vol-managed sizing (Moreira & Muir 2017) ----------
export function react(ctx) {
  const out = [], b = ctx.b, r = logret(b), rs = stdev(r, 240);
  let avgVol = 0, nv = 0; for (const v of rs) if (v > 0) { avgVol += v; nv++; } avgVol /= nv || 1;
  let cool = -99;
  for (let i = 252; i < b.length; i++) {
    if (!ctx.inSession(i) || !(rs[i] > 0) || i - cool < 12) continue;
    let gap = false; for (let j = i - 11; j <= i; j++) if (gapBefore(b, j)) gap = true;
    if (gap) continue;
    const m = Math.log(b[i].c / b[i - 12].c), sd = rs[i] * Math.sqrt(12);
    if (Math.abs(m) < 2 * sd) continue;
    let hi = -Infinity, lo = Infinity; for (let j = i - 12; j <= i; j++) { hi = Math.max(hi, b[j].h); lo = Math.min(lo, b[j].l); }
    const rng = hi - lo, up = m > 0;
    if (!(rng > 0)) continue;
    cool = i;
    const entry = up ? hi - 0.382 * rng : lo + 0.382 * rng, stop = up ? hi - 0.786 * rng : lo + 0.786 * rng;
    const tp1 = up ? hi : lo, tp2 = up ? hi + 0.618 * rng : lo - 0.618 * rng, size = Math.max(0.25, Math.min(2, avgVol / rs[i]));
    out.push(sig('react', ctx, i, up ? 'long' : 'short', entry, stop, tp1, tp2, {
      type: 'limit', size, why: [`1-hour move ${(m / sd).toFixed(1)}σ: slow absorption of news`, `Limit at the 38.2% pullback ${ctx.f(entry)}`, `Vol-managed size × ${size.toFixed(2)}`] }));
  }
  const L = b.length - 1, m = L > 12 ? Math.log(b[L].c / b[L - 12].c) / (rs[L] * Math.sqrt(12)) : NaN;
  ctx.read.react = { '1h move': isFinite(m) ? m.toFixed(1) + 'σ' : '—', 'Size ×': rs[L] > 0 ? Math.max(0.25, Math.min(2, avgVol / rs[L])).toFixed(2) : '—' };
  return out;
}
