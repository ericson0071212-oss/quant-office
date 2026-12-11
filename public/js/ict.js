// Floor 2: ICT / SMC desks, following the rules in the ICT & SMC playbook.
import { atr, swings, lastKnown, dayLevels, fvgAt, body } from './indicators.js';
import { ny, tradingDay, inWin, toMin } from './time.js';
import { sig } from './quant.js';

export const REF = { NQ: 'ES', ES: 'NQ', YM: 'ES', RTY: 'ES', GC: 'SI', SI: 'GC', CL: null, HG: null };

// Shared per-symbol ICT context: day levels, ATR, swings.
export function prep(ctx) {
  if (ctx.ict) return ctx.ict;
  const b = ctx.b;
  const L = dayLevels(b);
  const dayOf = b.map(x => L.days.get(tradingDay(x.t)));
  const ict = { L, dayOf, a: atr(b, 14), sw: swings(b, 2), buf: 4 * ctx.inst.tick };
  // Pools known at bar i, each {name, p, side}
  ict.pools = i => {
    const d = dayOf[i], m = ny(b[i].t).min, out = [];
    if (!d) return out;
    if (d.prev) { out.push({ name: 'PDH', p: d.prev.hi, side: 'high' }, { name: 'PDL', p: d.prev.lo, side: 'low' }); }
    if (d.asia && d.asia.endIdx < i && !inWin(m, '20:00', '00:00')) out.push({ name: 'Asia high', p: d.asia.h, side: 'high' }, { name: 'Asia low', p: d.asia.l, side: 'low' });
    if (d.london && d.london.endIdx < i && !inWin(m, '02:00', '05:00')) out.push({ name: 'London high', p: d.london.h, side: 'high' }, { name: 'London low', p: d.london.l, side: 'low' });
    return out;
  };
  ict.midOpen = i => { const d = dayOf[i], m = ny(b[i].t).min; return d && d.midOpen != null && m < 17 * 60 ? d.midOpen : null; };
  // Daily draw: previous day closed in its upper half -> draw to PDH (long bias).
  ict.bias = i => { const p = dayOf[i]?.prev; if (!p) return 0; const mid = (p.hi + p.lo) / 2; return p.close > mid ? 1 : p.close < mid ? -1 : 0; };
  return (ctx.ict = ict);
}

export function sweep(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), taken = new Set();
  for (let i = 1; i < b.length; i++) {
    const td = I.dayOf[i]?.td;
    for (const pl of I.pools(i)) {
      const key = td + pl.name;
      if (taken.has(key)) continue;
      const through = pl.side === 'low' ? b[i].l < pl.p : b[i].h > pl.p;
      if (!through) continue;
      // first bar to trade through; look for a close back inside within 3 candles
      taken.add(key);
      if (!ctx.inSession(i)) continue;
      for (let j = i; j < Math.min(i + 3, b.length); j++) {
        const back = pl.side === 'low' ? b[j].c > pl.p : b[j].c < pl.p;
        if (!back) continue;
        let ext = pl.side === 'low' ? Infinity : -Infinity;
        for (let k = i; k <= j; k++) ext = pl.side === 'low' ? Math.min(ext, b[k].l) : Math.max(ext, b[k].h);
        const dir = pl.side === 'low' ? 'long' : 'short', s = dir === 'long' ? 1 : -1;
        const stop = ext - s * I.buf, R = Math.abs(b[j].c - stop);
        const opp = I.pools(j).filter(q => q.side !== pl.side && s * (q.p - b[j].c) > 2 * R).sort((x, y) => s * (x.p - y.p))[0];
        out.push(sig('sweep', ctx, j, dir, b[j].c, stop, b[j].c + s * 2 * R, opp ? opp.p : b[j].c + s * 3 * R,
          { why: [`Swept ${pl.name} ${ctx.f(pl.p)} and closed back inside`, opp ? `Next pool: ${opp.name} ${ctx.f(opp.p)}` : 'Target 3R', 'Wait for an MSS before full size'] }));
        break;
      }
    }
  }
  const L = b.length - 1, P = I.pools(L);
  ctx.read.sweep = Object.fromEntries(P.slice(0, 4).map(p => [p.name, ctx.f(p.p)]));
  return out;
}

// Displacement at i-1 that closes through a swing, with an FVG at i.
function displacement(ctx, I, i) {
  const b = ctx.b, f = fvgAt(b, i);
  if (!f || !(I.a[i - 1] > 0) || body(b[i - 1]) < I.a[i - 1]) return null;
  if (f.dir === 'long' && b[i - 1].c < b[i - 1].o) return null;
  if (f.dir === 'short' && b[i - 1].c > b[i - 1].o) return null;
  return f;
}

