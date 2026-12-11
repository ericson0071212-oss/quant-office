// Trade journal: P&L, R, matching to desk setups, and the rights-and-wrongs review.
// Pure functions so they can be tested in Node.
import { INSTR, INSTRUMENTS, DESKS } from './config.js';
import { ny, sessionAt, hhmm } from './time.js';

const MICRO = Object.fromEntries(INSTRUMENTS.map(i => [i.micro, i.sym]));
export const DEFAULT_RULES = { risk: 250, dailyLoss: 500, maxTrades: 3, minRR: 1.5 };
const deskName = id => DESKS.find(d => d.id === id)?.name || id;

export function pointValue(t) { const i = INSTR[t.sym]; return t.micro ? i.mpv : i.pv; }
export function calc(t) {
  const L = t.dir === 'long' ? 1 : -1, pv = pointValue(t), q = +t.qty || 1;
  const risk = t.stop != null && t.stop !== '' ? Math.abs(t.entry - t.stop) : null;
  const open = t.exit == null || t.exit === '';
  const pts = open ? null : L * (t.exit - t.entry);
  return {
    open, pts, pnl: open ? null : pts * pv * q, r: open || !risk ? null : pts / risk,
    riskUsd: risk ? risk * pv * q : null, rr: risk && t.target ? Math.abs(t.target - t.entry) / risk : null,
  };
}

// Find the desk setup this trade most likely followed.
export function matchSignal(t, sigs) {
  let best = null;
  for (const s of sigs) {
    if (s.sym !== t.sym || s.dir !== t.dir) continue;
    const dt = t.t - s.t;
    if (dt < -10 * 60e3 || dt > 60 * 60e3) continue;
    const risk = s.zPath ? Math.abs(s.entry) * 0.002 : Math.abs(s.entry - s.stop);
    if (Math.abs(t.entry - s.entry) > 1.5 * risk) continue;
    const score = (s.vp ? 3 : 0) + (s.sc ? 2 : 0) + s.conf - Math.abs(dt) / 3600e3;
    if (!best || score > best.score) best = { score, s };
  }
  return best?.s || null;
}

// Max adverse / favourable excursion in R from 5-minute bars between entry and exit.
export function excursion(t, bars) {
  const c = calc(t), risk = t.stop ? Math.abs(t.entry - t.stop) : null;
  if (!bars?.length || !risk || c.open) return null;
  const end = t.tx || t.t + 60 * 60e3;
  if (t.t < bars[0].t || t.t > bars.at(-1).t + 5 * 60e3) return null;
  const at = bars.find(b => b.t + 5 * 60e3 > t.t);
  if (!at || t.entry < at.l - 3 * risk || t.entry > at.h + 3 * risk) return null; // entry doesn't match the loaded prices
  let mae = 0, mfe = 0, n = 0;
  for (const b of bars) {
    if (b.t + 5 * 60e3 <= t.t || b.t > end) continue;
    n++;
    const fav = t.dir === 'long' ? b.h - t.entry : t.entry - b.l, adv = t.dir === 'long' ? t.entry - b.l : b.h - t.entry;
    mfe = Math.max(mfe, fav / risk); mae = Math.max(mae, adv / risk);
  }
  return n ? { mae, mfe, n } : null;
}

