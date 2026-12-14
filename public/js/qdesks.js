// New quant desks (ideas 19-30, 37-39, 49-61): trend & breakout, mean reversion, session clock,
// calendar & events, cross-asset, order flow and the adaptive math models.
// Same contract as quant.js: each returns signals found anywhere in the loaded history,
// using only what was known at that bar, and leaves live readings in ctx.read[desk].
import { ema, sma, stdev, atr, highest, lowest, vwap, swings, lastKnown } from './indicators.js';
import { ny, toMin, tradingDay, inWin } from './time.js';
import { INSTR } from './config.js';
import { sig } from './quant.js';

const EQ = ['NQ', 'ES', 'YM', 'RTY'];
const fx = (v, d = 2) => (isFinite(v) ? Number(v).toFixed(d) : '—');
const pctTxt = v => (isFinite(v) ? (v >= 0 ? '+' : '') + (v * 100).toFixed(2) + '%' : '—');

// ---------- shared helpers ----------
// New York date + minutes after midnight → epoch ms.
export function nyAt(date, min) {
  const hh = String(Math.floor(min / 60)).padStart(2, '0'), mm = String(min % 60).padStart(2, '0');
  const guess = Date.parse(`${date}T${hh}:${mm}:00Z`);
  for (const off of [4, 5]) { const t = guess + off * 3600e3, n = ny(t); if (n.date === date && n.min === min) return t; }
  return guess + 5 * 3600e3;
}
// Regular trading hours (9:30-16:00 NY) per calendar date.
export function rthDays(ctx) {
  if (ctx._rth) return ctx._rth;
  const b = ctx.b, days = [], map = new Map(), at = new Map();
  for (let i = 0; i < b.length; i++) {
    const n = ny(b[i].t); at.set(`${n.date} ${n.min}`, i);
    if (n.min < 570 || n.min >= 960) continue;
    let d = map.get(n.date);
    if (!d) { d = { date: n.date, dow: n.dow, i0: i, i1: i, o: b[i].o, h: b[i].h, l: b[i].l, c: b[i].c, v: 0 }; map.set(n.date, d); days.push(d); }
    d.i1 = i; d.h = Math.max(d.h, b[i].h); d.l = Math.min(d.l, b[i].l); d.c = b[i].c; d.v += b[i].v || 0;
  }
  days.forEach((d, k) => { d.prev = days[k - 1] || null; });
  return (ctx._rth = { days, map, at: (date, min) => at.get(`${date} ${min}`) });
}
// Daily bars labelled by session date; ATR(14) known before a given date.
function dailyRows(ctx) {
  if (ctx._daily) return ctx._daily;
  const d = (ctx.d || []).map(x => ({ ...x, date: ny(x.t + 12 * 3600e3).date }));
  return (ctx._daily = d);
}
export function dailyAtr(ctx, date, n = 14) {
  const d = dailyRows(ctx).filter(x => x.date < date).slice(-(n + 1));
  if (d.length < 3) { const r = rthDays(ctx).days.filter(x => x.date < date).slice(-5); return r.length ? r.reduce((a, x) => a + x.h - x.l, 0) / r.length * 1.6 : null; }
  let s = 0; for (let k = 1; k < d.length; k++) s += Math.max(d[k].h, d[k - 1].c) - Math.min(d[k].l, d[k - 1].c);
  return s / (d.length - 1);
}
const atrOf = ctx => ctx._atr14 || (ctx._atr14 = atr(ctx.b, 14));
const vwapOf = ctx => ctx._vw || (ctx._vw = vwap(ctx.b));
const buf = ctx => 4 * ctx.inst.tick;
// Long (L=1) or short (L=-1) signal with R-multiple targets.
function rsig(desk, ctx, i, L, entry, stop, r1, r2, extra) {
  const R = Math.abs(entry - stop);
  if (!(R > 0) || !(L * (entry - stop) > 0)) return null;
  const tp1 = extra?.tp1 ?? entry + L * r1 * R, tp2 = extra?.tp2 ?? entry + L * r2 * R;
  if (!(L * (tp1 - entry) > 0)) return null;
  const { tp1: _a, tp2: _b, ...rest } = extra || {};
  const s = sig(desk, ctx, i, L > 0 ? 'long' : 'short', entry, stop, tp1, L * (tp2 - tp1) > 0 ? tp2 : tp1 + L * 0.5 * R, rest);
  return L * (s.entry - s.stop) > 0 && L * (s.tp1 - s.entry) > 0 && L * (s.tp2 - s.tp1) > 0 ? s : null;
}
const push = (out, s) => { if (s) out.push(s); };

// US market holidays (full closes) for the seasonality and turn-of-month calendars.
export const HOLIDAYS = ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24'];
export const EARLY_CLOSE = ['2026-11-27', '2026-12-24', '2027-11-26'];
const addDays = (date, k) => new Date(Date.parse(date + 'T12:00:00Z') + k * 86400e3).toISOString().slice(0, 10);
const isTradingDay = date => { const w = new Date(date + 'T12:00:00Z').getUTCDay(); return w > 0 && w < 6 && !HOLIDAYS.includes(date); };
export function tradingDaysOfMonth(y, m) {
  const out = []; for (let d = 1; d <= 31; d++) { const ds = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; if (new Date(ds + 'T12:00:00Z').getUTCMonth() + 1 !== m) break; if (isTradingDay(ds)) out.push(ds); }
  return out;
}
// Turn-of-month window: last 2 trading days of a month through the 3rd trading day of the next.
export function tomWindow(date) {
  const [y, m] = date.split('-').map(Number);
  const mk = (yy, mm) => { const cur = tradingDaysOfMonth(yy, mm), ny2 = mm === 12 ? [yy + 1, 1] : [yy, mm + 1], nxt = tradingDaysOfMonth(...ny2); return { start: cur.at(-2), end: nxt[2], days: [...cur.slice(-2), ...nxt.slice(0, 3)] }; };
  const prev = m === 1 ? mk(y - 1, 12) : mk(y, m - 1), cur = mk(y, m);
  if (prev.days.includes(date)) return { ...prev, inside: true };
  if (cur.days.includes(date)) return { ...cur, inside: true };
  return { ...cur, inside: false };
}
export function isPreHoliday(date) { const n = addDays(date, 1), n2 = addDays(date, 3); return isTradingDay(date) && (HOLIDAYS.includes(n) || (new Date(date + 'T12:00:00Z').getUTCDay() === 5 && HOLIDAYS.includes(n2))); }
// Monthly options expiration: third Friday.
export function opexDate(y, m) { let f = 0; for (let d = 1; d <= 21; d++) { const ds = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; if (new Date(ds + 'T12:00:00Z').getUTCDay() === 5 && ++f === 3) return ds; } return null; }
export function opexInfo(date) {
  const [y, m] = date.split('-').map(Number), ox = opexDate(y, m), thu = addDays(ox, -1), mon = addDays(ox, -4);
  return { opex: ox, week: date >= mon && date <= ox, pin: date === thu || date === ox, quarterly: [3, 6, 9, 12].includes(m) };
}

