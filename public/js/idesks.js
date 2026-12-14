// New ICT / SMC desks (ideas 31-36, 62-64): Judas swing, Power of 3, breaker and mitigation blocks,
// daily bias, CBDR / Asia projections, NWOG / NDOG, ICT macro times, liquidity voids and quarterly theory.
import { atr, swings, lastKnown, fvgAt, body } from './indicators.js';
import { ny, tradingDay, toMin } from './time.js';
import { sig } from './quant.js';
import { prep } from './ict.js';

const hhmm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function rsig(desk, ctx, i, L, entry, stop, r1, r2, extra = {}) {
  const R = Math.abs(entry - stop);
  if (!(R > 0) || !(L * (entry - stop) > 0)) return null;
  const { tp1: t1, tp2: t2, ...rest } = extra;
  const tp1 = t1 ?? entry + L * r1 * R; let tp2 = t2 ?? entry + L * r2 * R;
  if (!(L * (tp1 - entry) > 0)) return null;
  if (!(L * (tp2 - tp1) > 0)) tp2 = tp1 + L * 0.5 * R;
  const s = sig(desk, ctx, i, L > 0 ? 'long' : 'short', entry, stop, tp1, tp2, rest);
  return L * (s.entry - s.stop) > 0 && L * (s.tp1 - s.entry) > 0 && L * (s.tp2 - s.tp1) > 0 ? s : null;
}
const push = (out, s) => { if (s) out.push(s); };

