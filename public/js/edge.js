// Live-trading helpers: data freshness, prop-eval guardrails, trade plans, "missed it" logic,
// news windows. Pure functions (no DOM) so they can be tested in Node.
import { INSTR } from './config.js';
import { ny, marketOpen, tradingDay } from './time.js';
import { calc } from './journal.js';

// ---------- data freshness ----------
// Yahoo CME bars run ~10 min behind. Age is measured from the start of the newest 5-minute bar,
// so a healthy feed reads 10-15 minutes.
export const FRESH = { warn: 17, stale: 25 };
export function freshness({ ctxs = {}, syms = ['NQ', 'ES'], now = Date.now(), mode = 'live', updated = null }) {
  const lasts = syms.map(s => ctxs[s]?.b?.at(-1)?.t).filter(Boolean);
  const any = Object.values(ctxs).map(c => c?.b?.at(-1)?.t).filter(Boolean);
  const lastT = lasts.length ? Math.min(...lasts) : any.length ? Math.max(...any) : null;
  const age = lastT ? (now - lastT) / 60e3 : null;
  const fetchAge = updated ? (now - updated) / 60e3 : null;
  let level = 'ok', why = '';
  if (mode === 'demo') { level = 'sim'; why = 'Simulated prices, not the real market'; }
  else if (!marketOpen(now)) { level = 'closed'; why = 'Futures are closed'; }
  else if (lastT == null) { level = 'stale'; why = 'No market data loaded'; }
  else if (fetchAge != null && fetchAge > 3) { level = 'stale'; why = `Data has not refreshed for ${Math.round(fetchAge)} minutes`; }
  else if (age > FRESH.stale) { level = 'stale'; why = `Prices are ${Math.round(age)} minutes old`; }
  else if (age > FRESH.warn) { level = 'warn'; why = `Prices are ${Math.round(age)} minutes old, more than usual`; }
  return { lastT, age, fetchAge, level, why, tradable: level === 'ok' || level === 'warn' };
}

// ---------- prop-firm evaluation presets ----------
// From Lucid's published rules (Tanto summary, Nov 2026). Always confirm on your Lucid dashboard.
const L = (name, size, target, mll, dll, maxMini, consistency, extra = {}) => ({ name, size, target, mll, dll, maxMini, maxMicro: maxMini * 10, consistency, eod: true, ...extra });
export const EVAL_PLANS = {
  'flex-25': L('LucidFlex 25K eval', 25000, 1250, 1000, 600, 2, 0.4),
  'flex-50': L('LucidFlex 50K eval', 50000, 3000, 2000, 1200, 4, 0.4),
  'flex-100': L('LucidFlex 100K eval', 100000, 6000, 3000, 1800, 6, 0.4),
  'flex-150': L('LucidFlex 150K eval', 150000, 9000, 4500, 2700, 10, 0.4),
  'pro-25': L('LucidPro 25K eval', 25000, 1250, 1000, 600, 2, null),
  'pro-50': L('LucidPro 50K eval', 50000, 3000, 2000, 1200, 4, null),
  'pro-100': L('LucidPro 100K eval', 100000, 6000, 3000, 1800, 6, null),
  'pro-150': L('LucidPro 150K eval', 150000, 9000, 4500, 2700, 10, null),
  'daily-50': L('LucidDaily 50K eval (EOD)', 50000, 3000, 2000, 1200, 4, 0.4),
  'daily-50-intra': L('LucidDaily 50K eval (intraday)', 50000, 3000, 2000, 1200, 4, 0.4, { eod: false }),
  custom: L('Custom', 50000, 3000, 2000, 1200, 4, 0.4),
};
export const DEFAULT_EVAL = { plan: 'flex-50', start: null, startBal: null, fees: 0, adj: 0, custom: null, lock: true, dllOn: true };
export function planOf(cfg) { return cfg.plan === 'custom' && cfg.custom ? { ...EVAL_PLANS.custom, ...cfg.custom } : EVAL_PLANS[cfg.plan] || EVAL_PLANS['flex-50']; }

export const netPnl = (t, fees = 0) => { const c = calc(t); return c.open ? null : c.pnl - fees * (+t.qty || 1); };