// =====================================================================
// TREND & BREAKOUT wing
// =====================================================================
// 55. Donchian 20/55 with an ATR trail.
export function donchian(ctx) {
  const out = [], b = ctx.b, hh = highest(b, 55), ll = lowest(b, 55), a = atr(b, 20), x20h = highest(b, 20), x20l = lowest(b, 20);
  let last = -99;
  for (let i = 56; i < b.length; i++) {
    if (!ctx.inSession(i) || !(a[i] > 0) || i - last < 12) continue;
    const c = b[i].c;
    if (c > hh[i - 1] && b[i - 1].c <= hh[i - 2]) { last = i; push(out, rsig('donchian', ctx, i, 1, c, c - 2 * a[i], 1.5, 3, { why: [`Closed above the 55-bar high ${ctx.f(hh[i - 1])}`, `Stop 2 × ATR(20) = ${ctx.f(2 * a[i])}`, `Trail on the 20-bar low (${ctx.f(x20l[i])}) or 3 ATR, whichever is closer`] })); }
    if (c < ll[i - 1] && b[i - 1].c >= ll[i - 2]) { last = i; push(out, rsig('donchian', ctx, i, -1, c, c + 2 * a[i], 1.5, 3, { why: [`Closed below the 55-bar low ${ctx.f(ll[i - 1])}`, `Stop 2 × ATR(20) = ${ctx.f(2 * a[i])}`, `Trail on the 20-bar high (${ctx.f(x20h[i])}) or 3 ATR, whichever is closer`] })); }
  }
  const L = b.length - 1;
  ctx.read.donchian = { '55 hi': ctx.f(hh[L]), '55 lo': ctx.f(ll[L]), '20 trail': `${ctx.f(x20l[L])} / ${ctx.f(x20h[L])}` };
  return out;
}
// 54. Keltner squeeze: Bollinger bands inside Keltner channels, trade the release.
export function squeezeSeries(b) {
  const c = b.map(x => x.c), m = sma(c, 20), s = stdev(c, 20), a = atr(b, 20), e = ema(c, 20);
  return b.map((_, i) => ({ on: s[i] > 0 && a[i] > 0 && m[i] + 2 * s[i] < e[i] + 1.5 * a[i] && m[i] - 2 * s[i] > e[i] - 1.5 * a[i], m: m[i], s: s[i], a: a[i], e: e[i] }));
}
export function keltner(ctx) {
  const out = [], b = ctx.b, q = squeezeSeries(b);
  let run = 0;
  for (let i = 21; i < b.length; i++) {
    if (q[i].on) { run++; continue; }
    const was = run; run = 0;
    if (was < 6 || !ctx.inSession(i)) continue;
    const c = b[i].c, L = c > q[i].m ? 1 : -1;
    if (Math.abs(c - q[i].m) < 0.5 * q[i].s) continue;
    push(out, rsig('keltner', ctx, i, L, c, q[i].e - L * 0.5 * q[i].a, 1.5, 3, { why: [`Bollinger bands were inside the Keltner channel for ${was} bars (squeeze)`, `Released ${L > 0 ? 'upward' : 'downward'}: close ${ctx.f(c)} vs 20-bar mean ${ctx.f(q[i].m)}`, 'Stop just past the Keltner midline'] }));
  }
  ctx.read.keltner = { Squeeze: q.at(-1)?.on ? `on (${run} bars)` : 'off' };
  return out;
}
// 23. NR7 / inside day: the smallest range in 7 sessions, then trade the break of that day's range.
export function nr7(ctx) {
  const out = [], b = ctx.b, d = dailyRows(ctx), done = new Set();
  const flagFor = td => {
    const prior = d.filter(x => x.date < td).slice(-7);
    if (prior.length < 7) return null;
    const y = prior.at(-1), rng = y.h - y.l, nr = prior.every(x => x === y || x.h - x.l > rng), inside = y.h <= prior.at(-2).h && y.l >= prior.at(-2).l;
    return nr || inside ? { y, rng, nr, inside } : null;
  };
  const cache = new Map();
  for (let i = 1; i < b.length; i++) {
    const td = tradingDay(b[i].t); if (!cache.has(td)) cache.set(td, flagFor(td));
    const f = cache.get(td); if (!f || !ctx.inSession(i)) continue;
    const c = b[i].c, mid = (f.y.h + f.y.l) / 2, tag = f.nr && f.inside ? 'NR7 inside day' : f.nr ? 'NR7 day' : 'Inside day';
    if (c > f.y.h && !done.has(td + 'L')) { done.add(td + 'L'); push(out, rsig('nr7', ctx, i, 1, c, mid, 0, 0, { tp1: c + f.rng, tp2: c + 1.8 * f.rng, why: [`${tag}: range ${ctx.f(f.rng)}, the smallest in 7 sessions`, `Broke above its high ${ctx.f(f.y.h)}`, 'Compression usually resolves into a wider day'] })); }
    if (c < f.y.l && !done.has(td + 'S')) { done.add(td + 'S'); push(out, rsig('nr7', ctx, i, -1, c, mid, 0, 0, { tp1: c - f.rng, tp2: c - 1.8 * f.rng, why: [`${tag}: range ${ctx.f(f.rng)}, the smallest in 7 sessions`, `Broke below its low ${ctx.f(f.y.l)}`, 'Compression usually resolves into a wider day'] })); }
  }
  const f = flagFor(tradingDay(b.at(-1).t));
  ctx.read.nr7 = f ? { Today: f.nr ? 'after an NR7 day' : 'after an inside day', Break: `${ctx.f(f.y.l)} / ${ctx.f(f.y.h)}` } : { Today: 'no compression day' };
  return out;
}
// 56. Heikin-Ashi trend filter: only clean trend candles after a pullback.
export function heikinSeries(b) {
  const ha = []; for (let i = 0; i < b.length; i++) { const x = b[i], c = (x.o + x.h + x.l + x.c) / 4, o = i ? (ha[i - 1].o + ha[i - 1].c) / 2 : (x.o + x.c) / 2; ha.push({ o, c, h: Math.max(x.h, o, c), l: Math.min(x.l, o, c) }); }
  return ha;
}
export function heikin(ctx) {
  const out = [], b = ctx.b, ha = heikinSeries(b), e50 = ema(b.map(x => x.c), 50), a = atrOf(ctx);
  for (let i = 55; i < b.length; i++) {
    if (!ctx.inSession(i) || !(a[i] > 0)) continue;
    const h = ha[i], up = h.c > h.o, clean = up ? h.l >= h.o - 1e-9 : h.h <= h.o + 1e-9, body = Math.abs(h.c - h.o);
    if (!clean || body < 0.35 * a[i]) continue;
    let pb = 0; for (let k = i - 1; k > i - 6 && k > 0 && (ha[k].c > ha[k].o) !== up; k--) pb++;
    if (pb < 2) continue;
    const L = up ? 1 : -1;
    if (L * (b[i].c - e50[i]) <= 0 || L * (e50[i] - e50[i - 10]) <= 0) continue;
    let ext = b[i].l, ext2 = b[i].h; for (let k = i - pb; k <= i; k++) { ext = Math.min(ext, b[k].l); ext2 = Math.max(ext2, b[k].h); }
    push(out, rsig('heikin', ctx, i, L, b[i].c, (L > 0 ? ext : ext2) - L * buf(ctx), 1.5, 3, { why: [`${pb} Heikin-Ashi candles against the trend, then a clean ${up ? 'bull' : 'bear'} candle with no ${up ? 'lower' : 'upper'} wick`, `Price ${up ? 'above' : 'below'} a ${up ? 'rising' : 'falling'} 50-EMA`, 'Stop past the pullback'] }));
  }
  const h = ha.at(-1); ctx.read.heikin = { Candle: h ? (h.c > h.o ? 'bull' : 'bear') : '—', '50-EMA': ctx.f(e50.at(-1)) };
  return out;
}

