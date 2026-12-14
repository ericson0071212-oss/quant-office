// The office manager: loads data, runs every desk, grades results, raises alerts.
import { INSTRUMENTS, INSTR, PAIRS, DESKS } from './config.js';
import { fetchLive, demoBars } from './data.js';
import { sessionAt, inWin, ny, marketOpen } from './time.js';
import * as Q from './quant.js';
import * as K from './ict.js';
import * as M from './math.js';
import * as Q2 from './qdesks.js';
import * as K2 from './idesks.js';
import { resample } from './indicators.js';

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
    const { z, k } = s.zPath, sgn = s.dir === 'short' ? 1 : -1, zE = s.zEntry, zX = s.zExit ?? 0, zS = s.zStop ?? 3.5;
    const R = zv => (sgn * (zE - zv)) / (zS - Math.abs(zE));
    for (let q = k + 1; q < Math.min(z.length, k + 1 + MAXBARS); q++) {
      if (sgn * z[q] <= zX) return { status: 'win', r: R(zX), bars: q - k }; // booked at the exit level, no overshoot credit
      if (sgn * z[q] >= zS) return { status: 'loss', r: -1, bars: q - k };
    }
    if (z.length - k - 1 < MAXBARS) return { status: 'open', r: 0 };
    return { status: 'timeout', r: R(z[k + MAXBARS]) };
  }
  const L = s.dir === 'long' ? 1 : -1, risk = Math.abs(s.entry - s.stop);
  if (!(risk > 0)) return { status: 'open', r: 0 };
  let j = s.i + 1;
  if (s.exitAt) return evalTimed(s, b, L, risk);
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

// Trades with a clock exit (e.g. out at 16:00, or flat at tomorrow's 9:30): stop and TP1 still apply until then.
function evalTimed(s, b, L, risk) {
  const d0 = ny(s.t).date, { min, after } = s.exitAt;
  let dd = after === 'same' ? d0 : after === 'next' ? null : after, start = s.i + 1;
  if (s.type === 'limit') {
    let f = -1; for (let q = start; q < Math.min(b.length, s.i + 13); q++) if (L > 0 ? b[q].l <= s.entry : b[q].h >= s.entry) { f = q; break; }
    if (f < 0) return b.length - 1 < s.i + 12 ? { status: 'pending', r: 0 } : { status: 'unfilled', r: 0 };
    start = f;
  }
  for (let q = start; q < b.length; q++) {
    const n = ny(b[q].t);
    if (dd == null && n.date > d0) dd = n.date;
    if (dd != null && (n.date > dd || (n.date === dd && n.min >= min))) return { status: 'timeout', r: L * (b[q].o - s.entry) / risk, bars: q - s.i, timeExit: true };
    if (L > 0 ? b[q].l <= s.stop : b[q].h >= s.stop) return { status: 'loss', r: -1, bars: q - s.i };
    if (L > 0 ? b[q].h >= s.tp1 : b[q].l <= s.tp1) return { status: 'win', r: Math.abs(s.tp1 - s.entry) / risk, bars: q - s.i };
  }
  return { status: 'open', r: L * (b[b.length - 1].c - s.entry) / risk };
}