// Balance, end-of-day trailing floor, today's P&L and the lock state.
export function evalState(trades, cfg, rules = {}, now = Date.now()) {
  const p = planOf(cfg), start = cfg.startBal || p.size, fees = +cfg.fees || 0;
  const from = cfg.start || '0000';
  const mine = trades.filter(t => tradingDay(t.t) >= from).sort((a, b) => (a.tx || a.t) - (b.tx || b.t));
  const closed = mine.filter(t => netPnl(t, fees) != null);
  const today = tradingDay(now);
  const days = {};
  for (const t of closed) { const d = tradingDay(t.tx || t.t); days[d] = (days[d] || 0) + netPnl(t, fees); }
  const dayList = Object.keys(days).sort();
  let bal = start + (+cfg.adj || 0), peak = bal, floorLock = start + 100;
  let floor = Math.min(floorLock, peak - p.mll);
  for (const d of dayList) {
    if (d >= today) continue;
    bal += days[d];
    peak = Math.max(peak, bal);
    floor = Math.min(floorLock, Math.max(floor, peak - p.mll));
  }
  // intraday plans trail on every closed trade instead of end of day
  const dayPnl = days[today] || 0;
  if (!p.eod) { let run = bal; for (const t of closed.filter(t => tradingDay(t.tx || t.t) === today)) { run += netPnl(t, fees); peak = Math.max(peak, run); floor = Math.min(floorLock, Math.max(floor, peak - p.mll)); } }
  const balance = bal + dayPnl;
  const tradesToday = mine.filter(t => tradingDay(t.t) === today).length;
  const dllRule = cfg.dllOn === false ? Infinity : p.dll;
  const personal = rules.dailyLoss || Infinity;
  const dayLimit = Math.min(dllRule, personal);
  const room = balance - floor;
  const profit = balance - start - (+cfg.adj || 0);
  // consistency: the best day may be at most X% of total profit
  let cons = null;
  if (p.consistency) {
    const vals = dayList.map(d => days[d]), pos = vals.filter(v => v > 0);
    const total = vals.reduce((a, v) => a + v, 0), best = pos.length ? Math.max(...pos) : 0;
    const other = total - dayPnl;
    const share = total > 0 ? best / total : null;
    const capToday = other > 0 ? (p.consistency * other) / (1 - p.consistency) : 0;
    const needTotal = best > 0 ? best / p.consistency : 0;
    cons = { limit: p.consistency, best, total, share, ok: share == null || share <= p.consistency + 1e-9, capToday: Math.max(0, capToday), needTotal, bestDay: dayList.find(d => days[d] === best) || null };
  }
  let lock = null;
  if (room <= 0) lock = { why: 'Max drawdown reached', hard: true };
  else if (dayPnl <= -dayLimit) lock = { why: dayLimit === personal && personal < dllRule ? 'Your daily loss limit is hit' : 'Lucid daily loss limit is hit', hard: dayLimit !== personal };
  else if (rules.maxTrades && tradesToday >= rules.maxTrades) lock = { why: `You have taken your ${rules.maxTrades} trades for today`, hard: false };
  const warn = !lock && (dayPnl <= -0.6 * dayLimit || room < 0.25 * p.mll);
  return {
    plan: p, start, balance, profit, floor, room, dayPnl, dayLimit, dayLeft: Math.max(0, dayLimit - Math.max(0, -dayPnl)), tradesToday, lock, warn, today,
    target: p.target, toTarget: p.target - profit, passed: profit >= p.target && (!cons || cons.ok), days, dayList, cons, peak,
  };
}

// ---------- the ready-to-act plan on each alert ----------
export function sizePlan(s, { riskUsd = 250, maxMicro = 40 } = {}) {
  if (s.zPath || s.stop == null) return null;
  const i = INSTR[s.sym], pts = Math.abs(s.entry - s.stop), perMicro = pts * i.mpv, perMini = pts * i.pv;
  const micro = Math.max(0, Math.min(maxMicro, Math.floor(riskUsd / perMicro)));
  const mini = Math.floor(riskUsd / perMini);
  return { pts, perMicro, perMini, micro, mini: Math.min(mini, Math.floor(maxMicro / 10)), riskUsd: micro * perMicro, microSym: i.micro, tooBig: micro === 0 };
}
// Is it too late to take this alert? Uses the latest (delayed) price.
export function chase(s, last) {
  if (s.zPath || s.stop == null || last == null) return { state: 'ok', moveR: 0 };
  if (['win', 'loss', 'timeout', 'unfilled'].includes(s.status)) return { state: 'done', moveR: s.r ?? 0 };
  const Ld = s.dir === 'long' ? 1 : -1, risk = Math.abs(s.entry - s.stop), moveR = Ld * (last - s.entry) / risk;
  if (moveR >= 1) return { state: 'missed', moveR, msg: `Price already ran ${moveR.toFixed(1)}R past the entry. Don't chase it.` };
  if (Ld * (s.tp1 - last) <= 0) return { state: 'missed', moveR, msg: 'Price is already at TP1. Don\'t chase it.' };
  if (moveR >= 0.5) return { state: 'late', moveR, msg: `Price is ${moveR.toFixed(1)}R past the entry: only take it on a pullback.` };
  if (moveR <= -0.8) return { state: 'late', moveR, msg: 'Price is sitting near the stop: wait for it to hold.' };
  return { state: 'ok', moveR };
}
export function invalidation(s, validTo) {
  if (s.zPath) return `Exit if the spread z-score passes ±${s.zStop ?? 3.5}.`;
  const f = v => Number(v).toFixed(INSTR[s.sym].dp);
  return `${s.type === 'limit' ? `Cancel if not filled by ${validTo}, or if price reaches ${f(s.tp1)} first. ` : `Skip it if price is beyond ${f(s.entry + (s.dir === 'long' ? 1 : -1) * Math.abs(s.entry - s.stop))} when you look. `}The idea is wrong ${s.dir === 'long' ? 'below' : 'above'} ${f(s.stop)}.`;
}

