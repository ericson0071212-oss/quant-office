// Desk performance: paper trading for new desks (48), the weekly strategy tournament (42),
// the walk-forward check for decaying edges (43), Bayesian win-rate estimates (58),
// and the context tilts that new desks feed into confidence (daily bias, VIX curve, opex, copper/gold).
import { DESKS, NEW_DESK_DATE } from './config.js';
import { ny } from './time.js';
import { vixSeries, cugoldBias, opexInfo } from './qdesks.js';
import { prep } from './ict.js';

let A = null, C = { sigs: [], info: {}, league: null };
export function initLeague(api) { A = api; }
// Call once per refresh, before scoring: memoises modes and the league table for this round.
export function prime(sigs) { C = { sigs, info: {}, league: null }; recordSignals(sigs); }
const byId = Object.fromEntries(DESKS.map(d => [d.id, d]));
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => (x == null || !isFinite(x) ? '—' : Math.round(x * 100) + '%');
const rTxt = r => (r == null || !isFinite(r) ? '—' : (r >= 0 ? '+' : '') + r.toFixed(2) + 'R');
const DONE = ['win', 'loss', 'timeout'];
export const PAPER_DAYS = 14;
export const REPLAY_MIN = 8;
// Positive replay: at least 8 finished setups with a positive average R.
export const replayOk = h => h.n >= REPLAY_MIN && h.avg > 0;
export const replaySummary = (sigs, id) => summary(sigs.filter(s => s.desk === id && DONE.includes(s.status) && !s.test).map(s => ({ r: s.r, w: s.status === 'win' ? 1 : s.status === 'loss' ? 0 : 0.5 })));
const dayMs = 86400e3;
const today = () => ny(Date.now()).date;
const daysSince = date => Math.floor((Date.parse(today() + 'T12:00:00Z') - Date.parse(date + 'T12:00:00Z')) / dayMs);

// ---------- desk log: every resolved setup we have seen, kept across sessions ----------
let LOG = null;
function log() { return LOG || (LOG = A?.store.get('deskLog', {}) || {}); }
export function recordSignals(sigs) {
  if (!A) return;
  const L = log(); let changed = false;
  for (const s of sigs) {
    if (!DONE.includes(s.status) || s.test) continue;
    const d = L[s.desk] || (L[s.desk] = {});
    if (d[s.id]) continue;
    d[s.id] = [s.t, +s.r.toFixed(3), s.status === 'win' ? 1 : s.status === 'loss' ? 0 : 0.5, s.sym]; changed = true;
  }
  if (!changed) return;
  for (const id of Object.keys(L)) { const e = Object.entries(L[id]); if (e.length > 160) L[id] = Object.fromEntries(e.sort((a, b) => a[1][0] - b[1][0]).slice(-160)); }
  A.store.set('deskLog', L);
}
// History for a desk: the stored log merged with what is loaded now.
export function history(id, sigs = C.sigs) {
  const m = new Map(Object.entries(log()[id] || {}).map(([k, v]) => [k, { t: v[0], r: v[1], w: v[2], sym: v[3] }]));
  for (const s of sigs) if (s.desk === id && DONE.includes(s.status) && !s.test) m.set(s.id, { t: s.t, r: s.r, w: s.status === 'win' ? 1 : s.status === 'loss' ? 0 : 0.5, sym: s.sym });
  return [...m.values()].sort((a, b) => a.t - b.t);
}
const summary = h => { const n = h.length, w = h.reduce((a, x) => a + x.w, 0), r = h.reduce((a, x) => a + x.r, 0); return { n, wr: n ? w / n : null, avg: n ? r / n : null, total: r, w }; };

// ---------- 58. Bayesian win rate: Beta prior (40%, weight 6) updated by every result ----------
export function bayes(h) {
  const w = h.reduce((a, x) => a + x.w, 0), n = h.length, a = 2.4 + w, b = 3.6 + (n - w);
  const m = a / (a + b), v = (a * b) / ((a + b) ** 2 * (a + b + 1)), sd = Math.sqrt(v);
  return { mean: m, lo: Math.max(0, m - 1.2816 * sd), hi: Math.min(1, m + 1.2816 * sd), n };
}

