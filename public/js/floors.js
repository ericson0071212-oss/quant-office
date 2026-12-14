// v3 levels: Shot Caller (7), CEO (6), Trade log (5), Directory (B1), Garage (P).
// app.js passes in an `api` object with shared state and helpers.
import { INSTRUMENTS, INSTR, DESKS, FLOORS, DEFAULT_SESSIONS } from './config.js';
import { ny, hhmm, toMin, inWin, sessionAt, tradingDay } from './time.js';
import { SC_SYMS, SC_THRESHOLD } from './engine.js';
import { calc, review, stats, parseQuick, DEFAULT_RULES } from './journal.js';
import { personSVG } from './people.js';
import { windowStrip } from './scenes.js';
import { CARS, carSVG } from './garage.js';

let A; // api
export function initFloors(api) { A = api; }
const deskById = Object.fromEntries(DESKS.map(d => [d.id, d]));
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const pct = x => Math.round(x * 100) + '%';
const usd = v => v == null ? '—' : (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
const rTxt = r => r == null ? '—' : (r >= 0 ? '+' : '') + r.toFixed(2) + 'R';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const QUANT_FLOORS = ['quant', 'lab'];

// ================= shared: journal storage =================
export const J = {
  trades: () => A.store.get('trades', []),
  saveTrades: v => A.store.set('trades', v),
  rules: () => ({ ...DEFAULT_RULES, ...A.store.get('rules', {}) }),
  garage: () => ({ evalTarget: 3000, evalStart: ny(Date.now()).date, evalPassed: false, payouts: [], entries: [], ...A.store.get('garage', {}) }),
  saveGarage: v => A.store.set('garage', v),
  chat: () => A.store.get('ceoChat', []),
  saveChat: v => A.store.set('ceoChat', v.slice(-200)),
  debriefs: () => A.store.get('debriefs', []),
  lessons: () => A.store.get('lessons', []),
};

// ================= focus (set with the CEO) =================
export function focusActive() {
  const f = A.S.focus;
  return f && f.markets?.length && Date.now() - f.setAt < 20 * 3600e3 ? f : null;
}
export function focusText(f = focusActive()) {
  if (!f) return '';
  const style = { quant: 'quant floor', ict: 'ICT floor', lab: 'research lab', all: 'every desk', calls: 'VP + Shot Caller calls only' }[f.style] || 'every desk';
  return `${f.session ? f.session + ': ' : ''}${f.markets.join(' + ')}${f.bias && f.bias !== 'both' ? ' ' + f.bias + 's only' : ''} · ${style} · max ${f.maxTrades} trade${f.maxTrades > 1 ? 's' : ''} · $${f.risk} risk`;
}
export function onFocus(s, f = focusActive()) {
  if (!f) return false;
  if (!f.markets.includes(s.sym)) return false;
  if (f.bias && f.bias !== 'both' && f.bias !== s.dir) return false;
  const fl = deskById[s.desk]?.floor;
  if (f.style === 'calls') return !!(s.vp || s.sc);
  if (f.style && f.style !== 'all' && fl !== f.style) return !!(s.vp || s.sc);
  return true;
}

// Net quant stance for a market: −1 (short) … +1 (long), from live quant and lab desk readings.
export function stance(sym) {
  let n = 0, d = 0;
  for (const desk of DESKS.filter(x => QUANT_FLOORS.includes(x.floor) && (!A.isLive || A.isLive(x.id)))) {
    const p = A.S.prox[desk.id]?.[sym]; if (!p || !p.side) continue;
    const w = 0.3 + p.p; n += (p.side === 'long' ? 1 : -1) * w * p.p; d += w;
  }
  return d ? Math.max(-1, Math.min(1, n / d * 1.6)) : 0;
}

// ================= SHOT CALLER (floor 7) =================
let scK = 0;
export function renderShot() {
  if (!$('#scPerson').firstChild) { $('#scPerson').innerHTML = personSVG('Dominic'); $('#scWindow').innerHTML = windowStrip('sc'); }
  const S = A.S, now = Date.now(), f = focusActive();
  const calls = S.sigs.filter(s => s.sc).slice(0, 40);
  const gauge = sym => {
    const v = stance(sym), c = S.ctxs[sym], px = c ? A.fmtP(sym, c.b.at(-1).c) : '—';
    const word = v > 0.35 ? 'LONG BIAS' : v < -0.35 ? 'SHORT BIAS' : 'NEUTRAL';
    return `<div class="gauge ${v > 0.35 ? 'long' : v < -0.35 ? 'short' : ''}"><div class="g-h"><b>${sym}</b><span class="num">${px}</span></div>
      <svg viewBox="0 0 120 70"><path d="M10 62 A50 50 0 0 1 110 62" stroke="#263042" stroke-width="10" fill="none"/><path d="M10 62 A50 50 0 0 1 60 12" stroke="rgba(255,93,93,.55)" stroke-width="10" fill="none" stroke-dasharray="2 3"/><path d="M60 12 A50 50 0 0 1 110 62" stroke="rgba(47,211,154,.55)" stroke-width="10" fill="none" stroke-dasharray="2 3"/>
      <line class="needle" x1="60" y1="62" x2="60" y2="20" style="transform:rotate(${(v * 80).toFixed(1)}deg)"/><circle cx="60" cy="62" r="5" fill="#eef0f4"/></svg>
      <small>${word} · ${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}</small></div>`;
  };
  $('#scScreens').innerHTML = SC_SYMS.map(gauge).join('');
  const scHTML = s => {
    const live = now < A.validity(s) && ['pending', 'open'].includes(s.status);
    return `<li class="call sc ${A.S.fresh.has(s.id) ? 'fresh' : ''} ${live ? '' : 'done'}" data-sig="${esc(s.id)}" tabindex="0">
      <div class="ct"><span class="dir ${s.dir}">${s.dir}</span><span class="sym">${esc(s.sym)}</span><span class="big">${pct(s.conf)}</span>${onFocus(s, f) ? '<span class="fbadge">FOCUS</span>' : ''}<span class="st ${live ? 'open' : s.status}">${live ? 'TAKE IT NOW · valid to ' + hhmm(A.validity(s)) : esc(A.status(s))}</span><span class="tm" style="margin-left:auto;color:var(--ink-2)">${A.when(s.t)}</span></div>
      <p class="say">${live ? 'Take it: ' : ''}${A.planLine(s)}</p>
      <small class="sub">${esc(deskById[s.desk].analyst)} (${esc(deskById[s.desk].name)}) · ${s.scWith ? `${s.scWith} other quant desk${s.scWith > 1 ? 's' : ''} agreed` : 'no quant desk disagreed in the last hour'}${s.vp ? ' · also a VP call' : ''}</small></li>`;
  };
  const isLive = s => now < A.validity(s) && ['pending', 'open'].includes(s.status), liveC = calls.filter(isLive), recent = calls.filter(s => !isLive(s));
  $('#scCalls').innerHTML = (liveC.length ? liveC.map(scHTML).join('') : '<li class="quiet"><b>No live call right now.</b><span>Dominic waits for a quant setup on NQ or ES at 55%+ with no quant desk pointing the other way.</span></li>') + (recent.length ? '<li class="subhead">Most recent</li>' + recent.slice(0, 2).map(scHTML).join('') : '');
  $('#scHist').innerHTML = recent.map(scHTML).join('') || '<li class="empty">No calls yet.</li>';
  // desk table
  const rows = DESKS.filter(d => QUANT_FLOORS.includes(d.floor) && (!A.isLive || A.isLive(d.id))).map(d => `<tr data-desk="${d.id}" tabindex="0"><td><b>${esc(d.analyst)}</b> <small class="sub">${esc(d.name)}</small></td>${SC_SYMS.map(sym => { const p = S.prox[d.id]?.[sym] || { p: 0 }; return `<td><span class="dir ${p.side || ''}">${p.side || '—'}</span> <span class="meter sm"><i style="width:${Math.round(p.p * 100)}%"></i></span><br><small class="sub">${esc(p.note || '')}</small></td>`; }).join('')}</tr>`).join('');
  $('#scDesks').innerHTML = `<div class="scroll"><table class="sc-table"><thead><tr><th>Desk</th>${SC_SYMS.map(s => `<th>${s}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const res = S.sigs.filter(s => s.sc && ['win', 'loss', 'timeout'].includes(s.status)), w = res.filter(s => s.status === 'win').length, r = res.reduce((a, s) => a + s.r, 0);
  $('#scRecord').innerHTML = `<div><b>${res.length}</b><small>calls resolved</small></div><div><b>${res.length ? pct(w / res.length) : '—'}</b><small>hit TP1 first</small></div><div><b>${res.length ? rTxt(r / res.length) : '—'}</b><small>avg per call</small></div>`;
  scTalk();
}
export function scTalk() {
  const b = $('#scBubble'); if (!b) return;
  const S = A.S, live = S.sigs.find(s => s.sc && Date.now() < A.validity(s) && ['pending', 'open'].includes(s.status));
  $('#scPerson').classList.toggle('calling', !!live);
  if (live) { b.className = 'bubble vp-bubble fire'; b.innerHTML = `<b>${live.sym} ${live.dir.toUpperCase()}. Now.</b> ${A.planLine(live)}`; return; }
  const lines = SC_SYMS.map(sym => { const v = stance(sym); return `${sym}: quant desks lean ${v > 0.35 ? 'long' : v < -0.35 ? 'short' : 'nowhere'} (${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}). ${Math.abs(v) < 0.35 ? 'No call. I don\'t trade noise.' : 'Waiting for a desk to trigger with it.'}`; });
  const top = [];
  for (const d of DESKS.filter(x => QUANT_FLOORS.includes(x.floor))) for (const sym of SC_SYMS) { const p = S.prox[d.id]?.[sym]; if (p) top.push({ d, sym, ...p }); }
  top.sort((a, z) => z.p - a.p);
  lines.push(...top.slice(0, 2).map(x => `${x.d.analyst} is closest on ${x.sym}: ${x.note}.`));
  lines.push('NQ and ES only. Quant only. Everything else is somebody else\'s problem.');
  const f = focusActive(); if (f) lines.push(`Session focus from the CEO: ${focusText(f)}.`);
  b.className = 'bubble vp-bubble'; b.textContent = lines[scK++ % lines.length];
}

// ================= TRADE LOG (floor 5) =================
const EMOS = ['Planned', 'Patient', 'Calm', 'Hesitant', 'FOMO', 'Revenge', 'Bored', 'Rushed'];
let tlSel = null, tlStep = 0;
function reviewCtx(t) {
  const S = A.S, b = S.ctxs[t.sym]?.b;
  const loaded = !!b && t.t >= b[0].t;
  return { trades: J.trades(), sigs: S.sigs, bars: b, focus: t.focus || null, sessions: A.settings.sessions, rules: J.rules(), loaded };
}
export function renderLog() {
  if (!$('#tlPerson').firstChild) {
    $('#tlPerson').innerHTML = personSVG('Quinn');
    const f = $('#tradeForm');
    f.sym.innerHTML = INSTRUMENTS.map(i => `<option value="${i.sym}">${i.sym} · ${esc(i.name)}</option>`).join('');
    f.setup.innerHTML = `<option value="own">My own idea</option><option value="vp">A VP call</option><option value="sc">A Shot Caller call</option>${FLOORS.map(fl => `<optgroup label="${esc(fl.name)}">${DESKS.filter(d => d.floor === fl.id).map(d => `<option value="${d.id}">${esc(d.name)} (${esc(d.analyst)})</option>`).join('')}</optgroup>`).join('')}`;
    $('#tlEmos').innerHTML = EMOS.map(e => `<label><input type="checkbox" name="emo" value="${e}"> ${e}</label>`).join('');
    resetTradeForm();
    const r = J.rules(), rf = $('#rulesForm');
    for (const k of Object.keys(DEFAULT_RULES)) rf[k].value = r[k];
  }
  const trades = J.trades().sort((a, b) => b.t - a.t), st = stats(trades);
  $('#tlStats').innerHTML = [
    ['Trades', st.n + (st.open ? ` <small>+${st.open} open</small>` : '')], ['Win rate', st.wr == null ? '—' : pct(st.wr)], ['Net P&L', `<span class="${st.net >= 0 ? 'pos' : 'neg'}">${usd(st.net)}</span>`],
    ['Avg R', rTxt(st.avgR)], ['Profit factor', st.pf == null ? '—' : st.pf === Infinity ? '∞' : st.pf.toFixed(2)], ['Max drawdown', usd(st.maxDD)],
  ].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('');
  $('#tlCurve').innerHTML = curveSVG(st.curve);
  // trades table
  $('#tlTrades').innerHTML = trades.length ? trades.map(t => {
    const c = calc(t), rv = review(t, reviewCtx(t));
    return `<tr class="trow ${tlSel === t.id ? 'sel' : ''}" data-trade="${t.id}" tabindex="0"><td>${A.when(t.t)}</td><td><b>${t.micro ? INSTR[t.sym].micro : t.sym}</b> ×${t.qty}</td><td><span class="dir ${t.dir}">${t.dir}</span></td><td class="n">${A.fmtP(t.sym, t.entry)}</td><td class="n">${c.open ? 'open' : A.fmtP(t.sym, t.exit)}</td><td class="n ${c.pnl >= 0 ? 'pos' : 'neg'}">${c.open ? '—' : usd(c.pnl)}</td><td class="n">${rTxt(c.r)}</td><td><span class="gradeb g${rv.grade}">${rv.grade}</span> <small class="sub">${rv.rights}✓ ${rv.wrongs}✗</small></td></tr>`;
  }).join('') : '<tr><td colspan="8" class="empty">No trades yet. Tell Quinn about your first one above, or use the full form.</td></tr>';
  // recurring mistakes & what's working
  const tally = {}, good = {};
  for (const t of trades) for (const it of review(t, reviewCtx(t)).items) { if (it.ok === false) tally[it.title] = (tally[it.title] || 0) + 1; if (it.ok === true) good[it.title] = (good[it.title] || 0) + 1; }
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5);
  $('#tlMistakes').innerHTML = `<div><h3>Recurring wrongs</h3><ol class="tally bad">${top(tally).map(([k, n]) => `<li><span>${esc(k)}</span><b>${n}×</b></li>`).join('') || '<li class="empty">None yet.</li>'}</ol></div>
    <div><h3>What you keep doing right</h3><ol class="tally good">${top(good).map(([k, n]) => `<li><span>${esc(k)}</span><b>${n}×</b></li>`).join('') || '<li class="empty">Log trades to see this.</li>'}</ol></div>
    <div><h3>By market</h3><ol class="tally">${Object.entries(st.bySym).sort((a, b) => b[1].pnl - a[1].pnl).map(([k, v]) => `<li><span>${k} · ${v.n} trades, ${pct(v.w / v.n)} win</span><b class="${v.pnl >= 0 ? 'pos' : 'neg'}">${usd(v.pnl)}</b></li>`).join('') || '<li class="empty">—</li>'}</ol></div>`;
  const lessons = J.lessons();
  $('#tlLessons').innerHTML = lessons.length ? lessons.slice(-12).reverse().map(l => `<li><span class="t">${esc(l.date)}</span> ${esc(l.text)}</li>`).join('') : '<li class="empty">Lessons you write after each review land here.</li>';
  if (!tlSel && trades[0]) { tlSel = trades[0].id; tlStep = 99; }
  renderReview();
}
function curveSVG(c) {
  if (c.length < 2) return '<p class="sub" style="margin:8px">Your equity curve appears after the first closed trade.</p>';
  const W = 600, H = 120, mn = Math.min(0, ...c), mx = Math.max(0, ...c), sy = v => H - 10 - (v - mn) / ((mx - mn) || 1) * (H - 20);
  const pts = c.map((v, i) => `${(i / (c.length - 1) * W).toFixed(1)},${sy(v).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="curve"><line x1="0" x2="${W}" y1="${sy(0)}" y2="${sy(0)}" stroke="#39445a" stroke-dasharray="4 4"/><polyline points="0,${sy(0)} ${pts} ${W},${sy(0)}" fill="rgba(91,140,255,.15)" stroke="none"/><polyline points="${pts}" fill="none" stroke="${c.at(-1) >= 0 ? '#2fd39a' : '#ff5d5d'}" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>`;
}
function renderReview() {
  const box = $('#tlReview'), bub = $('#tlBubble');
  const t = J.trades().find(x => x.id === tlSel);
  if (!t) { box.innerHTML = ''; bub.innerHTML = 'Hi, I\'m Quinn. I log every trade and walk you through what you did right and wrong. Tell me about a trade in plain words, like <i>"long 2 MNQ 25800 stop 25780 target 25840 exit 25835"</i>.'; return; }
  const rv = review(t, reviewCtx(t)), c = rv.c, items = rv.items, n = Math.min(tlStep, items.length);
  const head = `${t.sym} ${t.dir} ×${t.qty}${t.micro ? ' micro' : ''} at ${A.fmtP(t.sym, t.entry)}, ${A.when(t.t)}`;
  if (tlStep === 0) bub.innerHTML = `Let's go through your <b>${esc(head)}</b>. ${c.open ? 'It\'s still open.' : `Result: <b class="${c.pnl >= 0 ? 'pos' : 'neg'}">${usd(c.pnl)}</b> (${rTxt(c.r)}).`} I found ${rv.rights} thing${rv.rights === 1 ? '' : 's'} you did right and ${rv.wrongs} wrong. Ready?`;
  else if (tlStep <= items.length) { const it = items[tlStep - 1]; bub.innerHTML = `<b>${it.ok === true ? '✓ Right:' : it.ok === false ? '✗ Wrong:' : it.ok === 'warn' ? '△ Worth a look:' : 'ℹ'} ${esc(it.title)}.</b> ${esc(it.detail)}`; }
  else bub.innerHTML = `That's grade <b>${rv.grade}</b>. ${rv.wrongs ? `The fix: <b>${esc(items.find(x => x.ok === false).title.toLowerCase())}</b>. ` : 'Clean execution, repeat exactly this. '}What's the one lesson you take from it?`;
  const done = tlStep > items.length;
  box.innerHTML = `<div class="rv-head"><h3>Review · ${esc(head)}</h3><span class="gradeb g${rv.grade} big">${rv.grade}</span></div>
    <div class="rv-nums"><div><small>P&L</small><b class="${c.pnl >= 0 ? 'pos' : 'neg'}">${c.open ? 'open' : usd(c.pnl)}</b></div><div><small>R</small><b>${rTxt(c.r)}</b></div><div><small>Risk</small><b>${usd(c.riskUsd)}</b></div><div><small>MAE / MFE</small><b>${rv.ex ? `${rv.ex.mae.toFixed(2)} / ${rv.ex.mfe.toFixed(2)}R` : '—'}</b></div><div><small>Matched</small><b>${rv.match ? esc(deskById[rv.match.desk].name) + ' ' + pct(rv.match.conf) : '—'}</b></div></div>
    <ol class="rv-list">${items.map((it, k) => `<li class="${it.ok === true ? 'ok' : it.ok === false ? 'bad' : it.ok === 'warn' ? 'warn' : 'info'} ${k < n || done ? 'shown' : ''}"><b>${it.ok === true ? '✓' : it.ok === false ? '✗' : it.ok === 'warn' ? '△' : 'ℹ'} ${esc(it.title)}</b><span>${esc(it.detail)}</span></li>`).join('')}</ol>
    <div class="toolbar">${done ? '' : `<button class="btn primary" data-tl="next">${tlStep === 0 ? 'Walk me through it' : 'Next point'}</button><button class="btn ghost" data-tl="all">Show everything</button>`}
    ${done ? `<form class="lesson" id="lessonForm"><input name="lesson" placeholder="The lesson from this trade…" value="${esc(t.lesson || '')}" maxlength="200"><button class="btn primary">Save lesson</button></form>` : ''}
    ${c.open ? `<button class="btn" data-tl="close">Close it</button>` : ''}<button class="btn ghost" data-tl="edit">Edit</button><button class="btn ghost danger" data-tl="del">Delete</button></div>
    ${t.notes ? `<p class="sub">Your notes: ${esc(t.notes)}</p>` : ''}`;
}
function resetTradeForm(t) {
  const f = $('#tradeForm'), n = new Date(t ? t.t : Date.now()), loc = d => new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  f.reset(); f.id.value = t?.id || ''; f.when.value = loc(n); f.sym.value = t?.sym || (focusActive()?.markets[0]) || 'NQ'; f.micro.checked = t ? !!t.micro : true;
  f.dir.value = t?.dir || 'long'; f.qty.value = t?.qty || 1;
  for (const k of ['entry', 'stop', 'target', 'exit']) f[k].value = t?.[k] ?? '';
  f.exitWhen.value = t?.tx ? loc(new Date(t.tx)) : ''; f.setup.value = t?.setup || 'own'; f.notes.value = t?.notes || '';
  $$('#tlEmos input').forEach(x => (x.checked = !!t?.emotions?.includes(x.value)));
  $('#tradeSubmit').textContent = t ? 'Save changes' : 'Log trade';
}
function saveTrade(t, msg) {
  const all = J.trades(), i = all.findIndex(x => x.id === t.id);
  const f = focusActive();
  if (f && !t.focus) t.focus = { markets: f.markets, bias: f.bias, maxTrades: f.maxTrades, session: f.session };
  if (i >= 0) all[i] = t; else all.push(t);
  J.saveTrades(all); tlSel = t.id; tlStep = 0;
  A.toast(msg || 'Trade logged. Quinn is reviewing it.');
  renderLog(); A.onJournal?.();
}
export function logEvents() {
  $('#tradeForm').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, num = v => (v === '' ? null : +v);
    const t = { id: f.id.value || uid(), t: new Date(f.when.value).getTime() || Date.now(), sym: f.sym.value, micro: f.micro.checked, dir: f.dir.value, qty: Math.max(1, +f.qty.value || 1),
      entry: num(f.entry.value), stop: num(f.stop.value), target: num(f.target.value), exit: num(f.exit.value), tx: f.exitWhen.value ? new Date(f.exitWhen.value).getTime() : (f.exit.value ? Date.now() : null),
      setup: f.setup.value, notes: f.notes.value.trim().slice(0, 500), emotions: $$('#tlEmos input:checked').map(x => x.value) };
    if (t.entry == null) return A.toast('Entry price is needed');
    const old = J.trades().find(x => x.id === t.id); if (old) { t.lesson = old.lesson; t.focus = old.focus; }
    saveTrade(t, old ? 'Trade updated' : null); resetTradeForm();
    $('#tlFull').open = false;
  });
  $('#quickLog').addEventListener('submit', e => {
    e.preventDefault();
    const inp = e.target.q, p = parseQuick(inp.value);
    if (!p.ok) { $('#tlBubble').innerHTML = `I couldn't find the ${p.missing.join(', ')}. Try: <i>short 1 ES at 7030 stop 7040 target 7010 exit 7018</i>.`; return; }
    saveTrade({ id: uid(), ...p.trade, setup: 'own', emotions: [], notes: inp.value.trim().slice(0, 300) });
    inp.value = '';
  });
  $('#rulesForm').addEventListener('change', e => {
    const f = e.currentTarget, r = {};
    for (const k of Object.keys(DEFAULT_RULES)) r[k] = Math.max(0, +f[k].value || DEFAULT_RULES[k]);
    A.store.set('rules', r); renderLog(); A.toast('Rules saved');
  });
  $('#log').addEventListener('click', e => {
    const row = e.target.closest('[data-trade]'); if (row) { tlSel = row.dataset.trade; tlStep = 0; renderLog(); $('#tlReview').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    const b = e.target.closest('[data-tl]'); if (!b) return;
    const a = b.dataset.tl, all = J.trades(), t = all.find(x => x.id === tlSel);
    if (a === 'next') { tlStep++; renderReview(); }
    else if (a === 'all') { tlStep = 999; renderReview(); }
    else if (a === 'edit' && t) { resetTradeForm(t); $('#tlFull').open = true; $('#tradeForm').scrollIntoView({ behavior: 'smooth' }); }
    else if (a === 'close' && t) { const px = A.S.ctxs[t.sym]?.b.at(-1).c; resetTradeForm({ ...t, exit: px ? Math.round(px / INSTR[t.sym].tick) * INSTR[t.sym].tick : '' }); $('#tlFull').open = true; $('#tradeForm').exit.focus(); }
    else if (a === 'del' && t) { if (!confirmDelete(b)) return; J.saveTrades(all.filter(x => x.id !== t.id)); tlSel = null; renderLog(); A.toast('Trade deleted'); A.onJournal?.(); }
    else if (a === 'export') { const blob = new Blob([JSON.stringify({ trades: all, lessons: J.lessons(), rules: J.rules(), garage: J.garage(), debriefs: J.debriefs(), ceoChat: J.chat() }, null, 1)], { type: 'application/json' }); const u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = `quant-office-journal-${ny(Date.now()).date}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
    else if (a === 'import') $('#importFile').click();
  });
  $('#log').addEventListener('submit', e => {
    if (e.target.id !== 'lessonForm') return; e.preventDefault();
    const txt = e.target.lesson.value.trim(); if (!txt) return;
    const all = J.trades(), t = all.find(x => x.id === tlSel); if (t) { t.lesson = txt; J.saveTrades(all); }
    const ls = J.lessons(); ls.push({ date: ny(Date.now()).date, text: txt, trade: tlSel }); A.store.set('lessons', ls.slice(-200));
    $('#tlBubble').innerHTML = `Saved: <b>${esc(txt)}</b>. I'll remind Harper about it in your next briefing.`; renderLog();
  });
  $('#importFile').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (!Array.isArray(d.trades)) throw new Error('no trades');
      const have = new Set(J.trades().map(t => t.id)), add = d.trades.filter(t => t && t.id && !have.has(t.id) && INSTR[t.sym] && isFinite(t.entry));
      J.saveTrades([...J.trades(), ...add]);
      if (Array.isArray(d.lessons)) A.store.set('lessons', [...J.lessons(), ...d.lessons].slice(-200));
      if (d.garage && typeof d.garage === 'object') J.saveGarage({ ...J.garage(), ...d.garage });
      A.toast(`Imported ${add.length} trade${add.length === 1 ? '' : 's'}`); renderLog();
    } catch { A.toast('That file is not a Quant Office journal export'); }
    e.target.value = '';
  });
}
function confirmDelete(btn) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1'; btn.textContent = 'Tap again to delete'; setTimeout(() => { delete btn.dataset.armed; btn.textContent = 'Delete'; }, 3000);
  return false;
}

