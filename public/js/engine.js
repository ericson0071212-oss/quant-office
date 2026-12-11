// The office manager: loads data, runs every desk, grades results, raises alerts.
import { INSTRUMENTS, INSTR, PAIRS, DESKS } from './config.js';
import { fetchLive, demoBars } from './data.js';
import { sessionAt, inWin, ny, marketOpen } from './time.js';
import * as Q from './quant.js';
import * as K from './ict.js';

const MAXBARS = 48;

export function makeCtx(sym, b, d, settings) {
  const inst = INSTR[sym];
  const idx = new Map(b.map((x, i) => [x.t, i]));
  const inS = new Map();
  const ctx = {
    sym, inst, b, d, idx, sessions: settings.sessions, read: {},
    f: v => (v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: inst.dp, maximumFractionDigits: inst.dp })),
    inSession(i) { if (!inS.has(i)) inS.set(i, !!sessionAt(b[i].t, settings.sessions)); return inS.get(i); },
  };
  return ctx;
}

export function evaluate(s, b) {
  if (s.zPath) {
    const { z, k } = s.zPath, sgn = s.dir === 'short' ? 1 : -1, zE = s.zEntry;
    for (let q = k + 1; q < Math.min(z.length, k + 1 + MAXBARS); q++) {
      if (sgn * z[q] <= 0) return { status: 'win', r: (sgn * (zE - z[q])) / (3.5 - Math.abs(zE)), bars: q - k };
      if (sgn * z[q] >= 3.5) return { status: 'loss', r: -1, bars: q - k };
    }
    if (z.length - k - 1 < MAXBARS) return { status: 'open', r: 0 };
    const zl = z[k + MAXBARS];
    return { status: 'timeout', r: (sgn * (zE - zl)) / (3.5 - Math.abs(zE)) };
  }
  const L = s.dir === 'long' ? 1 : -1, risk = Math.abs(s.entry - s.stop);
  if (!(risk > 0)) return { status: 'open', r: 0 };
  let j = s.i + 1;
  if (s.type === 'limit') {
    let filled = -1;
    for (; j < Math.min(b.length, s.i + 13); j++) if (L > 0 ? b[j].l <= s.entry : b[j].h >= s.entry) { filled = j; break; }
    if (filled < 0) return b.length - 1 < s.i + 12 ? { status: 'pending', r: 0 } : { status: 'unfilled', r: 0 };
  }
  const end = Math.min(b.length, j + MAXBARS);
  for (let q = j; q < end; q++) {
    const hitStop = L > 0 ? b[q].l <= s.stop : b[q].h >= s.stop;
    const hitT = L > 0 ? b[q].h >= s.tp1 : b[q].l <= s.tp1;
    if (hitStop) return { status: 'loss', r: -1, bars: q - s.i };
    if (hitT) return { status: 'win', r: Math.abs(s.tp1 - s.entry) / risk, bars: q - s.i };
  }
  if (end - j < MAXBARS) return { status: 'open', r: L * (b[b.length - 1].c - s.entry) / risk };
  return { status: 'timeout', r: L * (b[end - 1].c - s.entry) / risk };
}

export function runDesks(ctxs, settings) {
  const all = [];
  const on = s => settings.instruments.includes(s) && ctxs[s];
  for (const sym of INSTRUMENTS.map(x => x.sym)) {
    if (!on(sym)) continue;
    const c = ctxs[sym];
    const ref = K.REF[sym] && ctxs[K.REF[sym]] ? ctxs[K.REF[sym]] : null;
    const jobs = [['turtle', () => Q.turtle(c)], ['trend', () => Q.trend(c)], ['meanrev', () => Q.meanrev(c)], ['vwap', () => Q.vwapDesk(c)],
      ['orb', () => Q.orb(c)], ['sweep', () => K.sweep(c)], ['mss', () => K.mss(c)], ['fvg', () => K.fvg(c)],
      ['silver', () => K.silver(c, DESKS.find(d => d.id === 'silver'))], ['aplus', () => K.aplus(c, ref)]];
    for (const [id, fn] of jobs) {
      try { all.push(...fn()); } catch (e) { console.error(id, sym, e); }
    }
  }
  for (const [a, b] of PAIRS) {
    if (!on(a) || !ctxs[b]) continue;
    try { all.push(...Q.pairs(ctxs[a], ctxs[b])); } catch (e) { console.error('pairs', e); }
    try { all.push(...K.smt(ctxs[a], ctxs[b])); } catch (e) { console.error('smt', e); }
  }
  for (const s of all) {
    s.id = `${s.desk}|${s.sym}|${s.t}|${s.dir}${s.pair ? '|' + s.pair : ''}`;
    Object.assign(s, evaluate(s, ctxs[s.sym].b));
  }
  all.sort((x, y) => y.t - x.t);
  return all;
}