// ---------- economic calendar ----------
// FOMC statement days (14:00 NY) from the Fed's 2026 calendar; the live feed covers everything else.
const FOMC = ['2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17', '2026-07-29', '2026-09-16', '2026-10-28', '2026-12-09'];
function nyTime(date, hhmm) { // date YYYY-MM-DD + HH:MM New York → epoch ms
  const guess = Date.parse(`${date}T${hhmm}:00Z`);
  for (const off of [4, 5]) { const t = guess + off * 3600e3, n = ny(t); if (n.date === date && `${String(n.hh).padStart(2, '0')}:${String(n.mm).padStart(2, '0')}` === hhmm) return t; }
  return guess + 5 * 3600e3;
}
export function fallbackEvents(now = Date.now()) {
  const out = FOMC.map(d => ({ t: nyTime(d, '14:00'), title: 'FOMC statement', impact: 'High', country: 'USD', src: 'builtin' }));
  // Non-farm payrolls: usually the first Friday of the month at 08:30
  const n = ny(now), [y, m] = n.date.split('-').map(Number);
  for (const k of [0, 1]) {
    const yy = y + Math.floor((m - 1 + k) / 12), mm = (m - 1 + k) % 12 + 1;
    for (let d = 1; d <= 7; d++) { const ds = `${yy}-${String(mm).padStart(2, '0')}-${String(d).padStart(2, '0')}`; if (new Date(ds + 'T12:00:00Z').getUTCDay() === 5) { out.push({ t: nyTime(ds, '08:30'), title: 'Non-farm payrolls (usual date)', impact: 'High', country: 'USD', src: 'builtin' }); break; } }
  }
  return out.sort((a, b) => a.t - b.t);
}
export function parseFF(list) {
  return (Array.isArray(list) ? list : []).map(e => ({ t: Date.parse(e.date), title: String(e.title || ''), impact: e.impact, country: e.country, forecast: e.forecast, previous: e.previous, src: 'feed' }))
    .filter(e => isFinite(e.t) && e.country === 'USD' && ['High', 'Medium'].includes(e.impact)).sort((a, b) => a.t - b.t);
}
export function newsWindow(events, now = Date.now(), { before = 5, after = 5 } = {}) {
  const red = events.filter(e => e.impact === 'High');
  const active = red.find(e => now >= e.t - before * 60e3 && now <= e.t + after * 60e3) || null;
  const next = red.find(e => e.t > now) || null;
  return { active, next, minsTo: next ? (next.t - now) / 60e3 : null, todays: red.filter(e => ny(e.t).date === ny(now).date) };
}

// ======================================================================
// You as the trader: tilt, edge map, "why" audit, mood and sleep
// ======================================================================
const closedOf = (trades, fees = 0) => trades.filter(t => netPnl(t, fees) != null).map(t => ({ ...t, net: netPnl(t, fees), R: calc(t).r })).sort((a, b) => (a.tx || a.t) - (b.tx || b.t));
const inSess = (t, sessions) => { const m = ny(t).min; return sessions.some(s => { const a = +s.start.slice(0, 2) * 60 + +s.start.slice(3), b = +s.end.slice(0, 2) * 60 + +s.end.slice(3); return a <= b ? m >= a && m < b : m >= a || m < b; }); };

// Revenge patterns: fast re-entry after a loss, size-up after a loss, off-session trades, loss streaks.
export function tilt(trades, { now = Date.now(), sessions = [], fees = 0, reentryMin = 10, manual = null } = {}) {
  const all = [...trades].sort((a, b) => a.t - b.t), flags = [];
  const size = t => (+t.qty || 1) * (t.micro ? INSTR[t.sym].mpv : INSTR[t.sym].pv);
  for (let k = 0; k < all.length; k++) {
    const t = all[k], prev = all.slice(0, k).filter(p => p.tx && p.tx <= t.t).sort((a, b) => b.tx - a.tx)[0];
    const pl = prev ? netPnl(prev, fees) : null;
    if (prev && pl < 0 && t.t - prev.tx < reentryMin * 60e3) flags.push({ t: t.t, id: t.id, kind: 'revenge', text: `Re-entered ${Math.max(1, Math.round((t.t - prev.tx) / 60e3))} min after a loss` });
    if (prev && pl < 0 && size(t) > size(prev) * 1.4) flags.push({ t: t.t, id: t.id, kind: 'sizeup', text: `Sized up ${(size(t) / size(prev)).toFixed(1)}× right after a loss` });
    if (sessions.length && !inSess(t.t, sessions)) flags.push({ t: t.t, id: t.id, kind: 'offsession', text: 'Traded outside your session windows' });
  }
  const today = tradingDay(now), closedToday = closedOf(all, fees).filter(t => tradingDay(t.tx || t.t) === today);
  let streak = 0; for (let k = closedToday.length - 1; k >= 0 && closedToday[k].net < 0; k--) streak++;
  const last = closedToday.at(-1);
  const todayFlags = flags.filter(f => tradingDay(f.t) === today);
  let cooldown = null;
  if (last && last.net < 0) {
    const mins = todayFlags.some(f => f.kind === 'revenge' || f.kind === 'sizeup') ? 30 : streak >= 2 ? 20 : 0;
    if (mins) { const until = (last.tx || last.t) + mins * 60e3; if (until > now) cooldown = { until, why: todayFlags.some(f => f.kind === 'revenge' || f.kind === 'sizeup') ? 'Revenge pattern after a loss' : `${streak} losses in a row` }; }
  }
  if (manual && manual.until > now && (!cooldown || manual.until > cooldown.until)) cooldown = { until: manual.until, why: manual.why || 'Cooldown you started' };
  const score = Math.min(100, todayFlags.length * 25 + Math.max(0, streak - 1) * 20);
  return { flags, todayFlags, streak, cooldown, score };
}