const tag = (ok, title, detail) => ({ ok, title, detail });
// ok: true = right, false = wrong, 'warn' = worth a look, null = info
export function review(t, ctx) {
  const { trades = [], sigs = [], bars = null, focus = null, sessions = [], rules = DEFAULT_RULES, loaded = true } = ctx;
  const c = calc(t), out = [], i = INSTR[t.sym], tick = i.tick, f = v => Number(v).toFixed(i.dp), pv = pointValue(t), q = +t.qty || 1;
  const L = t.dir === 'long' ? 1 : -1, day = ny(t.t).date;
  // 1. stop
  if (!t.stop) out.push(tag(false, 'No stop logged', 'Every trade needs a stop decided before entry. Without one there is no R, and one bad trade can end an eval.'));
  else out.push(tag(true, 'Stop placed before entry', `Stop at ${f(t.stop)}, ${(Math.abs(t.entry - t.stop) / tick).toFixed(0)} ticks of risk.`));
  // 2. size
  if (c.riskUsd != null) {
    if (c.riskUsd > rules.risk * 1.05) out.push(tag(false, 'Risked more than your plan', `$${c.riskUsd.toFixed(0)} at risk vs your $${rules.risk} limit. Size down to ${Math.max(1, Math.floor(rules.risk / (Math.abs(t.entry - t.stop) * pv)))} contract(s).`));
    else out.push(tag(true, 'Size inside your risk limit', `$${c.riskUsd.toFixed(0)} at risk of your $${rules.risk} limit.`));
  }
  // 3. planned reward
  if (c.rr != null) {
    if (c.rr >= rules.minRR) out.push(tag(true, `Planned ${c.rr.toFixed(1)}R target`, `Target ${f(t.target)} pays at least ${rules.minRR}R.`));
    else out.push(tag('warn', `Target only ${c.rr.toFixed(1)}R`, `Below your ${rules.minRR}R minimum. Win rate has to be very high for this to pay.`));
  }
  // 4. session window
  const ses = sessionAt(t.t, sessions);
  if (ses) out.push(tag(true, `Taken in the ${ses.name} window`, 'That is when the desks are hunting and liquidity is best.'));
  else out.push(tag('warn', 'Outside the session windows', `Entered at ${hhmm(t.t)} NY, outside Asia, London and New York opens. Fewer desk setups back trades here.`));
  // 5. backed by a desk
  const m = loaded ? matchSignal(t, sigs) : null;
  if (!loaded) out.push(tag(null, 'Too old to match', 'This trade is older than the 5 days of bars loaded, so it can\'t be matched to a desk setup.'));
  else if (m?.vp) out.push(tag(true, 'Followed a VP call', `${deskName(m.desk)} ${m.sym} ${m.dir} at ${f(m.entry)}, ${Math.round(m.conf * 100)}% confidence.`));
  else if (m?.sc) out.push(tag(true, 'Followed a Shot Caller call', `${deskName(m.desk)} at ${f(m.entry)}, ${Math.round(m.conf * 100)}% confidence.`));
  else if (m) out.push(tag('warn', `Matched a ${Math.round(m.conf * 100)}% desk setup`, `${deskName(m.desk)} flagged it, but the VP passed (under 60%).`));
  else if (t.setup && t.setup !== 'own') out.push(tag('warn', 'No matching setup in the data', `You tagged ${deskName(t.setup)}, but no setup from it lines up with this entry and time.`));
  else out.push(tag(false, 'No desk saw this trade', 'None of the 18 desks had a setup here. Was it in your plan, or an impulse?'));
  if (loaded) {
    const opp = sigs.find(s => s.sym === t.sym && s.dir !== t.dir && (s.vp || s.sc) && t.t - s.t >= 0 && t.t - s.t < 30 * 60e3);
    if (opp) out.push(tag(false, 'Traded against a live call', `${opp.vp ? 'The VP' : 'The Shot Caller'} called ${opp.sym} ${opp.dir} at ${hhmm(opp.t)}; you went ${t.dir}.`));
  }
  // 6. focus
  if (focus && focus.markets?.length) {
    const okM = focus.markets.includes(t.sym), okB = !focus.bias || focus.bias === 'both' || focus.bias === t.dir;
    if (okM && okB) out.push(tag(true, 'On the session focus', `${t.sym} ${t.dir} fits the plan you set with the CEO.`));
    else out.push(tag(false, 'Off the session focus', `The plan was ${focus.markets.join(', ')}${focus.bias && focus.bias !== 'both' ? ' ' + focus.bias + ' only' : ''}. This was ${t.sym} ${t.dir}.`));
  }
  // 7. stop respected / exit quality
  if (!c.open && t.stop) {
    const past = L * (t.stop - t.exit);
    if (past > 2 * tick) out.push(tag(false, 'Held past the stop', `Exit ${f(t.exit)} was ${(past / tick).toFixed(0)} ticks beyond the stop, $${(past * pv * q).toFixed(0)} more than planned. Let the stop do its job.`));
    else if (c.r <= -0.9) out.push(tag(true, 'Took the planned loss', 'A clean −1R is a good loss. That is the system working.'));
  }
  const ex = excursion(t, bars);
  if (ex) {
    if (!c.open && c.r > 0 && c.r < 1 && ex.mfe >= 1.5) out.push(tag('warn', 'Cut a winner early', `Price reached +${ex.mfe.toFixed(1)}R while you were in, but you took ${c.r.toFixed(2)}R.`));
    if (t.target && !c.open && L * (t.exit - t.target) >= -tick) out.push(tag(true, 'Hit your target', 'You let the trade reach the plan.'));
    if (ex.mae < 0.3) out.push(tag(true, 'Sharp entry', `It never went more than ${ex.mae.toFixed(2)}R against you.`));
    else if (ex.mae > 0.9 && c.r > 0) out.push(tag('warn', 'Survived a near-stop', `It came within ${((1 - ex.mae) * 100).toFixed(0)}% of your stop first. Entry timing could be better.`));
  }
  // 8. day context: revenge, overtrading, daily loss
  const same = trades.filter(x => x.id !== t.id && ny(x.t).date === day && x.t < t.t).sort((a, b) => a.t - b.t);
  const prev = same.at(-1), pc = prev && calc(prev);
  if (prev && pc.pnl < 0 && t.t - (prev.tx || prev.t) < 15 * 60e3) out.push(tag(false, 'Possible revenge trade', `Entered ${Math.round((t.t - (prev.tx || prev.t)) / 60e3)} min after a losing ${prev.sym} trade.`));
  const n = same.length + 1, maxT = focus?.maxTrades || rules.maxTrades;
  if (n > maxT) out.push(tag(false, 'Over the trade limit', `Trade ${n} of the day; the plan allows ${maxT}.`));
  const losses = same.filter(x => calc(x).pnl < 0).length;
  if (losses >= 2) out.push(tag(false, 'Broke the two-loss rule', 'Two losses already that day. The rule is to stop and come back next session.'));
  const dayPnl = same.reduce((a, x) => a + (calc(x).pnl || 0), 0);
  if (dayPnl <= -rules.dailyLoss) out.push(tag(false, 'Past the daily loss limit', `Already down $${(-dayPnl).toFixed(0)} that day before this trade.`));
  // 9. head
  const emo = t.emotions || [];
  if (emo.some(e => ['FOMO', 'Revenge', 'Bored', 'Rushed'].includes(e))) out.push(tag(false, `You felt ${emo.filter(e => ['FOMO', 'Revenge', 'Bored', 'Rushed'].includes(e)).join(', ')}`, 'Trades from these states are where most avoidable losses come from.'));
  if (emo.some(e => ['Patient', 'Planned', 'Calm'].includes(e))) out.push(tag(true, `You were ${emo.filter(e => ['Patient', 'Planned', 'Calm'].includes(e)).join(', ').toLowerCase()}`, 'That mindset is what to repeat.'));
  const rights = out.filter(x => x.ok === true).length, wrongs = out.filter(x => x.ok === false).length, warns = out.filter(x => x.ok === 'warn').length;
  const score = rights / Math.max(1, rights + wrongs * 1.5 + warns * 0.5);
  const grade = wrongs === 0 && warns === 0 ? 'A' : score >= 0.75 ? 'B' : score >= 0.55 ? 'C' : score >= 0.4 ? 'D' : 'F';
  return { items: out, match: m, ex, grade, rights, wrongs, warns, c };
}

