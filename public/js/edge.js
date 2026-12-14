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
export function newsWindow(events, now = Date.now(), { before = 10, after = 10 } = {}) {
  const red = events.filter(e => e.impact === 'High');
  const active = red.find(e => now >= e.t - before * 60e3 && now <= e.t + after * 60e3) || null;
  const next = red.find(e => e.t > now) || null;
  return { active, next, minsTo: next ? (next.t - now) / 60e3 : null, todays: red.filter(e => ny(e.t).date === ny(now).date) };
}
