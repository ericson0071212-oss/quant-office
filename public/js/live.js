// Live-trading layer: data freshness strip, Lucid guardrails and the CEO desk lock, red-news pause,
// ready-to-act plans, "missed it" logic, one-tap trade logging, alert checks and the Risk office (8).
import { INSTR, INSTRUMENTS } from './config.js';
import { ny, hhmm, toMin, tradingDay } from './time.js';
import { calc } from './journal.js';
import { corrGuard } from './tools.js';
import { sizeMult } from './callouts.js';
import { freshness, EVAL_PLANS, DEFAULT_EVAL, planOf, evalState, sizePlan, chase, invalidation, fallbackEvents, parseFF, newsWindow, netPnl, tilt, edgeMap, macroConflict } from './edge.js';

let A;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = v => v == null || !isFinite(v) ? '—' : (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const DEF_CFG = { newsPause: true, before: 5, after: 5, wake: true, sessionChecks: true, regime: true, edgeMute: true, tiltLock: true };
const L = { cal: [], calSrc: 'none', calAt: 0, fresh: null, ev: null, wake: null, lastGateMsg: 0 };

export const cfg = () => ({ ...DEF_CFG, ...A.store.get('liveCfg', {}) });
export const evalCfg = () => { const c = { ...DEFAULT_EVAL, ...A.store.get('eval', {}) }; if (!c.start) c.start = A.store.get('garage', {}).evalStart || ny(Date.now()).date; return c; };
const trades = () => A.store.get('trades', []);
const rules = () => ({ risk: 250, dailyLoss: 500, maxTrades: 6, minRR: 1.5, ...A.store.get('rules', {}) });
const override = () => A.store.get('lockOverride', null);

export function initLive(api) {
  A = api;
  document.querySelector('.hud').insertAdjacentHTML('afterend', '<div class="live-strip" id="liveStrip" role="status"><button class="ls ls-data" data-go="risk"></button><button class="ls ls-risk" data-go="risk"></button><button class="ls ls-news" data-go="macro"></button></div>');
  document.body.classList.add('has-strip');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  loadCalendar();
  setInterval(loadCalendar, 30 * 60e3);
  setInterval(everyTen, 10e3);
  document.addEventListener('visibilitychange', wakeLock);
  events();
  update();
}

// ---------- state ----------
export function update() {
  const S = A.S;
  L.fresh = freshness({ ctxs: S.ctxs, now: Date.now(), mode: S.modeUsed, updated: S.updated });
  L.ev = evalState(trades(), evalCfg(), rules());
  L.tilt = tilt(trades(), { now: Date.now(), sessions: A.settings.sessions, fees: evalCfg().fees, manual: A.store.get('cooldown', null) });
  L.edge = edgeMap(trades(), { fees: evalCfg().fees, sessions: A.settings.sessions });
  renderStrip();
  document.body.classList.toggle('desk-locked', !!locked());
  if (S.scene === 'risk') renderRisk();
  if (S.scene === 'macro') renderMacro();
  A.afterUpdate?.();
}
export function locked() {
  const ev = L.ev; if (!ev?.lock || evalCfg().lock === false) return null;
  const o = override(); if (o && o.day === ev.today && !ev.lock.hard) return null;
  return ev.lock;
}
export const fresh = () => L.fresh;
export const tiltNow = () => L.tilt;
export const edgeNow = () => L.edge;
export const regimeOn = () => A ? cfg().regime !== false : true;
export const setTape = t => { L.tape = t; };
export const tape = () => L.tape;
export function cooldown() { return cfg().tiltLock !== false ? L.tilt?.cooldown || null : null; }
export const evalNow = () => L.ev;
function news() { const c = cfg(); return newsWindow(L.cal, Date.now(), { before: c.before, after: c.after }); }

function renderStrip() {
  const f = L.fresh, ev = L.ev, n = news(), c = cfg(), lk = locked();
  const d = $('.ls-data'), r = $('.ls-risk'), nw = $('.ls-news'); if (!d) return;
  const lvl = { ok: 'ok', warn: 'warn', stale: 'bad', sim: 'bad', closed: 'mute' }[f.level];
  d.className = 'ls ls-data ' + lvl;
  d.innerHTML = f.level === 'sim' ? '<b>SIMULATED PRICES</b> not the real market' : f.level === 'closed' ? `<b>Market closed</b>${f.lastT ? ' · last bar ' + hhmm(f.lastT) : ''}` :
    f.lastT ? `<b>${f.level === 'stale' ? 'STALE DATA' : 'Data'}</b> as of ${hhmm(f.lastT)} · ${Math.round(f.age)}m behind` : '<b>No data</b>';
  d.title = f.why || 'Yahoo futures bars run about 10 minutes behind CME. Confirm on your broker before acting.';
  const cd = cooldown();
  if (lk) { r.className = 'ls ls-risk bad'; r.innerHTML = `<b>DESK LOCKED</b> ${esc(lk.why)}`; }
  else if (cd) { r.className = 'ls ls-risk warn'; r.innerHTML = `<b>COOLDOWN ${Math.ceil((cd.until - Date.now()) / 60e3)}m</b> ${esc(cd.why)}`; }
  else { r.className = 'ls ls-risk ' + (ev.warn ? 'warn' : ev.dayPnl > 0 ? 'ok' : ''); r.innerHTML = `<b>Day ${usd(ev.dayPnl)}</b> / −${usd(ev.dayLimit).replace('$', '$')} · DD room ${usd(ev.room)}`; }
  if (n.active && c.newsPause) { nw.className = 'ls ls-news bad'; nw.innerHTML = `<b>NEWS PAUSE</b> ${esc(n.active.title)} ${hhmm(n.active.t)}`; nw.hidden = false; }
  else if (n.next && n.minsTo < 180) { nw.className = 'ls ls-news ' + (n.minsTo < 30 ? 'warn' : ''); nw.innerHTML = `<b>${esc(short(n.next.title))}</b> ${hhmm(n.next.t)} · in ${n.minsTo < 60 ? Math.round(n.minsTo) + 'm' : (n.minsTo / 60).toFixed(1) + 'h'}`; nw.hidden = false; }
  else { nw.className = 'ls ls-news mute'; nw.innerHTML = n.todays.length ? `<b>${n.todays.length} red news</b> today` : '<b>No red news</b> soon'; nw.hidden = false; }
}
const short = t => t.length > 22 ? t.slice(0, 21) + '…' : t;

// ---------- alert gate ----------
// Returns why an alert should NOT reach your phone right now, or null to let it through.
export function gate(s) {
  const lk = locked(); if (lk) return `Desk locked: ${lk.why}`;
  const cd = cooldown(); if (cd) return `Cooldown: ${cd.why}, ${Math.ceil((cd.until - Date.now()) / 60e3)} min left`;
  const n = news(), c = cfg();
  if (c.edgeMute && L.edge?.ready && L.edge.muteHours.includes(ny(Date.now()).hh)) return `Muted: you lose money in the ${ny(Date.now()).hh}:00 hour`;
  if (c.newsPause && n.active) return `News pause: ${n.active.title} at ${hhmm(n.active.t)}`;
  if (L.fresh && (L.fresh.level === 'stale' || L.fresh.level === 'sim')) return L.fresh.level === 'sim' ? 'Simulated data' : `Stale data: ${L.fresh.why}`;
  const ch = chase(s, A.S.ctxs[s.sym]?.b.at(-1).c); if (ch.state === 'missed') return 'Already ran past 1R';
  // the correlation guard no longer holds alerts: it halves the size instead (see plan)
  return null;
}
export function gateNote(msg) { if (Date.now() - L.lastGateMsg > 60e3) { L.lastGateMsg = Date.now(); A.toast(`Alert held back. ${msg}.`); } }

// ---------- trade plan on every alert ----------
export function plan(s) {
  const ev = L.ev || evalState(trades(), evalCfg(), rules()), r = rules();
  const maxMicro = ev.plan.maxMicro;
  const cg = corrGuard(s), mult = sizeMult(s);
  // Size by grade (A full, B half, C quarter); a same-direction correlated trade halves it again instead of blocking.
  const base = r.risk * mult, want = cg ? base * 0.5 : base;
  const risk = Math.min(want, Math.max(0, ev.dayLeft), Math.max(0, ev.room - 50));
  const p = sizePlan(s, { riskUsd: risk, maxMicro });
  if (p) { p.mult = mult; p.budget = risk; if (cg) p.corr = cg; }
  return p;
}
export function planExtra(s) {
  if (s.zPath || s.stop == null || ['win', 'loss', 'timeout', 'unfilled'].includes(s.status)) return '';
  const p = plan(s), ch = chase(s, A.S.ctxs[s.sym]?.b.at(-1).c);
  const g = p && p.mult < 1 ? ` · ${s.tier} grade, ${p.mult === 0.5 ? 'half' : 'quarter'} size` : '';
  const size = !p ? '' : p.tooBig ? `<span class="pl-size bad">Stop is too wide for ${usd(p.budget)} risk${g}: skip it.</span>` : `<span class="pl-size">Size: <b>${p.micro} ${esc(p.microSym)}</b> (${usd(p.micro * p.perMicro)} risk${g})${p.mini ? ` or ${p.mini} ${esc(s.sym)}` : ''}</span>`;
  const chTxt = ch.state === 'missed' || ch.state === 'late' ? `<span class="pl-chase ${ch.state}">${ch.state === 'missed' ? 'MISSED IT · ' : 'LATE · '}${esc(ch.msg)}</span>` : '';
  const mc = macroConflict(s, L.tape), rg = s.regime && s.regimeAdj ? `<span class="pl-rg ${s.regimeAdj > 0 ? 'up' : 'dn'}">${esc(s.regime)} day ${s.regimeAdj > 0 ? '+' : '−'}${Math.round(Math.abs(s.regimeAdj) * 100)}</span>` : '';
  const cgTxt = p?.corr ? `<span class="pl-chase late">Correlation guard: ${esc(p.corr.msg)}. Size halved, not blocked.</span>` : '';
  return `${size}${cgTxt}${chTxt}${rg}${mc.length ? `<span class="pl-chase late">Macro fights it: ${esc(mc.join('; '))}</span>` : ''}`;
}
export function chaseState(s) { return chase(s, A.S.ctxs[s.sym]?.b.at(-1).c); }
export function alertBody(s, base) {
  const p = plan(s), f = L.fresh;
  const lines = [base];
  if (s.watch) lines.push('WATCH only: this desk is still on paper. No size; take it only if you see it yourself.');
  else if (p && !p.tooBig) lines.push(`Size ${p.micro} ${p.microSym} = ${usd(p.micro * p.perMicro)} risk${p.mult < 1 ? ` (${s.tier} grade: ${p.mult === 0.5 ? 'half' : 'quarter'} size)` : ''}${p.corr ? ' (halved: same bet as an open trade)' : ''}`);
  if (!s.test) lines.push(invalidation(s, hhmm(A.validity(s))));
  if (f?.lastT) lines.push(`Data as of ${hhmm(f.lastT)} NY (${Math.round(f.age)}m behind)`);
  return lines.join('\n');
}

// ---------- one-tap trade log ----------
export function takeForm(s) {
  const p = plan(s) || { micro: 1 }, lk = locked();
  const open = trades().find(t => t.sig === s.id && calc(t).open), done = trades().find(t => t.sig === s.id && !calc(t).open);
  if (done) { const c = calc(done); return `<div class="take done"><b>You logged this trade.</b> ${c.pnl >= 0 ? 'Won' : 'Lost'} ${usd(netPnl(done, evalCfg().fees))} (${c.r == null ? '' : (c.r >= 0 ? '+' : '') + c.r.toFixed(2) + 'R'}). <button class="btn ghost" data-go="log">Review it</button></div>`; }
  if (open) return `<form class="take" data-close-trade="${esc(open.id)}"><b>You're in: ${esc(open.dir)} ${open.qty} ${open.micro ? INSTR[open.sym].micro : open.sym} at ${A.fmtP(open.sym, open.entry)}.</b> How did it end?
    <div class="take-row"><button class="btn primary" name="how" value="tp">Hit target ${A.fmtP(open.sym, open.target ?? s.tp1)}</button><button class="btn" name="how" value="sl">Stopped ${A.fmtP(open.sym, open.stop)}</button><button class="btn ghost" name="how" value="be">Breakeven</button></div>
    <div class="take-row"><label>Or exit at<input name="exit" type="number" step="any" placeholder="${A.fmtP(open.sym, A.S.ctxs[open.sym]?.b.at(-1).c)}"></label><button class="btn" name="how" value="px">Close</button></div></form>`;
  if (s.zPath || s.stop == null) return '';
  return `<form class="take" data-take="${esc(s.id)}">${lk ? `<p class="take-lock">The desk is locked: ${esc(lk.why)}. Logging it anyway counts as a rule break.</p>` : ''}
    <div class="take-row"><label>Fill<input name="entry" type="number" step="any" value="${s.entry}"></label><label>Contracts<input name="qty" type="number" min="1" step="1" value="${Math.max(1, p.micro || 1)}"></label><label class="ck"><input type="checkbox" name="micro" checked> ${esc(INSTR[s.sym].micro)}</label></div>
    <label class="why-l">Why are you taking it? <input name="why" maxlength="160" required placeholder="one line: e.g. swept Asia low, VP 64%, with the trend"></label>
    <button class="btn primary">I took it</button></form>`;
}
function logTake(form) {
  const s = [...A.S.extraCalls, ...A.S.sigs].find(x => x.id === form.dataset.take); if (!s) return;
  const f = form, all = trades(), now = Date.now();
  const t = { id: uid(), t: now, sym: s.sym, micro: f.micro.checked, dir: s.dir, qty: Math.max(1, +f.qty.value || 1), entry: +f.entry.value || s.entry, stop: s.stop, target: s.tp1, exit: null, tx: null,
    setup: s.vp ? 'vp' : s.sc ? 'sc' : s.desk, sig: s.id, why: f.why.value.trim(), notes: `From ${s.vp ? 'a VP call' : s.sc ? 'a Shot Caller call' : 'a desk setup'}: ${s.sym} ${s.dir} ${Math.round(s.conf * 100)}%`, emotions: [], ruleBreak: locked() ? locked().why : null,
    mood: A.store.get('checkin', {})[ny(now).date] || null };
  const ch = chaseState(s); if (ch.state !== 'ok') t.chase = ch.state;
  all.push(t); A.store.set('trades', all);
  A.toast(`Logged: ${t.dir} ${t.qty} ${t.micro ? INSTR[t.sym].micro : t.sym} at ${A.fmtP(t.sym, t.entry)}. Tap the alert again to close it.`);
  A.onJournal(); update(); A.refreshView();
}
function closeTake(form, how) {
  const all = trades(), t = all.find(x => x.id === form.dataset.closeTrade); if (!t) return;
  const px = how === 'tp' ? (t.target) : how === 'sl' ? t.stop : how === 'be' ? t.entry : +form.exit.value;
  if (!(px > 0)) return A.toast('Enter the exit price');
  t.exit = px; t.tx = Date.now(); A.store.set('trades', all);
  const c = calc(t); A.toast(`Closed: ${usd(c.pnl)} (${c.r == null ? '' : (c.r >= 0 ? '+' : '') + c.r.toFixed(2) + 'R'}). Quinn will review it on floor 5.`);
  A.onJournal(); update(); A.refreshView();
}

// ---------- alert checks: session opens, wake lock ----------
function everyTen() {
  update();
  const c = cfg(); if (!A.S.alertsOn || !c.sessionChecks) return;
  const now = Date.now(), n = ny(now), done = A.store.get('sessChecks', {});
  for (const s of A.settings.sessions) {
    if (s.extra) continue;
    const m = toMin(s.open || s.start); const d = (n.min - m + 1440) % 1440;
    const key = n.date + s.id;
    if (d <= 2 && !done[key] && n.dow !== 'Sat') { done[key] = 1; A.store.set('sessChecks', Object.fromEntries(Object.entries(done).slice(-30))); sessionCheck(s); }
  }
  wakeLock();
}
export function sessionCheck(s) {
  const f = L.fresh, lk = locked(), nw = news();
  const body = `${s.name} check: alerts are working.\n${f?.lastT ? `Data as of ${hhmm(f.lastT)} NY (${Math.round(f.age)}m behind) ${f.level === 'ok' ? 'OK' : f.why}` : 'No data loaded'}.\n${lk ? 'Desk LOCKED: ' + lk.why : `Day ${usd(L.ev.dayPnl)}, ${usd(L.ev.dayLeft)} left before the daily limit`}.${nw.next && nw.minsTo < 240 ? `\nRed news: ${nw.next.title} at ${hhmm(nw.next.t)}.` : ''}`;
  A.notify({ title: `${s.name} check ✓`, body, tag: 'check-' + s.id, priority: 3, tags: 'white_check_mark' });
  A.toast(`${s.name} check sent to your notifications${A.settings.ntfy ? ' and phone' : ''}.`);
}
async function wakeLock() {
  const c = cfg();
  const want = c.wake && A.S.alertsOn && !document.hidden && 'wakeLock' in navigator && !!A.sessionNow();
  if (want && !L.wake) { try { L.wake = await navigator.wakeLock.request('screen'); L.wake.addEventListener('release', () => { L.wake = null; }); } catch {} }
  else if (!want && L.wake) { L.wake.release().catch(() => {}); L.wake = null; }
}

// ---------- calendar ----------
async function loadCalendar() {
  let evs = [];
  try { const r = await fetch('/api/calendar', { cache: 'no-store' }); const j = await r.json(); if (r.ok && Array.isArray(j.events)) { evs = parseFF(j.events); L.calSrc = 'feed'; } } catch {}
  const fb = fallbackEvents();
  if (!evs.length) { L.calSrc = 'builtin'; evs = fb; }
  else for (const e of fb) if (!evs.some(x => Math.abs(x.t - e.t) < 3600e3)) evs.push(e);
  const mine = A.store.get('myNews', []).map(e => ({ ...e, impact: 'High', country: 'USD', src: 'you' }));
  L.cal = [...evs, ...mine].sort((a, b) => a.t - b.t); L.calAt = Date.now();
  update();
}
export const calendar = () => ({ events: L.cal, src: L.calSrc, at: L.calAt });

// ---------- Risk office (floor 8) ----------
export function renderRisk() {
  const ev = L.ev, c = evalCfg(), lk = locked(), r = rules(), p = ev.plan;
  const box = $('#riskBody'); if (!box) return;
  const pctBar = (v, cls = '') => `<div class="rbar ${cls}"><i style="width:${Math.max(0, Math.min(100, v * 100)).toFixed(1)}%"></i></div>`;
  const dayUsed = Math.max(0, -ev.dayPnl) / ev.dayLimit;
  $('#riskTop').innerHTML = `<div><small>Balance</small><b>${usd(ev.balance)}</b><span>${esc(p.name)}</span></div>
    <div class="${ev.dayPnl < 0 ? 'neg' : 'pos'}"><small>Today</small><b>${usd(ev.dayPnl)}</b>${pctBar(dayUsed, dayUsed > 0.6 ? 'bad' : '')}<span>${usd(ev.dayLeft)} left of the ${usd(ev.dayLimit)} daily limit</span></div>
    <div><small>Room to max drawdown</small><b class="${ev.room < 0.25 * p.mll ? 'neg' : ''}">${usd(ev.room)}</b>${pctBar(ev.room / p.mll, ev.room < 0.25 * p.mll ? 'bad' : 'ok')}<span>Floor ${usd(ev.floor)}${ev.floor >= ev.start + 100 ? ' (locked)' : ' (trails end of day)'}</span></div>
    <div><small>Profit target</small><b>${usd(ev.profit)}</b>${pctBar(ev.profit / p.target, 'gold')}<span>${ev.passed ? 'Target reached' : usd(ev.toTarget) + ' to go'} of ${usd(p.target)}</span></div>
    <div><small>Trades today</small><b>${ev.tradesToday} / ${r.maxTrades}</b><span>Max ${p.maxMini} minis or ${p.maxMicro} micros</span></div>`;
  $('#riskLock').innerHTML = lk ? `<div class="lockcard"><b>Harper locked the desk.</b> ${esc(lk.why)}. Alerts are held back and every call shows as locked until the next session starts at 18:00 New York. ${lk.hard ? 'This is a Lucid rule, so there is no override.' : '<button class="btn ghost" data-risk="override">Override for today (logged as a rule break)</button>'}</div>`
    : ev.warn ? `<div class="lockcard warn"><b>Careful.</b> ${ev.dayPnl <= -0.6 * ev.dayLimit ? `You've used ${Math.round(dayUsed * 100)}% of today's loss limit.` : `Only ${usd(ev.room)} left above the drawdown floor.`} One more loss and Harper locks the desk.</div>` : '';
  const cons = ev.cons;
  const consHTML = cons ? `<div class="cons ${cons.ok ? '' : 'bad'}"><b>Consistency ${Math.round(cons.limit * 100)}%</b> ${cons.total > 0 ? `best day ${usd(cons.best)} is ${Math.round((cons.share || 0) * 100)}% of ${usd(cons.total)} profit.` : 'no profit yet.'} ${cons.ok ? '' : `You need ${usd(cons.needTotal)} total profit before you can pass.`} ${cons.capToday > 0 ? `Stop today at about <b>${usd(cons.capToday)}</b> profit to stay inside it.` : 'Any big green day will set your best day, so spread profits over several days.'}</div>` : '';
  const planOpts = Object.entries(EVAL_PLANS).map(([k, v]) => `<option value="${k}" ${c.plan === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('');
  box.innerHTML = `${consHTML}
    <form id="evalCfg" class="tform risk-form"><h3 class="wide">Your Lucid account</h3>
      <label>Plan<select name="plan">${planOpts}</select></label>
      <label>Started (NY date)<input type="date" name="start" value="${esc(c.start)}"></label>
      <label>Start balance $<input type="number" name="startBal" step="1" value="${c.startBal || p.size}"></label>
      <label>Adjust balance $ <small>(match your dashboard)</small><input type="number" name="adj" step="1" value="${c.adj || 0}"></label>
      <label>Fees per contract, round trip $<input type="number" name="fees" step="0.01" min="0" value="${c.fees || 0}"></label>
      <label class="ck"><input type="checkbox" name="dllOn" ${c.dllOn !== false ? 'checked' : ''}> My plan has the daily loss limit on</label>
      <label class="ck"><input type="checkbox" name="lock" ${c.lock !== false ? 'checked' : ''}> Let Harper lock the desk when a limit is hit</label>
      ${c.plan === 'custom' ? `<label>Profit target $<input type="number" name="c_target" value="${p.target}"></label><label>Max loss (MLL) $<input type="number" name="c_mll" value="${p.mll}"></label><label>Daily loss limit $<input type="number" name="c_dll" value="${p.dll}"></label><label>Max minis<input type="number" name="c_maxMini" value="${p.maxMini}"></label><label>Consistency %<input type="number" name="c_cons" value="${p.consistency ? Math.round(p.consistency * 100) : ''}"></label>` : ''}
      <p class="sub wide">${esc(p.name)}: target ${usd(p.target)}, max loss ${usd(p.mll)} ${p.eod ? 'end-of-day trailing' : 'intraday trailing'} (locks at ${usd(ev.start + 100)}), daily loss ${usd(p.dll)}${p.consistency ? `, ${Math.round(p.consistency * 100)}% consistency` : ''}, ${p.maxMini} minis / ${p.maxMicro} micros. From Lucid's published rules; check your dashboard, firms change them. Your own daily limit (${usd(r.dailyLoss)}) and max trades (${r.maxTrades}) come from floor 5's rules and the tighter one wins.</p>
      <button class="btn primary wide">Save</button></form>`;
  A.renderRiskExtra?.();
}

// ---------- Market room (floor 9): calendar now, more context later ----------
export function renderMacro() {
  const box = $('#calBody'); if (!box) return;
  const c = cfg(), n = news(), now = Date.now();
  const upcoming = L.cal.filter(e => e.t > now - 3 * 3600e3).slice(0, 40);
  let lastDay = '';
  box.innerHTML = `<div class="cal-head">${n.active && c.newsPause ? `<div class="lockcard"><b>News pause.</b> ${esc(n.active.title)} at ${hhmm(n.active.t)}. Alerts are held from ${c.before} minutes before to ${c.after} minutes after red-folder news.</div>` : ''}
    <p class="sub">${L.calSrc === 'feed' ? 'US high and medium impact events from the Forex Factory weekly feed, New York time.' : 'The live calendar feed did not load, so this shows built-in dates only (FOMC and the usual jobs-report Friday). Add CPI and other releases yourself below.'}</p></div>
    <ol class="cal">${upcoming.map(e => { const d = ny(e.t), head = d.date !== lastDay ? `<li class="cal-day">${d.dow} ${d.date}</li>` : ''; lastDay = d.date; return head + `<li class="${e.impact === 'High' ? 'red' : 'amber'} ${e.t < now ? 'past' : ''}"><span class="t">${hhmm(e.t)}</span><b>${esc(e.title)}</b><span class="sub">${e.forecast ? 'f ' + esc(e.forecast) : ''}${e.previous ? ' · p ' + esc(e.previous) : ''}${e.src === 'you' ? ' · added by you' : e.src === 'builtin' ? ' · built-in' : ''}</span></li>`; }).join('') || '<li class="empty">No events loaded.</li>'}</ol>
    <form id="newsCfg" class="tform"><label class="ck wide"><input type="checkbox" name="newsPause" ${c.newsPause ? 'checked' : ''}> Pause alerts around red-folder news</label>
      <label>Minutes before<input type="number" name="before" min="0" max="60" value="${c.before}"></label><label>Minutes after<input type="number" name="after" min="0" max="60" value="${c.after}"></label><button class="btn wide">Save</button></form>
    <form id="myNews" class="tform"><h3 class="wide">Add an event</h3><label>Date<input type="date" name="d" value="${ny(now).date}" required></label><label>Time (NY)<input type="time" name="tm" value="08:30" required></label><label class="wide">Title<input name="title" maxlength="60" placeholder="CPI" required></label><button class="btn wide">Add</button></form>`;
  A.renderMacroExtra?.();
}

// ---------- events ----------
function events() {
  document.addEventListener('submit', e => {
    const f = e.target;
    if (f.matches('[data-take]')) { e.preventDefault(); logTake(f); }
    else if (f.matches('[data-close-trade]')) { e.preventDefault(); closeTake(f, e.submitter?.value || 'px'); }
    else if (f.id === 'evalCfg') {
      e.preventDefault();
      const c = evalCfg(); c.plan = f.plan.value; c.start = f.start.value || c.start; c.startBal = +f.startBal.value || null; c.adj = +f.adj.value || 0; c.fees = +f.fees.value || 0; c.dllOn = f.dllOn.checked; c.lock = f.lock.checked;
      if (f.c_target) c.custom = { target: +f.c_target.value, mll: +f.c_mll.value, dll: +f.c_dll.value, maxMini: +f.c_maxMini.value, maxMicro: +f.c_maxMini.value * 10, consistency: +f.c_cons.value ? +f.c_cons.value / 100 : null };
      if (EVAL_PLANS[c.plan] && EVAL_PLANS[c.plan].size !== planOf(evalCfg()).size) c.startBal = null;
      A.store.set('eval', c);
      const g = A.store.get('garage', {}); g.evalTarget = planOf(c).target; g.evalStart = c.start; A.store.set('garage', g);
      A.toast('Account saved'); update(); renderRisk();
    }
    else if (f.id === 'newsCfg') { e.preventDefault(); A.store.set('liveCfg', { ...cfg(), newsPause: f.newsPause.checked, before: Math.max(0, +f.before.value || 0), after: Math.max(0, +f.after.value || 0) }); A.toast('Saved'); update(); }
    else if (f.id === 'myNews') { e.preventDefault(); const list = A.store.get('myNews', []); const t = Date.parse(`${f.d.value}T${f.tm.value}:00`); // device-local → convert to NY by offset
      const nyT = nyFromLocal(f.d.value, f.tm.value); list.push({ t: nyT || t, title: f.title.value.trim() }); A.store.set('myNews', list.filter(x => x.t > Date.now() - 7 * 86400e3)); loadCalendar(); A.toast('Event added'); }
  });
  document.addEventListener('change', e => {
    if (e.target.closest('#evalCfg') && e.target.name === 'plan') { const c = evalCfg(); c.plan = e.target.value; if (c.plan === 'custom' && !c.custom) c.custom = { ...EVAL_PLANS.custom }; A.store.set('eval', c); update(); renderRisk(); }
  });
  const sf = $('#setForm');
  if (sf) { const c = cfg(); sf.lc_checks.checked = c.sessionChecks; sf.lc_wake.checked = c.wake;
    sf.addEventListener('change', e => { if (e.target.name === 'lc_checks' || e.target.name === 'lc_wake') { A.store.set('liveCfg', { ...cfg(), sessionChecks: sf.lc_checks.checked, wake: sf.lc_wake.checked }); wakeLock(); } }); }
  document.addEventListener('click', async e => {
    const at = e.target.closest('[data-atest]');
    if (at) { await alertTest(at.dataset.atest); return; }
    const b = e.target.closest('[data-risk]'); if (!b) return;
    if (b.dataset.risk === 'override') { const ev = L.ev; A.store.set('lockOverride', { day: ev.today, at: Date.now(), why: ev.lock?.why }); const br = A.store.get('ruleBreaks', []); br.push({ t: Date.now(), why: 'Overrode the desk lock: ' + (ev.lock?.why || '') }); A.store.set('ruleBreaks', br.slice(-100)); A.toast('Lock overridden for today. Harper noted it.'); update(); }
  });
}
async function alertTest(kind) {
  const st = $('#atestState'), f = $('#setForm'), say = t => { if (st) st.textContent = t; A.store.set('alertTested', ny(Date.now()).date); };
  try { A.unlockAudio && await A.unlockAudio(); } catch {}
  if (kind === 'sound') { A.vpChime(); say('Played the VP chime. If you heard nothing, check the ringer switch and volume, and turn Sound on above.'); return; }
  if (kind === 'notify') {
    if (!('Notification' in window)) return say(/iPhone|iPad/.test(navigator.userAgent) ? 'This browser has no page notifications. On iPhone, add the office to your Home Screen and open it from there, or use ntfy for phone push.' : 'This browser does not support notifications.');
    if (Notification.permission === 'default') await Notification.requestPermission().catch(() => {});
    if (Notification.permission !== 'granted') return say('Notifications are blocked for this site. Allow them in the browser\'s site settings, then test again.');
    const prev = A.settings.notify, prevN = A.settings.ntfy; A.settings.notify = true; A.settings.ntfy = '';
    await A.notify({ title: 'Quant Office test ✓', body: 'Page notifications work.', tag: 'test-n' });
    A.settings.notify = prev; A.settings.ntfy = prevN;
    return say('Sent a test notification. It should appear now.');
  }
  if (kind === 'ntfy') {
    const topic = (f?.ntfy.value || A.settings.ntfy || '').trim().replace(/[^\w-]/g, '');
    if (!topic) return say('Type an ntfy topic name above first, and subscribe to the same name in the ntfy app on your phone.');
    try { const r = await fetch('https://ntfy.sh/' + encodeURIComponent(topic), { method: 'POST', body: 'Phone push works. VP calls will arrive like this, with sound.', headers: { Title: 'Quant Office test', Tags: 'white_check_mark', Priority: '5' } }); say(r.ok ? `Sent to ntfy topic "${topic}". Check your phone. Save settings to keep the topic.` : `ntfy answered ${r.status}. Try again in a minute.`); }
    catch { say('Could not reach ntfy.sh from this network.'); }
  }
}
function nyFromLocal(date, tm) {
  const guess = Date.parse(`${date}T${tm}:00Z`);
  for (let off = -2; off <= 14; off++) { const t = guess + off * 3600e3, n = ny(t); if (n.date === date && `${String(n.hh).padStart(2, '0')}:${String(n.mm).padStart(2, '0')}` === tm) return t; }
  return null;
}