// ---------- 48. Paper trading ----------
function paperStart(id) { return A?.store.get('paperStart', {})[id] || NEW_DESK_DATE; }
export function paperInfo(id) { return C.info[id] || (C.info[id] = paperInfo0(id)); }
function paperInfo0(id) {
  const d = byId[id], o = A?.store.get('deskMode', {})[id];
  const start = paperStart(id), age = daysSince(start), left = Math.max(0, PAPER_DAYS - age);
  const fwd = summary(history(id).filter(x => ny(x.t).date >= start));
  if (o === 'live') return { mode: 'live', manual: true, start, age, left, fwd };
  if (o === 'paper') return { mode: 'paper', manual: true, start, age, left, fwd };
  if (d?.needsFlow && !A?.flowLive?.()) return { mode: 'paper', flow: true, start, age, left, fwd, verdict: 'needs a real-time tick feed' };
  if (!d?.paper) return { mode: 'live', start, age, left: 0, fwd };
  if (left > 0) {
    // Callouts plan: a new desk whose replay is already positive goes live now instead of waiting two weeks.
    const rep = summary(history(id));
    if (replayOk(rep)) return { mode: 'live', early: true, start, age, left, fwd, rep, verdict: `went live early: replay ${rep.n} setups, ${rep.avg >= 0 ? '+' : ''}${rep.avg.toFixed(2)}R average` };
    return { mode: 'paper', start, age, left, fwd, rep, verdict: rep.n < REPLAY_MIN ? 'not enough replayed setups to go live early (watch alerts only)' : 'replay is negative, staying on paper (watch alerts only)' };
  }
  const ok = fwd.n >= 8 && fwd.avg > 0;
  return { mode: ok ? 'live' : 'paper', auto: true, start, age, left: 0, fwd, verdict: ok ? 'passed its two-week forward test' : fwd.n < 8 ? 'not enough trades yet to go live' : 'forward test was negative, staying on paper' };
}
export const isLive = id => paperInfo(id).mode === 'live' && !benched(id);
export const isPaper = id => paperInfo(id).mode === 'paper';
export function setMode(id, mode) {
  C.info = {};
  const m = A.store.get('deskMode', {}); m[id] = mode; A.store.set('deskMode', m);
  if (mode === 'paper') { const p = A.store.get('paperStart', {}); p[id] = today(); A.store.set('paperStart', p); }
}

// ---------- 42. Strategy tournament ----------
export function weekKey(t) { const n = ny(t), wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(n.dow); return new Date(Date.parse(n.date + 'T12:00:00Z') - wd * dayMs).toISOString().slice(0, 10); }
export function standings(week, sigs) {
  const rows = [];
  for (const d of DESKS) {
    const h = history(d.id, sigs).filter(x => weekKey(x.t) === week), s = summary(h);
    rows.push({ d, ...s, paper: isPaperRaw(d.id) });
  }
  return rows.sort((a, b) => (b.n >= 3) - (a.n >= 3) || b.total - a.total);
}
const isPaperRaw = id => paperInfo(id).mode === 'paper';
// Last week's final table decides this week's bench and promotion (live desks with 3+ results only).
export function leagueState() { return C.league || (C.league = leagueState0()); }
function leagueState0() {
  if (!A) return { best: null, worst: null };
  const wk = weekKey(Date.now()), prev = weekKey(Date.now() - 7 * dayMs), st = A.store.get('league', null);
  if (st?.week === wk) return st;
  const table = standings(prev).filter(r => !r.paper && r.n >= 3);
  const out = { week: wk, from: prev, best: table[0]?.d.id || null, worst: table.length >= 4 ? table.at(-1).d.id : null, bestR: table[0]?.total, worstR: table.at(-1)?.total };
  if (table.length) A.store.set('league', out);
  return out;
}
export const benched = id => { const o = C.bench || (C.bench = A?.store.get('benchOverride', {}) || {}); const ls = leagueState(); return !o[ls.week + ':' + id] && ls.worst === id; };
export const promoted = id => leagueState().best === id;