export function stats(trades) {
  const done = trades.filter(t => !calc(t).open).sort((a, b) => a.t - b.t);
  const pn = done.map(t => calc(t).pnl), rs = done.map(t => calc(t).r).filter(r => r != null);
  const wins = pn.filter(p => p > 0), losses = pn.filter(p => p < 0);
  let eq = 0, peak = 0, dd = 0; const curve = [0];
  for (const p of pn) { eq += p; peak = Math.max(peak, eq); dd = Math.min(dd, eq - peak); curve.push(eq); }
  const by = key => {
    const m = {};
    for (const t of done) { const k = key(t); (m[k] ||= { n: 0, w: 0, pnl: 0, r: 0 }); const c = calc(t); m[k].n++; m[k].pnl += c.pnl; m[k].r += c.r || 0; if (c.pnl > 0) m[k].w++; }
    return m;
  };
  return {
    n: done.length, open: trades.length - done.length, wr: done.length ? wins.length / done.length : null,
    net: eq, avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    pf: losses.length ? wins.reduce((a, b) => a + b, 0) / -losses.reduce((a, b) => a + b, 0) : wins.length ? Infinity : null,
    best: pn.length ? Math.max(...pn) : null, worst: pn.length ? Math.min(...pn) : null, maxDD: dd, curve,
    bySym: by(t => t.sym), bySetup: by(t => t.setup || 'own'), byDay: by(t => ny(t.t).date),
  };
}