// ================= CEO (floor 6) =================
let flow = null; // { kind, step, draft, sel }
function say(who, html, opts) { const c = J.chat(); c.push({ who, html, t: Date.now(), opts }); J.saveChat(c); }
const me = txt => say('me', esc(txt));
function sessionsNow() {
  const now = Date.now(), m = ny(now).min, ss = A.settings.sessions;
  const cur = ss.find(s => inWin(m, s.start, s.end));
  const next = ss.map(s => ({ s, d: (toMin(s.start) - m + 1440) % 1440 })).sort((a, b) => a.d - b.d)[0];
  const ended = ss.map(s => ({ s, d: (m - toMin(s.end) + 1440) % 1440 })).sort((a, b) => a.d - b.d)[0];
  return { cur, next, ended };
}
function marketPicks() {
  const S = A.S, score = {};
  for (const sym of A.symsOn()) {
    const res = S.sigs.filter(s => s.sym === sym && (s.vp || s.sc) && ['win', 'loss', 'timeout'].includes(s.status));
    const w = res.filter(s => s.status === 'win').length;
    const jr = stats(J.trades().filter(t => t.sym === sym));
    score[sym] = { n: res.length, wr: res.length ? w / res.length : null, s: (res.length ? (w + 1) / (res.length + 2) : 0.4) + (jr.n ? Math.sign(jr.net) * 0.05 : 0) + (sym === 'NQ' ? 0.03 : 0) };
  }
  return Object.entries(score).sort((a, b) => b[1].s - a[1].s);
}
function biasRead(markets) {
  const v = markets.reduce((a, s) => a + stance(s), 0) / Math.max(1, markets.length);
  return { v, bias: v > 0.3 ? 'long' : v < -0.3 ? 'short' : 'both' };
}
function lastDebrief() { return J.debriefs().at(-1); }
const STEPS = ['session', 'markets', 'bias', 'style', 'limits', 'notes'];
function ask(step) {
  const d = flow.draft, S = A.S;
  flow.step = step;
  if (step === 'session') {
    const { cur, next } = sessionsNow();
    say('ceo', `Which session are we planning?${cur ? ` The ${esc(cur.name)} is live right now.` : ` The ${esc(next.s.name)} starts at ${next.s.start}.`}`, A.settings.sessions.map(s => ({ v: s.name, l: s.name })));
  } else if (step === 'markets') {
    const picks = marketPicks(), top = picks.slice(0, 2).map(x => x[0]), ld = lastDebrief();
    const rec = ld?.rec?.markets?.length ? ld.rec.markets : top;
    flow.sel = new Set(rec);
    say('ceo', `Which markets? My pick is <b>${rec.join(' and ')}</b>${ld?.rec ? ' (from our last debrief)' : ''}. ${picks.slice(0, 3).filter(x => x[1].n).map(([s, x]) => `${s}: ${x.n} VP/Shot Caller calls this week, ${pct(x.wr)} hit TP1`).join('; ') || 'The desks haven\'t built a record yet this week.'}. Tap to toggle, then Done.`, [...A.symsOn().map(s => ({ v: s, l: s, toggle: true })), { v: 'done', l: 'Done', primary: true }]);
  } else if (step === 'bias') {
    const b = biasRead(d.markets);
    say('ceo', `Direction? The quant desks read <b>${d.markets.map(s => `${s} ${stance(s) >= 0 ? '+' : ''}${(stance(s) * 100).toFixed(0)}`).join(', ')}</b> on a −100 to +100 scale, so I'd say <b>${b.bias === 'both' ? 'no bias, take both sides' : b.bias + 's only'}</b>.`, [{ v: 'long', l: 'Longs only' }, { v: 'short', l: 'Shorts only' }, { v: 'both', l: 'Both sides' }]);
  } else if (step === 'style') {
    say('ceo', 'Which playbook leads?', [{ v: 'calls', l: 'Only VP + Shot Caller calls' }, { v: 'quant', l: 'Quant floor' }, { v: 'ict', l: 'ICT / SMC floor' }, { v: 'lab', l: 'Research lab' }, { v: 'all', l: 'Every desk' }]);
  } else if (step === 'limits') {
    const r = J.rules();
    say('ceo', `Limits. Your standing rules are ${r.maxTrades} trades and $${r.risk} risk per trade. For this session?`, [{ v: '1|' + r.risk, l: `1 trade · $${r.risk}` }, { v: '2|' + r.risk, l: `2 trades · $${r.risk}` }, { v: `${r.maxTrades}|${r.risk}`, l: `${r.maxTrades} trades · $${r.risk}` }, { v: `2|${Math.round(r.risk / 2)}`, l: `2 trades · $${Math.round(r.risk / 2)} (half size)` }]);
  } else if (step === 'notes') {
    const ls = J.lessons().at(-1);
    say('ceo', `Anything personal to hold yourself to?${ls ? ` Last lesson you wrote: <i>"${esc(ls.text)}"</i>.` : ''} Type it, or skip.`, [{ v: ls ? ls.text : '', l: ls ? 'Use my last lesson' : 'Skip' }, { v: '', l: 'Skip' }]);
  }
}
function finishBrief() {
  const d = flow.draft;
  A.S.focus = { ...d, setAt: Date.now(), date: ny(Date.now()).date };
  A.store.set('focus', A.S.focus);
  say('ceo', `Locked in. <b>Session focus: ${esc(focusText(A.S.focus))}</b>${d.notes ? `. Your rule: <i>${esc(d.notes)}</i>` : ''}. Every floor now leads with this: the desks cycle these markets first, the VP and Shot Caller flag focus calls, and alerts only fire for them. Come back after the session and we'll debrief.`, [{ v: 'stats', l: 'My stats' }, { v: 'go:ph', l: 'Go to the VP' }, { v: 'go:shot', l: 'Go to the Shot Caller' }]);
  flow = null; A.onFocus?.();
}
function startBrief() { flow = { kind: 'brief', draft: {} }; say('ceo', 'Let\'s plan it. Six quick questions.'); ask('session'); }
function answer(v, label) {
  if (!flow) return;
  const d = flow.draft, st = flow.step;
  if (flow.kind === 'brief') {
    if (st === 'session') { d.session = v; me(label || v); ask('markets'); }
    else if (st === 'markets') {
      if (v !== 'done') { flow.sel.has(v) ? flow.sel.delete(v) : flow.sel.add(v); renderCeo(); return; }
      if (!flow.sel.size) return; d.markets = [...flow.sel]; me(d.markets.join(', ')); ask('bias');
    } else if (st === 'bias') { d.bias = v; me(label || v); ask('style'); }
    else if (st === 'style') { d.style = v; me(label || v); ask('limits'); }
    else if (st === 'limits') { const [n, r] = String(v).split('|').map(Number); d.maxTrades = n || 2; d.risk = r || J.rules().risk; me(label || v); ask('notes'); }
    else if (st === 'notes') { d.notes = String(v || '').slice(0, 200); me(d.notes || 'Skip'); finishBrief(); }
  } else if (flow.kind === 'debrief') {
    if (st === 'rate') { flow.draft.rating = +v; me(`${v} / 5`); flow.step = 'words'; say('ceo', 'In one line: what do you repeat next time, and what do you fix?'); }
    else if (st === 'words') { flow.draft.words = String(v).slice(0, 300); me(v); finishDebrief(); }
  }
  renderCeo();
}
function startDebrief() {
  const S = A.S, { cur, ended } = sessionsNow(), ses = cur || ended.s, f = focusActive() || A.S.focus;
  const today = ny(Date.now()).date;
  const inS = t => inWin(ny(t).min, ses.start, ses.end) && Date.now() - t < 20 * 3600e3;
  let trades = J.trades().filter(t => inS(t.t)), scope = ses.name;
  if (!trades.length) { trades = J.trades().filter(t => ny(t.t).date === today); scope = 'today'; }
  const st = stats(trades), reviews = trades.map(t => review(t, reviewCtx(t)));
  const wrongs = {}; reviews.forEach(r => r.items.filter(i => i.ok === false).forEach(i => (wrongs[i.title] = (wrongs[i.title] || 0) + 1)));
  const topWrong = Object.entries(wrongs).sort((a, b) => b[1] - a[1]);
  const calls = S.sigs.filter(s => (s.vp || s.sc) && inS(s.t)), cw = calls.filter(s => s.status === 'win').length, cres = calls.filter(s => ['win', 'loss', 'timeout'].includes(s.status)).length;
  const onF = f ? trades.filter(t => f.markets.includes(t.sym) && (!f.bias || f.bias === 'both' || f.bias === t.dir)).length : null;
  let html = `<b>Debrief · ${esc(scope)}</b><br>`;
  html += trades.length ? `You took <b>${trades.length}</b> trade${trades.length > 1 ? 's' : ''}: ${st.n} closed, net <b class="${st.net >= 0 ? 'pos' : 'neg'}">${usd(st.net)}</b>, ${st.wr == null ? '' : pct(st.wr) + ' win rate, '}avg ${rTxt(st.avgR)}. Grades: ${reviews.map(r => r.grade).join(' ')}.` : 'You didn\'t log any trades. If you traded, log them on floor 5 first so I can be straight with you.';
  if (f) html += `<br>Plan was <i>${esc(focusText(f))}</i>. ${trades.length ? `${onF} of ${trades.length} trades were on plan${f.maxTrades && trades.length > f.maxTrades ? `, and you went over the ${f.maxTrades}-trade limit` : ''}.` : ''}`;
  html += `<br>The desks: ${calls.length ? `${calls.length} VP/Shot Caller call${calls.length > 1 ? 's' : ''} in that window, ${cres ? `${cw} of ${cres} resolved hit TP1` : 'none resolved yet'}.` : 'no VP or Shot Caller calls in that window.'}`;
  if (topWrong.length) html += `<br>What hurt: <b>${topWrong.slice(0, 2).map(([k, n]) => `${esc(k.toLowerCase())} (${n}×)`).join(', ')}</b>.`;
  flow = { kind: 'debrief', step: 'rate', draft: { session: ses.name, scope, trades: trades.length, net: st.net, wr: st.wr, topWrong: topWrong.map(x => x[0]), calls: calls.length, callWins: cw, onF, focus: f ? { ...f } : null } };
  say('ceo', html);
  say('ceo', 'Rate your discipline, 1 to 5. Be honest, nobody else sees this.', [1, 2, 3, 4, 5].map(n => ({ v: String(n), l: String(n) })));
}
function finishDebrief() {
  const d = flow.draft, S = A.S, r = J.rules(), { next } = sessionsNow();
  // Recommendation for the next session, built from these results.
  const jt = J.trades().filter(t => Date.now() - t.t < 3 * 86400e3), bySym = stats(jt).bySym;
  let markets = Object.entries(bySym).filter(([, v]) => v.pnl > 0).sort((a, b) => b[1].pnl - a[1].pnl).map(x => x[0]).slice(0, 2);
  if (!markets.length) markets = marketPicks().slice(0, 2).map(x => x[0]);
  if (d.focus && d.onF != null && d.trades && d.onF === d.trades && d.net > 0) markets = d.focus.markets;
  const broke = t => d.topWrong.includes(t);
  let maxTrades = d.focus?.maxTrades || r.maxTrades;
  if (broke('Over the trade limit') || broke('Broke the two-loss rule') || broke('Possible revenge trade') || d.rating <= 2) maxTrades = Math.max(1, maxTrades - 1);
  const style = broke('No desk saw this trade') || broke('Traded against a live call') || d.rating <= 2 ? 'calls' : d.focus?.style || 'calls';
  const risk = broke('Risked more than your plan') || (d.net < 0 && broke('Held past the stop')) ? Math.round((d.focus?.risk || r.risk) * 0.5) : d.focus?.risk || r.risk;
  const fixes = { 'No stop logged': 'Stop goes in before the entry.', 'Held past the stop': 'The stop is the stop. No moving it.', 'Possible revenge trade': 'After a loss, wait 15 minutes before anything.', 'Over the trade limit': `Hard stop after ${maxTrades} trades.`, 'Broke the two-loss rule': 'Two losses and you\'re done for the session.', 'No desk saw this trade': 'Only trades a desk flagged.', 'Off the session focus': 'Only the focus markets and direction.', 'Risked more than your plan': `Size to $${risk} risk, no more.`, 'Traded against a live call': 'Never fade a live VP or Shot Caller call.' };
  const notes = d.topWrong.map(w => fixes[w]).filter(Boolean)[0] || (d.words ? d.words : '');
  const rec = { session: next.s.name, markets, bias: biasRead(markets).bias, style, maxTrades, risk, notes };
  const all = J.debriefs(); all.push({ ...d, t: Date.now(), date: ny(Date.now()).date, rec }); A.store.set('debriefs', all.slice(-100));
  flow = { kind: 'rec', rec };
  say('ceo', `Noted. Here's what I want for the <b>${esc(next.s.name)}</b>, based on that: <b>${esc(focusText({ ...rec, setAt: Date.now() }))}</b>${notes ? `. Rule: <i>${esc(notes)}</i>` : ''}.`, [{ v: 'adopt', l: 'Make it the focus', primary: true }, { v: 'brief', l: 'Adjust it' }]);
}
function ceoIntent(txt) {
  const s = txt.toLowerCase();
  if (flow && flow.kind === 'brief') {
    if (flow.step === 'markets') { const found = A.symsOn().filter(x => new RegExp(`\\b${x.toLowerCase()}\\b`).test(s) || (x === 'ES' && /\b(spy|spx|s&p)\b/.test(s)) || (x === 'NQ' && /\b(nas|nasdaq)\b/.test(s)) || (x === 'GC' && /gold/.test(s)) || (x === 'SI' && /silver/.test(s))); if (found.length) { flow.sel = new Set(found); return answer('done'); } }
    if (flow.step === 'bias') return answer(/short|sell|bear/.test(s) ? 'short' : /long|buy|bull/.test(s) ? 'long' : 'both', txt);
    if (flow.step === 'style') return answer(/ict|smc/.test(s) ? 'ict' : /lab|research|math/.test(s) ? 'lab' : /quant/.test(s) ? 'quant' : /call|vp|shot/.test(s) ? 'calls' : 'all', txt);
    if (flow.step === 'limits') { const n = s.match(/(\d+)\s*trade/), r = s.match(/\$?\s*(\d{2,5})\b(?!\s*trade)/); return answer(`${n ? n[1] : 2}|${r ? r[1] : J.rules().risk}`, txt); }
    if (flow.step === 'notes') return answer(txt);
    if (flow.step === 'session') { const m = A.settings.sessions.find(x => s.includes(x.id) || s.includes(x.name.toLowerCase().split(' ')[0])); if (m) return answer(m.name, txt); }
  }
  if (flow && flow.kind === 'debrief') return answer(flow.step === 'rate' ? (s.match(/[1-5]/)?.[0] || '3') : txt, txt);
  me(txt);
  if (/debrief|recap|how did|review/.test(s)) return startDebrief();
  if (/plan|brief|focus|set ?up|prepare|start/.test(s)) return startBrief();
  if (/stat|how am i|p&l|pnl|record/.test(s)) return statsReply();
  const p = parseQuick(txt);
  if (p.ok) {
    const t = { id: uid(), ...p.trade, setup: 'own', emotions: [], notes: txt.slice(0, 300) };
    const all = J.trades(); all.push(t); J.saveTrades(all); A.onJournal?.();
    const rv = review(t, reviewCtx(t));
    return say('ceo', `Logged your ${t.sym} ${t.dir} at ${A.fmtP(t.sym, t.entry)}. Quinn graded it <b>${rv.grade}</b>: ${rv.rights} right, ${rv.wrongs} wrong${rv.wrongs ? `, starting with <i>${esc(rv.items.find(i => i.ok === false).title.toLowerCase())}</i>` : ''}.`, [{ v: 'go:log', l: 'Walk me through it' }]);
  }
  const notes = A.store.get('ceoNotes', []); notes.push({ t: Date.now(), text: txt.slice(0, 400) }); A.store.set('ceoNotes', notes.slice(-200));
  say('ceo', 'Written in your journal. Anything else? I can plan the next session, debrief the last one, or pull your stats.', [{ v: 'brief', l: 'Plan a session' }, { v: 'debrief', l: 'Debrief' }, { v: 'stats', l: 'My stats' }]);
}
function statsReply() {
  const st = stats(J.trades()), g = J.garage(), pay = g.payouts.reduce((a, p) => a + p.amount, 0);
  say('ceo', st.n ? `All time: <b>${st.n}</b> closed trades, ${pct(st.wr)} win rate, net <b class="${st.net >= 0 ? 'pos' : 'neg'}">${usd(st.net)}</b>, avg ${rTxt(st.avgR)}, worst drawdown ${usd(st.maxDD)}. ${g.evalPassed ? `Eval passed, payouts so far ${usd(pay)} of $5,000 for the M2.` : `Eval progress ${usd(evalPnl(g))} of ${usd(g.evalTarget)}.`}` : 'No closed trades logged yet. Log them on floor 5 or just tell me, like "long 2 MNQ 25800 stop 25780 exit 25830".', [{ v: 'go:log', l: 'Open the trade log' }, { v: 'go:garage', l: 'Garage' }]);
}
function greet() {
  const { cur, next, ended } = sessionsNow(), f = focusActive(), h = ny(Date.now()).hh;
  const hi = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const debriefed = J.debriefs().some(d => d.date === ny(Date.now()).date && d.session === ended.s.name);
  if (ended.d < 240 && !debriefed && !cur) say('ceo', `${hi}. The <b>${esc(ended.s.name)}</b> closed ${ended.d < 60 ? ended.d + ' minutes' : Math.round(ended.d / 60) + ' hours'} ago. Let's go over it before we plan the next one.`, [{ v: 'debrief', l: 'Debrief now', primary: true }, { v: 'brief', l: 'Plan the next session' }, { v: 'stats', l: 'My stats' }]);
  else if (f) say('ceo', `${hi}. We're set: <b>${esc(focusText(f))}</b>. ${cur ? `The ${esc(cur.name)} is live.` : `${esc(next.s.name)} opens at ${next.s.start}.`} Stick to it.`, [{ v: 'brief', l: 'Change the focus' }, { v: 'debrief', l: 'Debrief' }, { v: 'stats', l: 'My stats' }]);
  else say('ceo', `${hi}. I'm Harper. Before every session we set one focus, and after it we debrief. ${cur ? `The <b>${esc(cur.name)}</b> is live right now and we have no plan.` : `The <b>${esc(next.s.name)}</b> opens at ${next.s.start}.`} Let's set it.`, [{ v: 'brief', l: 'Plan the session', primary: true }, { v: 'debrief', l: 'Debrief' }, { v: 'stats', l: 'My stats' }]);
}
export function renderCeo() {
  if (!$('#ceoPerson').firstChild) { $('#ceoPerson').innerHTML = personSVG('Harper'); $('#ceoWindow').innerHTML = windowStrip('ceo'); }
  const c = J.chat();
  if (!c.length || Date.now() - c.at(-1).t > 2 * 3600e3) { if (!flow) greet(); }
  const log = J.chat().slice(-40);
  $('#ceoLog').innerHTML = log.map(m => `<li class="${m.who}"><span class="who">${m.who === 'ceo' ? 'Harper' : 'You'}</span><div>${m.html}</div><time>${hhmm(m.t)}</time></li>`).join('');
  const last = log.at(-1), opts = last?.who === 'ceo' ? last.opts || [] : [];
  $('#ceoQuick').innerHTML = opts.map(o => `<button class="btn ${o.primary ? 'primary' : ''} ${o.toggle && flow?.sel?.has(o.v) ? 'on' : ''}" data-ceo="${esc(o.v)}">${esc(o.l)}</button>`).join('');
  const sc = $('#ceoLog'); sc.scrollTop = sc.scrollHeight;
  const f = focusActive();
  $('#ceoFocus').innerHTML = f ? `<small>SESSION FOCUS</small><b>${esc(focusText(f))}</b>${f.notes ? `<span>Rule: ${esc(f.notes)}</span>` : ''}<button class="btn ghost" data-ceo="clear">Clear</button>` : '<small>SESSION FOCUS</small><b>Not set</b><span>Plan the session with Harper to set one.</span>';
  const db = J.debriefs().slice(-6).reverse();
  $('#ceoHist').innerHTML = db.length ? db.map(d => `<li><b>${esc(d.date)} · ${esc(d.session)}</b> · ${d.trades} trades, ${usd(d.net)}, discipline ${d.rating}/5${d.words ? ` · <i>${esc(d.words)}</i>` : ''}<br><small class="sub">Next focus: ${esc(focusText({ ...d.rec, setAt: Date.now() }))}</small></li>`).join('') : '<li class="empty">Debriefs you finish with Harper are kept here.</li>';
}
export function ceoEvents() {
  $('#ceoForm').addEventListener('submit', e => { e.preventDefault(); const v = e.target.q.value.trim(); if (!v) return; e.target.q.value = ''; ceoIntent(v); renderCeo(); });
  $('#ceo').addEventListener('click', e => {
    const b = e.target.closest('[data-ceo]'); if (!b) return;
    const v = b.dataset.ceo, l = b.textContent;
    if (v.startsWith('go:')) return A.go(v.slice(3));
    if (v === 'clear') { A.S.focus = null; A.store.set('focus', null); say('ceo', 'Focus cleared. Every market and every desk is back in play.'); A.onFocus?.(); }
    else if (flow && !['rec'].includes(flow.kind) && !['brief', 'debrief', 'stats'].includes(v)) answer(v, l);
    else if (v === 'adopt' && flow?.kind === 'rec') { me('Make it the focus'); flow = { kind: 'brief', draft: { ...flow.rec } }; finishBrief(); }
    else if (v === 'brief') { me(l); startBrief(); }
    else if (v === 'debrief') { me(l); startDebrief(); }
    else if (v === 'stats') { me(l); statsReply(); }
    renderCeo();
  });
}