// =====================================================================
// MEAN REVERSION wing
// =====================================================================
// 21. Gap fill: NY open gaps under 0.5% usually fill. Fade toward yesterday's close, out by 10:30.
export function gapfill(ctx) {
  const out = [], b = ctx.b, { days } = rthDays(ctx);
  for (const d of days) {
    if (!d.prev || d.prev.i1 < d.prev.i0) continue;
    const pc = d.prev.c, o = d.o, gap = o - pc, i = d.i0, da = dailyAtr(ctx, d.date);
    if (!da || Math.abs(gap) / pc >= 0.005 || Math.abs(gap) < 0.12 * da) continue;
    const L = gap > 0 ? -1 : 1, c = b[i].c;
    if (L * (pc - c) <= 0) continue; // already filled in the first bar
    const stop = (L > 0 ? Math.min(b[i].l, o) : Math.max(b[i].h, o)) - L * Math.max(0.6 * Math.abs(gap), 0.08 * da);
    push(out, rsig('gapfill', ctx, i, L, c, stop, 0, 0, { tp1: pc, tp2: pc - L * 0.25 * Math.abs(gap), exitAt: { after: 'same', min: 630 }, session: 'New York open',
      why: [`Gapped ${gap > 0 ? 'up' : 'down'} ${ctx.f(Math.abs(gap))} (${pctTxt(gap / pc)}) from yesterday's 16:00 close ${ctx.f(pc)}`, 'Gaps under 0.5% fill on most days', 'Out by 10:30 if it has not filled'] }));
  }
  const L = days.at(-1); ctx.read.gapfill = L?.prev ? { 'Prior close': ctx.f(L.prev.c), 'Gap': `${ctx.f(L.o - L.prev.c)} (${pctTxt((L.o - L.prev.c) / L.prev.c)})` } : {};
  return out;
}
// 50. Lunch fade: NY lunch (12:00-13:30) chops; fade the edges of the last hour's range.
export function lunch(ctx) {
  const out = [], b = ctx.b, done = new Set();
  for (let i = 13; i < b.length; i++) {
    const n = ny(b[i].t); if (n.min < 720 || n.min >= 810) continue;
    let h = -Infinity, l = Infinity; for (let k = i - 12; k < i; k++) { h = Math.max(h, b[k].h); l = Math.min(l, b[k].l); }
    const mid = (h + l) / 2, key = n.date;
    if (b[i].h > h && b[i].c < h && !done.has(key + 'S')) { done.add(key + 'S'); push(out, rsig('lunch', ctx, i, -1, b[i].c, b[i].h + buf(ctx), 0, 0, { tp1: mid, tp2: l, exitAt: { after: 'same', min: 825 }, session: 'NY lunch', why: [`Poked above the last hour's high ${ctx.f(h)} and closed back inside`, 'Lunch is two-way: fade the edge toward the middle', 'Out by 13:45'] })); }
    if (b[i].l < l && b[i].c > l && !done.has(key + 'L')) { done.add(key + 'L'); push(out, rsig('lunch', ctx, i, 1, b[i].c, b[i].l - buf(ctx), 0, 0, { tp1: mid, tp2: h, exitAt: { after: 'same', min: 825 }, session: 'NY lunch', why: [`Poked below the last hour's low ${ctx.f(l)} and closed back inside`, 'Lunch is two-way: fade the edge toward the middle', 'Out by 13:45'] })); }
  }
  const m = ny(Date.now()).min; ctx.read.lunch = { Window: '12:00–13:30', Now: m >= 720 && m < 810 ? 'lunch: alerts from other desks can be muted' : 'outside lunch' };
  return out;
}
// 53. Anchored VWAP from the last major swing low (support) and swing high (resistance).
export function avwapSeries(b, k = 6) {
  const sw = swings(b, k), up = new Array(b.length).fill(NaN), dn = new Array(b.length).fill(NaN);
  const run = (list, arr) => { let anc = null, pv = 0, vv = 0; for (let i = 0; i < b.length; i++) { const s = lastKnown(list, i); if (s && s !== anc) { anc = s; pv = vv = 0; for (let j = s.j; j < i; j++) { const v = b[j].v || 1; pv += (b[j].h + b[j].l + b[j].c) / 3 * v; vv += v; } } if (!anc) continue; const v = b[i].v || 1; pv += (b[i].h + b[i].l + b[i].c) / 3 * v; vv += v; arr[i] = pv / vv; } };
  run(sw.lo, up); run(sw.hi, dn);
  return { up, dn, sw };
}
export function avwap(ctx) {
  const out = [], b = ctx.b, { up, dn } = avwapSeries(b), a = atrOf(ctx);
  let last = -99;
  for (let i = 30; i < b.length; i++) {
    if (!ctx.inSession(i) || !(a[i] > 0) || i - last < 12) continue;
    const x = b[i];
    if (isFinite(up[i]) && x.l <= up[i] + 0.1 * a[i] && x.c > up[i] && x.c > x.o && b[i - 1].c > up[i - 1]) { last = i; push(out, rsig('avwap', ctx, i, 1, x.c, up[i] - 0.75 * a[i], 1.5, 3, { why: [`Pulled back to the VWAP anchored at the last swing low, ${ctx.f(up[i])}`, 'Buyers held it and the bar closed up', 'Stop 0.75 ATR under the anchored VWAP'] })); }
    else if (isFinite(dn[i]) && x.h >= dn[i] - 0.1 * a[i] && x.c < dn[i] && x.c < x.o && b[i - 1].c < dn[i - 1]) { last = i; push(out, rsig('avwap', ctx, i, -1, x.c, dn[i] + 0.75 * a[i], 1.5, 3, { why: [`Rallied into the VWAP anchored at the last swing high, ${ctx.f(dn[i])}`, 'Sellers held it and the bar closed down', 'Stop 0.75 ATR over the anchored VWAP'] })); }
  }
  ctx.read.avwap = { 'From low': ctx.f(up.at(-1)), 'From high': ctx.f(dn.at(-1)) };
  return out;
}
// 60. Opex pin: on the Thursday and Friday of monthly options expiration, fade stretches toward big strikes.
const STRIKE = { NQ: 250, ES: 50, YM: 500, RTY: 25 };
export function opex(ctx) {
  const out = [], b = ctx.b; if (!STRIKE[ctx.sym]) { ctx.read.opex = { Market: 'equity index futures only' }; return out; }
  const { v, sd } = vwapOf(ctx), a = atrOf(ctx), done = new Set(), step = STRIKE[ctx.sym];
  for (let i = 30; i < b.length; i++) {
    const n = ny(b[i].t); if (n.min < 600 || n.min >= 930 || !opexInfo(n.date).pin || !(sd[i] > 0)) continue;
    const z = (b[i].c - v[i]) / sd[i], zp = (b[i - 1].c - v[i - 1]) / sd[i - 1], L = z < 0 ? 1 : -1, key = n.date + L;
    if (done.has(key) || Math.abs(zp) < 1.5 || Math.abs(z) >= Math.abs(zp)) continue; // stretched, now turning back
    const px = b[i].c, strike = L > 0 ? Math.ceil(px / step) * step : Math.floor(px / step) * step;
    const ext = L > 0 ? Math.min(b[i].l, b[i - 1].l) : Math.max(b[i].h, b[i - 1].h);
    const tp1 = Math.abs(strike - px) > 0.3 * Math.abs(v[i] - px) && L * (strike - px) > 0 && Math.abs(strike - px) < Math.abs(v[i] - px) * 1.5 ? strike : v[i];
    done.add(key);
    push(out, rsig('opex', ctx, i, L, px, ext - L * 0.5 * a[i], 0, 0, { tp1, tp2: v[i] + L * 0.5 * sd[i], why: [`Options expiration ${opexInfo(n.date).quarterly ? '(quarterly, triple witching) ' : ''}${n.dow === 'Fri' ? 'Friday' : 'Thursday'}: dealers pin price near big strikes`, `Stretched ${fx(Math.abs(zp))}σ from VWAP and turning back`, `Target the ${ctx.f(tp1)} ${tp1 === strike ? 'strike' : 'VWAP'}`] }));
  }
  const today = ny(Date.now()).date, o = opexInfo(today);
  ctx.read.opex = { 'Opex': o.opex, Today: o.pin ? 'pin day: reversion favoured' : o.week ? 'opex week' : 'normal' };
  return out;
}