export function runDesks(ctxs, settings, extra = {}) {
  const ev = extra.events || [], aux = extra.aux || null;
  const all = [];
  const on = s => settings.instruments.includes(s) && ctxs[s];
  for (const sym of INSTRUMENTS.map(x => x.sym)) {
    if (!on(sym)) continue;
    const c = ctxs[sym];
    const ref = K.REF[sym] && ctxs[K.REF[sym]] ? ctxs[K.REF[sym]] : null;
    const jobs = [['turtle', () => Q.turtle(c)], ['trend', () => Q.trend(c)], ['meanrev', () => Q.meanrev(c)], ['vwap', () => Q.vwapDesk(c)],
      ['orb', () => Q.orb(c)], ['sweep', () => K.sweep(c)], ['mss', () => K.mss(c)], ['fvg', () => K.fvg(c)],
      ['silver', () => K.silver(c, DESKS.find(d => d.id === 'silver'))], ['aplus', () => K.aplus(c, ref)],
      ['oxford', () => M.oxford(c)], ['vratio', () => M.vratio(c)], ['intramom', () => M.intramom(c)], ['jumps', () => M.jumps(c)], ['react', () => M.react(c)],
      ['donchian', () => Q2.donchian(c)], ['keltner', () => Q2.keltner(c)], ['nr7', () => Q2.nr7(c)], ['heikin', () => Q2.heikin(c)],
      ['gapfill', () => Q2.gapfill(c)], ['lunch', () => Q2.lunch(c)], ['avwap', () => Q2.avwap(c)], ['opex', () => Q2.opex(c)],
      ['ib', () => Q2.ib(c)], ['drive', () => Q2.drive(c)], ['ldnclose', () => Q2.ldnclose(c)], ['power', () => Q2.power(c)], ['moc', () => Q2.moc(c)],
      ['overnight', () => Q2.overnight(c)], ['tom', () => Q2.tom(c)], ['season', () => Q2.season(c)], ['eia', () => Q2.eia(c, ev)], ['news', () => Q2.news(c, ev)],
      ['vixts', () => Q2.vixts(c, aux)], ['cugold', () => Q2.cugold(c, ctxs.HG, ctxs.GC)],
      ['delta', () => Q2.delta(c)], ['absorb', () => Q2.absorb(c)], ['vprofile', () => Q2.vprofile(c)],
      ['kalman', () => Q2.kalman(c)], ['hurst', () => Q2.hurst(c)],
      ['judas', () => K2.judas(c)], ['gaps', () => K2.gaps(c)], ['void', () => K2.voids(c)], ['cbdr', () => K2.cbdr(c)],
      ['breaker', () => K2.breaker(c)], ['macro', () => K2.macro(c)], ['po3', () => K2.po3(c)], ['quarter', () => K2.quarter(c)], ['bias', () => K2.bias(c)]];
    for (const [id, fn] of jobs) {
      try { all.push(...fn()); } catch (e) { console.error(id, sym, e); }
    }
  }
  for (const [a, b] of PAIRS) {
    if (!on(a) || !ctxs[b]) continue;
    try { all.push(...Q.pairs(ctxs[a], ctxs[b])); } catch (e) { console.error('pairs', e); }
    try { all.push(...K.smt(ctxs[a], ctxs[b])); } catch (e) { console.error('smt', e); }
    try { all.push(...M.ou(ctxs[a], ctxs[b])); } catch (e) { console.error('ou', e); }
  }
  if (on('GC') && ctxs.SI) try { all.push(...Q2.gsr(ctxs.GC, ctxs.SI)); } catch (e) { console.error('gsr', e); }
  if (on('NQ') && ctxs.ES) try { all.push(...Q2.nqes(ctxs.NQ, ctxs.ES)); } catch (e) { console.error('nqes', e); }
  for (const s of all) {
    s.id = `${s.desk}|${s.sym}|${s.t}|${s.dir}${s.pair ? '|' + s.pair : ''}`;
    Object.assign(s, evaluate(s, ctxs[s.sym].b));
  }
  if (extra.ltf) for (const [sym, b1] of Object.entries(extra.ltf)) {
    if (!on(sym) || !b1?.length) continue;
    try { all.push(...runLtf(ctxs[sym], b1, settings)); } catch (e) { console.error('ltf', sym, e); }
  }
  all.sort((x, y) => y.t - x.t);
  return all;
}