// 31. Judas swing: a fake move at the London or New York open sweeps liquidity, then reverses.
const JUDAS = [
  { name: 'London', from: 120, to: 240, ref: 'midnight open', refOf: (I, i) => I.midOpen(i) },
  { name: 'New York', from: 570, to: 630, ref: '9:30 open', refOf: (I, i) => I.dayOf[i]?.nyOpen ?? null },
];
export function judas(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), st = new Map();
  for (let i = 1; i < b.length; i++) {
    const m = ny(b[i].t).min, td = I.dayOf[i]?.td;
    for (const w of JUDAS) {
      if (m < w.from || m >= w.to) continue;
      const ref = w.refOf(I, i); if (ref == null) continue;
      const key = td + w.name; let s = st.get(key); if (!s) st.set(key, s = { swept: null, ext: null, done: false });
      if (s.done) continue;
      for (const p of I.pools(i)) {
        if (p.side === 'high' && b[i].h > p.p && b[i].h > ref && !s.swept) s.swept = { side: 'high', p };
        if (p.side === 'low' && b[i].l < p.p && b[i].l < ref && !s.swept) s.swept = { side: 'low', p };
      }
      if (!s.swept) continue;
      s.ext = s.swept.side === 'high' ? Math.max(s.ext ?? -Infinity, b[i].h) : Math.min(s.ext ?? Infinity, b[i].l);
      const L = s.swept.side === 'high' ? -1 : 1;
      if (L * (b[i].c - ref) <= 0) continue; // still on the fake side of the open
      s.done = true;
      const d = I.dayOf[i]?.prev, draw = d ? (L > 0 ? d.hi : d.lo) : null;
      push(out, rsig('judas', ctx, i, L, b[i].c, s.ext - L * I.buf, 2, 3, { tp2: draw != null && L * (draw - b[i].c) > 0 ? draw : undefined, session: `${w.name} Judas`,
        why: [`${w.name} open: price ran ${L > 0 ? 'down' : 'up'} through ${s.swept.p.name} ${ctx.f(s.swept.p.p)} (the Judas move)`, `Then closed back ${L > 0 ? 'above' : 'below'} the ${w.ref} ${ctx.f(ref)}`, `Trade the true direction; ${draw != null ? `draw on ${L > 0 ? 'PDH' : 'PDL'} ${ctx.f(draw)}` : 'target 2R and 3R'}`] }));
    }
  }
  ctx.read.judas = { Windows: 'London 02:00–04:00 · NY 09:30–10:30' };
  return out;
}
// 32. Power of 3 (AMD): Asia accumulates, London manipulates one side, New York distributes the other way.
export function amd(ctx, i) {
  const I = prep(ctx), d = I.dayOf[i]; if (!d) return null;
  const m = ny(ctx.b[i].t).min;
  if (m >= 1080 || m < 120) return { phase: 'accumulation', A: d.asia };
  if (m < 300) return { phase: 'manipulation', A: d.asia, Lo: d.london };
  if (!d.asia || !d.london) return { phase: 'distribution', bias: 0 };
  const A = d.asia, Lo = d.london, tookL = Lo.l < A.l, tookH = Lo.h > A.h;
  return { phase: 'distribution', A, Lo, bias: tookL && !tookH ? 1 : tookH && !tookL ? -1 : 0 };
}
export function po3(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), done = new Set();
  for (let i = 2; i < b.length; i++) {
    const m = ny(b[i].t).min, td = I.dayOf[i]?.td; if (m < 510 || m >= 660 || done.has(td)) continue;
    const s = amd(ctx, i); if (!s?.bias) continue;
    const mo = I.midOpen(i); if (mo == null || s.bias * (b[i].c - mo) <= 0) continue;
    const f = fvgAt(b, i); if (!f || (f.dir === 'long' ? 1 : -1) !== s.bias) continue;
    const L = s.bias, entry = (f.top + f.bot) / 2, manip = L > 0 ? s.Lo.l : s.Lo.h, cap = entry - L * 4 * (I.a[i] || 0);
    const stop = (L > 0 ? Math.max(manip, cap) : Math.min(manip, cap)) - L * I.buf;
    done.add(td);
    push(out, rsig('po3', ctx, i, L, entry, stop, 2, 3, { type: 'limit', fvg: f, session: 'NY distribution', tp2: (L > 0 ? s.A.h + (s.A.h - s.A.l) : s.A.l - (s.A.h - s.A.l)),
      why: [`Accumulation: Asia ${ctx.f(s.A.l)}–${ctx.f(s.A.h)}`, `Manipulation: London took the Asia ${L > 0 ? 'low' : 'high'} only`, `Distribution: New York ${L > 0 ? 'above' : 'below'} the midnight open with an FVG; limit at its middle`] }));
  }
  const s = amd(ctx, b.length - 1);
  ctx.read.po3 = s ? { Phase: s.phase, Bias: s.bias > 0 ? 'long' : s.bias < 0 ? 'short' : '—' } : { Phase: '—' };
  return out;
}
// 33. Breaker and mitigation blocks: a failed order block flips to support or resistance.
export function breaker(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), sw = swings(b, 3), used = new Set();
  for (let i = 10; i < b.length; i++) {
    if (!ctx.inSession(i)) continue;
    for (const L of [1, -1]) {
      const H = lastKnown(L > 0 ? sw.hi : sw.lo, i - 1); if (!H) continue;
      const Lw = lastKnown(L > 0 ? sw.lo : sw.hi, i - 1); if (!Lw || Lw.j <= H.j) continue;
      if (!(L * (b[i].c - H.p) > 0 && L * (b[i - 1].c - H.p) <= 0)) continue; // close through the swing: structure shift
      const key = H.j + ':' + L; if (used.has(key)) continue; used.add(key);
      const prior = (L > 0 ? sw.lo : sw.hi).filter(x => x.j < H.j && x.known <= H.j).at(-1);
      const swept = prior && L * (prior.p - Lw.p) > 0; // made a lower low (or higher high) first
      let ob = null; for (let k = H.j; k >= Math.max(0, H.j - 5); k--) if (L > 0 ? b[k].c > b[k].o : b[k].c < b[k].o) { ob = b[k]; break; }
      if (!ob) continue;
      const entry = L > 0 ? ob.h : ob.l, stop = (L > 0 ? ob.l : ob.h) - L * I.buf;
      if (L * (b[i].c - entry) <= 0) continue;
      push(out, rsig('breaker', ctx, i, L, entry, stop, 2, 3, { type: 'limit', grade: swept ? 'A' : 'B',
        why: [swept ? `Swept the prior swing ${L > 0 ? 'low' : 'high'} ${ctx.f(prior.p)}, then broke ${L > 0 ? 'above' : 'below'} ${ctx.f(H.p)}: breaker block` : `${L > 0 ? 'Higher low' : 'Lower high'} then a break of ${ctx.f(H.p)}: mitigation block`, `The failed ${L > 0 ? 'bearish' : 'bullish'} order block ${ctx.f(ob.l)}–${ctx.f(ob.h)} now flips to ${L > 0 ? 'support' : 'resistance'}`, 'Limit on the retest of the block'] }));
    }
  }
  ctx.read.breaker = { 'Last swing hi': ctx.f(sw.hi.at(-1)?.p), 'Last swing lo': ctx.f(sw.lo.at(-1)?.p) };
  return out;
}
// 34. Daily bias: the previous day's draw on liquidity sets a long-only or short-only day.
export function bias(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), st = new Map();
  for (let i = 1; i < b.length; i++) {
    const m = ny(b[i].t).min, d = I.dayOf[i]; if (!d || m < 570 || m >= 660) continue;
    const L = I.bias(i), mo = I.midOpen(i); if (!L || mo == null || !d.prev) continue;
    let s = st.get(d.td); if (!s) st.set(d.td, s = { disc: false, ext: null, done: false });
    if (s.done) continue;
    s.ext = L > 0 ? Math.min(s.ext ?? Infinity, b[i].l) : Math.max(s.ext ?? -Infinity, b[i].h);
    if (L * (b[i].c - mo) < 0) { s.disc = true; continue; }
    if (!s.disc) continue;
    s.done = true;
    const draw = L > 0 ? d.prev.hi : d.prev.lo;
    push(out, rsig('bias', ctx, i, L, b[i].c, s.ext - L * I.buf, 2, 3, { tp1: L * (draw - b[i].c) > 2 * Math.abs(b[i].c - s.ext) ? draw : undefined,
      why: [`${L > 0 ? 'Long' : 'Short'}-only day: yesterday closed in its ${L > 0 ? 'upper' : 'lower'} half, so the draw is ${L > 0 ? 'PDH' : 'PDL'} ${ctx.f(draw)}`, `Price dipped into ${L > 0 ? 'discount' : 'premium'} under the midnight open ${ctx.f(mo)} and closed back over it`, 'One trade, with the bias'] }));
  }
  const L = I.bias(b.length - 1), d = I.dayOf[b.length - 1];
  ctx.read.bias = { Today: L > 0 ? 'long only' : L < 0 ? 'short only' : 'no bias', Draw: d?.prev ? ctx.f(L > 0 ? d.prev.hi : d.prev.lo) : '—' };
  return out;
}
// 35. CBDR / Asia range projection: standard deviations of a quiet range mark London and NY targets.
export function ranges(ctx) {
  if (ctx._cbdr) return ctx._cbdr;
  const b = ctx.b, map = new Map(); // key: the evening's calendar date
  for (let i = 0; i < b.length; i++) {
    const n = ny(b[i].t);
    const put = (kind) => { const k = n.date, r = map.get(k) || {}; const x = r[kind] || (r[kind] = { h: -Infinity, l: Infinity }); x.h = Math.max(x.h, b[i].h); x.l = Math.min(x.l, b[i].l); map.set(k, r); };
    if (n.min >= 840 && n.min < 1200) put('cbdr');
    if (n.min >= 1200) put('asia');
  }
  return (ctx._cbdr = map);
}
export function cbdrFor(ctx, i) {
  const n = ny(ctx.b[i].t); if (n.min >= 840) return null;
  const map = ranges(ctx), keys = [...map.keys()].filter(k => k < n.date).sort(), r = map.get(keys.at(-1)); if (!r) return null;
  const a = (prep(ctx).a[i] || 0) * 12; // about one hour of range
  const use = r.cbdr && r.cbdr.h - r.cbdr.l > 0 && r.cbdr.h - r.cbdr.l <= a ? { ...r.cbdr, name: 'CBDR' } : r.asia ? { ...r.asia, name: 'Asia range' } : null;
  if (!use) return null;
  const w = use.h - use.l; return { ...use, w, up: k => use.h + k * w, dn: k => use.l - k * w };
}
export function cbdr(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), done = new Set();
  for (let i = 1; i < b.length; i++) {
    const n = ny(b[i].t); if (n.min < 120 || n.min >= 660) continue;
    const R = cbdrFor(ctx, i); if (!R || !(R.w > 0)) continue;
    const u2 = R.up(2), d2 = R.dn(2);
    if (b[i].h >= u2 && b[i].h <= R.up(3) && b[i].c < u2 && !done.has(n.date + 'S')) { done.add(n.date + 'S'); push(out, rsig('cbdr', ctx, i, -1, b[i].c, Math.max(b[i].h, R.up(2.5)) + I.buf, 0, 0, { tp1: R.up(1), tp2: R.h, why: [`${R.name} ${ctx.f(R.l)}–${ctx.f(R.h)} projected 2 standard deviations up to ${ctx.f(u2)}`, 'Price tagged it and closed back under: the daily high often forms at 2–2.5 SD', `Targets +1 SD ${ctx.f(R.up(1))} and the range high`] })); }
    if (b[i].l <= d2 && b[i].l >= R.dn(3) && b[i].c > d2 && !done.has(n.date + 'L')) { done.add(n.date + 'L'); push(out, rsig('cbdr', ctx, i, 1, b[i].c, Math.min(b[i].l, R.dn(2.5)) - I.buf, 0, 0, { tp1: R.dn(1), tp2: R.l, why: [`${R.name} ${ctx.f(R.l)}–${ctx.f(R.h)} projected 2 standard deviations down to ${ctx.f(d2)}`, 'Price tagged it and closed back over: the daily low often forms at 2–2.5 SD', `Targets −1 SD ${ctx.f(R.dn(1))} and the range low`] })); }
  }
  const R = cbdrFor(ctx, b.length - 1);
  ctx.read.cbdr = R ? { Range: `${R.name} ${ctx.f(R.l)}–${ctx.f(R.h)}`, '+2 SD': ctx.f(R.up(2)), '−2 SD': ctx.f(R.dn(2)) } : { Range: 'builds 14:00–24:00' };
  return out;
}
// 36. NWOG / NDOG: new week and new day opening gaps act as magnets and support/resistance.
export function openingGaps(ctx) {
  if (ctx._gaps) return ctx._gaps;
  const b = ctx.b, out = [];
  for (let i = 1; i < b.length; i++) {
    if (b[i].t - b[i - 1].t < 30 * 60e3) continue; // only after the daily halt or the weekend
    const n = ny(b[i].t); if (n.min !== 1080) continue;
    const lo = Math.min(b[i - 1].c, b[i].o), hi = Math.max(b[i - 1].c, b[i].o);
    out.push({ kind: n.dow === 'Sun' ? 'NWOG' : 'NDOG', i, lo, hi, ce: (lo + hi) / 2, date: n.date });
  }
  return (ctx._gaps = out);
}
export function gaps(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), G = openingGaps(ctx), used = new Set();
  for (let i = 2; i < b.length; i++) {
    if (!ctx.inSession(i)) continue;
    const a = I.a[i] || 0;
    const live = G.filter(g => g.i < i - 1 && (g.kind === 'NWOG' || g.i > i - 300) && g.hi - g.lo >= 0.1 * a);
    for (const g of live) {
      const key = g.i + ':' + tradingDay(b[i].t); if (used.has(key)) continue;
      if (b[i].l <= g.ce && b[i].c > g.hi && b[i - 1].c > g.hi) { used.add(key); push(out, rsig('gaps', ctx, i, 1, b[i].c, g.lo - I.buf, 2, 3, { why: [`${g.kind} (${g.date}) ${ctx.f(g.lo)}–${ctx.f(g.hi)}: price came back to its middle ${ctx.f(g.ce)}`, 'Rejected it and closed above: the gap is acting as support', 'Stop under the gap'] })); }
      else if (b[i].h >= g.ce && b[i].c < g.lo && b[i - 1].c < g.lo) { used.add(key); push(out, rsig('gaps', ctx, i, -1, b[i].c, g.hi + I.buf, 2, 3, { why: [`${g.kind} (${g.date}) ${ctx.f(g.lo)}–${ctx.f(g.hi)}: price came back to its middle ${ctx.f(g.ce)}`, 'Rejected it and closed below: the gap is acting as resistance', 'Stop over the gap'] })); }
    }
  }
  const w = G.filter(g => g.kind === 'NWOG').at(-1), d = G.filter(g => g.kind === 'NDOG').at(-1);
  ctx.read.gaps = { NWOG: w ? `${ctx.f(w.lo)}–${ctx.f(w.hi)}` : '—', NDOG: d ? `${ctx.f(d.lo)}–${ctx.f(d.hi)}` : '—' };
  return out;
}
// 63. Liquidity void fill: displacement candles leave thin areas price comes back to.
export function voids(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), V = [];
  for (let i = 15; i < b.length; i++) {
    const x = b[i], a = I.a[i - 1] || 0;
    if (a > 0 && x.h - x.l >= 2.2 * a && body(x) >= 0.7 * (x.h - x.l)) V.push({ i, L: x.c > x.o ? 1 : -1, o: x.o, c: x.c, ext: x.c, done: false });
    for (const v of V) {
      if (v.done || i <= v.i + 2 || i > v.i + 48) continue;
      v.ext = v.L > 0 ? Math.max(v.ext, b[i - 1].h) : Math.min(v.ext, b[i - 1].l);
      // price comes back into the void through its far edge
      const back = v.L > 0 ? b[i].c < v.c && b[i - 1].c >= v.c : b[i].c > v.c && b[i - 1].c <= v.c;
      if (!back || !ctx.inSession(i)) continue;
      v.done = true;
      const L = -v.L, ce = (v.o + v.c) / 2;
      push(out, rsig('void', ctx, i, L, b[i].c, v.ext - L * I.buf, 0, 0, { tp1: ce, tp2: v.o, why: [`${hhmm(ny(b[v.i].t).min)} displacement candle left a liquidity void ${ctx.f(Math.min(v.o, v.c))}–${ctx.f(Math.max(v.o, v.c))}`, 'Price is back inside it: thin areas tend to get filled', `Targets the void's middle ${ctx.f(ce)} and its start ${ctx.f(v.o)}`] }));
    }
  }
  const open = V.filter(v => !v.done && v.i > b.length - 48).at(-1);
  ctx.read.void = open ? { 'Open void': `${ctx.f(Math.min(open.o, open.c))}–${ctx.f(Math.max(open.o, open.c))}` } : { 'Open void': 'none' };
  return out;
}
// 62. ICT macro times: algorithmic windows 9:50-10:10 and 10:50-11:10.
export const MACROS = [['09:50', '10:10'], ['10:50', '11:10']];
export function macro(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), state = new Map();
  for (let i = 2; i < b.length; i++) {
    const m = ny(b[i].t).min, td = tradingDay(b[i].t);
    for (const [a, z] of MACROS) {
      const A = toMin(a), Z = toMin(z), key = td + a; let st = state.get(key);
      if (m >= A - 20 && m < A) { if (!st) state.set(key, st = { h: -Infinity, l: Infinity, took: null, ext: null, done: false }); st.h = Math.max(st.h, b[i].h); st.l = Math.min(st.l, b[i].l); continue; }
      if (!st || st.done || m < A || m >= Z) continue;
      if (!st.took && b[i].l < st.l) st.took = 'low'; else if (!st.took && b[i].h > st.h) st.took = 'high';
      if (!st.took) continue;
      st.ext = st.took === 'low' ? Math.min(st.ext ?? Infinity, b[i].l) : Math.max(st.ext ?? -Infinity, b[i].h);
      const f = fvgAt(b, i), L = st.took === 'low' ? 1 : -1; if (!f || (f.dir === 'long' ? 1 : -1) !== L) continue;
      st.done = true;
      const entry = (f.top + f.bot) / 2;
      push(out, rsig('macro', ctx, i, L, entry, st.ext - L * I.buf, 2, 3, { type: 'limit', fvg: f, session: `Macro ${a}–${z}`, tp1: L > 0 ? (st.h - entry > 2 * Math.abs(entry - st.ext) ? st.h : undefined) : (entry - st.l > 2 * Math.abs(entry - st.ext) ? st.l : undefined),
        why: [`ICT macro ${a}–${z}: took the prior 20-minute ${L > 0 ? 'low' : 'high'} ${ctx.f(L > 0 ? st.l : st.h)}`, `Then displaced the other way leaving an FVG ${ctx.f(f.bot)}–${ctx.f(f.top)}`, 'Limit at the FVG middle'] }));
    }
  }
  const now = ny(Date.now()).min, w = MACROS.find(([a, z]) => now < toMin(z)) || MACROS[0];
  ctx.read.macro = { 'Next macro': `${w[0]}–${w[1]}` };
  return out;
}
// 64. Quarterly theory: each 6-hour session splits into four 90-minute quarters (A, M, D, X).
const QSESS = [{ name: 'London', start: 0 }, { name: 'NY AM', start: 360 }, { name: 'NY PM', start: 720 }];
export function quarterNow(t) { const m = ny(t).min; for (const s of QSESS) if (m >= s.start && m < s.start + 360) return { s, q: Math.floor((m - s.start) / 90) + 1 }; return { s: { name: 'Asia' }, q: Math.floor(((m - 1080 + 1440) % 1440) / 90) + 1 }; }
export function quarter(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), st = new Map();
  for (let i = 1; i < b.length; i++) {
    const n = ny(b[i].t);
    for (const s of QSESS) {
      const rel = n.min - s.start; if (rel < 0 || rel >= 360) continue;
      const q = Math.floor(rel / 90), key = n.date + s.name; let x = st.get(key); if (!x) st.set(key, x = { q1: { h: -Infinity, l: Infinity }, q2: { h: -Infinity, l: Infinity }, done: false });
      if (q === 0) { x.q1.h = Math.max(x.q1.h, b[i].h); x.q1.l = Math.min(x.q1.l, b[i].l); continue; }
      if (q === 1) { x.q2.h = Math.max(x.q2.h, b[i].h); x.q2.l = Math.min(x.q2.l, b[i].l); x.lastQ2 = i; continue; }
      if (q !== 2 || x.done || x.lastQ2 == null || !isFinite(x.q1.h)) continue;
      x.done = true;
      const j = x.lastQ2, c = b[j].c, tookH = x.q2.h > x.q1.h, tookL = x.q2.l < x.q1.l;
      if (tookH === tookL || c > x.q1.h || c < x.q1.l) continue;
      const L = tookL ? 1 : -1, ext = L > 0 ? x.q2.l : x.q2.h, opp = L > 0 ? x.q1.h : x.q1.l, w = x.q1.h - x.q1.l;
      push(out, rsig('quarter', ctx, j, L, c, ext - L * I.buf, 1.5, 3, { tp1: L * (opp - c) > Math.abs(c - ext) ? opp : undefined, tp2: opp + L * w, session: `${s.name} Q3`,
        why: [`${s.name} Q1 (accumulation) ${ctx.f(x.q1.l)}–${ctx.f(x.q1.h)}`, `Q2 (manipulation) took only the ${L > 0 ? 'low' : 'high'} and closed back inside`, `Q3 (distribution) starts now: ${L > 0 ? 'long' : 'short'} toward the other side`] }));
    }
  }
  const qn = quarterNow(Date.now());
  ctx.read.quarter = { Now: `${qn.s.name} Q${qn.q} (${['accumulation', 'manipulation', 'distribution', 'reversal'][qn.q - 1] || '—'})` };
  return out;
}