// =====================================================================
// SESSION CLOCK wing
// =====================================================================
// 22. Initial balance breakout: narrow first hours break and extend 1-1.5x; wide ones range.
export function ib(ctx) {
  const out = [], b = ctx.b, { days, at } = rthDays(ctx);
  for (const d of days) {
    let h = -Infinity, l = Infinity, n = 0;
    for (let i = d.i0; i <= d.i1 && ny(b[i].t).min < 630; i++) { h = Math.max(h, b[i].h); l = Math.min(l, b[i].l); n++; }
    if (n < 10) continue;
    const r = h - l, da = dailyAtr(ctx, d.date); if (!da) continue;
    const kind = r < 0.35 * da ? 'narrow' : r > 0.6 * da ? 'wide' : 'normal';
    d.ib = { h, l, r, kind };
    if (kind === 'wide') continue;
    const s = at(d.date, 630); if (s == null) continue;
    let fired = false;
    for (let i = s; i <= d.i1 && !fired && ny(b[i].t).min < 900; i++) {
      const L = b[i].c > h ? 1 : b[i].c < l ? -1 : 0; if (!L) continue;
      fired = true;
      push(out, rsig('ib', ctx, i, L, b[i].c, (h + l) / 2, 0, 0, { tp1: (L > 0 ? h : l) + L * r, tp2: (L > 0 ? h : l) + L * 1.5 * r, exitAt: { after: 'same', min: 955 }, grade: kind === 'narrow' ? 'A' : 'B', session: 'New York',
        why: [`Initial balance (9:30–10:30) ${ctx.f(l)}–${ctx.f(h)} is ${kind}: ${fx(r / da * 100, 0)}% of the daily ATR`, `First close ${L > 0 ? 'above' : 'below'} it`, 'Targets are 1× and 1.5× the IB range'] }));
    }
  }
  const t = days.at(-1)?.ib; ctx.read.ib = t ? { IB: `${ctx.f(t.l)}–${ctx.f(t.h)}`, Type: t.kind } : { IB: 'builds 9:30–10:30' };
  return out;
}
// 24. Opening drive vs auction: classify the first 15 minutes and play each type.
export function classifyOpen(ctx, d) {
  const b = ctx.b, i0 = d.i0, i2 = i0 + 2;
  if (i2 > d.i1 || ny(b[i2].t).min !== 580) return null;
  let h = -Infinity, l = Infinity; for (let k = i0; k <= i2; k++) { h = Math.max(h, b[k].h); l = Math.min(l, b[k].l); }
  const o = b[i0].o, c = b[i2].c, r = h - l; if (!(r > 0)) return null;
  const pdh = d.prev?.h, pdl = d.prev?.l;
  if (c - o >= 0.6 * r && h - c <= 0.25 * r && o - l <= 0.2 * r) return { kind: 'drive', L: 1, h, l, o, c, i: i2 };
  if (o - c >= 0.6 * r && c - l <= 0.25 * r && h - o <= 0.2 * r) return { kind: 'drive', L: -1, h, l, o, c, i: i2 };
  if (pdl != null && l < pdl && c > pdl && c > o) return { kind: 'test', L: 1, h, l, o, c, i: i2, lvl: pdl };
  if (pdh != null && h > pdh && c < pdh && c < o) return { kind: 'test', L: -1, h, l, o, c, i: i2, lvl: pdh };
  const first = b[i0];
  if (first.c < o - 0.5 * (first.h - first.l) && c > o + 0.3 * r) return { kind: 'rejection', L: 1, h, l, o, c, i: i2 };
  if (first.c > o + 0.5 * (first.h - first.l) && c < o - 0.3 * r) return { kind: 'rejection', L: -1, h, l, o, c, i: i2 };
  return { kind: 'auction', L: 0, h, l, o, c, i: i2 };
}
export function drive(ctx) {
  const out = [], { days } = rthDays(ctx); let last = null;
  const NAME = { drive: 'Open drive', test: 'Open test drive', rejection: 'Open rejection reverse', auction: 'Open auction' };
  for (const d of days) {
    const k = classifyOpen(ctx, d); if (!k) continue; last = k;
    if (!k.L) continue;
    const stop = k.L > 0 ? k.l - buf(ctx) : k.h + buf(ctx);
    push(out, rsig('drive', ctx, k.i, k.L, k.c, stop, 1.5, 3, { session: 'New York open', exitAt: { after: 'same', min: 690 }, grade: k.kind === 'drive' ? 'A' : 'B',
      why: [`${NAME[k.kind]} in the first 15 minutes (${ctx.f(k.l)}–${ctx.f(k.h)})`, k.kind === 'drive' ? 'Opened and went one way without looking back: go with it' : k.kind === 'test' ? `Tested yesterday's ${k.L > 0 ? 'low' : 'high'} ${ctx.f(k.lvl)}, was rejected, and turned` : 'Early move failed and reversed through the open', 'Stop past the first 15-minute range; out by 11:30'] }));
  }
  ctx.read.drive = { 'Today': last ? NAME[last.kind] : 'classifies at 9:45' };
  return out;
}
// 49. London close reversal (11:00 NY): fade the London session's extended move as Europe squares up.
export function ldnclose(ctx) {
  const out = [], b = ctx.b, { at } = rthDays(ctx), seen = new Set();
  for (let i = 1; i < b.length; i++) {
    const n = ny(b[i].t); if (n.min < 660 || n.min >= 705 || seen.has(n.date)) continue;
    const i3 = at(n.date, 180); if (i3 == null) continue;
    const da = dailyAtr(ctx, n.date); if (!da) continue;
    let h = -Infinity, l = Infinity; for (let k = i3; k < i; k++) { h = Math.max(h, b[k].h); l = Math.min(l, b[k].l); }
    const move = b[i - 1].c - b[i3].o; if (Math.abs(move) < 0.4 * da) continue;
    const L = move > 0 ? -1 : 1, x = b[i], p = b[i - 1];
    const turned = L < 0 ? x.c < p.l && x.h <= Math.max(p.h, h) : x.c > p.h && x.l >= Math.min(p.l, l);
    if (!turned) continue;
    seen.add(n.date);
    const ext = L < 0 ? h : l, span = Math.abs(ext - b[i3].o);
    push(out, rsig('ldnclose', ctx, i, L, x.c, ext - L * buf(ctx), 0, 0, { tp1: ext + L * 0.382 * span, tp2: ext + L * 0.5 * span, exitAt: { after: 'same', min: 780 }, session: 'London close',
      why: [`London moved ${ctx.f(Math.abs(move))} ${move > 0 ? 'up' : 'down'} since 3:00 (${fx(Math.abs(move) / da * 100, 0)}% of a daily ATR)`, 'European desks square up into their 11:00–11:30 close', 'Targets 38% and 50% of the London move; out by 13:00'] }));
  }
  ctx.read.ldnclose = { Window: '11:00–11:45' };
  return out;
}
// 51. Power hour continuation: trend days tend to close near the extreme.
export function power(ctx) {
  const out = [], b = ctx.b, { days, at } = rthDays(ctx), { v } = vwapOf(ctx);
  for (const d of days) {
    const i = at(d.date, 895); if (i == null) continue;
    const da = dailyAtr(ctx, d.date); if (!da) continue;
    let h = -Infinity, l = Infinity; for (let k = d.i0; k <= i; k++) { h = Math.max(h, b[k].h); l = Math.min(l, b[k].l); }
    const c = b[i].c, move = c - d.o, L = move > 0 ? 1 : -1;
    if (Math.abs(move) < 0.5 * da || L * (c - v[i]) <= 0 || (L > 0 ? h - c : c - l) > 0.3 * (h - l)) continue;
    let e = L > 0 ? Infinity : -Infinity; for (let k = i - 5; k <= i; k++) e = L > 0 ? Math.min(e, b[k].l) : Math.max(e, b[k].h);
    push(out, rsig('power', ctx, i, L, c, e - L * buf(ctx), 1, 2, { exitAt: { after: 'same', min: 960 }, session: 'Power hour', why: [`Trend day: ${ctx.f(Math.abs(move))} from the open (${fx(Math.abs(move) / da * 100, 0)}% of a daily ATR) and ${L > 0 ? 'above' : 'below'} VWAP`, `Sitting near the day's ${L > 0 ? 'high' : 'low'} at 15:00`, 'Trend days tend to close near the extreme; out at 16:00'] }));
  }
  ctx.read.power = { Window: '15:00–16:00' };
  return out;
}
// 52. MOC imbalance (stand-in): the 15:30-15:50 tape hints at the closing imbalance.
export function moc(ctx) {
  const out = [], b = ctx.b, { days, at } = rthDays(ctx);
  for (const d of days) {
    const i = at(d.date, 945), i0 = at(d.date, 930); if (i == null || i0 == null) continue;
    const da = dailyAtr(ctx, d.date); if (!da) continue;
    const mv = b[i].c - b[i0].o, day = b[i].c - d.o, L = mv > 0 ? 1 : -1;
    if (Math.abs(mv) < 0.08 * da || Math.sign(day) !== L) continue;
    let e = L > 0 ? Infinity : -Infinity; for (let k = i0; k <= i; k++) e = L > 0 ? Math.min(e, b[k].l) : Math.max(e, b[k].h);
    push(out, rsig('moc', ctx, i, L, b[i].c, e - L * buf(ctx), 1, 1.6, { exitAt: { after: 'same', min: 960 }, grade: 'B', session: 'Market on close',
      why: [`15:30–15:50 pushed ${ctx.f(Math.abs(mv))} ${L > 0 ? 'up' : 'down'}, with the day's direction`, 'Read as the likely side of the 15:50 closing imbalance (the real NYSE imbalance feed is paid)', 'Out at 16:00'] }));
  }
  ctx.read.moc = { Imbalance: 'read from the 15:30–15:50 tape' };
  return out;
}