const bucket = (rows, key) => { const o = {}; for (const r of rows) { const k = key(r); if (k == null) continue; const b = o[k] ||= { k, n: 0, w: 0, net: 0, R: 0, nR: 0 }; b.n++; b.net += r.net; if (r.net > 0) b.w++; if (r.R != null) { b.R += r.R; b.nR++; } } return Object.values(o).map(b => ({ ...b, wr: b.w / b.n, avgR: b.nR ? b.R / b.nR : null })); };
export const EDGE_MIN = 30;
// Where you actually make money, and which hours to mute once there is enough history.
export function edgeMap(trades, { fees = 0, sessions = [] } = {}) {
  const rows = closedOf(trades, fees);
  const sessName = t => sessions.find(s => inSess(t, [s]))?.name || 'Outside sessions';
  const by = {
    hour: bucket(rows, r => String(ny(r.t).hh).padStart(2, '0') + ':00').sort((a, b) => a.k.localeCompare(b.k)),
    session: bucket(rows, r => sessName(r.t)),
    setup: bucket(rows, r => r.setup || 'own'),
    market: bucket(rows, r => r.sym),
    weekday: bucket(rows, r => ny(r.t).dow).sort((a, b) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].indexOf(a.k) - ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].indexOf(b.k)),
  };
  const ready = rows.length >= EDGE_MIN;
  const muteHours = ready ? by.hour.filter(b => b.n >= 5 && b.net < 0 && (b.avgR ?? -1) < -0.1).map(b => +b.k.slice(0, 2)) : [];
  const best = k => [...by[k]].filter(b => b.n >= 3).sort((a, b) => b.net - a.net)[0] || null;
  const worst = k => [...by[k]].filter(b => b.n >= 3).sort((a, b) => a.net - b.net)[0] || null;
  return { n: rows.length, ready, by, muteHours, best: { hour: best('hour'), setup: best('setup'), market: best('market'), session: best('session') }, worst: { hour: worst('hour'), setup: worst('setup'), market: worst('market'), session: worst('session') } };
}

// The one-line "why" behind each trade, grouped into reasons, scored by outcome.
const REASONS = [['sweep', /sweep|stop run|liquidity|grab/], ['fvg', /fvg|fair value|imbalance|gap fill/], ['structure', /mss|bos|structure|choch/], ['vwap', /vwap/], ['trend', /trend|momentum|with the (daily|htf)/], ['breakout', /break(out)?|orb|opening range/], ['pullback', /pull ?back|retest|dip/], ['reversal', /revers|fade|top|bottom|exhaust/], ['level', /level|support|resistance|pdh|pdl|high|low/], ['vp call', /\bvp\b|vivian/], ['shot caller', /shot ?caller|dominic/], ['smt', /smt|divergence/], ['news', /news|cpi|fomc|nfp|data/], ['gut feel', /feel|gut|looked good|just|bored|fomo|revenge|make (it )?back/]];
export function whyAudit(trades, fees = 0) {
  const rows = closedOf(trades, fees).filter(t => t.why);
  const tagged = rows.flatMap(r => { const w = r.why.toLowerCase(), tags = REASONS.filter(([, re]) => re.test(w)).map(([k]) => k); return (tags.length ? tags : ['other']).map(k => ({ ...r, tag: k })); });
  const list = bucket(tagged, r => r.tag).sort((a, b) => (a.avgR ?? 0) - (b.avgR ?? 0));
  return { n: rows.length, missing: closedOf(trades, fees).length - rows.length, list, liars: list.filter(b => b.n >= 3 && (b.avgR ?? 0) < 0), truthful: list.filter(b => b.n >= 3 && (b.avgR ?? 0) > 0.2) };
}

// Mood (1-5) and sleep (hours) check-ins against that day's P&L.
export function moodStats(checkins, trades, fees = 0) {
  const days = {}; for (const t of closedOf(trades, fees)) { const d = tradingDay(t.tx || t.t); days[d] = (days[d] || 0) + t.net; }
  const pts = Object.entries(checkins).filter(([d]) => days[d] != null).map(([d, c]) => ({ d, mood: +c.mood, sleep: +c.sleep, pnl: days[d] }));
  const corr = (k) => { const xs = pts.filter(p => isFinite(p[k])); if (xs.length < 5) return null; const mx = xs.reduce((a, p) => a + p[k], 0) / xs.length, my = xs.reduce((a, p) => a + p.pnl, 0) / xs.length; let sxy = 0, sxx = 0, syy = 0; for (const p of xs) { sxy += (p[k] - mx) * (p.pnl - my); sxx += (p[k] - mx) ** 2; syy += (p.pnl - my) ** 2; } return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null; };
  const grp = (k, cuts) => cuts.map(([lab, f]) => { const xs = pts.filter(p => f(p[k])); return { lab, n: xs.length, avg: xs.length ? xs.reduce((a, p) => a + p.pnl, 0) / xs.length : null }; });
  return { n: pts.length, rMood: corr('mood'), rSleep: corr('sleep'), mood: grp('mood', [['Low (1-2)', v => v <= 2], ['OK (3)', v => v === 3], ['Good (4-5)', v => v >= 4]]), sleep: grp('sleep', [['Under 6h', v => v < 6], ['6-7h', v => v >= 6 && v < 7], ['7h+', v => v >= 7]]) };
}

// Desk and session scorecard from the replayed setups (and VP calls).
export function scorecard(sigs, sessions = []) {
  const res = sigs.filter(s => ['win', 'loss', 'timeout'].includes(s.status)).map(s => ({ ...s, net: s.r, R: s.r }));
  const sess = s => s.session || 'Other';
  const rows = {};
  for (const s of res) {
    for (const key of [s.desk, s.vp ? '★vp' : null, s.sc ? '◆sc' : null, s.tier && !s.tierOff ? '●' + s.tier : null].filter(Boolean)) {
      const r = rows[key] ||= { desk: key, all: { n: 0, w: 0, R: 0 }, by: {} };
      const c = r.by[sess(s)] ||= { n: 0, w: 0, R: 0 };
      for (const x of [r.all, c]) { x.n++; x.R += s.r; if (s.status === 'win') x.w++; }
    }
  }
  return Object.values(rows).sort((a, b) => b.all.R / Math.max(1, b.all.n) - a.all.R / Math.max(1, a.all.n));
}