// ================= GARAGE (P) =================
function evalPnl(g) { return J.trades().filter(t => ny(t.t).date >= g.evalStart).reduce((a, t) => a + (calc(t).pnl || 0), 0); }
export function renderGarage() {
  const g = J.garage(), pay = g.payouts.reduce((a, p) => a + p.amount, 0), ev = evalPnl(g);
  const unlocked = [true, g.evalPassed, pay >= 5000], cur = unlocked.lastIndexOf(true);
  $('#bays').innerHTML = CARS.map((c, k) => `<div class="bay ${unlocked[k] ? 'open' : 'locked'} ${k === cur ? 'current' : ''}">
    <div class="bay-light"></div><div class="bay-num">P${k + 1}</div>
    ${carSVG(c, { locked: !unlocked[k], lit: k === cur })}
    <div class="bay-plate"><small>${esc(c.tag)}</small><b>${esc(c.name)}</b><span>${k === cur ? 'Your ride right now' : unlocked[k] ? 'Unlocked' : esc(c.unlock)}</span></div></div>`).join('');
  const pe = Math.max(0, Math.min(1, ev / g.evalTarget)), pp = Math.min(1, pay / 5000);
  $('#gaProgress').innerHTML = `<h3>Road to the Mustang</h3>
    <div class="prog"><i style="width:${(g.evalPassed ? 1 : pe) * 100}%"></i></div>
    <p class="sub">${g.evalPassed ? `Eval passed${g.passedAt ? ' on ' + esc(g.passedAt) : ''}. The Mustang is yours.` : `${usd(ev)} of a ${usd(g.evalTarget)} profit target, from trades logged since ${esc(g.evalStart)}.`}</p>
    <form id="evalForm" class="ga-form"><label>Profit target $<input name="target" type="number" min="100" step="50" value="${g.evalTarget}"></label><label>Eval started<input name="start" type="date" value="${esc(g.evalStart)}"></label><button class="btn">Save</button>${g.evalPassed ? '<button class="btn ghost" type="button" data-ga="unpass">Undo pass</button>' : '<button class="btn primary" type="button" data-ga="pass">I passed the eval</button>'}</form>
    <p class="sub">Set the target to your Lucid account's profit target. $3,000 is a placeholder.</p>
    <h3>Road to the M2 Competition</h3>
    <div class="prog gold"><i style="width:${pp * 100}%"></i></div>
    <p class="sub">${usd(pay)} of $5,000 in payouts${pay >= 5000 ? '. Go get the M2.' : `, ${usd(5000 - pay)} to go.`}</p>
    <form id="payForm" class="ga-form"><label>Payout $<input name="amount" type="number" min="1" step="1" required></label><label>Date<input name="date" type="date" value="${ny(Date.now()).date}"></label><button class="btn primary">Log payout</button></form>
    ${g.payouts.length ? `<ol class="tally">${g.payouts.slice().reverse().map(p => `<li><span>${esc(p.date)}</span><b class="pos">${usd(p.amount)}</b></li>`).join('')}</ol>` : ''}`;
  const entries = g.entries.slice().reverse();
  $('#gaJournal').innerHTML = `<h3>Milestone journal</h3><form id="gaEntry" class="ga-form"><input name="text" placeholder="Write where you are and how it feels…" maxlength="400" required><button class="btn primary">Add</button></form>
    <ol class="mj">${entries.map(e => `<li class="${e.kind || ''}"><span class="t">${esc(e.date)}</span><span>${esc(e.text)}</span></li>`).join('') || '<li class="empty">Start the story: where are you right now with the TLX?</li>'}</ol>`;
}
export function garageEvents() {
  const host = $('#garage');
  host.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, g = J.garage(), today = ny(Date.now()).date;
    if (f.id === 'evalForm') { g.evalTarget = Math.max(100, +f.target.value || 3000); g.evalStart = f.start.value || g.evalStart; A.toast('Eval settings saved'); }
    if (f.id === 'payForm') { const a = +f.amount.value; if (!(a > 0)) return; const before = g.payouts.reduce((s, p) => s + p.amount, 0); g.payouts.push({ id: uid(), date: f.date.value || today, amount: a }); g.entries.push({ date: today, text: `Payout of ${usd(a)} logged.`, kind: 'pay' }); if (before < 5000 && before + a >= 5000) { g.entries.push({ date: today, text: '$5,000 in payouts. BMW M2 Competition unlocked.', kind: 'unlock' }); A.celebrateCar?.('BMW M2 Competition'); } A.toast('Payout logged'); }
    if (f.id === 'gaEntry') { const t = f.text.value.trim(); if (!t) return; g.entries.push({ date: today, text: t }); }
    J.saveGarage(g); renderGarage();
  });
  host.addEventListener('click', e => {
    const b = e.target.closest('[data-ga]'); if (!b) return;
    const g = J.garage(), today = ny(Date.now()).date;
    if (b.dataset.ga === 'pass') { g.evalPassed = true; g.passedAt = today; g.entries.push({ date: today, text: 'Passed the eval. Ford Mustang unlocked.', kind: 'unlock' }); A.celebrateCar?.('Ford Mustang'); }
    if (b.dataset.ga === 'unpass') { g.evalPassed = false; g.passedAt = null; }
    J.saveGarage(g); renderGarage();
  });
}

