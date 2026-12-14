// Callout tiers: more trade calls a day without more risk.
//   A  = VP call (60%+ and positive EV) or Shot Caller call: full size.
//   B  = 50–59% with positive EV and a record of at least 5 setups: half size.
//   C  = quota fill: if fewer than 5 calls by 11:00 NY, the best setup available at each moment
//        (45%+, positive EV) is called until the day has 5: quarter size.
//   Watch = a setup from a desk still on paper: heads-up only, no size, never counts toward the quota.
// Each tier keeps a running record; B or C switches itself off when it stops paying.
import { ny, tradingDay, toMin } from './time.js';

export const TIERS = {
  A: { size: 1, label: 'A call', long: 'VP / Shot Caller call', min: 0.6 },
  B: { size: 0.5, label: 'B call', long: 'B-grade call (50–59%)', min: 0.5 },
  C: { size: 0.25, label: 'C call', long: 'Quota fill', min: 0.45 },
};
export const QUOTA = { n: 5, by: '11:00', until: '15:45' };
export const SPACING = 30 * 60e3; // one call per market per 30 minutes, across tiers
export const OFF_RULE = { minN: 15 }; // a tier switches off once it has 15+ results and a negative average R

const DONE = ['win', 'loss', 'timeout'];
const recordOk = s => (s.confWhy?.nd || 0) >= 5;

// Labels every signal with s.tier ('A' | 'B' | 'C' | null) and s.watch (paper-desk heads-up).
// syms: markets you take calls in (the quota counts only those). off: { B: true } stops a tier from
// counting or alerting; such setups keep a shadow label (s.tierOff) so the tier's record keeps updating
// and it can switch back on by itself.
export function assignTiers(sigs, { syms = null, off = {}, quota = QUOTA.n, by = QUOTA.by, until = QUOTA.until } = {}) {
  const inSyms = s => !syms || syms.includes(s.sym);
  const asc = [...sigs].sort((a, b) => a.t - b.t || (b.conf || 0) - (a.conf || 0)); // same bar: best confidence first
  const count = {}, last = {}, lastWatch = {};
  const byMin = toMin(by), untilMin = toMin(until);
  for (const s of asc) {
    s.tier = null; s.tierOff = false; s.watch = false;
    if (s.test) continue;
    const day = tradingDay(s.t), key = s.sym, spaced = !last[key] || s.t - last[key] >= SPACING;
    if (s.paper) {
      if (inSyms(s) && (s.conf || 0) >= 0.45 && (!lastWatch[key] || s.t - lastWatch[key] >= SPACING)) { s.watch = true; lastWatch[key] = s.t; }
      continue;
    }
    let t = null;
    if (s.vp || s.sc) t = 'A';
    else if (!inSyms(s) || !spaced || !(s.ev > 0) || !recordOk(s)) t = null;
    else if (s.conf >= TIERS.B.min) t = 'B';
    else if (s.conf >= TIERS.C.min) {
      const m = ny(s.t).min, n = count[day] || 0;
      if (m >= byMin && m < untilMin && n < quota) t = 'C';
    }
    if (!t) continue;
    s.tier = t;
    if (t !== 'A' && off[t]) { s.tierOff = true; continue; }
    if (inSyms(s)) count[day] = (count[day] || 0) + 1;
    last[key] = s.t;
  }
  return sigs;
}

// Running record per tier: the setups loaded now merged with the stored log.
export function tierStats(sigs, stored = {}) {
  const rows = { A: new Map(), B: new Map(), C: new Map() };
  for (const [t, m] of Object.entries(stored)) if (rows[t]) for (const [id, v] of Object.entries(m)) rows[t].set(id, { r: v[1], w: v[2] });
  for (const s of sigs) if (s.tier && DONE.includes(s.status)) rows[s.tier].set(s.id, { r: s.r, w: s.status === 'win' ? 1 : s.status === 'loss' ? 0 : 0.5 });
  const out = {};
  for (const [t, m] of Object.entries(rows)) {
    const v = [...m.values()], n = v.length, R = v.reduce((a, x) => a + x.r, 0), w = v.reduce((a, x) => a + x.w, 0);
    out[t] = { n, wr: n ? w / n : null, avg: n ? R / n : null, total: R, off: t !== 'A' && n >= OFF_RULE.minN && R / n < 0 };
  }
  return out;
}
// Adds resolved tiered setups to a stored log { tier: { id: [t, r, w] } }, keeping the last 300 per tier.
export function recordTiers(sigs, stored = {}) {
  let changed = false;
  for (const s of sigs) {
    if (!s.tier || !DONE.includes(s.status) || s.test) continue;
    const m = stored[s.tier] || (stored[s.tier] = {});
    if (m[s.id]) continue;
    m[s.id] = [s.t, +s.r.toFixed(3), s.status === 'win' ? 1 : s.status === 'loss' ? 0 : 0.5]; changed = true;
  }
  if (changed) for (const t of Object.keys(stored)) { const e = Object.entries(stored[t]); if (e.length > 300) stored[t] = Object.fromEntries(e.sort((a, b) => a[1][0] - b[1][0]).slice(-300)); }
  return changed;
}

// Score, tier, check the record, and re-tier with any tier that is switched off.
export function tierAll(sigs, { syms, stored = {}, force = {}, quota = QUOTA.n } = {}) {
  assignTiers(sigs, { syms, quota });
  const st = tierStats(sigs, stored);
  const off = { B: force.B === 'off' || (force.B !== 'on' && st.B.off), C: force.C === 'off' || (force.C !== 'on' && st.C.off) };
  if (off.B || off.C) assignTiers(sigs, { syms, off, quota });
  return { stats: st, off };
}

// Calls made today in your markets (A, B, C), for the quota meter.
export function todayCalls(sigs, syms, now = Date.now()) {
  const d = tradingDay(now);
  return sigs.filter(s => s.tier && !s.tierOff && (!syms || syms.includes(s.sym)) && tradingDay(s.t) === d);
}
export const sizeMult = s => (s?.tier && TIERS[s.tier] ? TIERS[s.tier].size : 1);
export const tierLabel = s => (s?.tier ? TIERS[s.tier].label : s?.watch ? 'Watch' : '');