export function mss(ctx) {
  const out = [], b = ctx.b, I = prep(ctx), used = new Set();
  for (let i = 10; i < b.length; i++) {
    if (!ctx.inSession(i)) continue;
    const f = displacement(ctx, I, i);
    if (!f) continue;
    const s = f.dir === 'long' ? 1 : -1;
    const brk = lastKnown(s > 0 ? I.sw.hi : I.sw.lo, i - 1);
    if (!brk || s * (b[i - 1].c - brk.p) <= 0 || s * (b[i - 2].c - brk.p) > 0) continue;
    // sweep: within the 8 bars before displacement, price took an earlier opposite swing
    let ext = s > 0 ? Infinity : -Infinity, ei = -1;
    for (let k = i - 8; k <= i - 1; k++) { const v = s > 0 ? b[k].l : b[k].h; if (s > 0 ? v < ext : v > ext) { ext = v; ei = k; } }
    const prior = lastKnown(s > 0 ? I.sw.lo : I.sw.hi, ei - 1);
    if (!prior || s * (prior.p - ext) <= 0 || used.has(ei)) continue;
    used.add(ei);
    const entry = (f.top + f.bot) / 2, stop = ext - s * I.buf, R = Math.abs(entry - stop);
    out.push(sig('mss', ctx, i, f.dir, entry, stop, entry + s * 2 * R, entry + s * 3 * R, {
      type: 'limit', fvg: f,
      why: [`Swept swing ${s > 0 ? 'low' : 'high'} ${ctx.f(prior.p)}`, `Displacement closed through ${ctx.f(brk.p)}`, `FVG ${ctx.f(f.bot)} – ${ctx.f(f.top)}, limit at CE`] }));
  }
  const L = b.length - 1, h = lastKnown(I.sw.hi, L), l = lastKnown(I.sw.lo, L);
  ctx.read.mss = { 'Swing hi': h ? ctx.f(h.p) : '—', 'Swing lo': l ? ctx.f(l.p) : '—' };
  return out;
}

export function fvg(ctx) {
  const out = [], b = ctx.b, I = prep(ctx);
  let open = [];
  for (let i = 3; i < b.length; i++) {
    // update existing gaps
    const keep = [];
    for (const g of open) {
      const s = g.dir === 'long' ? 1 : -1;
      if (i - g.i > 36 || s * (b[i].c - (s > 0 ? g.bot : g.top)) < 0) continue; // expired or closed through
      const touched = s > 0 ? b[i].l <= g.top : b[i].h >= g.bot;
      if (touched) {
        if (ctx.inSession(i)) {
          const entry = (g.top + g.bot) / 2, stop = g.stopRef - s * I.buf, R = Math.abs(entry - stop);
          if (R > 0) out.push(sig('fvg', ctx, i, g.dir, entry, stop, entry + s * 2 * R, entry + s * 3 * R, {
            type: 'limit', fvg: g, why: [`Price returned into the ${s > 0 ? 'bullish' : 'bearish'} FVG ${ctx.f(g.bot)} – ${ctx.f(g.top)}`, `Daily draw ${s > 0 ? 'up (PDH)' : 'down (PDL)'}`, 'Limit at the 50% (CE)'] }));
        }
        continue;
      }
      keep.push(g);
    }
    open = keep;
    const f = displacement(ctx, I, i);
    if (f && I.bias(i) === (f.dir === 'long' ? 1 : -1)) open.push({ ...f, stopRef: f.dir === 'long' ? b[i - 1].l : b[i - 1].h });
  }
  ctx.read.fvg = { 'Open gaps': String(open.length), Draw: { 1: 'up', '-1': 'down', 0: 'none' }[I.bias(b.length - 1)] };
  return out;
}