// ================= DIRECTORY (B1) =================
const dirState = { q: '', type: 'all', sym: 'all', floor: 'all', side: 'all', status: 'all', when: '5d', conf: 0, vp: false, sc: false, focus: false };
const LEVELS = [
  ['ph', 'PH', 'VP office', 'Vivian calls only 60%+ setups'], ['macro', '9', 'Market room', 'Nadia: news, regime, volatility, levels'], ['risk', '8', 'Risk office', 'Morgan: Lucid limits, desk lock, eval odds'],
  ['shot', '7', 'Shot Caller', 'Dominic: NQ and ES, quant only'], ['ceo', '6', 'CEO office', 'Harper: session plans, focus and debriefs'],
  ['log', '5', 'Trade log', 'Quinn: log trades and review rights and wrongs'], ['lab', '4', 'Quant research lab', '2 rooms: published papers, adaptive models'], ['board', '3', 'Trade board', 'Every setup, the desk league, walk-forward'],
  ['ict', '2', 'ICT / SMC floor', '3 rooms: liquidity, structure, time and bias'], ['quant', '1', 'Quant floor', '6 rooms: trend, reversion, clock, calendar, cross-asset, flow'],
  ['lobby', 'G', 'Lobby', 'Markets board and elevators'], ['dir', 'B1', 'Directory', 'Search and filter everything'], ['garage', 'P', 'Garage', 'TLX → Mustang → M2 Competition'],
];
export { LEVELS };
function dirIndex() {
  const S = A.S, items = [];
  for (const [id, n, name, sub] of LEVELS) items.push({ type: 'floor', title: `${n} · ${name}`, sub, go: id, text: `${n} ${name} ${sub}` });
  for (const d of DESKS) items.push({ type: 'desk', title: `${d.analyst} · ${d.name}`, sub: `${FLOORS.find(f => f.id === d.floor).name} · ${FLOORS.find(f => f.id === d.floor).wings.find(w => w.id === d.wing)?.name || ''}`, desk: d.id, floor: d.floor, text: `${d.analyst} ${d.name} ${d.rule} ${d.source}` });
  for (const s of S.sigs) { const d = deskById[s.desk]; items.push({ type: 'setup', s, t: s.t, sym: s.sym, side: s.dir, floor: d.floor, conf: s.conf, status: s.status, vp: s.vp, sc: s.sc, focus: onFocus(s), title: `${s.sym} ${s.dir} · ${d.name}`, sub: `${d.analyst} · ${A.when(s.t)} · ${pct(s.conf)}${s.vp ? ' · VP call' : ''}${s.sc ? ' · Shot Caller' : ''}`, text: `${s.sym} ${s.dir} ${d.name} ${d.analyst} ${s.grade || ''} ${s.why.join(' ')} ${s.session} ${s.vp ? 'vp call' : ''} ${s.sc ? 'shot caller' : ''}` }); }
  for (const t of J.trades()) { const c = calc(t); items.push({ type: 'trade', trade: t, t: t.t, sym: t.sym, side: t.dir, status: c.open ? 'open' : c.pnl > 0 ? 'win' : 'loss', title: `Your ${t.sym} ${t.dir} ×${t.qty}`, sub: `${A.when(t.t)} · ${c.open ? 'open' : usd(c.pnl)} · ${rTxt(c.r)}`, text: `${t.sym} ${t.dir} ${t.notes || ''} ${(t.emotions || []).join(' ')} ${t.lesson || ''} trade` }); }
  for (const l of J.lessons()) items.push({ type: 'note', title: 'Lesson', sub: `${l.date} · ${l.text}`, go: 'log', t: Date.parse(l.date), text: 'lesson ' + l.text });
  for (const d of J.debriefs()) items.push({ type: 'note', title: `Debrief · ${d.session}`, sub: `${d.date} · ${d.trades} trades · ${usd(d.net)}${d.words ? ' · ' + d.words : ''}`, go: 'ceo', t: d.t, text: `debrief ceo ${d.session} ${d.words || ''}` });
  for (const e of J.garage().entries) items.push({ type: 'note', title: 'Garage', sub: `${e.date} · ${e.text}`, go: 'garage', t: Date.parse(e.date), text: 'garage milestone car ' + e.text });
  for (const n of A.store.get('ceoNotes', [])) items.push({ type: 'note', title: 'Note to Harper', sub: `${ny(n.t).date} · ${n.text}`, go: 'ceo', t: n.t, text: 'note ' + n.text });
  return items;
}
export function renderDir() {
  const f = $('#dirFilters');
  if (!f.dataset.built) {
    f.dataset.built = 1;
    const sel = (k, label, opts) => `<label>${label}<select data-df="${k}">${opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>`;
    f.innerHTML = sel('type', 'Show', [['all', 'Everything'], ['setup', 'Setups'], ['trade', 'My trades'], ['desk', 'Desks'], ['floor', 'Floors'], ['note', 'Journal notes']]) +
      sel('sym', 'Market', [['all', 'All markets'], ...INSTRUMENTS.map(i => [i.sym, `${i.sym} · ${i.name}`])]) +
      sel('floor', 'Floor', [['all', 'All floors'], ...FLOORS.map(x => [x.id, x.name])]) +
      sel('side', 'Side', [['all', 'Both'], ['long', 'Long'], ['short', 'Short']]) +
      sel('status', 'Status', [['all', 'Any'], ['live', 'Live (open or pending)'], ['win', 'Won'], ['loss', 'Lost'], ['timeout', 'Timed out']]) +
      sel('when', 'When', [['5d', 'Last 5 days'], ['today', 'Today'], ['session', 'This session'], ['all', 'All time']]) +
      `<label class="rng">Min confidence <output id="dirConfO">0%</output><input type="range" min="0" max="90" step="5" value="0" data-df="conf"></label>
       <label class="ck"><input type="checkbox" data-df="vp"> VP calls</label><label class="ck"><input type="checkbox" data-df="sc"> Shot Caller</label><label class="ck"><input type="checkbox" data-df="focus"> On focus</label>
       <button class="btn ghost" type="button" data-df="reset">Reset</button>`;
    $('#dirMap').innerHTML = LEVELS.map(([id, n, name, sub]) => `<button class="map-card" data-go="${id}"><span class="n">${n}</span><b>${esc(name)}</b><small>${esc(sub)}</small>${['quant', 'ict', 'lab'].includes(id) ? `<span class="who">${DESKS.filter(d => d.floor === id).map(d => `<i data-desk="${d.id}" title="${esc(d.name)}">${esc(d.analyst)}</i>`).join('')}</span>` : ''}</button>`).join('');
  }
  const st = dirState, now = Date.now(), ses = sessionAt(now, A.settings.sessions);
  const toks = st.q.toLowerCase().split(/\s+/).filter(Boolean);
  let items = dirIndex().filter(x => {
    if (st.type !== 'all' && x.type !== st.type) return false;
    if (st.sym !== 'all' && x.sym && x.sym !== st.sym) return false; if (st.sym !== 'all' && !x.sym && ['setup', 'trade'].includes(st.type)) return false;
    if (st.floor !== 'all' && x.floor && x.floor !== st.floor) return false;
    if (st.side !== 'all' && x.side && x.side !== st.side) return false;
    if (st.status !== 'all' && x.status !== undefined) { if (st.status === 'live' ? !['open', 'pending'].includes(x.status) : x.status !== st.status) return false; }
    if (st.status !== 'all' && x.status === undefined && x.type !== 'trade') return false;
    if (x.t && st.when !== 'all') { if (st.when === 'today' && ny(x.t).date !== ny(now).date) return false; if (st.when === '5d' && now - x.t > 6 * 86400e3) return false; if (st.when === 'session' && (!ses || now - x.t > 4 * 3600e3 || !inWin(ny(x.t).min, ses.start, ses.end))) return false; }
    if (st.conf && (x.conf == null || x.conf * 100 < st.conf)) return false;
    if (st.vp && !x.vp) return false; if (st.sc && !x.sc) return false; if (st.focus && !x.focus) return false;
    if (toks.length) { const h = (x.title + ' ' + x.sub + ' ' + x.text).toLowerCase(); if (!toks.every(t => h.includes(t))) return false; }
    return true;
  });
  items.sort((a, b) => (b.t || 0) - (a.t || 0));
  const total = items.length, lim = dirState.limit || 40; items = items.slice(0, lim);
  $('#dirCount').textContent = `${total} result${total === 1 ? '' : 's'}${total > lim ? ` (showing ${lim})` : ''}`;
  $('#dirResults').innerHTML = items.map(x => {
    const attr = x.type === 'setup' ? `data-sig="${esc(x.s.id)}"` : x.type === 'desk' ? `data-desk="${x.desk}"` : x.type === 'trade' ? `data-dtrade="${x.trade.id}"` : `data-go="${x.go}"`;
    return `<li><button class="dres" ${attr}><span class="tb ${x.type}">${x.type}</span>${x.side ? `<span class="dir ${x.side}">${x.side}</span>` : ''}<span class="dt"><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span>${x.status ? `<span class="st ${x.status}">${esc(x.status)}</span>` : ''}</button></li>`;
  }).join('') + (total > lim ? `<li><button class="btn ghost" data-df="more" type="button">Show ${Math.min(40, total - lim)} more</button></li>` : '') || '<li class="empty">Nothing matches. Loosen a filter or clear the search.</li>';
}
export function dirEvents() {
  $('#dirQ').addEventListener('input', e => { dirState.q = e.target.value; dirState.limit = 40; renderDir(); });
  $('#dir').addEventListener('input', e => {
    const k = e.target.dataset.df; if (!k) return;
    dirState.limit = 40;
    dirState[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
    if (k === 'conf') $('#dirConfO').textContent = e.target.value + '%';
    renderDir();
  });
  $('#dir').addEventListener('click', e => {
    if (e.target.dataset.df === 'more') { dirState.limit = (dirState.limit || 40) + 40; renderDir(); return; }
    if (e.target.dataset.df === 'reset') { Object.assign(dirState, { q: '', type: 'all', sym: 'all', floor: 'all', side: 'all', status: 'all', when: '5d', conf: 0, vp: false, sc: false, focus: false }); $('#dirQ').value = ''; $$('#dirFilters select').forEach(s => (s.value = dirState[s.dataset.df])); $$('#dirFilters input[type=checkbox]').forEach(c => (c.checked = false)); $('#dirFilters input[type=range]').value = 0; $('#dirConfO').textContent = '0%'; renderDir(); return; }
    const t = e.target.closest('[data-dtrade]'); if (t) { tlSel = t.dataset.dtrade; tlStep = 0; A.go('log'); }
  });
}
export function dirPreset(p) { Object.assign(dirState, p); }