// "long 2 MNQ 25800 stop 25780 target 25840 exit 25835"
export function parseQuick(text, now = Date.now()) {
  const raw = ' ' + text.toLowerCase().replace(/,/g, '') + ' ';
  const tm = raw.match(/\b(\d{1,2}):(\d{2})\b/);
  const s = raw.replace(/(?:\bat\s*)?\b\d{1,2}:\d{2}\s*(?:am|pm)?/g, ' ');
  const dir = /\b(long|buy|bought)\b/.test(s) ? 'long' : /\b(short|sell|sold)\b/.test(s) ? 'short' : null;
  let sym = null, micro = false;
  for (const [mc, base] of Object.entries(MICRO)) if (new RegExp(`\\b${mc.toLowerCase()}\\b`).test(s)) { sym = base; micro = true; }
  if (!sym) for (const i of INSTRUMENTS) if (new RegExp(`\\b${i.sym.toLowerCase()}\\b`).test(s)) sym = i.sym;
  if (!sym) { if (/\b(nas|nasdaq)\b/.test(s)) sym = 'NQ'; else if (/\b(spx|spy|s&p|sp)\b/.test(s)) sym = 'ES'; else if (/\bgold\b/.test(s)) sym = 'GC'; else if (/\bsilver\b/.test(s)) sym = 'SI'; }
  const num = re => { const m = s.match(re); return m ? parseFloat(m[1]) : null; };
  const qty = num(/\b(\d{1,3})\s*(?:x\s*)?(?:contracts?|cons?|lots?|m?nq|m?es|mgc|gc|sil|si|mym|ym|m2k|rty|mcl|cl|mhg|hg)\b/) || num(/\bx\s*(\d{1,3})\b/) || 1;
  const stop = num(/\b(?:stop|sl|stop loss)\s*(?:at|@)?\s*(\d+(?:\.\d+)?)/);
  const target = num(/\b(?:target|tp|tp1)\s*(?:at|@)?\s*(\d+(?:\.\d+)?)/);
  const exit = num(/\b(?:exit(?:ed)?|out|closed?|sold at|covered)\s*(?:at|@)?\s*(\d+(?:\.\d+)?)/);
  let entry = num(/(?:\bat|@|\bentry|\bin)\s*(\d{2,}(?:\.\d+)?)/);
  if (entry == null) { const all = [...s.matchAll(/\b(\d{2,}(?:\.\d+)?)\b/g)].map(m => parseFloat(m[1])).filter(v => v !== qty && v !== stop && v !== target && v !== exit); entry = all[0] ?? null; }
  let t = now;
  if (tm) { const n = ny(now); t = now - ((n.hh - +tm[1]) * 60 + (n.mm - +tm[2])) * 60e3; }
  if (!dir || !sym || entry == null) return { ok: false, missing: [!dir && 'long or short', !sym && 'market', entry == null && 'entry price'].filter(Boolean) };
  return { ok: true, trade: { dir, sym, micro, qty, entry, stop, target, exit, t, tx: exit != null ? now : null } };
}