export function deskStats(signals) {
  const st = {};
  for (const d of DESKS) st[d.id] = { n: 0, win: 0, loss: 0, to: 0, r: 0, today: 0, last: null };
  const today = ny(Date.now()).date;
  for (const s of signals) {
    const x = st[s.desk]; if (!x) continue;
    x.n++; if (!x.last) x.last = s;
    if (ny(s.t).date === today) x.today++;
    if (s.status === 'win') { x.win++; x.r += s.r; }
    else if (s.status === 'loss') { x.loss++; x.r += s.r; }
    else if (s.status === 'timeout') { x.to++; x.r += s.r; }
  }
  for (const x of Object.values(st)) { const res = x.win + x.loss + x.to; x.res = res; x.wr = res ? x.win / res : null; x.avg = res ? x.r / res : null; }
  return st;
}

export function deskActive(desk, settings, t = Date.now()) {
  if (!marketOpen(t)) return false;
  const m = ny(t).min;
  if (desk.windows) return desk.windows.some(([a, z]) => inWin(m, a, z));
  return settings.sessions.some(s => inWin(m, s.start, s.end));
}

export async function loadAll(settings, mode, onProgress) {
  const syms = INSTRUMENTS.map(x => x.sym); // load all: pair desks need references
  const out = {}, errors = [];
  let done = 0, delay = null;
  await Promise.all(syms.map(async sym => {
    try {
      if (mode === 'demo') { out[sym] = { b: demoBars(sym, '5m'), d: demoBars(sym, '1d') }; }
      else {
        const [m5, d1] = await Promise.all([fetchLive(sym, '5m'), fetchLive(sym, '1d').catch(() => ({ bars: [] }))]);
        if (m5.delay != null) delay = m5.delay;
        out[sym] = { b: m5.bars, d: d1.bars, price: m5.price };
      }
    } catch (e) { errors.push(`${sym}: ${e.message}`); }
    onProgress?.(++done, syms.length);
  }));
  return { data: out, errors, delay };
}

// ---------- Confidence: how likely TP1 is hit before the stop ----------
// Built only from setups that had already resolved before this one fired (no peeking),
// shrunk toward the desk's overall record, then nudged by confluence and grade.
export const VP_THRESHOLD = 0.6;
export function scoreAll(sigs) {
  const asc = [...sigs].sort((a, b) => a.t - b.t);
  const done = s => ['win', 'loss', 'timeout'].includes(s.status);
  const endT = s => s.t + ((s.bars || MAXBARS) + 1) * 5 * 60e3;
  for (const s of asc) {
    let wd = 0, nd = 0, ws = 0, ns = 0;
    for (const o of asc) {
      if (o.t >= s.t) break;
      if (o.desk !== s.desk || !done(o) || endT(o) > s.t) continue;
      const w = o.status === 'win' ? 1 : o.status === 'timeout' && o.r > 0 ? 0.5 : 0;
      nd++; wd += w; if (o.sym === s.sym) { ns++; ws += w; }
    }
    const pDesk = (wd + 0.8) / (nd + 2);            // prior 40% with weight 2
    const pHist = (ws + 4 * pDesk) / (ns + 4);      // market record shrunk to desk record
    let agree = 0, against = 0;
    for (const o of sigs) {
      if (o === s || o.sym !== s.sym || o.desk === s.desk || Math.abs(o.t - s.t) > 30 * 60e3 || o.t > s.t) continue;
      if (o.dir === s.dir) agree++; else against++;
    }
    const gradeAdj = { 'A+': 0.06, A: 0.02, B: -0.08, Context: -0.05 }[s.grade] || 0;
    const adj = Math.min(0.15, agree * 0.06) - against * 0.06 + gradeAdj;
    const conf = Math.max(0.05, Math.min(0.9, pHist + adj));
    const R1 = s.zPath ? 1.33 : Math.abs(s.tp1 - s.entry) / Math.abs(s.entry - s.stop);
    s.conf = conf; s.ev = conf * R1 - (1 - conf);
    s.confWhy = { n: ns, rate: ns ? ws / ns : null, nd, deskRate: nd ? wd / nd : null, agree, against, gradeAdj };
    s.vp = conf >= VP_THRESHOLD && s.ev > 0 && nd >= 5;
  }
  // the VP calls one trade per market per 30 minutes: the first qualifying one
  const last = {};
  for (const s of asc) {
    if (!s.vp) continue;
    if (last[s.sym] && s.t - last[s.sym] < 30 * 60e3) { s.vp = false; s.vpDup = true; continue; }
    last[s.sym] = s.t;
  }
  return sigs;
}