// ---------- context tilts from the new desks (added to the regime adjustment) ----------
const EQ = ['NQ', 'ES', 'YM', 'RTY'], TREND = ['turtle', 'trend', 'orb', 'oxford', 'intramom', 'react', 'donchian', 'keltner', 'nr7', 'heikin', 'ib', 'drive', 'power', 'kalman', 'nqes'], REV = ['meanrev', 'vwap', 'pairs', 'ou', 'gapfill', 'lunch', 'avwap', 'opex', 'gsr', 'ldnclose'];
export function contextAdjust(s, ctxs, aux) {
  let a = 0; const why = [];
  const L = s.dir === 'long' ? 1 : -1, d = byId[s.desk];
  if (promoted(s.desk)) { a += 0.04; why.push('league leader last week'); }
  if (EQ.includes(s.sym)) {
    const R = vixSeries(aux); const r = R?.get(s.t);
    if (r != null && r >= 1) { a += L > 0 ? -0.04 : 0.02; why.push('VIX curve inverted'); }
    const cg = cugoldBias(ctxs.HG, ctxs.GC, ny(s.t).date);
    if (cg?.bias && ['NQ', 'ES'].includes(s.sym) && s.desk !== 'cugold') { a += cg.bias === L ? 0.02 : -0.02; why.push(`copper/gold ${cg.bias > 0 ? 'risk-on' : 'risk-off'}`); }
    if (opexInfo(ny(s.t).date).pin) { if (REV.includes(s.desk)) { a += 0.03; why.push('opex pin day'); } else if (TREND.includes(s.desk)) { a -= 0.03; why.push('opex pin day'); } }
  }
  if (d?.floor === 'ict' && s.desk !== 'bias' && ctxs[s.sym]) {
    try { const b = prep(ctxs[s.sym]).bias(s.i); if (b) { a += b === L ? 0.03 : -0.04; why.push(b === L ? 'with the daily bias' : 'against the daily bias'); } } catch {}
  }
  s.ctxWhy = why;
  return a;
}

// ---------- 43. Walk-forward: earlier vs recent results, monthly snapshots ----------
export function walkForward(sigs) {
  const out = [];
  for (const d of DESKS) {
    const h = history(d.id, sigs); if (!h.length) { out.push({ d, n: 0 }); continue; }
    const cut = h[0].t + (h.at(-1).t - h[0].t) * 0.6, early = summary(h.filter(x => x.t <= cut)), late = summary(h.filter(x => x.t > cut));
    let verdict = 'too few trades';
    if (early.n >= 6 && late.n >= 4) {
      const drop = early.wr - late.wr;
      verdict = drop > 0.15 && late.avg < 0 ? 'decaying' : drop < -0.1 && late.avg > 0 ? 'improving' : late.avg < 0 && early.avg < 0 ? 'no edge' : 'holding';
    }
    out.push({ d, n: h.length, early, late, verdict, bayes: bayes(h), from: h[0].t, to: h.at(-1).t });
  }
  return out;
}
export function monthlyCheck(sigs) {
  if (!A) return null;
  const month = today().slice(0, 7), st = A.store.get('wfSnap', {});
  if (!st[month]) {
    st[month] = { at: Date.now(), desks: Object.fromEntries(walkForward(sigs).filter(r => r.n).map(r => [r.d.id, { n: r.n, wr: +(r.bayes.mean).toFixed(3), verdict: r.verdict }])) };
    const keys = Object.keys(st).sort(); while (keys.length > 6) delete st[keys.shift()];
    A.store.set('wfSnap', st);
  }
  return st;
}

