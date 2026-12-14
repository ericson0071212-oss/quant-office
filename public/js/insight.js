// Trader analytics surfaces: scorecard, edge map and "why" audit (floor 5), pre-market checklist,
// mood check-in and the weekly board meeting (floor 6), tilt, eval odds and payout plan (floor 8).
import { INSTR, DESKS } from './config.js';
import { ny, hhmm, tradingDay } from './time.js';
import { calc } from './journal.js';
import * as LV from './live.js';
import { explain, scorecard, whyAudit, moodStats, evalSim, bestRisk, payoutPlan, weeklyReport, netPnl, sizePlan, EDGE_MIN, keyLevels, volForecast, regimeAt, newsWindow } from './edge.js';

let A;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = v => v == null || !isFinite(v) ? '—' : (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
const pct = x => x == null ? '—' : Math.round(x * 100) + '%';
const rTxt = r => r == null || !isFinite(r) ? '—' : (r >= 0 ? '+' : '') + r.toFixed(2) + 'R';
const deskById = Object.fromEntries(DESKS.map(d => [d.id, d]));
const deskName = id => id === '●A' ? 'A calls (full size)' : id === '●B' ? 'B calls (half size)' : id === '●C' ? 'C calls, quota fill (quarter size)' : id === '★vp' ? 'VP calls (Vivian)' : id === '◆sc' ? 'Shot Caller (Dominic)' : id === 'vp' ? 'VP calls' : id === 'sc' ? 'Shot Caller calls' : id === 'own' ? 'Your own idea' : deskById[id]?.name || id;
const trades = () => A.store.get('trades', []);
const fees = () => LV.evalCfg().fees || 0;
const bar = (v, max, cls = '') => `<span class="hbar ${cls}"><i style="width:${Math.max(2, Math.min(100, Math.abs(v) / (max || 1) * 100)).toFixed(0)}%"></i></span>`;

export function initInsight(api) { A = api; events(); }

// ================= Trade log extras =================
export function renderLogExtra() {
  if (!$('#tlScore')) return;
  const sc = scorecard(A.S.sigs), sess = A.settings.sessions.map(s => s.name);
  const cell = c => c && c.n ? `<td class="n ${c.R >= 0 ? 'pos' : 'neg'}">${pct(c.w / c.n)} · ${rTxt(c.R / c.n)}<small>${c.n}</small></td>` : '<td class="n sub">—</td>';
  $('#tlScore').innerHTML = `<p class="sub">Every desk's replayed setups over the loaded five days: hit rate to TP1 · average R, by session. Grade rows (A, B, C calls) show whether the extra calls pay; B and C switch themselves off when they don't (VP office, Tiers tab). Sorted best first. Use it to see which desks actually earn, and when.</p>
    <div class="scroll"><table class="score"><thead><tr><th>Desk</th><th class="n">All</th>${sess.map(s => `<th class="n">${esc(s.replace(' open', ''))}</th>`).join('')}</tr></thead><tbody>
    ${sc.map(r => `<tr class="${r.desk.length < 3 ? 'hl' : ''}"><td><b>${esc(deskName(r.desk))}</b></td>${cell(r.all)}${sess.map(s => cell(r.by[s])).join('')}</tr>`).join('') || '<tr><td colspan="5" class="empty">No finished setups yet.</td></tr>'}</tbody></table></div>`;
  const em = LV.edgeNow();
  const tbl = (title, rows) => { const mx = Math.max(1, ...rows.map(r => Math.abs(r.net))); return `<div class="edge-t"><h3>${title}</h3><ol class="tally">${rows.map(r => `<li class="${LV.edgeNow().muteHours.includes(+String(r.k).slice(0, 2)) && title === 'By hour (NY)' ? 'muted' : ''}"><span>${esc(deskName(r.k))} <small class="sub">${r.n} · ${pct(r.wr)} · ${rTxt(r.avgR)}</small></span>${bar(r.net, mx, r.net >= 0 ? 'pos' : 'neg')}<b class="${r.net >= 0 ? 'pos' : 'neg'}">${usd(r.net)}</b></li>`).join('') || '<li class="empty">—</li>'}</ol></div>`; };
  $('#tlEdge').innerHTML = `<p class="sub">${em.ready ? `${em.n} closed trades. Alerts are muted in the hours you lose money: <b>${em.muteHours.length ? em.muteHours.map(h => String(h).padStart(2, '0') + ':00').join(', ') : 'none yet'}</b>. Turn this off in the Risk office.` : `${em.n} of ${EDGE_MIN} closed trades logged. After ${EDGE_MIN}, the office starts muting alerts in the hours where you consistently lose.`}</p>
    ${em.best.setup ? `<p class="lede">Your edge so far: <b>${esc(deskName(em.best.setup.k))}</b>${em.best.market ? ` on <b>${esc(em.best.market.k)}</b>` : ''}${em.best.hour ? ` around <b>${esc(em.best.hour.k)}</b>` : ''}. ${em.worst.setup && em.worst.setup.net < 0 ? `Your leak: <b>${esc(deskName(em.worst.setup.k))}</b> (${usd(em.worst.setup.net)}).` : ''}</p>` : ''}
    <div class="edge-grid">${tbl('By hour (NY)', em.by.hour)}${tbl('By session', em.by.session)}${tbl('By setup', em.by.setup)}${tbl('By market', em.by.market)}${tbl('By weekday', em.by.weekday)}</div>`;
  const wa = whyAudit(trades(), fees());
  $('#tlWhys').innerHTML = `<p class="sub">Every trade logged from an alert asks for one line on why. Quinn groups those reasons and checks which ones actually pay.${wa.missing ? ` ${wa.missing} closed trade${wa.missing > 1 ? 's have' : ' has'} no reason yet.` : ''}</p>
    ${wa.liars.length ? `<div class="lockcard warn"><b>Reasons that lie to you:</b> ${wa.liars.map(b => `${esc(b.k)} (${b.n} trades, ${rTxt(b.avgR)})`).join(', ')}. When you hear yourself say these, pass.</div>` : ''}
    ${wa.truthful.length ? `<p>Reasons that pay: ${wa.truthful.map(b => `<b>${esc(b.k)}</b> (${rTxt(b.avgR)})`).join(', ')}.</p>` : ''}
    <ol class="tally">${wa.list.map(b => `<li><span>${esc(b.k)} <small class="sub">${b.n} trades · ${pct(b.wr)} win</small></span><b class="${(b.avgR ?? 0) >= 0 ? 'pos' : 'neg'}">${rTxt(b.avgR)}</b></li>`).join('') || '<li class="empty">Log a trade from an alert ("I took it") and give a reason to start this.</li>'}</ol>`;
}

// ================= CEO: checklist, mood, board meeting =================
function sessionKey() {
  const now = Date.now(), n = ny(now), ss = A.settings.sessions;
  const cur = A.sessionNow();
  if (cur) return { s: cur, key: tradingDay(now) + cur.id };
  const nx = ss.map(s => ({ s, m: ((+s.start.slice(0, 2) * 60 + +s.start.slice(3)) - n.min + 1440) % 1440 })).sort((a, b) => a.m - b.m)[0];
  return { s: nx.s, key: tradingDay(now + nx.m * 60e3) + nx.s.id, mins: nx.m };
}
export function checkinToday() { return A.store.get('checkin', {})[tradingDay(Date.now())] || null; }
function checklistItems() {
  const ev = LV.evalNow(), r = { risk: 250, maxTrades: 6, dailyLoss: 500, ...A.store.get('rules', {}) }, nw = newsWindow(LV.calendar().events, Date.now());
  const ci = checkinToday(), focus = A.focusActive(), { s } = sessionKey();
  const nq = A.S.ctxs.NQ, rg = nq ? regimeAt(nq.b, nq.b.length - 1) : null;
  const sample = { sym: 'NQ', dir: 'long', entry: 100, stop: 100 - 25, tp1: 150 };
  const p = sizePlan(sample, { riskUsd: Math.min(r.risk, ev?.dayLeft ?? r.risk), maxMicro: ev?.plan.maxMicro || 40 });
  const tested = (A.store.get('sessChecks', {})[ny(Date.now()).date + s.id]) || A.store.get('alertTested', '') === ny(Date.now()).date;
  return [
    { id: 'checkin', auto: !!ci, text: 'Check in: mood and sleep', sub: ci ? `Mood ${ci.mood}/5, ${ci.sleep}h sleep` : 'Takes five seconds, below' },
    { id: 'news', text: 'Read today\'s red news', sub: nw.todays.length ? nw.todays.map(e => `${e.title} ${hhmm(e.t)}`).join(' · ') : 'No red-folder news today', go: 'macro' },
    { id: 'tape', text: 'Know the day type and expected range', sub: rg ? `NQ looks like a ${rg.kind} tape right now` : 'Market room, Today\'s tape', go: 'macro' },
    { id: 'levels', text: 'Mark the key levels on your chart', sub: 'Prior day high/low, overnight high/low, weekly open', go: 'macro' },
    { id: 'focus', auto: !!focus, text: 'Set the session focus with Harper', sub: focus ? 'Focus is set' : 'One market, one playbook' },
    { id: 'limits', text: 'Know your limits', sub: ev ? `Stop after losing ${usd(ev.dayLeft)} more today or after ${r.maxTrades} trades. Max ${usd(r.risk)} risk a trade (${p?.micro ?? '—'} MNQ on a 25-pt stop).` : '' },
    { id: 'alerts', auto: !!tested, text: 'Alerts tested', sub: tested ? 'Session check went out' : 'Settings → Alert check, or wait for the session-open check' },
    { id: 'orders', text: 'Bracket orders ready on your platform', sub: 'Stop and target attach on entry' },
  ];
}
export function renderCeoExtra() {
  if (!$('#ceoCheck')) return;
  const { s, key, mins } = sessionKey(), ticks = A.store.get('checklist', {})[key] || {}, items = checklistItems();
  const done = items.filter(i => i.auto || ticks[i.id]).length, ci = checkinToday();
  $('#ceoCheck').innerHTML = `<div class="ck-head"><b>${esc(s.name)}${mins != null ? ` · opens in ${mins >= 60 ? Math.floor(mins / 60) + 'h ' : ''}${mins % 60}m` : ' · live now'}</b><span class="ck-score ${done === items.length ? 'ok' : ''}">${done}/${items.length} ready</span></div>
    <ol class="cklist">${items.map(i => { const on = i.auto || ticks[i.id]; return `<li class="${on ? 'on' : ''}"><button class="ckbox" data-ck="${i.id}" ${i.auto ? 'disabled' : ''} aria-pressed="${!!on}" aria-label="${esc(i.text)}">${on ? '✓' : ''}</button><span><b>${esc(i.text)}</b><small>${esc(i.sub)}</small></span>${i.go ? `<button class="btn ghost sm" data-go="${i.go}">Open</button>` : ''}</li>`; }).join('')}</ol>
    ${ci ? '' : checkinForm()}
    <p class="sub">${done === items.length ? 'Harper: "You\'re ready. Trade the plan, nothing else."' : `Harper: "${items.length - done} to go before the open."`}</p>`;
  const ms = moodStats(A.store.get('checkin', {}), trades(), fees());
  const row = g => g.map(x => `<li><span>${esc(x.lab)} <small class="sub">${x.n} day${x.n === 1 ? '' : 's'}</small></span><b class="${(x.avg ?? 0) >= 0 ? 'pos' : 'neg'}">${x.avg == null ? '—' : usd(x.avg) + ' / day'}</b></li>`).join('');
  $('#ceoMood').innerHTML = `${ci ? `<p>Today: mood <b>${ci.mood}/5</b>, <b>${ci.sleep}h</b> sleep. <button class="btn ghost sm" data-ck="recheck">Change</button></p>` : checkinForm()}
    <p class="sub">${ms.n < 5 ? `${ms.n} day${ms.n === 1 ? '' : 's'} with both a check-in and closed trades. After 5, Harper shows how much mood and sleep move your P&L.` : `Across ${ms.n} days: mood vs P&L correlation ${ms.rMood == null ? '—' : ms.rMood.toFixed(2)}, sleep vs P&L ${ms.rSleep == null ? '—' : ms.rSleep.toFixed(2)}. Above 0.3 means it matters.`}</p>
    <div class="edge-grid"><div class="edge-t"><h3>By mood</h3><ol class="tally">${row(ms.mood)}</ol></div><div class="edge-t"><h3>By sleep</h3><ol class="tally">${row(ms.sleep)}</ol></div></div>`;
  renderBoard();
}
function checkinForm() {
  return `<form class="checkin" id="checkinForm"><b>How are you today?</b><div class="moods">${[1, 2, 3, 4, 5].map(v => `<label><input type="radio" name="mood" value="${v}" required><span>${['😫', '😕', '😐', '🙂', '😄'][v - 1]}<small>${v}</small></span></label>`).join('')}</div>
    <label>Hours of sleep<input type="number" name="sleep" min="0" max="14" step="0.5" value="7" required></label><button class="btn primary">Check in</button></form>`;
}
export function maybeBoard(force) {
  const boards = A.store.get('boards', []), last = boards.at(-1), n = ny(Date.now());
  const due = force || (!last || Date.now() - last.at > 6 * 86400e3) && (n.dow === 'Sun' || n.dow === 'Sat' || !last);
  if (!due || !A.S.sigs.length) return null;
  const rep = weeklyReport({ sigs: A.S.sigs, trades: trades(), deskName, now: Date.now(), fees: fees(), sessions: A.settings.sessions });
  boards.push(rep); A.store.set('boards', boards.slice(-26));
  return rep;
}
function renderBoard() {
  const box = $('#ceoBoard'); if (!box) return;
  maybeBoard(false);
  const b = A.store.get('boards', []).at(-1);
  if (!b) { box.innerHTML = '<p class="sub">The board meets every weekend. <button class="btn" data-board="now">Hold it now</button></p>'; return; }
  const dl = list => list.map(d => `<li><span>${esc(d.name)} <small class="sub">${d.n} setups · ${pct(d.wr)}</small></span><b class="${d.avgR >= 0 ? 'pos' : 'neg'}">${rTxt(d.avgR)}</b></li>`).join('') || '<li class="empty">—</li>';
  box.innerHTML = `<div class="board-rep"><p class="sub">Week ending ${esc(b.week)} · <button class="btn ghost sm" data-board="now">Run it again</button></p>
    <div class="big-lv"><div><small>Your trades</small><b>${b.mine.n}</b></div><div><small>Your net</small><b class="${b.mine.net >= 0 ? 'pos' : 'neg'}">${usd(b.mine.net)}</b></div><div><small>Your win rate</small><b>${pct(b.mine.wr)}</b></div><div><small>VP calls</small><b>${b.vp.n ? `${pct(b.vp.wr)} · ${rTxt(b.vp.R / b.vp.n)}` : '—'}</b></div></div>
    <div class="edge-grid"><div class="edge-t"><h3>What worked</h3><ol class="tally">${dl(b.worked)}</ol></div><div class="edge-t"><h3>What to cut</h3><ol class="tally">${dl(b.cut)}</ol></div></div>
    <p class="lede">Focus for the week: <b>${esc(b.focus)}</b>.</p><p>Rule for the week: <b>${esc(b.rule)}</b></p>
    ${Object.keys(b.flags).length ? `<p class="sub">Tilt flags this week: ${Object.entries(b.flags).map(([k, v]) => `${v} ${{ revenge: 'revenge re-entries', sizeup: 'size-ups after a loss', offsession: 'off-session trades' }[k] || k}`).join(', ')}.</p>` : ''}</div>`;
}

// ================= Risk office tabs =================
export function renderRiskExtra() {
  if (!A) return;
  const tl = LV.tiltNow(), cd = LV.cooldown(), c = LV.cfg();
  if ($('#riskTilt')) $('#riskTilt').innerHTML = `<div class="tilt-head"><div class="tilt-g"><b>${tl.score}</b><small>tilt score today</small></div>
      <div>${cd ? `<p class="lockcard warn"><b>Cooldown: ${Math.ceil((cd.until - Date.now()) / 60e3)} minutes left.</b> ${esc(cd.why)}. Alerts are held until it ends. Walk away from the screen.</p>` : `<p>${tl.streak ? `${tl.streak} loss${tl.streak > 1 ? 'es' : ''} in a row. ` : ''}No cooldown running.</p>`}
      <button class="btn" data-tilt="15">Start a 15-minute cooldown</button> <button class="btn ghost" data-tilt="45">45 minutes</button></div></div>
    <p class="sub">Morgan watches your logged trades for revenge patterns: re-entering within 10 minutes of a loss, sizing up after a loss, trading outside your sessions, and losing streaks. After two losses in a row the desk cools down for 20 minutes; after a revenge pattern, 30.</p>
    <ol class="tally">${tl.flags.slice(-6).reverse().map(f => `<li><span>${esc(f.text)}</span><small class="sub">${A.when(f.t)}</small></li>`).join('') || '<li class="empty">No revenge patterns. Keep it that way.</li>'}</ol>
    <form class="tform" id="tiltCfg"><label class="ck wide"><input type="checkbox" name="tiltLock" ${c.tiltLock !== false ? 'checked' : ''}> Hold alerts during a cooldown</label><label class="ck wide"><input type="checkbox" name="edgeMute" ${c.edgeMute !== false ? 'checked' : ''}> Mute alerts in hours where I lose money (after ${EDGE_MIN} trades)</label><label class="ck wide"><input type="checkbox" name="regime" ${c.regime !== false ? 'checked' : ''}> Let the VP weigh desks by today's regime</label></form>`;
  renderSimForm(); renderPayout();
}
function rsSource(src) {
  if (src === 'mine') return trades().map(t => calc(t).r).filter(r => r != null && isFinite(r));
  const key = src === 'sc' ? 'sc' : 'vp';
  return A.S.sigs.filter(s => s[key] && ['win', 'loss', 'timeout'].includes(s.status)).map(s => s.r);
}
let simOut = null;
function renderSimForm() {
  const box = $('#riskSim'); if (!box) return;
  const mine = rsSource('mine').length, r = { risk: 250, ...A.store.get('rules', {}) }, st = A.store.get('simCfg', { src: mine >= 10 ? 'mine' : 'vp', perDay: 2, risk: r.risk });
  box.innerHTML = `<form class="tform" id="simForm"><label>Use results from<select name="src"><option value="mine" ${st.src === 'mine' ? 'selected' : ''}>My trades (${mine})</option><option value="vp" ${st.src === 'vp' ? 'selected' : ''}>VP calls (replay)</option><option value="sc" ${st.src === 'sc' ? 'selected' : ''}>Shot Caller calls (replay)</option></select></label>
      <label>Trades per day<input type="number" name="perDay" min="1" max="10" value="${st.perDay}"></label><label>Risk per trade $<input type="number" name="risk" min="10" step="10" value="${st.risk}"></label><button class="btn primary">Run 2,000 evals</button></form>
    <div id="simOut">${simOut || '<p class="sub">Morgan replays your real win rate and R-multiples through the Lucid rules 2,000 times: daily loss limit, trailing drawdown, consistency and the target. You get the odds of passing versus blowing the account, and the size that passes most often.</p>'}</div>`;
}
function runSim(f) {
  const st = { src: f.src.value, perDay: Math.max(1, +f.perDay.value || 2), risk: Math.max(10, +f.risk.value || 250) }; A.store.set('simCfg', st);
  const rs = rsSource(st.src), ev = LV.evalNow(), plan = ev.plan;
  if (rs.length < 8) { simOut = `<p class="lockcard warn">Only ${rs.length} finished results in that source. Pick another source or log more trades.</p>`; return renderSimForm(); }
  const state = { balance: ev.balance, peak: ev.peak, floor: ev.floor, profit: ev.profit };
  const res = evalSim({ rs, risk: st.risk, plan, start: ev.start, perDay: st.perDay, state });
  const vpNq = A.S.sigs.filter(s => s.sym === 'NQ' && (s.vp || s.sc) && s.stop != null && !s.zPath).slice(0, 30);
  const perMicro = vpNq.length ? vpNq.reduce((a, s) => a + Math.abs(s.entry - s.stop) * INSTR.NQ.mpv, 0) / vpNq.length : 40;
  const br = bestRisk({ rs, plan, start: ev.start, perDay: st.perDay, state, riskPerMicro: perMicro, maxMicro: plan.maxMicro });
  const wr = rs.filter(r => r > 0).length / rs.length, avg = rs.reduce((a, r) => a + r, 0) / rs.length;
  simOut = `<div class="big-lv"><div><small>Pass</small><b class="pos">${pct(res.pPass)}</b></div><div><small>Blow the account</small><b class="neg">${pct(res.pBlow)}</b></div><div><small>Still going after 40 days</small><b>${pct(res.pOpen)}</b></div><div><small>Typical days to pass</small><b>${res.medDays ?? '—'}</b></div></div>
    <p class="sub">${rs.length} results, ${pct(wr)} winners, ${rTxt(avg)} average, ${usd(st.risk)} risk, ${st.perDay} trades a day, from your balance of ${usd(ev.balance)}.</p>
    ${br.top ? `<p class="lede">Best size for passing: <b>${br.top.micro} MNQ</b> (about ${usd(br.top.risk)} risk on a typical ${Math.round(perMicro / INSTR.NQ.mpv)}-point stop): ${pct(br.top.pPass)} pass, ${pct(br.top.pBlow)} blow.</p>
    <div class="scroll"><table class="score"><thead><tr><th>MNQ</th><th class="n">Risk</th><th class="n">Pass</th><th class="n">Blow</th><th class="n">Days</th></tr></thead><tbody>${br.grid.map(g => `<tr class="${g === br.top ? 'hl' : ''}"><td>${g.micro}</td><td class="n">${usd(g.risk)}</td><td class="n">${pct(g.pPass)}</td><td class="n">${pct(g.pBlow)}</td><td class="n">${g.medDays ?? '—'}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <p class="sub">Past results don't guarantee future ones; this shows how the rules treat your current numbers.</p>`;
  renderSimForm();
}
function renderPayout() {
  const box = $('#riskPay'); if (!box) return;
  const ev = LV.evalNow(), g = A.store.get('garage', {}), paid = (g.payouts || []).reduce((a, p) => a + p.amount, 0);
  const days = Object.values(ev.days || {}), wins = days.filter(v => v > 0);
  const avgWin = wins.length >= 3 ? wins.reduce((a, v) => a + v, 0) / wins.length : (A.store.get('rules', {}).risk || 250) * 1.5;
  const rate = days.length >= 5 ? wins.length / days.length : 0.5;
  const key = /Pro/.test(ev.plan.name) ? 'pro' : 'flex';
  const pp = payoutPlan({ plan: ev.plan, passed: !!g.evalPassed || ev.passed, paidSoFar: paid, avgWinDay: avgWin, winDayRate: rate, key });
  if (!pp) { box.innerHTML = '<p class="sub">Log a few trading days to build the plan.</p>'; return; }
  box.innerHTML = `<p class="sub">Based on ${wins.length >= 3 ? `your average green day of ${usd(avgWin)} and ${pct(rate)} green days` : `a placeholder green day of ${usd(avgWin)} until you have more history`}, ${key === 'flex' ? `LucidFlex funded rules (${pp.minDays} days of ${usd(pp.minDay)}+ per payout, up to half of profit, cap ${usd(pp.cap)}, 90/10 split)` : `LucidPro funded rules (cap ${usd(pp.cap)}, 90/10 split)`}. ${usd(paid)} paid so far.</p>
    <ol class="road">${(pp.steps.length > 6 ? [...pp.steps.slice(0, 3), { gap: pp.steps.length - 5 }, ...pp.steps.slice(-2)] : pp.steps).map(s => s.gap ? `<li class="gap"><small>${s.gap} more payouts</small></li>` : `<li class="${s.car ? 'car' : ''}"><span class="t">~day ${s.at}</span><b>${esc(s.what)}</b>${s.total != null ? `<small>${usd(s.total)} total</small>` : ''}${s.car ? `<em>Unlocks the ${esc(s.car)}</em>` : ''}</li>`).join('')}</ol>
    <p class="sub">Trading days, not calendar days. Payouts you log in the garage move you along; passing the eval here unlocks the Mustang automatically.</p>`;
}
// Garage follows the account: passing the eval unlocks the Mustang on its own.
export function syncGarage() {
  if (!A) return;
  const ev = LV.evalNow(); if (!ev?.passed) return;
  const g = A.store.get('garage', {}); if (g.evalPassed) return;
  const today = ny(Date.now()).date;
  g.evalPassed = true; g.passedAt = today; (g.entries ||= []).push({ date: today, text: `Hit the ${usd(ev.plan.target)} target inside the rules. Ford Mustang unlocked.`, kind: 'unlock' });
  A.store.set('garage', g); A.celebrateCar?.('Ford Mustang');
}

// ================= events =================
function events() {
  document.addEventListener('click', e => {
    const ck = e.target.closest('[data-ck]');
    if (ck) {
      if (ck.dataset.ck === 'recheck') { const c = A.store.get('checkin', {}); delete c[tradingDay(Date.now())]; A.store.set('checkin', c); return renderCeoExtra(); }
      const { key } = sessionKey(), all = A.store.get('checklist', {}), t = all[key] ||= {}; t[ck.dataset.ck] = !t[ck.dataset.ck];
      A.store.set('checklist', Object.fromEntries(Object.entries(all).slice(-20))); return renderCeoExtra();
    }
    const bd = e.target.closest('[data-board]'); if (bd) { maybeBoard(true); renderBoard(); return; }
    const tl = e.target.closest('[data-tilt]'); if (tl) { A.store.set('cooldown', { until: Date.now() + +tl.dataset.tilt * 60e3, why: 'Cooldown you started' }); LV.update(); A.toast(`Cooldown for ${tl.dataset.tilt} minutes. Alerts are held.`); return; }
  });
  document.addEventListener('submit', e => {
    const f = e.target;
    if (f.id === 'checkinForm') { e.preventDefault(); const c = A.store.get('checkin', {}); c[tradingDay(Date.now())] = { mood: +f.mood.value, sleep: +f.sleep.value, at: Date.now() }; A.store.set('checkin', c); A.toast(+f.mood.value <= 2 || +f.sleep.value < 6 ? 'Checked in. Low day: Harper suggests half size today.' : 'Checked in.'); renderCeoExtra(); }
    else if (f.id === 'simForm') { e.preventDefault(); const btn = f.querySelector('.btn.primary'); btn.textContent = 'Running…'; setTimeout(() => runSim(f), 30); }
  });
  document.addEventListener('change', e => {
    const f = e.target.closest('#tiltCfg'); if (!f) return;
    A.store.set('liveCfg', { ...LV.cfg(), tiltLock: f.tiltLock.checked, edgeMute: f.edgeMute.checked, regime: f.regime.checked });
    if (e.target.name === 'regime') A.refresh(); else LV.update();
    A.toast('Saved');
  });
}

// ================= Ask the analyst (VP office) =================
const ASK = { log: [], ai: null };
export function renderAsk() {
  const box = $('#vpAsk'); if (!box) return;
  if (ASK.ai == null) { ASK.ai = false; fetch('/api/ask').then(r => r.json()).then(j => { ASK.ai = !!j.enabled; renderAsk(); }).catch(() => {}); }
  box.innerHTML = `<p class="sub">Ask why a desk fired, why Vivian passed, or how a setup was scored. ${ASK.ai ? 'Answers come from the desks\' actual numbers, written up by Claude.' : 'Answers come straight from the desks\' numbers. (An AI write-up turns on when the site has an Anthropic API key.)'}</p>
    <ol class="ask-log">${ASK.log.map(m => `<li class="${m.who}"><b>${m.who === 'me' ? 'You' : 'Vivian'}</b><div>${esc(m.text)}</div>${m.sig ? `<button class="btn ghost sm" data-sig="${esc(m.sig)}">Open the setup</button>` : ''}</li>`).join('')}</ol>
    <form id="askForm" class="ask-form"><input name="q" maxlength="300" placeholder="Why did the VP pass on ES at 9:45?" autocomplete="off"><button class="btn primary">Ask</button></form>
    <div class="ask-sugg">${['Why did the VP pass on ES at 9:45?', 'What was the last NQ call and why?', 'Why did Dominic call NQ?'].map(q => `<button class="btn ghost sm" data-askq="${esc(q)}">${esc(q)}</button>`).join('')}</div>`;
}
async function askQ(q) {
  ASK.log.push({ who: 'me', text: q }); ASK.log = ASK.log.slice(-12);
  const loc = explain(q, { sigs: A.S.sigs, deskName, analyst: id => deskById[id]?.analyst || id });
  const msg = { who: 'vp', text: loc.text, sig: loc.sigs[0]?.id }; ASK.log.push(msg); renderAsk();
  if (!ASK.ai) return;
  msg.text = 'Thinking…'; renderAsk();
  const slim = s => ({ id: s.id, desk: deskName(s.desk), analyst: deskById[s.desk]?.analyst, sym: s.sym, dir: s.dir, timeNY: A.when(s.t), entry: s.entry, stop: s.stop, tp1: s.tp1, conf: s.conf, ev: s.ev, vp: s.vp, vpDup: s.vpDup, sc: s.sc, status: s.status, r: s.r, regime: s.regime, regimeAdj: s.regimeAdj, why: s.why, confWhy: s.confWhy });
  const recent = A.S.sigs.filter(s => s.vp || s.sc).slice(0, 12).map(slim);
  try {
    const r = await fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, context: { now: A.when(Date.now()), explainer: loc.text, matches: loc.sigs.map(slim), recentCalls: recent } }) });
    const j = await r.json();
    msg.text = r.ok && j.answer ? j.answer : loc.text;
  } catch { msg.text = loc.text; }
  renderAsk();
}
document.addEventListener('submit', e => { if (e.target.id === 'askForm') { e.preventDefault(); const q = e.target.q.value.trim(); if (q) askQ(q); } });
document.addEventListener('click', e => { const b = e.target.closest('[data-askq]'); if (b) askQ(b.dataset.askq); });