export function silver(ctx, desk) {
  const out = [], b = ctx.b, I = prep(ctx);
  const state = new Map();
  for (let i = 2; i < b.length; i++) {
    const m = ny(b[i].t).min, td = tradingDay(b[i].t);
    for (const [a, z] of desk.windows) {
      const A = toMin(a), Z = toMin(z), key = td + a;
      let st = state.get(key);
      if (m >= A - 30 && m < A) { // build the reference range
        if (!st) state.set(key, st = { h: -Infinity, l: Infinity, took: null, ext: null, done: new Set() });
        st.h = Math.max(st.h, b[i].h); st.l = Math.min(st.l, b[i].l);
        continue;
      }
      if (!st || m < A || m >= Z) continue;
      if (b[i].l < st.l && st.took !== 'high') { st.took = 'low'; st.ext = Math.min(st.ext ?? Infinity, b[i].l); }
      if (b[i].h > st.h && st.took !== 'low') { st.took = 'high'; st.ext = Math.max(st.ext ?? -Infinity, b[i].h); }
      if (st.took === 'low') st.ext = Math.min(st.ext, b[i].l);
      if (st.took === 'high') st.ext = Math.max(st.ext, b[i].h);
      const f = fvgAt(b, i);
      if (!st.took || !f) continue;
      const dir = st.took === 'low' ? 'long' : 'short';
      if (f.dir !== dir || st.done.has(dir)) continue;
      const s = dir === 'long' ? 1 : -1, entry = (f.top + f.bot) / 2, stop = st.ext - s * I.buf;
      const target = s > 0 ? st.h : st.l, R = Math.abs(entry - stop);
      if (!(R > 0) || s * (target - entry) < 2 * R) continue;
      st.done.add(dir);
      out.push(sig('silver', ctx, i, dir, entry, stop, target, entry + s * 1.5 * Math.abs(target - entry), {
        type: 'limit', fvg: f, session: `Silver Bullet ${a}`,
        why: [`Took the ${a} prior 30-min ${s > 0 ? 'low' : 'high'} ${ctx.f(s > 0 ? st.l : st.h)}`, `FVG ${ctx.f(f.bot)} – ${ctx.f(f.top)}`, `Target the opposite side ${ctx.f(target)} (${(Math.abs(target - entry) / R).toFixed(1)}R)`] }));
    }
  }
  const now = ny(Date.now()).min;
  const w = desk.windows.find(([a, z]) => now < toMin(z)) || desk.windows[0];
  ctx.read.silver = { 'Next hour': `${w[0]}–${w[1]}` };
  return out;
}

export function smt(A, B) {
  const out = [], N = 20;
  const mapB = new Map(B.b.map((x, i) => [x.t, i]));
  const rows = [];
  for (let i = 0; i < A.b.length; i++) { const j = mapB.get(A.b[i].t); if (j != null) rows.push([i, j]); }
  let lastBull = -99, lastBear = -99;
  for (let k = N + 1; k < rows.length; k++) {
    const [i, j] = rows[k];
    if (!A.inSession(i)) continue;
    let aL = Infinity, aH = -Infinity, bL = Infinity, bH = -Infinity;
    for (let q = k - N; q < k; q++) { const [ii, jj] = rows[q]; aL = Math.min(aL, A.b[ii].l); aH = Math.max(aH, A.b[ii].h); bL = Math.min(bL, B.b[jj].l); bH = Math.max(bH, B.b[jj].h); }
    const a = A.b[i], bb = B.b[j], buf = 4 * A.inst.tick;
    if (a.l < aL && bb.l > bL && k - lastBull > 12) {
      lastBull = k; const stop = a.l - buf, R = a.c - stop;
      if (R > 0) out.push(sig('smt', A, i, 'long', a.c, stop, a.c + 2 * R, Math.max(aH, a.c + 3 * R), { pair: `${A.sym}/${B.sym}`, grade: 'Context',
        why: [`${A.sym} swept its 20-bar low ${A.f(aL)}`, `${B.sym} held above its low ${B.f(bL)} (no confirmation)`, 'Bullish SMT: look for an MSS to enter'] }));
    }
    if (a.h > aH && bb.h < bH && k - lastBear > 12) {
      lastBear = k; const stop = a.h + buf, R = stop - a.c;
      if (R > 0) out.push(sig('smt', A, i, 'short', a.c, stop, a.c - 2 * R, Math.min(aL, a.c - 3 * R), { pair: `${A.sym}/${B.sym}`, grade: 'Context',
        why: [`${A.sym} swept its 20-bar high ${A.f(aH)}`, `${B.sym} stayed below its high ${B.f(bH)} (no confirmation)`, 'Bearish SMT: look for an MSS to enter'] }));
    }
  }
  A.read.smt = { ...(A.read.smt || {}), 'vs': B.sym };
  return out;
}