// ---------- Lower timeframes: the ICT entry desks also run on 1-minute and 3-minute bars ----------
// Each setup is replayed on its own bars, then pinned to the 5-minute bar it falls in (s.i) so charts,
// replays and context checks keep working; s.tf says where it came from.
export const LTF_DESKS = ['sweep', 'mss', 'fvg', 'silver', 'breaker', 'macro'];
export const LTF_SYMS = ['NQ', 'ES'];
export const LTF_BARS = 2400; // about two trading days of 1-minute bars
export function runLtf(c5, b1, settings) {
  const out = [], b5 = c5.b;
  const pin = t => { let lo = 0, hi = b5.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (b5[m].t <= t) lo = m; else hi = m - 1; } return lo; };
  for (const [tf, mins] of [['1m', 1], ['3m', 3]]) {
    const b = mins === 1 ? b1.slice(-LTF_BARS) : resample(b1, 3).slice(-Math.ceil(LTF_BARS / 3));
    if (b.length < 120) continue;
    const c = makeCtx(c5.sym, b, c5.d, settings);
    const jobs = { sweep: () => K.sweep(c), mss: () => K.mss(c), fvg: () => K.fvg(c), silver: () => K.silver(c, DESKS.find(d => d.id === 'silver')), breaker: () => K2.breaker(c), macro: () => K2.macro(c) };
    for (const id of LTF_DESKS) {
      let got = [];
      try { got = jobs[id](); } catch (e) { console.error('ltf', id, tf, e); continue; }
      for (const s of got) {
        Object.assign(s, evaluate(s, b));
        s.tf = tf; s.tfMin = mins; s.li = s.i; s.i = pin(s.t);
        s.id = `${s.desk}|${s.sym}|${s.t}|${s.dir}|${tf}`;
        s.why = [`${tf} chart`, ...(s.why || [])];
        out.push(s);
      }
    }
  }
  return out;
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
      const ltf = settings.ltf !== false && LTF_SYMS.includes(sym);
      if (mode === 'demo') { out[sym] = { b: demoBars(sym, '5m'), d: demoBars(sym, '1d'), b1: ltf ? demoBars(sym, '1m') : null }; }
      else {
        const [m5, d1, m1] = await Promise.all([fetchLive(sym, '5m'), fetchLive(sym, '1d').catch(() => ({ bars: [] })), ltf ? fetchLive(sym, '1m').catch(() => null) : null]);
        if (m5.delay != null) delay = m5.delay;
        out[sym] = { b: m5.bars, d: d1.bars, price: m5.price, b1: m1?.bars || null };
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
export function scoreAll(sigs, opts = {}) {
  const asc = [...sigs].sort((a, b) => a.t - b.t);
  const done = s => ['win', 'loss', 'timeout'].includes(s.status);
  const endT = s => s.t + ((s.bars || MAXBARS) + 1) * (s.tfMin || 5) * 60e3;
  const tfOf = s => s.tf || '5m';
  for (const s of asc) {
    let wd = 0, nd = 0, ws = 0, ns = 0;
    for (const o of asc) {
      if (o.t >= s.t) break;
      if (o.desk !== s.desk || tfOf(o) !== tfOf(s) || !done(o) || endT(o) > s.t) continue;
      const w = o.status === 'win' ? 1 : o.status === 'timeout' && o.r > 0 ? 0.5 : 0;
      nd++; wd += w; if (o.sym === s.sym) { ns++; ws += w; }
    }
    const pDesk = (wd + 2.4) / (nd + 6);            // prior 40% with weight 6 (live check showed weaker shrinkage overstated confidence)
    const pHist = (ws + 8 * pDesk) / (ns + 8);      // market record shrunk to desk record
    let agree = 0, against = 0;
    for (const o of sigs) {
      if (o === s || o.sym !== s.sym || o.desk === s.desk || Math.abs(o.t - s.t) > 30 * 60e3 || o.t > s.t || (o.tf && o.tf !== s.tf)) continue;
      if (opts.eligible && !opts.eligible(o)) continue; // paper desks don't vote
      if (o.dir === s.dir) agree++; else against++;
    }
    const gradeAdj = { 'A+': 0.06, A: 0.02, B: -0.08, Context: -0.05 }[s.grade] || 0;
    const regimeAdj = opts.adjust ? opts.adjust(s) || 0 : 0;
    const adj = Math.min(0.1, agree * 0.05) - against * 0.06 + gradeAdj + regimeAdj;
    const conf = Math.max(0.05, Math.min(0.9, pHist + adj));
    const R1 = s.zPath ? (Math.abs(s.zEntry) - (s.zExit ?? 0)) / ((s.zStop ?? 3.5) - Math.abs(s.zEntry)) : Math.abs(s.tp1 - s.entry) / Math.abs(s.entry - s.stop);
    s.conf = conf; s.ev = conf * R1 - (1 - conf);
    s.confWhy = { n: ns, rate: ns ? ws / ns : null, nd, deskRate: nd ? wd / nd : null, agree, against, gradeAdj, regimeAdj }; s.regimeAdj = regimeAdj;
    s.vp = conf >= VP_THRESHOLD && s.ev > 0 && nd >= 5;
    s.paper = !!(opts.eligible && !opts.eligible(s));
    if (s.paper) s.vp = false;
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

// ---------- Shot Caller: NQ and ES only, quant and research-lab desks only ----------
// Calls a setup when confidence is at least 55%, expectancy is positive, the desk has a record,
// and no other quant desk fired the other way on that market in the hour before.
export const SC_THRESHOLD = 0.55, SC_SYMS = ['NQ', 'ES'];
export function shotCalls(sigs) {
  const floorOf = Object.fromEntries(DESKS.map(d => [d.id, d.floor]));
  const quant = s => floorOf[s.desk] === 'quant' || floorOf[s.desk] === 'lab';
  const asc = [...sigs].sort((a, b) => a.t - b.t), last = {};
  for (const s of asc) {
    s.sc = false;
    if (s.paper || !SC_SYMS.includes(s.sym) || !quant(s) || !(s.conf >= SC_THRESHOLD) || !(s.ev > 0) || (s.confWhy?.nd || 0) < 5) continue;
    let with_ = 0, against = 0;
    for (const o of asc) {
      if (o.t > s.t) break;
      if (o === s || o.paper || o.sym !== s.sym || !quant(o) || s.t - o.t > 60 * 60e3) continue;
      if (o.dir === s.dir) with_++; else against++;
    }
    if (against) continue;
    if (last[s.sym] && s.t - last[s.sym] < 30 * 60e3) continue;
    last[s.sym] = s.t; s.sc = true; s.scWith = with_;
  }
  return sigs;
}