// =====================================================================
// CALENDAR & EVENTS wing
// =====================================================================
// 19. Overnight drift: equity index futures earn most of their return overnight. Long at 16:00, flat at 9:30.
export function overnight(ctx) {
  const out = [], b = ctx.b; if (!EQ.includes(ctx.sym)) { ctx.read.overnight = { Market: 'equity index futures only' }; return out; }
  const { days, at } = rthDays(ctx), d = dailyRows(ctx);
  const trendOk = date => { const c = d.filter(x => x.date < date).slice(-20).map(x => x.c); return c.length >= 20 ? { ok: c.at(-1) > c.reduce((a, v) => a + v, 0) / 20, sma: c.reduce((a, v) => a + v, 0) / 20 } : null; };
  for (const day of days) {
    const i = at(day.date, 955); if (i == null || ['Fri'].includes(day.dow)) continue; // skip weekends
    const t = trendOk(day.date), da = dailyAtr(ctx, day.date); if (!t?.ok || !da || b[i].c < t.sma) continue;
    push(out, rsig('overnight', ctx, i, 1, b[i].c, b[i].c - 0.6 * da, 0, 0, { tp1: b[i].c + 0.35 * da, tp2: b[i].c + 0.6 * da, exitAt: { after: 'next', min: 570 }, session: 'Overnight',
      why: ['Long into the close: most index returns accrue between 16:00 and 9:30', `Trend filter: above the 20-day average ${ctx.f(t.sma)}`, 'Flat at the 9:30 open; the stop is wide (0.6 daily ATR) because it holds overnight'] }));
  }
  const t = trendOk(ny(Date.now()).date); ctx.read.overnight = { Filter: t ? (t.ok ? 'on: above 20-day average' : 'off: below 20-day average') : '—' };
  return out;
}
// 20. Turn of month: long the last 2 trading days through the 3rd trading day.
export function tom(ctx) {
  const out = [], b = ctx.b; if (!['ES', 'NQ'].includes(ctx.sym)) { ctx.read.tom = { Market: 'ES and NQ only' }; return out; }
  const { days } = rthDays(ctx);
  for (const d of days) {
    const w = tomWindow(d.date); if (!w.inside || w.start !== d.date) continue;
    const da = dailyAtr(ctx, d.date); if (!da) continue;
    const i = d.i0;
    push(out, rsig('tom', ctx, i, 1, b[i].c, b[i].c - 1.2 * da, 0, 0, { tp1: b[i].c + 0.8 * da, tp2: b[i].c + 1.5 * da, exitAt: { after: w.end, min: 960 }, session: 'Turn of month',
      why: [`Turn-of-month window ${w.start} to ${w.end}`, 'Pension rebalancing and payroll inflows tend to lift stocks over these days', `Hold to the ${w.end} close; stop 1.2 daily ATR`] }));
  }
  // six-month study from daily closes
  const dr = dailyRows(ctx); let a = 0, na = 0, o = 0, no = 0;
  for (let k = 1; k < dr.length; k++) { const r = dr[k].c / dr[k - 1].c - 1; if (tomWindow(dr[k].date).inside) { a += r; na++; } else { o += r; no++; } }
  const w = tomWindow(ny(Date.now()).date);
  ctx.read.tom = { Next: w.inside ? `in window to ${w.end}` : `${w.start} → ${w.end}`, 'TOM day avg': na ? pctTxt(a / na) : '—', 'Other days': no ? pctTxt(o / no) : '—' };
  return out;
}
// 29. Seasonality: day-of-week tendencies, Tuesday reversal of Monday, and strong pre-holiday days.
export function dowStats(ctx) {
  const dr = dailyRows(ctx), st = {};
  for (let k = 1; k < dr.length; k++) { const w = ny(dr[k].t + 12 * 3600e3).dow, r = dr[k].c / dr[k - 1].c - 1; const x = st[w] || (st[w] = { n: 0, up: 0, sum: 0 }); x.n++; x.sum += r; if (r > 0) x.up++; }
  return st;
}
export function season(ctx) {
  const out = [], b = ctx.b, { days } = rthDays(ctx), eq = EQ.includes(ctx.sym);
  for (const d of days) {
    const da = dailyAtr(ctx, d.date); if (!da) continue;
    const i = d.i0, c = b[i].c;
    if (d.dow === 'Tue' && d.prev?.dow === 'Mon') {
      const mv = d.prev.c - d.prev.o;
      if (Math.abs(mv) > 0.5 * da) { const L = mv > 0 ? -1 : 1; push(out, rsig('season', ctx, i, L, c, c - L * 0.45 * da, 0, 0, { tp1: c + L * 0.35 * da, tp2: c + L * 0.6 * da, exitAt: { after: 'same', min: 955 }, session: 'Seasonality', why: [`Monday moved ${ctx.f(Math.abs(mv))} ${mv > 0 ? 'up' : 'down'} (${fx(Math.abs(mv) / da * 100, 0)}% of a daily ATR)`, 'Tuesday often reverses a big Monday', 'Out at the close'] })); }
    }
    if (eq && isPreHoliday(d.date)) push(out, rsig('season', ctx, i, 1, c, c - 0.4 * da, 0, 0, { tp1: c + 0.3 * da, tp2: c + 0.5 * da, exitAt: { after: 'same', min: EARLY_CLOSE.includes(d.date) ? 765 : 955 }, session: 'Pre-holiday', why: ['The session before a market holiday has a long record of strength', EARLY_CLOSE.includes(d.date) ? 'Early close today: out by 12:45' : 'Out at the close'] }));
  }
  const st = dowStats(ctx), w = ny(Date.now()).dow, x = st[w];
  ctx.read.season = { [`${w} avg (6 mo)`]: x ? `${pctTxt(x.sum / x.n)} · up ${fx(x.up / x.n * 100, 0)}%` : '—' };
  return out;
}
// 27. Crude inventory day (Wednesday 10:30 EIA): fade the first spike when it fails to hold.
export function eia(ctx, events = []) {
  const out = [], b = ctx.b; if (ctx.sym !== 'CL') { ctx.read.eia = { Market: 'crude oil only' }; return out; }
  const a = atrOf(ctx), { at } = rthDays(ctx), dates = new Set();
  for (let i = 0; i < b.length; i++) { const n = ny(b[i].t); if (n.dow === 'Wed' && n.min === 630) dates.add(n.date); }
  for (const e of events) if (/crude oil inventor/i.test(e.title)) { const n = ny(e.t); dates.add(n.date); }
  for (const date of dates) {
    const i0 = at(date, 630); if (i0 == null || !(a[i0 - 1] > 0)) continue;
    const p0 = b[i0].o; let hi = -Infinity, lo = Infinity, fired = false;
    for (let i = i0; i < b.length && !fired; i++) {
      const n = ny(b[i].t); if (n.date !== date || n.min >= 675) break;
      hi = Math.max(hi, b[i].h); lo = Math.min(lo, b[i].l);
      if (n.min < 635) continue;
      const up = hi - p0, dn = p0 - lo;
      if (up >= 1.2 * a[i0 - 1] && up > dn && b[i].c < p0) { fired = true; push(out, rsig('eia', ctx, i, -1, b[i].c, hi + buf(ctx), 1.5, 2.5, { exitAt: { after: 'same', min: 720 }, session: 'EIA crude report', why: [`The 10:30 inventory spike ran ${ctx.f(up)} up to ${ctx.f(hi)}`, `It failed: closed back under the pre-release price ${ctx.f(p0)}`, 'Fade it; out by noon'] })); }
      if (dn >= 1.2 * a[i0 - 1] && dn > up && b[i].c > p0) { fired = true; push(out, rsig('eia', ctx, i, 1, b[i].c, lo - buf(ctx), 1.5, 2.5, { exitAt: { after: 'same', min: 720 }, session: 'EIA crude report', why: [`The 10:30 inventory spike ran ${ctx.f(dn)} down to ${ctx.f(lo)}`, `It failed: closed back over the pre-release price ${ctx.f(p0)}`, 'Fade it; out by noon'] })); }
    }
  }
  ctx.read.eia = { Report: 'Wednesdays 10:30 (Thursday in holiday weeks)' };
  return out;
}
// 61. CPI / FOMC playbook: wait 5 minutes, mark the first range, trade the break and retest.
export function news(ctx, events = []) {
  const out = [], b = ctx.b, red = events.filter(e => e.impact === 'High');
  const idx = new Map(b.map((x, i) => [x.t, i]));
  for (const e of red) {
    const i0 = idx.get(Math.floor(e.t / 300e3) * 300e3); if (i0 == null) continue;
    const h = b[i0].h, l = b[i0].l, r = h - l; if (!(r > 0)) continue;
    for (let i = i0 + 1; i < Math.min(b.length, i0 + 13); i++) {
      const L = b[i].c > h ? 1 : b[i].c < l ? -1 : 0; if (!L) continue;
      const edge = L > 0 ? h : l, stop = L > 0 ? l - buf(ctx) : h + buf(ctx);
      push(out, rsig('news', ctx, i, L, edge, stop, 1.5, 2.5, { type: 'limit', session: e.title,
        why: [`${e.title} at ${String(ny(e.t).hh).padStart(2, '0')}:${String(ny(e.t).mm).padStart(2, '0')}: waited out the first 5 minutes`, `First range ${ctx.f(l)}–${ctx.f(h)}, broke ${L > 0 ? 'up' : 'down'}`, `Limit on the retest of ${ctx.f(edge)}, stop past the other side`] }));
      break;
    }
  }
  const nx = red.find(e => e.t > Date.now());
  ctx.read.news = { Next: nx ? `${nx.title} ${ny(nx.t).dow} ${String(ny(nx.t).hh).padStart(2, '0')}:${String(ny(nx.t).mm).padStart(2, '0')}` : 'no red news this week' };
  return out;
}