export function aplus(ctx, refCtx) {
  const out = [], b = ctx.b, I = prep(ctx), used = new Set();
  const rb = refCtx?.b, rIdx = refCtx ? new Map(rb.map((x, i) => [x.t, i])) : null;
  for (let i = 10; i < b.length; i++) {
    if (!ctx.inSession(i)) continue;
    const f = displacement(ctx, I, i);
    if (!f) continue;
    const s = f.dir === 'long' ? 1 : -1;
    // 1. sweep inside the 30 minutes before the displacement
    let ext = s > 0 ? Infinity : -Infinity, ei = -1;
    for (let k = i - 7; k <= i - 1; k++) { const v = s > 0 ? b[k].l : b[k].h; if (s > 0 ? v < ext : v > ext) { ext = v; ei = k; } }
    if (used.has(ei) || ei >= i - 1) continue;
    const pools = I.pools(ei).filter(p => p.side === (s > 0 ? 'low' : 'high'));
    const sw = lastKnown(s > 0 ? I.sw.lo : I.sw.hi, ei - 1);
    if (sw) pools.push({ name: `swing ${s > 0 ? 'low' : 'high'}`, p: sw.p });
    const swept = pools.find(p => s * (p.p - ext) > 0 && [0, 1, 2].some(d => b[ei + d] && s * (b[ei + d].c - p.p) > 0));
    if (!swept) continue;
    // 2. shift: displacement body closes through the swing that started the sweep leg
    let lvl = s > 0 ? -Infinity : Infinity;
    for (let k = Math.max(0, ei - 6); k < ei; k++) lvl = s > 0 ? Math.max(lvl, b[k].h) : Math.min(lvl, b[k].l);
    if (s * (b[i - 1].c - lvl) <= 0) continue;
    // 3. fib from the sweep extreme (1) to the displacement extreme (0)
    let far = s > 0 ? -Infinity : Infinity;
    for (let k = ei; k <= i; k++) far = s > 0 ? Math.max(far, b[k].h) : Math.min(far, b[k].l);
    const leg = Math.abs(far - ext), lv = x => far - s * x * leg;
    const bandLo = Math.min(lv(0.79), lv(0.62)), bandHi = Math.max(lv(0.79), lv(0.62));
    let entry = null, how = '';
    if (f.top >= bandLo && f.bot <= bandHi) { entry = lv(0.705); how = 'FVG overlaps OTE, limit at 0.705'; }
    else if (s * ((f.top + f.bot) / 2 - lv(0.5)) < 0) { entry = (f.top + f.bot) / 2; how = 'FVG in discount, limit at CE'; }
    if (entry == null) continue;
    const stop = ext - s * I.buf, R = Math.abs(entry - stop);
    if (!(R > 0) || Math.abs(far - entry) < 2 * R) continue; // rule 10: TP1 at least 2R
    used.add(ei);
    // grade: bias, location, SMT
    const biasOk = I.bias(i) === s, mo = I.midOpen(ei), locOk = mo == null || s * (mo - ext) > 0;
    let smtOk = false;
    if (rIdx) {
      const rj = rIdx.get(b[ei].t);
      if (rj != null && rj > 22) {
        let rPrev = s > 0 ? Infinity : -Infinity, aPrev = rPrev;
        for (let q = rj - 20; q < rj - 1; q++) rPrev = s > 0 ? Math.min(rPrev, rb[q].l) : Math.max(rPrev, rb[q].h);
        const rNow = s > 0 ? Math.min(rb[rj - 1].l, rb[rj].l, rb[rj + 1]?.l ?? Infinity) : Math.max(rb[rj - 1].h, rb[rj].h, rb[rj + 1]?.h ?? -Infinity);
        smtOk = s * (rNow - rPrev) > 0;
      }
    }
    const grade = !biasOk || !locOk ? 'B' : smtOk ? 'A+' : 'A';
    out.push(sig('aplus', ctx, i, f.dir, entry, stop, far, far + s * leg, {
      type: 'limit', fvg: f, grade, fib: { one: ext, zero: far },
      why: [`Swept ${swept.name} ${ctx.f(swept.p)}`, `Displacement MSS through ${ctx.f(lvl)}`, how,
        biasOk ? 'With the daily draw' : 'Against or without a daily draw (B)', locOk ? (s > 0 ? 'Sweep below the midnight open' : 'Sweep above the midnight open') : 'Wrong side of the midnight open (B)',
        refCtx ? (smtOk ? `SMT: ${refCtx.sym} failed to confirm` : `No SMT vs ${refCtx.sym}`) : 'No SMT pair for this market',
        `TP1 ${(Math.abs(far - entry) / R).toFixed(1)}R, half off and stop to breakeven`] }));
  }
  const L = b.length - 1, mo = I.midOpen(L);
  ctx.read.aplus = { Draw: { 1: 'up', '-1': 'down', 0: 'none' }[I.bias(L)], 'Mid open': mo != null ? ctx.f(mo) : '—' };
  return out;
}