// ---------- rendering (Trade board tabs) ----------
export function renderLeague() {
  const el = document.querySelector('#bLeague'); if (!el || !A) return;
  const S = A.S, wk = weekKey(Date.now()), ls = leagueState();
  const row = (r, k) => `<tr data-desk="${r.d.id}" tabindex="0"><td class="n">${k + 1}</td><td><b>${esc(r.d.analyst)}</b> <small class="sub">${esc(r.d.name)}</small>${r.paper ? ' <span class="tag paper">paper</span>' : ''}${ls.best === r.d.id ? ' <span class="tag up">promoted</span>' : ''}${ls.worst === r.d.id ? ' <span class="tag down">benched</span>' : ''}</td><td class="n">${r.n}</td><td class="n">${pct(r.wr)}</td><td class="n ${r.total >= 0 ? 'pos' : 'neg'}">${r.n ? rTxt(r.total) : '—'}</td></tr>`;
  const table = standings(wk, S.sigs).filter(r => r.n);
  const papers = DESKS.filter(d => isPaperRaw(d.id)).map(d => ({ d, p: paperInfo(d.id) }));
  el.innerHTML = `<div class="lg-head"><div><small>This week (from ${wk})</small><b>${table[0] ? `${esc(table[0].d.analyst)} leads, ${rTxt(table[0].total)}` : 'No results yet this week'}</b></div>
      <div><small>Promoted to the VP this week</small><b>${ls.best ? esc(byId[ls.best].analyst) + ' · ' + esc(byId[ls.best].name) : '—'}</b><span class="sub">${ls.best ? '+4 points of confidence on every setup' : 'needs a full week of results'}</span></div>
      <div><small>Benched this week</small><b>${ls.worst ? esc(byId[ls.worst].analyst) + ' · ' + esc(byId[ls.worst].name) : '—'}</b><span class="sub">${ls.worst ? 'still posts to the board, but cannot be a VP or Shot Caller call' : 'nobody yet'}</span>${ls.worst ? `<button class="btn ghost sm" data-unbench="${ls.worst}">Reinstate</button>` : ''}</div></div>
    <p class="sub">Desks compete on total R from their setups each week (Monday to Friday, New York). At the end of the week the best live desk is promoted (a confidence bonus with the VP) and the worst is benched for the next week. Paper desks play too but cannot be promoted or benched.</p>
    <div class="scroll"><table class="lg"><thead><tr><th class="n">#</th><th>Desk</th><th class="n">Setups</th><th class="n">Hit TP1</th><th class="n">Total</th></tr></thead><tbody>${table.map(row).join('') || '<tr><td colspan="5" class="sub">Results appear as setups resolve.</td></tr>'}</tbody></table></div>
    <h3>On paper (${papers.length})</h3>
    <p class="sub">New desks forward-test for ${PAPER_DAYS} days. A desk goes live early as soon as its replay has at least ${REPLAY_MIN} finished setups with a positive average R. While on paper, its setups post to the board and reach you as WATCH alerts (heads-up only, no size). After the two weeks a desk goes live if its forward test has at least 8 results and a positive average; you can flip any desk yourself.</p>
    <ul class="paper-list">${papers.map(({ d, p }) => `<li><span><b>${esc(d.analyst)}</b> <small class="sub">${esc(d.name)}</small></span><span class="sub">${p.flow ? 'needs a real-time tick feed (estimated delta for now)' : p.left ? `${p.left} day${p.left > 1 ? 's' : ''} left${p.rep?.n ? `, replay ${p.rep.n} setups ${rTxt(p.rep.avg)}` : ''}` : esc(p.verdict || 'held on paper')} · ${p.fwd.n} results${p.fwd.n ? `, ${rTxt(p.fwd.avg)} avg` : ''}</span><button class="btn ghost sm" data-mode="${d.id}:live">Go live now</button></li>`).join('')}</ul>`;
}
export function renderWalk() {
  const el = document.querySelector('#bWalk'); if (!el || !A) return;
  const S = A.S, rows = walkForward(S.sigs), snaps = monthlyCheck(S.sigs) || {}, months = Object.keys(snaps).sort();
  const V = { decaying: 'down', improving: 'up', holding: '', 'no edge': 'down', 'too few trades': 'mute' };
  const order = { decaying: 0, 'no edge': 1, holding: 2, improving: 3, 'too few trades': 4 };
  const list = rows.filter(r => r.n).sort((a, b) => order[a.verdict] - order[b.verdict]);
  const dec = list.filter(r => r.verdict === 'decaying');
  el.innerHTML = `<div class="lg-head"><div><small>Decaying edges</small><b class="${dec.length ? 'neg' : ''}">${dec.length ? dec.map(r => esc(r.d.name)).join(', ') : 'None flagged'}</b></div>
      <div><small>Monthly re-test</small><b>${months.length ? new Date(snaps[months.at(-1)].at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'}</b><span class="sub">a snapshot is saved on the first visit each month and compared with the last</span></div></div>
    <p class="sub">Each desk's history (kept in this browser, plus the loaded data) is split in time: the earlier 60% is the in-sample period, the latest 40% is fresh data. A desk is flagged as <b>decaying</b> when its hit rate drops by more than 15 points on fresh data and its average turns negative. The Bayesian column is the win-rate estimate after every result so far, with an 80% range: a prior of 40% (worth six trades) updated by each win and loss.</p>
    <div class="scroll"><table class="lg"><thead><tr><th>Desk</th><th class="n">Earlier</th><th class="n">Fresh</th><th>Verdict</th><th class="n">Bayesian win rate</th>${months.length > 1 ? '<th class="n">Last month</th>' : ''}</tr></thead><tbody>
    ${list.map(r => { const prev = months.length > 1 ? snaps[months.at(-2)].desks[r.d.id] : null; return `<tr data-desk="${r.d.id}" tabindex="0"><td><b>${esc(r.d.analyst)}</b> <small class="sub">${esc(r.d.name)}</small></td><td class="n">${r.early.n ? `${pct(r.early.wr)} · ${rTxt(r.early.avg)}` : '—'}<br><small class="sub">${r.early.n} setups</small></td><td class="n">${r.late.n ? `${pct(r.late.wr)} · ${rTxt(r.late.avg)}` : '—'}<br><small class="sub">${r.late.n} setups</small></td><td><span class="tag ${V[r.verdict]}">${r.verdict}</span></td><td class="n">${pct(r.bayes.mean)}<br><small class="sub">${pct(r.bayes.lo)}–${pct(r.bayes.hi)}</small></td>${months.length > 1 ? `<td class="n">${prev ? pct(prev.wr) : '—'}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>`;
}
export function leagueEvents(e) {
  const m = e.target.closest('[data-mode]'); if (m) { const [id, mode] = m.dataset.mode.split(':'); setMode(id, mode); A.toast(`${byId[id].name} is now ${mode === 'live' ? 'live: it can alert you' : 'on paper'}`); A.rescore(); return true; }
  const u = e.target.closest('[data-unbench]'); if (u) { const o = A.store.get('benchOverride', {}); o[leagueState().week + ':' + u.dataset.unbench] = 1; A.store.set('benchOverride', o); C.bench = null; A.toast(`${byId[u.dataset.unbench].name} reinstated`); A.rescore(); return true; }
  return false;
}
// One line for the desk dossier.
export function deskStatusLine(id) {
  const p = paperInfo(id), d = byId[id];
  if (benched(id)) return { cls: 'down', txt: 'Benched this week (last week\'s worst live desk): posts setups but cannot be a VP call.', btn: `<button class="btn ghost sm" data-unbench="${id}">Reinstate</button>` };
  if (p.flow) return { cls: 'paper', txt: 'On paper: delta here is estimated from 5-minute bars. True order flow needs a real-time tick feed, so this desk stays on paper unless you put it live yourself.', btn: `<button class="btn ghost sm" data-mode="${id}:live">Go live anyway</button>` };
  if (p.mode === 'paper') return { cls: 'paper', txt: p.left ? `On paper: forward-testing, ${p.left} day${p.left > 1 ? 's' : ''} left; ${esc(p.verdict || '')}. Setups post to the board and come to you as WATCH alerts only.` : `On paper: ${p.verdict || 'held on paper by you'}.`, btn: `<button class="btn ghost sm" data-mode="${id}:live">Go live now</button>` };
  return { cls: promoted(id) ? 'up' : '', txt: promoted(id) ? 'Live and promoted: last week\'s league leader gets a confidence bonus.' : p.early ? `Live early: ${esc(p.verdict)}. Setups can become A, B or C calls.` : 'Live: setups can become A, B or C calls and alert you.', btn: `<button class="btn ghost sm" data-mode="${id}:paper">Put on paper</button>` };
}