// ======================================================================
// Prop eval: Monte Carlo odds, consistency, payout path
// ======================================================================
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
// Bootstraps your actual R-multiples through the plan's rules. Returns pass / blow-up odds.
export function evalSim({ rs, risk, plan, start, perDay = 2, sims = 2000, maxDays = 40, seed = 7, state = null }) {
  if (!rs?.length) return null;
  const rand = rng(seed), floorLock = start + 100;
  let pass = 0, blow = 0; const daysToPass = [];
  for (let k = 0; k < sims; k++) {
    let bal = state?.balance ?? start, peak = state?.peak ?? bal, floor = state?.floor ?? Math.min(floorLock, peak - plan.mll), best = 0, total = (state?.profit ?? 0);
    const dayP = [];
    let done = false;
    for (let d = 0; d < maxDays && !done; d++) {
      let day = 0;
      for (let n = 0; n < perDay; n++) {
        const r = rs[Math.floor(rand() * rs.length)], pnl = r * risk;
        day += pnl;
        if (bal + day <= floor) { blow++; done = true; break; }
        if (-day >= plan.dll) break;
      }
      if (done) break;
      bal += day; total += day; dayP.push(day); best = Math.max(best, day);
      peak = Math.max(peak, bal); floor = Math.min(floorLock, Math.max(floor, peak - plan.mll));
      const consOk = !plan.consistency || total <= 0 || best <= plan.consistency * total;
      if (total >= plan.target && consOk) { pass++; daysToPass.push(d + 1); done = true; }
    }
  }
  daysToPass.sort((a, b) => a - b);
  return { pPass: pass / sims, pBlow: blow / sims, pOpen: 1 - (pass + blow) / sims, medDays: daysToPass.length ? daysToPass[Math.floor(daysToPass.length / 2)] : null };
}
export function bestRisk({ rs, plan, start, perDay, state, riskPerMicro = 60, maxMicro = 40 }) {
  const out = [];
  for (let n = 1; n <= maxMicro; n = n < 5 ? n + 1 : n + Math.ceil(n / 4)) {
    const risk = n * riskPerMicro; if (risk > plan.dll) break;
    const r = evalSim({ rs, risk, plan, start, perDay, state, sims: 1200 }); if (r) out.push({ micro: n, risk, ...r });
  }
  const top = [...out].sort((a, b) => b.pPass - a.pPass || a.pBlow - b.pBlow)[0] || null;
  return { grid: out, top };
}

// The road from eval pass to $5,000 in payouts (LucidFlex-style rules by default).
export const FUNDED = { flex: { minDays: 5, minDay: { 25000: 100, 50000: 150, 100000: 200, 150000: 250 }, pctOfProfit: 0.5, cap: { 25000: 1000, 50000: 2000, 100000: 2500, 150000: 3000 }, split: 0.9 },
  pro: { minDays: 3, minDay: { 25000: 0, 50000: 0, 100000: 0, 150000: 0 }, pctOfProfit: 1, cap: { 25000: 1000, 50000: 2000, 100000: 2500, 150000: 3000 }, split: 0.9 } };
export function payoutPlan({ plan, passed, paidSoFar = 0, avgWinDay, winDayRate = 0.5, goal = 5000, key = 'flex' }) {
  const f = FUNDED[key] || FUNDED.flex, size = plan.size, cap = f.cap[size] || 2000, minDay = f.minDay[size] || 150;
  if (!(avgWinDay > 0)) return null;
  const tradingDaysPerWinDay = 1 / Math.max(0.15, winDayRate);
  const steps = []; let paid = paidSoFar, day = 0;
  if (!passed) { const need = plan.target / (avgWinDay * winDayRate * 0.6); day += Math.ceil(need); steps.push({ at: day, what: 'Pass the eval', car: 'Ford Mustang' }); }
  let cycle = 0;
  while (paid < goal && cycle < 30) {
    cycle++;
    const daysCycle = Math.ceil(Math.max(f.minDays, 0) * tradingDaysPerWinDay);
    const profitCycle = Math.max(minDay * f.minDays, avgWinDay * f.minDays * 0.6);
    const gross = Math.min(cap, profitCycle * f.pctOfProfit), net = gross * f.split;
    day += daysCycle; paid += net;
    steps.push({ at: day, what: `Payout ${cycle}: about $${Math.round(net).toLocaleString()} to you`, total: paid, car: paid >= goal ? 'BMW M2 Competition' : null });
  }
  return { steps, days: day, cap, minDay, minDays: f.minDays };
}