// =====================================================================
// CROSS-ASSET wing
// =====================================================================
function aligned(A, B) { const mb = new Map(B.b.map((x, j) => [x.t, j])), rows = []; for (let i = 0; i < A.b.length; i++) { const j = mb.get(A.b[i].t); if (j != null) rows.push([i, j]); } return rows; }
// 25. Gold/silver ratio z-score (price ratio, dollar-neutral legs).
export function gsr(G, S) {
  const out = [], W = 240, rows = aligned(G, S); if (rows.length < W + 2) return out;
  const lr = rows.map(([i, j]) => Math.log(G.b[i].c / S.b[j].c)), z = new Array(rows.length).fill(NaN);
  for (let k = W; k < rows.length; k++) { let s = 0, s2 = 0; for (let q = k - W + 1; q <= k; q++) { s += lr[q]; s2 += lr[q] ** 2; } const m = s / W, sd = Math.sqrt(Math.max(s2 / W - m * m, 0)); if (sd) z[k] = (lr[k] - m) / sd; }
  for (let k = W + 1; k < rows.length; k++) {
    const [i, j] = rows[k]; if (!G.inSession(i)) continue;
    const up = z[k - 1] < 2 && z[k] >= 2, dn = z[k - 1] > -2 && z[k] <= -2; if (!up && !dn) continue;
    const n = (G.b[i].c * INSTR.GC.pv) / (S.b[j].c * INSTR.SI.pv), legs = `${up ? 'Sell' : 'Buy'} 1 GC, ${up ? 'buy' : 'sell'} ${n.toFixed(2)} SI (dollar-neutral)`;
    out.push(sig('gsr', G, i, up ? 'short' : 'long', G.b[i].c, null, null, null, { pair: 'GC/SI', legs, zEntry: z[k], zPath: { z, k }, ref: 'SI',
      why: [`Gold/silver ratio ${Math.exp(lr[k]).toFixed(1)} is ${z[k].toFixed(2)}σ from its 20-hour mean`, legs, 'Exit when the ratio is back at its mean, stop at 3.5σ'] }));
  }
  G.read.gsr = { Ratio: Math.exp(lr.at(-1)).toFixed(2), z: isFinite(z.at(-1)) ? z.at(-1).toFixed(2) : '—' };
  return out;
}
// 26. NQ/ES relative strength: when NQ leads ES, trade NQ in the lead direction; flag divergence.
export function nqes(N, E) {
  const out = [], rows = aligned(N, E), W = 240; if (rows.length < W + 20) return out;
  const rs = rows.map(([i, j]) => Math.log(N.b[i].c) - Math.log(E.b[j].c)), ch = rs.map((v, k) => (k >= 12 ? v - rs[k - 12] : NaN));
  const { v } = vwapOf(N), a = atrOf(N); let last = -99;
  for (let k = W; k < rows.length; k++) {
    const [i, j] = rows[k]; if (!N.inSession(i) || k - last < 12) continue;
    let s = 0, s2 = 0, n = 0; for (let q = k - W; q < k; q++) if (isFinite(ch[q])) { s += ch[q]; s2 += ch[q] ** 2; n++; }
    const m = s / n, sd = Math.sqrt(Math.max(s2 / n - m * m, 0)); if (!sd) continue;
    const z = (ch[k] - m) / sd, L = z > 1.5 ? 1 : z < -1.5 ? -1 : 0; if (!L) continue;
    const c = N.b[i].c; if (L * (c - v[i]) <= 0 || L * (c - N.b[i - 12].c) <= 0) continue;
    let nh = -Infinity, nl = Infinity, eh = -Infinity, el = Infinity;
    for (let q = k - 20; q < k; q++) { const [ii, jj] = rows[q]; nh = Math.max(nh, N.b[ii].h); nl = Math.min(nl, N.b[ii].l); eh = Math.max(eh, E.b[jj].h); el = Math.min(el, E.b[jj].l); }
    const smt = L > 0 ? N.b[i].h > nh && E.b[j].h <= eh : N.b[i].l < nl && E.b[j].l >= el;
    last = k;
    push(out, rsig('nqes', N, i, L, c, c - L * 1.5 * a[i], 1.5, 3, { pair: 'NQ/ES', grade: smt ? 'B' : 'A',
      why: [`NQ ${L > 0 ? 'outperformed' : 'underperformed'} ES by ${z.toFixed(1)}σ over the last hour`, `NQ is ${L > 0 ? 'above' : 'below'} VWAP and moving the same way`, smt ? `Caution: ES did not confirm NQ's new ${L > 0 ? 'high' : 'low'} (SMT divergence)` : 'ES is following'] }));
  }
  N.read.nqes = { 'NQ−ES 1h': isFinite(ch.at(-1)) ? pctTxt(ch.at(-1)) : '—' };
  return out;
}
// 28. VIX term structure: VIX above VIX3M (backwardation) means stress; equity desks go defensive.
export function vixSeries(aux) {
  const V = aux?.VIX, V3 = aux?.VIX3M; if (!V?.length || !V3?.length) return null;
  const m3 = new Map(V3.map(x => [x.t, x.c])), out = new Map();
  for (const x of V) { const y = m3.get(x.t); if (y) out.set(x.t, x.c / y); }
  return out;
}
export function vixts(ctx, aux) {
  const out = [], b = ctx.b; if (!['ES', 'NQ'].includes(ctx.sym)) { ctx.read.vixts = { Market: 'ES and NQ only' }; return out; }
  const R = vixSeries(aux); if (!R) { ctx.read.vixts = { Ratio: 'needs live VIX data' }; return out; }
  let ratio = null, back = 0, armed = 0;
  for (let i = 6; i < b.length; i++) {
    const r = R.get(b[i].t); if (r == null) continue;
    const prev = ratio; ratio = r;
    if (r >= 1) back++; else { if (back >= 12 && prev >= 1) armed = -12; back = 0; }
    if (prev != null && prev < 1 && r >= 1) armed = 12;
    if (!armed || !ctx.inSession(i)) { if (armed > 0) armed--; if (armed < 0) armed++; continue; }
    let h = -Infinity, l = Infinity; for (let k = i - 6; k < i; k++) { h = Math.max(h, b[k].h); l = Math.min(l, b[k].l); }
    if (armed > 0 && b[i].c < l) { armed = 0; push(out, rsig('vixts', ctx, i, -1, b[i].c, h + buf(ctx), 1.5, 3, { why: [`VIX/VIX3M flipped to ${r.toFixed(3)}: backwardation (near-term fear above longer-term)`, 'Equities tend to be weak while the curve is inverted', `Broke the 30-minute low ${ctx.f(l)}`] })); }
    else if (armed < 0 && b[i].c > h) { armed = 0; push(out, rsig('vixts', ctx, i, 1, b[i].c, l - buf(ctx), 1.5, 3, { why: [`VIX/VIX3M back below 1 (${r.toFixed(3)}): stress is easing`, 'Risk-on usually resumes when the curve normalises', `Broke the 30-minute high ${ctx.f(h)}`] })); }
    else if (armed > 0) armed--; else armed++;
  }
  ctx.read.vixts = { 'VIX/VIX3M': ratio == null ? '—' : ratio.toFixed(3), Curve: ratio == null ? '—' : ratio >= 1 ? 'backwardation: defensive' : 'contango: normal' };
  return out;
}
// 59. Copper/gold ratio: a growth signal used as a daily bias for NQ and ES.
export function cugoldBias(H, G, date) {
  if (!H?.d?.length || !G?.d?.length) return null;
  const g = new Map(dailyRows(G).map(x => [x.date, x.c])), rows = dailyRows(H).filter(x => x.date < date && g.has(x.date)).map(x => ({ date: x.date, r: x.c / g.get(x.date) }));
  if (rows.length < 21) return null;
  const now = rows.at(-1).r, ch20 = now / rows.at(-21).r - 1, ch5 = now / rows.at(-6).r - 1;
  const bias = ch20 > 0.02 && ch5 > 0 ? 1 : ch20 < -0.02 && ch5 < 0 ? -1 : 0;
  return { ratio: now, ch20, ch5, bias };
}
export function cugold(ctx, H, G) {
  const out = [], b = ctx.b; if (!['ES', 'NQ'].includes(ctx.sym)) { ctx.read.cugold = { Market: 'ES and NQ only' }; return out; }
  const { v } = vwapOf(ctx), a = atrOf(ctx), done = new Set(), cache = new Map();
  for (let i = 1; i < b.length; i++) {
    const n = ny(b[i].t); if (n.min < 585 || n.min >= 900 || done.has(n.date)) continue;
    if (!cache.has(n.date)) cache.set(n.date, cugoldBias(H, G, n.date));
    const cb = cache.get(n.date); if (!cb?.bias || !(a[i] > 0)) continue;
    const L = cb.bias, x = b[i];
    if (!(L > 0 ? x.l <= v[i] && x.c > v[i] : x.h >= v[i] && x.c < v[i])) continue;
    done.add(n.date);
    push(out, rsig('cugold', ctx, i, L, x.c, v[i] - L * 1.2 * a[i], 1.5, 3, { why: [`Copper/gold ratio ${L > 0 ? 'rising' : 'falling'}: ${pctTxt(cb.ch20)} over 20 days, a ${L > 0 ? 'growth (risk-on)' : 'slowdown (risk-off)'} signal`, `Bias ${L > 0 ? 'long' : 'short'} only; price tested VWAP ${ctx.f(v[i])} and held`, 'One trade a day'] }));
  }
  const cb = cugoldBias(H, G, '9999-12-31');
  ctx.read.cugold = cb ? { 'Cu/Au': (cb.ratio * 1000).toFixed(3) + '‰', '20d': pctTxt(cb.ch20), Bias: cb.bias > 0 ? 'long only' : cb.bias < 0 ? 'short only' : 'none' } : { Bias: 'needs daily copper and gold' };
  return out;
}

