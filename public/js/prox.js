// "Setups forming": how close each desk is to firing on each market right now (0..1),
// with a one-line note in the analyst's words. Uses only the latest bars.
import { ema, sma, stdev, atr, rsi, adx, highest, lowest, vwap, resample, lastKnown } from './indicators.js';
import { ny, toMin, inWin, tradingDay } from './time.js';
import { PAIRS, DESKS } from './config.js';
import { prep, REF } from './ict.js';
import { oxfordSeries, vrSeries, jumpStats, ouSeries, intramomState } from './math.js';
import { squeezeSeries, avwapSeries } from './qdesks.js';

const clamp = x => Math.max(0, Math.min(1, isFinite(x) ? x : 0));
const fx = (v, d = 1) => (isFinite(v) ? Number(v).toFixed(d) : '—');

function one(desk, c, all, settings) {
  const b = c.b, L = b.length - 1, px = b[L].c, f = c.f;
  const a = atr(b, 14)[L] || (b[L].h - b[L].l) || 1;
  switch (desk) {
    case 'turtle': {
      const k = resample(b, 15), n = k.length - 1, hh = highest(k, 20), ll = lowest(k, 20), A = atr(k, 20)[n] || a, dx = adx(k, 14)[n];
      const dH = (hh[n - 1] - px) / A, dL = (px - ll[n - 1]) / A, up = dH < dL, d = Math.max(0, Math.min(dH, dL));
      return { p: clamp(1 - d / 2) * (dx > 20 ? 1 : 0.6), side: up ? 'long' : 'short', note: `${up ? '20-bar high' : '20-bar low'} ${f(up ? hh[n - 1] : ll[n - 1])} is ${fx(d)} ATR away, ADX ${fx(dx, 0)}` };
    }
    case 'trend': {
      const cl = b.map(x => x.c), e9 = ema(cl, 9)[L], e21 = ema(cl, 21)[L], e200 = ema(cl, 200)[L], d = (e9 - e21) / a;
      return { p: clamp(1 - Math.abs(d) / 0.6), side: d > 0 ? 'short' : 'long', note: `EMA 9 ${d > 0 ? 'above' : 'below'} EMA 21 by ${fx(Math.abs(d), 2)} ATR, price ${px > e200 ? 'above' : 'below'} the 200` };
    }
    case 'meanrev': {
      const cl = b.map(x => x.c), m = sma(cl, 20)[L], s = stdev(cl, 20)[L], z = (px - m) / s, r = rsi(cl, 2)[L];
      return { p: clamp(Math.abs(z) / 2) * (r < 10 || r > 90 ? 1 : 0.75), side: z < 0 ? 'long' : 'short', note: `z-score ${fx(z, 2)}, RSI(2) ${fx(r, 0)}` };
    }
    case 'vwap': {
      const { v, sd } = vwap(b), d = sd[L] ? (px - v[L]) / sd[L] : 0;
      return { p: clamp(Math.abs(d) / 2), side: d < 0 ? 'long' : 'short', note: `${fx(d, 2)}σ from VWAP ${f(v[L])}` };
    }
    case 'orb': {
      const m = ny(b[L].t).min, s = settings.sessions.find(s => inWin(m, s.open, s.end));
      if (!s) { const nx = settings.sessions.map(s => (toMin(s.open) - m + 1440) % 1440).sort((x, y) => x - y)[0]; return { p: 0.05, note: `next opening range in ${Math.floor(nx / 60)}h ${nx % 60}m` }; }
      const o = toMin(s.open), td = tradingDay(b[L].t);
      let h = -Infinity, l = Infinity;
      for (let i = L; i >= 0 && tradingDay(b[i].t) === td; i--) { const mm = ny(b[i].t).min; if (mm >= o && mm < o + 15) { h = Math.max(h, b[i].h); l = Math.min(l, b[i].l); } }
      if (!isFinite(h)) return { p: 0.3, note: `building the ${s.name} range` };
      const d = Math.min(Math.abs(h - px), Math.abs(px - l)) / a;
      return { p: px > h || px < l ? 0.95 : clamp(1 - d / 1.5), side: h - px < px - l ? 'long' : 'short', note: `range ${f(l)}–${f(h)}, ${fx(d)} ATR from the edge` };
    }
    case 'pairs': {
      const pr = PAIRS.find(([x]) => x === c.sym);
      if (!pr || !all[pr[1]]) return { p: 0, note: 'no pair for this market' };
      const B = all[pr[1]], mb = new Map(B.b.map(x => [x.t, x.c])), rows = [];
      for (let i = Math.max(0, L - 140); i <= L; i++) { const cb = mb.get(b[i].t); if (cb) rows.push([Math.log(b[i].c), Math.log(cb)]); }
      const W = Math.min(120, rows.length); if (W < 30) return { p: 0, note: 'waiting for data' };
      const R = rows.slice(-W); let sa = 0, sb = 0, sab = 0, sbb = 0;
      for (const [x, y] of R) { sa += x; sb += y; sab += x * y; sbb += y * y; }
      const ma = sa / W, mb2 = sb / W, be = (sab / W - ma * mb2) / (sbb / W - mb2 * mb2 || 1), al = ma - be * mb2;
      const e = R.map(([x, y]) => x - al - be * y), mu = e.reduce((s, v) => s + v, 0) / W, sd = Math.sqrt(e.reduce((s, v) => s + (v - mu) ** 2, 0) / W) || 1;
      const z = (e[W - 1] - mu) / sd;
      return { p: clamp(Math.abs(z) / 2), side: z > 0 ? 'short' : 'long', note: `spread z ${fx(z, 2)} vs ${pr[1]}, trigger at ±2` };
    }
    case 'oxford': {
      const { comp, brk } = oxfordSeries(b), v = comp[L];
      if (!isFinite(v)) return { p: 0, note: 'warming up the MACD blend' };
      const fresh = L - brk[L] <= 6;
      return { p: clamp(Math.abs(v) / 0.5) * (fresh ? 0.5 : 1) * (Math.abs(v) >= 0.5 ? 0.85 : 1), side: v > 0 ? 'long' : 'short', note: `trend blend ${fx(v, 2)}, trigger ±0.5${fresh ? ', changepoint just fired' : ''}` };
    }
    case 'vratio': {
      const { vr, z } = vrSeries(b.slice(-200)), n = Math.min(199, L), zz = z[n];
      const cl = b.map(x => x.c), m = sma(cl, 20)[L], s = stdev(cl, 20)[L], zs = (px - m) / s;
      if (!isFinite(zz)) return { p: 0, note: 'estimating the variance ratio' };
      const reg = zz < -2 ? 'reverting' : zz > 2 ? 'trending' : 'random walk';
      const p = reg === 'random walk' ? clamp(Math.abs(zz) / 2) * 0.5 : clamp(Math.abs(zs) / 2);
      return { p, side: reg === 'reverting' ? (zs < 0 ? 'long' : 'short') : reg === 'trending' ? (zs > 0 ? 'long' : 'short') : '', note: `VR(4) ${fx(vr[n], 2)} (z ${fx(zz)}), ${reg}` };
    }
    case 'intramom': {
      const st = intramomState(c, L), m = ny(b[L].t).min, to = (15 * 60 + 25 - m + 1440) % 1440;
      if (st.r1 == null) return { p: 0.05, note: `waiting for the 10:00 read, trade at 15:30` };
      const ratio = st.atrPct ? Math.abs(st.r1) / (0.3 * st.atrPct) : 0;
      return { p: clamp(Math.min(1, ratio) * (to < 120 ? 1 - to / 240 : 0.4)), side: st.r1 > 0 ? 'long' : 'short', note: `morning move ${fx(st.r1 * 100, 2)}% (${fx(ratio, 1)}× filter), 15:30 in ${Math.floor(to / 60)}h ${to % 60}m` };
    }
    case 'jumps': {
      const Ls = jumpStats(b.slice(-200)), n = Ls.length - 1;
      let mx = 0; for (let i = n - 6; i <= n; i++) if (Math.abs(Ls[i]) > Math.abs(mx)) mx = Ls[i];
      return { p: clamp(Math.abs(mx) / 4.6), side: mx > 0 ? 'long' : mx < 0 ? 'short' : '', note: `largest jump stat in 30 min ${fx(mx, 1)}, threshold 4.6` };
    }
    case 'ou': {
      const pr = PAIRS.find(([x]) => x === c.sym);
      if (!pr || !all[pr[1]]) return { p: 0, note: 'no pair for this market' };
      const A = { b: b.slice(-200) }, B = { b: all[pr[1]].b.slice(-260) }, { s, hl } = ouSeries(A, B), k = s.length - 1;
      if (!isFinite(s[k])) return { p: 0.05, note: `no mean reversion vs ${pr[1]} right now` };
      return { p: clamp(Math.abs(s[k]) / 1.25) * (hl[k] < 30 ? 1 : 0.5), side: s[k] > 0 ? 'short' : 'long', note: `s-score ${fx(s[k], 2)} vs ${pr[1]}, half-life ${fx(hl[k], 0)} bars` };
    }
    case 'react': {
      const r = b.slice(-250).map((x, i, a) => (i ? Math.log(x.c / a[i - 1].c) : 0)), sd = Math.sqrt(r.reduce((s, v) => s + v * v, 0) / r.length) * Math.sqrt(12);
      const m = Math.log(px / b[L - 12].c) / sd;
      return { p: clamp(Math.abs(m) / 2), side: m > 0 ? 'long' : 'short', note: `1-hour move ${fx(m, 1)}σ, trigger at 2σ` };
    }
    case 'sweep': case 'aplus': {
      const I = prep(c), pools = I.pools(L);
      if (!pools.length) return { p: 0.1, note: 'marking session highs and lows' };
      const near = pools.map(q => ({ ...q, d: Math.abs(q.p - px) })).sort((x, y) => x.d - y.d)[0];
      const pts = f(near.d), base = clamp(1 - near.d / a / 3);
      if (desk === 'sweep') return { p: base, side: near.side === 'low' ? 'long' : 'short', note: `${near.name} ${f(near.p)} is ${pts} away` };
      const bias = I.bias(L), mo = I.midOpen(L), live = settings.sessions.some(s => inWin(ny(b[L].t).min, s.start, s.end));
      return { p: base * (bias ? 1 : 0.6) * (live ? 1 : 0.7), side: bias > 0 ? 'long' : bias < 0 ? 'short' : '', note: `draw ${bias > 0 ? 'up' : bias < 0 ? 'down' : 'unclear'}, ${near.name} ${pts} away${mo != null ? `, ${px > mo ? 'premium' : 'discount'} vs midnight open` : ''}` };
    }
    case 'mss': {
      const I = prep(c), h = lastKnown(I.sw.hi, L), l = lastKnown(I.sw.lo, L);
      if (!h || !l) return { p: 0, note: 'mapping swings' };
      const dH = (h.p - px) / a, dL = (px - l.p) / a, up = dH < dL;
      return { p: clamp(1 - Math.min(Math.abs(dH), Math.abs(dL)) / 2), side: up ? 'long' : 'short', note: `swing ${up ? 'high' : 'low'} ${f(up ? h.p : l.p)}, ${fx(Math.min(Math.abs(dH), Math.abs(dL)))} ATR to a break` };
    }
    case 'fvg': {
      const I = prep(c), bias = I.bias(L);
      let best = null;
      for (let i = Math.max(3, L - 36); i <= L; i++) {
        const g = b[i - 2].h < b[i].l ? { dir: 1, top: b[i].l, bot: b[i - 2].h } : b[i - 2].l > b[i].h ? { dir: -1, top: b[i - 2].l, bot: b[i].h } : null;
        if (!g || g.dir !== bias || Math.abs(b[i - 1].c - b[i - 1].o) < (I.a[i - 1] || a)) continue;
        const d = g.dir > 0 ? px - g.top : g.bot - px;
        if (d >= 0 && (!best || d < best.d)) best = { ...g, d };
      }
      if (!best) return { p: 0.1, side: '', note: `no fresh gap with the ${bias > 0 ? 'up' : bias < 0 ? 'down' : 'flat'} draw yet` };
      return { p: clamp(1 - best.d / a / 2), side: best.dir > 0 ? 'long' : 'short', note: `gap ${f(best.bot)}–${f(best.top)}, ${f(best.d)} above it` };
    }
    case 'silver': {
      const m = ny(Date.now()).min, w = DESKS.find(d => d.id === 'silver').windows;
      const cur = w.find(([x, y]) => m >= toMin(x) && m < toMin(y));
      if (cur) return { p: 0.6, note: `in the ${cur[0]} hour, watching the prior 30-min range` };
      const nx = w.map(([x]) => ({ x, d: (toMin(x) - m + 1440) % 1440 })).sort((p, q) => p.d - q.d)[0];
      return { p: clamp(0.4 - nx.d / 600), note: `${nx.x} window in ${Math.floor(nx.d / 60)}h ${nx.d % 60}m` };
    }
    case 'smt': {
      const r = REF[c.sym] && all[REF[c.sym]];
      if (!r) return { p: 0, note: 'no correlated partner' };
      const lo = Math.min(...b.slice(-21, -1).map(x => x.l)), hi = Math.max(...b.slice(-21, -1).map(x => x.h));
      const dl = (px - lo) / a, dh = (hi - px) / a, up = dl < dh;
      return { p: clamp(1 - Math.min(dl, dh) / 2), side: up ? 'long' : 'short', note: `${fx(Math.min(dl, dh))} ATR from its 20-bar ${up ? 'low' : 'high'}, comparing with ${r.sym}` };
    }
    case 'donchian': {
      const hh = highest(b, 55)[L - 1], ll = lowest(b, 55)[L - 1], dH = (hh - px) / a, dL = (px - ll) / a, up = dH < dL, d = Math.max(0, Math.min(dH, dL));
      return { p: clamp(1 - d / 3), side: up ? 'long' : 'short', note: `55-bar ${up ? 'high' : 'low'} ${f(up ? hh : ll)} is ${fx(d)} ATR away` };
    }
    case 'keltner': {
      const q = squeezeSeries(b.slice(-80)); let run = 0; for (let k = q.length - 1; k >= 0 && q[k].on; k--) run++;
      return { p: run >= 6 ? 0.75 : run ? 0.4 : 0.1, note: run ? `squeeze on for ${run} bars, waiting for the release` : 'no squeeze' };
    }
    case 'avwap': {
      const { up, dn } = avwapSeries(b.slice(-400)), u = up.at(-1), w = dn.at(-1), du = isFinite(u) ? Math.abs(px - u) / a : 9, dw = isFinite(w) ? Math.abs(px - w) / a : 9, isU = du < dw;
      return { p: clamp(1 - Math.min(du, dw) / 3), side: isU ? 'long' : 'short', note: `${fx(Math.min(du, dw))} ATR from the anchored VWAP ${f(isU ? u : w)}` };
    }
  }
  return generic(desk, c);
}
// Desks without a custom gauge: time windows count down; otherwise show the desk's live reading.
function generic(id, c) {
  const d = DESKS.find(x => x.id === id), r = c.read?.[id], note = r ? Object.entries(r).slice(0, 2).map(([k, v]) => `${k} ${v}`).join(' · ') : '';
  if (d?.windows) {
    const m = ny(Date.now()).min, cur = d.windows.find(([x, y]) => inWin(m, x, y));
    if (cur) return { p: 0.55, note: `in the ${cur[0]}–${cur[1]} window${note ? ' · ' + note : ''}` };
    const nx = d.windows.map(([x]) => ({ x, d: (toMin(x) - m + 1440) % 1440 })).sort((p, q) => p.d - q.d)[0];
    return { p: clamp(0.35 - nx.d / 600), note: `${nx.x} window in ${Math.floor(nx.d / 60)}h ${nx.d % 60}m` };
  }
  return { p: 0.12, note: note || 'watching' };
}

export function computeProx(ctxs, settings) {
  const out = {};
  for (const d of DESKS) {
    out[d.id] = {};
    for (const sym of settings.instruments) {
      const c = ctxs[sym]; if (!c || c.b.length < 60) continue;
      try { out[d.id][sym] = one(d.id, c, ctxs, settings); } catch (e) { out[d.id][sym] = { p: 0, note: '…' }; }
    }
  }
  return out;
}