// ======================================================================
// Market context: regime, volatility, levels, overnight inventory, cross-asset
// ======================================================================
const TREND_DESKS = ['turtle', 'trend', 'orb', 'oxford', 'intramom', 'react'], REV_DESKS = ['meanrev', 'vwap', 'pairs', 'ou'];
export const deskFamily = id => TREND_DESKS.includes(id) ? 'trend' : REV_DESKS.includes(id) ? 'reversion' : null;
// Regime at bar i, from bars up to i only: efficiency ratio of the last 3 hours and the 5-min range percentile.
export function regimeAt(b, i, look = 36) {
  if (!b || i < look + 20) return null;
  let path = 0; for (let k = i - look + 1; k <= i; k++) path += Math.abs(b[k].c - b[k - 1].c);
  const er = path ? Math.abs(b[i].c - b[i - look].c) / path : 0;
  const tr = k => b[k].h - b[k].l, win = Math.min(i, 1150), cur = []; for (let k = i - look + 1; k <= i; k++) cur.push(tr(k));
  const avgNow = cur.reduce((a, v) => a + v, 0) / cur.length;
  const hist = []; for (let k = i - win + look; k <= i; k += 6) { let s = 0; for (let j = k - look + 1; j <= k; j++) s += tr(j); hist.push(s / look); }
  const volPct = hist.length ? hist.filter(v => v <= avgNow).length / hist.length : 0.5;
  const kind = er > 0.35 ? 'trend' : volPct > 0.8 && er < 0.25 ? 'chop' : er < 0.15 && volPct < 0.7 ? 'range' : 'mixed';
  return { kind, er, volPct };
}
const ADJ = { trend: { trend: 0.04, reversion: -0.06 }, range: { trend: -0.05, reversion: 0.04 }, chop: { trend: -0.03, reversion: -0.06 }, mixed: {} };
export function regimeAdjust(s, ctx) {
  const fam = deskFamily(s.desk); if (!fam || !ctx?.b) return 0;
  const rg = regimeAt(ctx.b, s.i ?? ctx.b.length - 1); if (!rg) return 0;
  s.regime = rg.kind;
  return ADJ[rg.kind][fam] || 0;
}
// Expected daily range from implied vol (VIX / VXN) and realised ATR.
export function volForecast({ price, iv, daily = [], todayHigh, todayLow }) {
  const tr = []; for (let k = Math.max(1, daily.length - 15); k < daily.length - 1; k++) tr.push(Math.max(daily[k].h, daily[k - 1].c) - Math.min(daily[k].l, daily[k - 1].c));
  const atr = tr.length ? tr.reduce((a, v) => a + v, 0) / tr.length : null;
  const implied = iv && price ? 1.6 * price * (iv / 100) / Math.sqrt(252) : null;
  const fc = implied && atr ? (implied + atr) / 2 : implied || atr;
  const sofar = todayHigh != null ? todayHigh - todayLow : null;
  return { atr, implied, fc, sofar, used: fc && sofar != null ? sofar / fc : null, stop: fc ? fc * 0.1 : null, target: fc ? fc * 0.2 : null, ratio: implied && atr ? implied / atr : null };
}
const ROUND = { NQ: 100, ES: 25, YM: 250, RTY: 10, GC: 10, SI: 0.5, CL: 1, HG: 0.05 };
// RTH session pieces for the current trading day and the one before.
export function sessionsOf(b, now = b.at(-1)?.t) {
  const today = tradingDay(now), days = {};
  for (const x of b) { const d = tradingDay(x.t); (days[d] ||= []).push(x); }
  const keys = Object.keys(days).sort(), ti = keys.indexOf(today), prevKey = keys[ti - 1];
  const rth = arr => (arr || []).filter(x => { const m = ny(x.t).min; return m >= 570 && m < 960; });
  const on = (days[today] || []).filter(x => { const m = ny(x.t).min; return m >= 1080 || m < 570; });
  return { today: days[today] || [], prevRth: rth(days[prevKey]), todayRth: rth(days[today]), on, prevAll: days[prevKey] || [] };
}
const hi = a => Math.max(...a.map(x => x.h)), lo = a => Math.min(...a.map(x => x.l));
export function keyLevels(sym, b, daily = []) {
  if (!b?.length) return null;
  const px = b.at(-1).c, { prevRth, on, todayRth, prevAll } = sessionsOf(b);
  const L0 = [];
  const add = (name, v, w) => { if (v != null && isFinite(v)) L0.push({ name, v, w }); };
  const pr = prevRth.length ? prevRth : prevAll;
  if (pr.length) { add('Prior day high', hi(pr), 2); add('Prior day low', lo(pr), 2); add('Prior close', pr.at(-1).c, 1.5); }
  if (on.length) { add('Overnight high', hi(on), 1.5); add('Overnight low', lo(on), 1.5); }
  if (todayRth.length) add('RTH open 9:30', todayRth[0].o, 1);
  const weekStart = [...b].reverse().find((x, k, arr) => { const n = ny(x.t); return n.dow === 'Sun' && n.min >= 1080 && (k === arr.length - 1 || ny(arr[k + 1].t).dow !== 'Sun'); });
  if (weekStart) add('Weekly open', weekStart.o, 2);
  const mo = ny(b.at(-1).t).date.slice(0, 7), md = daily.find(x => ny(x.t + 12 * 3600e3).date.slice(0, 7) === mo);
  if (md) add('Monthly open', md.o, 2);
  const step = ROUND[sym] || 1;
  for (let k = -2; k <= 2; k++) add(`Round ${(Math.round(px / step) + k) * step}`, (Math.round(px / step) + k) * step, 0.5);
  // daily ATR for clustering
  const d = daily.length > 15 ? daily.slice(-15) : null;
  const atr = d ? d.slice(1).reduce((a, x, k) => a + Math.max(x.h, d[k].c) - Math.min(x.l, d[k].c), 0) / (d.length - 1) : (pr.length ? hi(pr) - lo(pr) : px * 0.01);
  const tol = atr * 0.08, sorted = [...L0].sort((a, b) => a.v - b.v), zones = [];
  for (const l of sorted) { const z = zones.at(-1); if (z && l.v - z.hi <= tol) { z.items.push(l); z.hi = l.v; } else zones.push({ lo: l.v, hi: l.v, items: [l] }); }
  for (const z of zones) { z.heat = z.items.reduce((a, l) => a + l.w, 0); z.mid = (z.lo + z.hi) / 2; z.dist = z.mid - px; }
  return { px, atr, levels: L0, zones: zones.sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist)) };
}
// Volume profile of the prior RTH session and where overnight trade sits against it.
export function inventory(b, tick) {
  const { prevRth, on, todayRth } = sessionsOf(b);
  if (prevRth.length < 20 || !on.length) return null;
  const lo0 = lo(prevRth), hi0 = hi(prevRth), bins = 40, w = (hi0 - lo0) / bins || tick, vol = new Array(bins).fill(0);
  for (const x of prevRth) { const a = Math.max(0, Math.floor((x.l - lo0) / w)), z = Math.min(bins - 1, Math.floor((x.h - lo0) / w)); for (let k = a; k <= z; k++) vol[k] += (x.v || 1) / (z - a + 1); }
  let poc = vol.indexOf(Math.max(...vol)), lo1 = poc, hi1 = poc, got = vol[poc]; const tot = vol.reduce((a, v) => a + v, 0);
  while (got < tot * 0.7 && (lo1 > 0 || hi1 < bins - 1)) { const dn = lo1 > 0 ? vol[lo1 - 1] : -1, up = hi1 < bins - 1 ? vol[hi1 + 1] : -1; if (up >= dn) got += vol[++hi1]; else got += vol[--lo1]; }
  const VAL = lo0 + lo1 * w, VAH = lo0 + (hi1 + 1) * w, POC = lo0 + (poc + 0.5) * w, settle = prevRth.at(-1).c;
  let above = 0, below = 0, onV = 0; for (const x of on) { const m = (x.h + x.l) / 2, v = x.v || 1; onV += v; if (m > settle) above += v; else below += v; }
  const px = (todayRth[0]?.o) ?? on.at(-1).c, longShare = onV ? above / onV : 0.5;
  const where = px > VAH ? 'above' : px < VAL ? 'below' : 'inside';
  const lean = longShare > 0.65 ? 'long' : longShare < 0.35 ? 'short' : 'balanced';
  const read = lean === 'long' && where === 'above' ? 'Overnight traders are net long above value. Expect an early dip as they sell inventory, then look for longs if it holds the value-area high.'
    : lean === 'short' && where === 'below' ? 'Overnight traders are net short below value. Expect an early pop as they cover, then look for shorts if it fails at the value-area low.'
    : where === 'inside' ? 'Price is inside yesterday\'s value. Balanced: fade the edges of value until one side breaks with volume.'
    : `Overnight inventory is ${lean} while price is ${where} value: mixed signal, let the first 30 minutes decide.`;
  return { VAL, VAH, POC, settle, longShare, lean, where, px, read, onHigh: hi(on), onLow: lo(on) };
}
// Cross-asset tape: change over the last hour and since the prior close.
export function tapeOf(aux) {
  const out = {};
  for (const [k, b] of Object.entries(aux || {})) {
    if (!b?.length) continue;
    const last = b.at(-1), h1 = b.find(x => x.t >= last.t - 60 * 60e3) || b[0];
    const { prevAll } = sessionsOf(b); const pc = prevAll.at(-1)?.c ?? b[0].c;
    out[k] = { last: last.c, ch1h: last.c - h1.c, pc1h: (last.c - h1.c) / h1.c, chDay: last.c - pc, pcDay: (last.c - pc) / pc, t: last.t };
  }
  return out;
}
// Does the macro flow fight this setup? Index longs dislike rising yields, a rising dollar and rising VIX.
export function macroConflict(s, tape) {
  if (!tape) return [];
  const L = s.dir === 'long' ? 1 : -1, out = [];
  const idx = ['NQ', 'ES', 'YM', 'RTY'].includes(s.sym), metal = ['GC', 'SI'].includes(s.sym);
  const y = tape.TNX, d = tape.DXY, v = s.sym === 'NQ' ? (tape.VXN || tape.VIX) : tape.VIX;
  if (idx && y && L * y.ch1h > 0.03) out.push(`10Y yield ${y.ch1h > 0 ? 'up' : 'down'} ${Math.abs(y.ch1h * 100).toFixed(0)}bp in the last hour`);
  if ((idx || metal) && d && L * d.pc1h > 0.0015) out.push(`Dollar ${d.pc1h > 0 ? 'up' : 'down'} ${Math.abs(d.pc1h * 100).toFixed(2)}% in the last hour`);
  if (idx && v && L * v.pc1h > 0.04) out.push(`${s.sym === 'NQ' && tape.VXN ? 'VXN' : 'VIX'} ${v.pc1h > 0 ? 'up' : 'down'} ${Math.abs(v.pc1h * 100).toFixed(0)}% in the last hour`);
  return out;
}