// =====================================================================
// ORDER FLOW wing (estimated from bars until a tick feed is connected)
// =====================================================================
// Delta estimate: volume × where the bar closed in its range (+1 at the high, −1 at the low).
export function deltaSeries(b) { const d = b.map(x => (x.h > x.l ? (x.v || 0) * ((x.c - x.l) - (x.h - x.c)) / (x.h - x.l) : 0)); const cum = []; let s = 0, day = null; for (let i = 0; i < b.length; i++) { const td = tradingDay(b[i].t); if (td !== day) { day = td; s = 0; } s += d[i]; cum.push(s); } return { d, cum }; }
// 37. Cumulative delta divergence.
export function delta(ctx) {
  const out = [], b = ctx.b, { cum } = deltaSeries(b), a = atrOf(ctx); let last = -99;
  for (let i = 22; i < b.length; i++) {
    if (!ctx.inSession(i) || i - last < 24 || !(b[i].v > 0)) continue;
    let hi = -Infinity, hiK = -1, lo = Infinity, loK = -1;
    for (let k = i - 20; k < i; k++) { if (b[k].h > hi) { hi = b[k].h; hiK = k; } if (b[k].l < lo) { lo = b[k].l; loK = k; } }
    if (b[i].h > hi && b[i].c < hi && cum[i] < cum[hiK] && tradingDay(b[hiK].t) === tradingDay(b[i].t)) { last = i; push(out, rsig('delta', ctx, i, -1, b[i].c, b[i].h + buf(ctx), 2, 3, { grade: 'B', why: [`New 20-bar high ${ctx.f(b[i].h)}, but cumulative delta is lower than at the last high`, 'Buyers are weakening into the high: early reversal flag', 'Delta is estimated from bars until a tick feed is connected'] })); }
    else if (b[i].l < lo && b[i].c > lo && cum[i] > cum[loK] && tradingDay(b[loK].t) === tradingDay(b[i].t)) { last = i; push(out, rsig('delta', ctx, i, 1, b[i].c, b[i].l - buf(ctx), 2, 3, { grade: 'B', why: [`New 20-bar low ${ctx.f(b[i].l)}, but cumulative delta is higher than at the last low`, 'Sellers are weakening into the low: early reversal flag', 'Delta is estimated from bars until a tick feed is connected'] })); }
  }
  ctx.read.delta = { 'Session delta (est.)': Math.round(cum.at(-1) || 0).toLocaleString() };
  return out;
}
// 38. Absorption: heavy volume at an extreme with no price progress.
export function absorb(ctx) {
  const out = [], b = ctx.b, a = atrOf(ctx), vol = b.map(x => x.v || 0), av = sma(vol, 20); let last = -99;
  for (let i = 21; i < b.length; i++) {
    const x = b[i]; if (!ctx.inSession(i) || i - last < 12 || !(av[i - 1] > 0) || !(a[i] > 0)) continue;
    if (vol[i] < 2.5 * av[i - 1] || x.h - x.l > 0.7 * a[i]) continue;
    let hi = -Infinity, lo = Infinity; for (let k = i - 20; k < i; k++) { hi = Math.max(hi, b[k].h); lo = Math.min(lo, b[k].l); }
    const pos = (x.c - x.l) / ((x.h - x.l) || 1);
    if (x.l <= lo + 0.25 * a[i] && pos > 0.5) { last = i; push(out, rsig('absorb', ctx, i, 1, x.c, x.l - 0.25 * a[i], 2, 3, { grade: 'B', why: [`${(vol[i] / av[i - 1]).toFixed(1)}× normal volume at the 20-bar low with a small range`, 'Heavy selling went nowhere: a big buyer is absorbing it', 'Stop just under the absorption bar'] })); }
    else if (x.h >= hi - 0.25 * a[i] && pos < 0.5) { last = i; push(out, rsig('absorb', ctx, i, -1, x.c, x.h + 0.25 * a[i], 2, 3, { grade: 'B', why: [`${(vol[i] / av[i - 1]).toFixed(1)}× normal volume at the 20-bar high with a small range`, 'Heavy buying went nowhere: a big seller is absorbing it', 'Stop just over the absorption bar'] })); }
  }
  ctx.read.absorb = { 'Vol vs avg': av.at(-2) > 0 ? (vol.at(-1) / av.at(-2)).toFixed(1) + '×' : '—' };
  return out;
}
// 39. Volume profile: value area, POC and naked POCs. Plays the 80% rule back through value.
export function profile(bars, bins = 60) {
  if (!bars.length) return null;
  const lo0 = Math.min(...bars.map(x => x.l)), hi0 = Math.max(...bars.map(x => x.h)), w = (hi0 - lo0) / bins || 1, vol = new Array(bins).fill(0);
  for (const x of bars) { const a = Math.max(0, Math.floor((x.l - lo0) / w)), z = Math.min(bins - 1, Math.floor((x.h - lo0) / w)); for (let k = a; k <= z; k++) vol[k] += (x.v || 1) / (z - a + 1); }
  let poc = 0; for (let k = 1; k < bins; k++) if (vol[k] > vol[poc]) poc = k;
  const tot = vol.reduce((a, v) => a + v, 0); let lo = poc, hi = poc, acc = vol[poc];
  while (acc < 0.7 * tot && (lo > 0 || hi < bins - 1)) { const dn = lo > 0 ? vol[lo - 1] : -1, up = hi < bins - 1 ? vol[hi + 1] : -1; if (up >= dn) acc += vol[++hi]; else acc += vol[--lo]; }
  return { poc: lo0 + (poc + 0.5) * w, val: lo0 + lo * w, vah: lo0 + (hi + 1) * w };
}
export function vprofile(ctx) {
  const out = [], b = ctx.b, { days } = rthDays(ctx), profs = [];
  for (const d of days) {
    const p = d.prev && profile(b.slice(d.prev.i0, d.prev.i1 + 1)); if (!p) continue;
    // naked POCs: earlier POCs that today's prices have not traded through
    const naked = profs.filter(q => !b.slice(q.after, d.i0).some(x => x.l <= q.poc && x.h >= q.poc)).map(q => q.poc);
    profs.push({ poc: p.poc, after: d.prev.i1 + 1 });
    const o = b[d.i0].o, above = o > p.vah, below = o < p.val; if (!above && !below) continue;
    let inside = 0;
    for (let i = d.i0; i <= d.i1; i++) {
      const c = b[i].c, inVA = c <= p.vah && c >= p.val; inside = inVA ? inside + 1 : 0;
      if (inside < 2) continue;
      const L = above ? -1 : 1, far = L > 0 ? p.vah : p.val, nk = naked.filter(x => L * (x - far) > 0).sort((x, y) => L * (x - y))[0];
      push(out, rsig('vprofile', ctx, i, L, c, (L > 0 ? Math.min(b[i - 1].l, b[i].l) : Math.max(b[i - 1].h, b[i].h)) - L * buf(ctx) - L * 0.1 * Math.abs(p.vah - p.val), 0, 0, { tp1: far, tp2: nk ?? far + L * 0.3 * (p.vah - p.val), session: 'New York',
        why: [`Opened ${above ? 'above' : 'below'} yesterday's value area (${ctx.f(p.val)}–${ctx.f(p.vah)}, POC ${ctx.f(p.poc)})`, 'Back inside value for two bars: the 80% rule says it usually crosses to the other side', nk != null ? `Next: naked POC ${ctx.f(nk)}` : 'Target the far edge of value'] }));
      break;
    }
  }
  const d = days.at(-1), p = d?.prev && profile(b.slice(d.prev.i0, d.prev.i1 + 1));
  ctx.read.vprofile = p ? { VAH: ctx.f(p.vah), POC: ctx.f(p.poc), VAL: ctx.f(p.val) } : {};
  return out;
}