// ======================================================================
// Weekly board meeting and the plain-English analyst
// ======================================================================
export function weeklyReport({ sigs = [], trades = [], deskName = id => id, now = Date.now(), fees = 0, sessions = [] }) {
  const from = now - 7 * 86400e3;
  const wk = sigs.filter(s => s.t >= from && ['win', 'loss', 'timeout'].includes(s.status));
  const desks = scorecard(wk).filter(r => !r.desk.startsWith('★') && !r.desk.startsWith('◆') && !r.desk.startsWith('●') && r.all.n >= 3).map(r => ({ id: r.desk, name: deskName(r.desk), n: r.all.n, wr: r.all.w / r.all.n, avgR: r.all.R / r.all.n }));
  const worked = desks.filter(d => d.avgR > 0).slice(0, 3), cut = [...desks].reverse().filter(d => d.avgR < 0).slice(0, 3);
  const vp = wk.filter(s => s.vp), vpW = vp.filter(s => s.status === 'win').length;
  const mine = closedOf(trades.filter(t => t.t >= from), fees);
  const net = mine.reduce((a, t) => a + t.net, 0), wr = mine.length ? mine.filter(t => t.net > 0).length / mine.length : null;
  const em = edgeMap(trades.filter(t => t.t >= now - 30 * 86400e3), { fees, sessions }), tl = tilt(trades.filter(t => t.t >= from), { now, sessions, fees });
  const flagCount = {}; for (const f of tl.flags) flagCount[f.kind] = (flagCount[f.kind] || 0) + 1;
  const topFlag = Object.entries(flagCount).sort((a, b) => b[1] - a[1])[0];
  const focusDesk = worked[0], bestMkt = em.best.market, bestSess = em.best.session;
  const focus = `${bestMkt ? bestMkt.k : 'NQ'}${bestSess ? ' in the ' + bestSess.k : ''}${focusDesk ? `, leaning on ${focusDesk.name}` : ''}`;
  const rule = topFlag ? { revenge: 'After any loss, step away for 15 minutes before the next trade.', sizeup: 'Same size after a loss. Never more.', offsession: 'Trade only inside your session windows.' }[topFlag[0]] : cut[0] ? `Ignore ${cut[0].name} alerts this week.` : 'Keep doing exactly what you did.';
  return { at: now, week: ny(now).date, desks, worked, cut, vp: { n: vp.length, wr: vp.length ? vpW / vp.length : null, R: vp.reduce((a, s) => a + s.r, 0) }, mine: { n: mine.length, net, wr }, flags: flagCount, focus, rule };
}
// Answers "why did the VP pass on ES at 9:45?" from the desks' own numbers.
export function explain(q, { sigs = [], deskName = id => id, analyst = id => id, now = Date.now(), dateOf = t => ny(t).date }) {
  const s0 = q.toUpperCase(), sym = ['NQ', 'ES', 'YM', 'RTY', 'GC', 'SI', 'CL', 'HG'].find(x => new RegExp(`\\b${x}\\b`).test(s0));
  const tm = q.match(/(\d{1,2})[:.](\d{2})/);
  let cand = sigs.filter(s => !sym || s.sym === sym);
  cand.sort((a, b) => b.t - a.t);
  if (tm) { let hh = +tm[1]; const mm = +tm[2]; if (/pm/i.test(q) && hh < 12) hh += 12; const target = hh * 60 + mm; const near = cand.filter(s => Math.abs(ny(s.t).min - target) <= 20); const lastDay = near[0] ? dateOf(near[0].t) : null; cand = near.filter(s => dateOf(s.t) === lastDay).sort((a, b) => Math.abs(ny(a.t).min - target) - Math.abs(ny(b.t).min - target)); }
  const want = /dominic|shot ?caller/i.test(q) ? 'sc' : /\bcall/i.test(q) || (/\bvp\b|vivian/i.test(q) && !/pass/i.test(q)) ? 'vp' : null;
  if (want) { const hit = cand.filter(s => s[want]); if (hit.length) cand = [...hit, ...cand.filter(s => !s[want])]; }
  else if (/pass/i.test(q)) { const p = cand.filter(s => !s.vp); if (p.length) cand = [...p, ...cand.filter(s => s.vp)]; }
  if (!cand.length) return { text: `I couldn't find a setup${sym ? ' on ' + sym : ''}${tm ? ' near ' + tm[0] : ''} in the last five days of data. Try a market and a time, like "why did the VP pass on ES at 9:45?"`, sigs: [] };
  const s = cand[0], w = s.confWhy || {};
  const why = s.vp ? `Vivian called it: ${Math.round(s.conf * 100)}% confidence and expected value ${s.ev >= 0 ? '+' : ''}${s.ev.toFixed(2)}R.`
    : s.vpDup ? 'Vivian already had a call on this market in the last 30 minutes, and she makes one call per market per half hour.'
    : s.ev <= 0 ? `Expected value was negative (${s.ev.toFixed(2)}R): at ${Math.round(s.conf * 100)}% the reward to TP1 didn't pay for the misses.`
    : (w.nd || 0) < 5 ? `${analyst(s.desk)}'s desk had only ${w.nd || 0} finished setups before this one, and she needs five.`
    : `Confidence was ${Math.round(s.conf * 100)}%, under her 60% bar.`;
  const parts = [`${s.sym} ${s.dir} from ${analyst(s.desk)} (${deskName(s.desk)}) at ${String(ny(s.t).hh).padStart(2, '0')}:${String(ny(s.t).mm).padStart(2, '0')}.`, why,
    w.nd != null ? `The desk's record before it: ${w.nd} finished setups, ${w.deskRate == null ? '—' : Math.round(w.deskRate * 100) + '%'} hit TP1; ${w.n} on ${s.sym}${w.rate == null ? '' : ' at ' + Math.round(w.rate * 100) + '%'}.` : '',
    w.agree || w.against ? `${w.agree || 0} desk(s) agreed and ${w.against || 0} disagreed within 30 minutes.` : '',
    s.regime ? `Regime at the time: ${s.regime} day${s.regimeAdj ? `, which moved confidence ${s.regimeAdj > 0 ? 'up' : 'down'} ${Math.round(Math.abs(s.regimeAdj) * 100)} points` : ''}.` : '',
    `Outcome: ${{ win: 'hit TP1', loss: 'stopped out', timeout: 'timed out', unfilled: 'never filled', pending: 'waiting for a fill', open: 'still in play' }[s.status] || s.status}${s.r != null && ['win', 'loss', 'timeout'].includes(s.status) ? ` (${s.r >= 0 ? '+' : ''}${s.r.toFixed(2)}R)` : ''}.`];
  return { text: parts.filter(Boolean).join(' '), sigs: cand.slice(0, 3) };
}

// Short reference printed on every phone push, so the page and the background scanner never send the same call twice.
export const alertRef = id => 'ref ' + [...String(id)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36);