// =====================================================================
// RESEARCH LAB: adaptive models
// =====================================================================
// 30. Kalman trend filter: a local level + slope model that adapts faster than fixed MAs.
export function kalmanSeries(b) {
  const c = b.map(x => x.c), r = c.map((v, i) => (i ? v - c[i - 1] : 0)), sd = stdev(r, 60);
  let x0 = c[0], x1 = 0, P = [[1, 0], [0, 1]]; const lvl = [], slope = [], sv = [];
  for (let i = 0; i < c.length; i++) {
    const Rn = Math.max(1e-9, (sd[i] || Math.abs(r[i]) || 1) ** 2), q = Rn * 0.02;
    x0 += x1; // predict
    P = [[P[0][0] + 2 * P[0][1] + P[1][1] + q, P[0][1] + P[1][1]], [P[0][1] + P[1][1], P[1][1] + q * 0.05]];
    const S = P[0][0] + Rn, K0 = P[0][0] / S, K1 = P[1][0] / S, y = c[i] - x0;
    x0 += K0 * y; x1 += K1 * y;
    P = [[(1 - K0) * P[0][0], (1 - K0) * P[0][1]], [P[1][0] - K1 * P[0][0], P[1][1] - K1 * P[0][1]]];
    lvl.push(x0); slope.push(x1); sv.push(Math.sqrt(Math.max(P[1][1], 0)));
  }
  return { lvl, slope, sv };
}
export function kalman(ctx) {
  const out = [], b = ctx.b, { lvl, slope, sv } = kalmanSeries(b), a = atrOf(ctx); let last = -99;
  for (let i = 80; i < b.length; i++) {
    if (!ctx.inSession(i) || !(a[i] > 0) || i - last < 12) continue;
    const t = slope[i] / (sv[i] || 1), tp = slope[i - 1] / (sv[i - 1] || 1);
    if (tp <= 1.5 && t > 1.5 && b[i].c > lvl[i]) { last = i; push(out, rsig('kalman', ctx, i, 1, b[i].c, b[i].c - 1.5 * a[i], 1.5, 3, { why: [`Kalman slope turned significantly positive (t = ${t.toFixed(1)})`, `Price above the filtered level ${ctx.f(lvl[i])}`, 'Adaptive trend: less lag than a fixed moving average'] })); }
    if (tp >= -1.5 && t < -1.5 && b[i].c < lvl[i]) { last = i; push(out, rsig('kalman', ctx, i, -1, b[i].c, b[i].c + 1.5 * a[i], 1.5, 3, { why: [`Kalman slope turned significantly negative (t = ${t.toFixed(1)})`, `Price below the filtered level ${ctx.f(lvl[i])}`, 'Adaptive trend: less lag than a fixed moving average'] })); }
  }
  const L = b.length - 1; ctx.read.kalman = { Level: ctx.f(lvl[L]), 'Slope t': (slope[L] / (sv[L] || 1)).toFixed(2) };
  return out;
}
// 57. Hurst exponent: trending (H > 0.55) or mean-reverting (H < 0.45) right now; switch the playbook.
export function hurstAt(r, i, N = 128) {
  if (i < N) return NaN;
  const lags = [1, 2, 4, 8, 16], pts = [];
  for (const k of lags) { const agg = []; for (let j = i - N + k; j <= i; j += k) { let s = 0; for (let q = j - k + 1; q <= j; q++) s += r[q]; agg.push(s); } const m = agg.reduce((a, v) => a + v, 0) / agg.length, sd = Math.sqrt(agg.reduce((a, v) => a + (v - m) ** 2, 0) / agg.length); if (sd > 0) pts.push([Math.log(k), Math.log(sd)]); }
  if (pts.length < 3) return NaN;
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  return pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
}
export function hurst(ctx) {
  const out = [], b = ctx.b, r = b.map((x, i) => (i ? Math.log(x.c / b[i - 1].c) : 0)), c = b.map(x => x.c), m = sma(c, 20), s = stdev(c, 20), hh = highest(b, 20), ll = lowest(b, 20), a = atrOf(ctx);
  let last = -99, H = NaN;
  for (let i = 130; i < b.length; i++) {
    if (i % 3 === 0 || isNaN(H)) H = hurstAt(r, i);
    if (!ctx.inSession(i) || !(a[i] > 0) || i - last < 12 || !isFinite(H)) continue;
    if (H > 0.55) {
      if (c[i] > hh[i - 1]) { last = i; push(out, rsig('hurst', ctx, i, 1, c[i], c[i] - 1.5 * a[i], 1.5, 3, { why: [`Hurst exponent ${H.toFixed(2)}: the market is trending (persistent)`, `Follow the breakout above ${ctx.f(hh[i - 1])}`] })); }
      else if (c[i] < ll[i - 1]) { last = i; push(out, rsig('hurst', ctx, i, -1, c[i], c[i] + 1.5 * a[i], 1.5, 3, { why: [`Hurst exponent ${H.toFixed(2)}: the market is trending (persistent)`, `Follow the breakdown below ${ctx.f(ll[i - 1])}`] })); }
    } else if (H < 0.45 && s[i] > 0) {
      const z = (c[i] - m[i]) / s[i];
      if (z < -2) { last = i; push(out, rsig('hurst', ctx, i, 1, c[i], m[i] - 3.5 * s[i], 0, 0, { tp1: m[i], tp2: m[i] + s[i], why: [`Hurst exponent ${H.toFixed(2)}: the market is mean-reverting (anti-persistent)`, `Fade the ${z.toFixed(1)}σ stretch back to the mean`] })); }
      else if (z > 2) { last = i; push(out, rsig('hurst', ctx, i, -1, c[i], m[i] + 3.5 * s[i], 0, 0, { tp1: m[i], tp2: m[i] - s[i], why: [`Hurst exponent ${H.toFixed(2)}: the market is mean-reverting (anti-persistent)`, `Fade the +${z.toFixed(1)}σ stretch back to the mean`] })); }
    }
  }
  const Hn = hurstAt(r, b.length - 1);
  ctx.read.hurst = { H: isFinite(Hn) ? Hn.toFixed(2) : '—', Mode: Hn > 0.55 ? 'trend' : Hn < 0.45 ? 'mean reversion' : 'random walk: stand aside' };
  return out;
}
