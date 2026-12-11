import { INSTRUMENTS, INSTR, DESKS, FLOORS, DEFAULT_SESSIONS } from './config.js';
import { ny, hhmm, toMin, inWin, marketOpen, sessionAt } from './time.js';
import { makeCtx, runDesks, deskStats, deskActive, loadAll, scoreAll, VP_THRESHOLD } from './engine.js';
import { computeProx } from './prox.js';
import { drawChart } from './chart.js';
import { drawMonitor } from './monitors.js';
import { personSVG, topPerson } from './people.js';
import { buildingSVG, lobbySVG, windowStrip, skyAt, planSVG } from './scenes.js';
import * as F from './floors.js';
import { shotCalls } from './engine.js';
import { prep } from './ict.js';

{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('qo.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('qo.' + k, JSON.stringify(v)); } catch {} },
};
const DEF = { mode: 'live', instruments: INSTRUMENTS.map(i => i.sym), sessions: DEFAULT_SESSIONS, sound: true, notify: true, ntfy: '', muted: [], alertSyms: ['NQ', 'ES', 'GC', 'SI'], notifyLevel: 'vpsc', focusOnly: true };
const settings = { ...DEF, ...store.get('settings', {}) };
const deskById = Object.fromEntries(DESKS.map(d => [d.id, d]));
const ORDER = ['garage', 'dir', 'lobby', 'quant', 'ict', 'board', 'lab', 'log', 'ceo', 'shot', 'ph'];
const SCENES = ['street', ...ORDER];
const LABEL = { garage: 'P', dir: 'B1', lobby: 'G', quant: '1', ict: '2', board: '3', lab: '4', log: '5', ceo: '6', shot: '7', ph: 'PH' };
const DESK_FLOORS = ['quant', 'ict', 'lab'];
const isDeskFloor = id => DESK_FLOORS.includes(id);
const S = {
  scene: SCENES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'street',
  alertsOn: store.get('alertsOn', false), seen: new Set(store.get('seen', [])), fresh: new Set(), first: true,
  ctxs: {}, sigs: [], stats: {}, prox: {}, modeUsed: settings.mode, delay: null, updated: null, loading: true,
  desk: {}, chatter: [], view: null, boardFilter: 'all', extraCalls: [], focus: store.get('focus', null), floorView: store.get('floorView', 'office'),
};
for (const d of DESKS) S.desk[d.id] = { k: DESKS.indexOf(d) * 3, phase: Math.random(), alertUntil: 0, vp: false, sig: null };
const fmtP = (sym, v) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: INSTR[sym].dp, maximumFractionDigits: INSTR[sym].dp });
const when = t => { const n = ny(t); return `${n.dow} ${hhmm(t)}`; };
const dur = m => m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
const rTxt = r => (r >= 0 ? '+' : '') + r.toFixed(2) + 'R';
const pct = x => Math.round(x * 100) + '%';
const today = () => ny(Date.now()).date;
const status = s => ({ win: `Hit TP1 ${rTxt(s.r)}`, loss: 'Stopped −1R', timeout: `Timed out ${rTxt(s.r)}`, unfilled: 'Limit not filled', pending: 'Waiting for fill', open: 'In play' }[s.status] || s.status);
const symsOn = () => settings.instruments.filter(s => S.ctxs[s]);

// ---------- clock & sessions ----------
function sessionText(t = Date.now()) {
  const n = ny(t);
  if (!marketOpen(t)) return { txt: 'FUTURES CLOSED · reopens Sun 18:00 NY', live: false };
  const cur = sessionAt(t, settings.sessions);
  if (cur) return { txt: `${cur.name.toUpperCase()} · LIVE · ${dur((toMin(cur.end) - n.min + 1440) % 1440)} left`, live: true };
  const nx = settings.sessions.map(s => ({ s, m: (toMin(s.start) - n.min + 1440) % 1440 })).sort((a, b) => a.m - b.m)[0];
  return { txt: `NEXT · ${nx.s.name.toUpperCase()} ${nx.s.start} · in ${dur(nx.m)}`, live: false };
}
function tick() {
  const now = Date.now(), n = ny(now), sec = new Date(now).getSeconds();
  $('#clock').textContent = `${hhmm(now)}:${String(sec).padStart(2, '0')}`;
  const open = marketOpen(now);
  $('#mkt').textContent = open ? 'Futures open' : 'Futures closed'; $('#mkt').className = 'pill ' + (open ? 'ok' : 'bad');
  const st = sessionText(now);
  $('#sessPill').textContent = st.txt.charAt(0) + st.txt.slice(1).toLowerCase();
  const led = $('#floorLed'); if (led) { led.textContent = st.txt; led.classList.toggle('live', st.live); }
  $('#hh')?.style.setProperty('transform', `rotate(${(n.hh % 12) * 30 + n.mm / 2}deg)`);
  $('#mh')?.style.setProperty('transform', `rotate(${n.mm * 6}deg)`);
}

// ---------- tickers ----------
function tickerItems() {
  return symsOn().map(s => {
    const b = S.ctxs[s].b, l = b.at(-1), f = b[Math.max(0, b.length - 78)], ch = (l.c - f.c) / f.c * 100;
    return { s, txt: `${s} ${fmtP(s, l.c)} ${ch >= 0 ? '▲' : '▼'}${Math.abs(ch).toFixed(2)}%`, up: ch >= 0 };
  });
}
function setTickers() {
  const items = tickerItems();
  const vp = S.sigs.find(s => s.vp);
  const extra = vp ? `   ★ VP CALL: ${vp.sym} ${vp.dir.toUpperCase()} @ ${fmtP(vp.sym, vp.entry)} (${pct(vp.conf)})` : '';
  const plain = items.map(i => i.txt).join('   ·   ') + extra + '   ·   ';
  const t = $('#tickT'); if (t) { t.textContent = plain + plain; }
  const lt = $('#lobbyTick'); if (lt) lt.innerHTML = [0, 1].map(() => items.map(i => `<span class="${i.up ? 'up' : 'dn'}">${esc(i.txt)}</span>`).join('   ·   ') + esc(extra) + '   ·   ').join('');
}
let tickX = 0;
function moveTickers(dt) {
  tickX -= dt * 0.06;
  const t = $('#tickT');
  if (t && S.scene === 'street') { const w = t.getComputedTextLength?.() / 2 || 1000; if (-tickX > w) tickX += w; $('#tickG').setAttribute('transform', `translate(${tickX.toFixed(1)},0)`); }
  const lt = $('#lobbyTick');
  if (lt && S.scene === 'lobby') { const w = lt.scrollWidth / 2 || 1000; let x = tickX % w; lt.style.transform = `translateX(${x.toFixed(1)}px)`; }
}

// ---------- street ----------
function renderStreet() {
  if (!$('#cityWrap').firstChild || S.skyName !== skyAt().name) { $('#cityWrap').innerHTML = buildingSVG(); S.skyName = skyAt().name; setTickers(); }
  const d = today(), td = S.sigs.filter(s => ny(s.t).date === d);
  const on = DESKS.filter(x => deskActive(x, settings)).length;
  $('#streetStats').innerHTML = `<div><b>${td.length}</b><small>setups today</small></div><div><b style="color:var(--gold)">${td.filter(s => s.vp).length}</b><small>VP calls today</small></div><div><b>${on ? on : DESKS.length}</b><small>${on ? 'desks in a live window' : 'analysts prepping'}</small></div>`;
  const recent = Date.now() - 20 * 60e3 - (S.delay || 600) * 1000;
  for (const f of DESK_FLOORS) $(`.fband[data-go=${f}]`)?.classList.toggle('alarmed', S.sigs.some(s => deskById[s.desk].floor === f && s.t > recent));
  $('.fband[data-go=shot]')?.classList.toggle('alarmed', S.sigs.some(s => s.sc && s.t > recent));
  $('.fband[data-go=board]')?.classList.toggle('alarmed', S.sigs.some(s => s.t > recent));
  $('.fband[data-go=ph]')?.classList.toggle('alarmed', S.sigs.some(s => s.vp && s.t > recent));
}

// ---------- lobby ----------
function renderLobby() {
  if (!$('#lobbyArt').firstChild) $('#lobbyArt').innerHTML = lobbySVG();
  const d = today(), td = S.sigs.filter(s => ny(s.t).date === d);
  const cnt = f => td.filter(s => deskById[s.desk].floor === f).length;
  const extra = { ph: `${td.filter(s => s.vp).length} calls today`, shot: `${td.filter(s => s.sc).length} calls today`, ceo: F.focusActive() ? 'focus set' : 'no focus yet', log: `${F.J.trades().length} trades`, lab: `${cnt('lab')} setups`, board: `${td.length} posted`, ict: `${cnt('ict')} setups`, quant: `${cnt('quant')} setups`, dir: 'search', garage: '' };
  const rows = F.LEVELS.filter(x => x[0] !== 'lobby').map(([id, n, name, sub]) => [id, n, name, sub, extra[id] || '']);
  const lb = $('#lobbyBoard');
  if (lb) lb.innerHTML = tickerItems().slice(0, 8).map((it, k) => `<text x="${k < 4 ? 590 : 750}" y="${196 + (k % 4) * 28}" class="lb-row" fill="${it.up ? '#3cf0a8' : '#ff6b6b'}">${esc(it.txt.replace(/ [▲▼].*$/, ''))} ${it.up ? '▲' : '▼'}</text>`).join('');
  $('#directory').innerHTML = rows.map(([id, n, name, sub, c]) => `<li><button class="dir-item" data-go="${id}"><span class="n">${n}</span><span><b>${name}</b><small>${sub}</small></span><span class="cnt">${c}</span></button></li>`).join('');
}

// ---------- desk floors ----------
function buildFloor(floor) {
  const f = FLOORS.find(x => x.id === floor);
  $('#floorNum').textContent = LABEL[floor];
  $('#floorName').textContent = f.name;
  $('#floorBlurb').textContent = f.blurb + ' Every analyst scans all markets nonstop; setups fire only inside the session windows.';
  $('#wall').innerHTML = windowStrip(floor);
  const ds = DESKS.filter(d => d.floor === floor);
  $('#desks').innerHTML = ds.map((d, k) => `<div class="ws scanning" data-desk="${d.id}" style="--h:${d.hue};--d:-${k * 1.3}s" tabindex="0" role="button" aria-label="${esc(d.analyst)}, ${esc(d.name)} desk">
      <div class="beacon"></div>
      <div class="bubble" aria-live="off"></div>
      <div class="mons"><div class="mon"><canvas></canvas></div><div class="mon"><div class="watch"></div></div></div>
      <div class="desk-top"><div class="lamp-d"></div><div class="kbd"></div><div class="mug"><span class="steam"></span><span class="steam"></span></div></div>
      ${personSVG(d.analyst)}
      <div class="plate"><span class="lampdot"></span><b>${esc(d.analyst)}</b><span>${esc(d.name)}</span></div>
      <div class="ws-stats"></div>
    </div>`).join('');
  S.chatter = [];
  $('#chatter').innerHTML = '';
  buildPlan(floor);
  setFloorView(S.floorView);
  updateFloor(true);
}
const PAIR_A = ['NQ', 'ES', 'GC', 'RTY'], SMT_OK = ['NQ', 'ES', 'YM', 'RTY', 'GC', 'SI'];
function deskSyms(id) { const on = symsOn(); return id === 'pairs' ? on.filter(s => PAIR_A.includes(s)) : id === 'smt' ? on.filter(s => SMT_OK.includes(s)) : on; }
function focusSym(id) {
  let syms = deskSyms(id); const f = F.focusActive();
  if (f) { const fs = syms.filter(s => f.markets.includes(s)); if (fs.length) syms = S.desk[id].k % 4 === 3 ? syms : fs; } // the session focus gets 3 of every 4 looks
  return syms.length ? syms[S.desk[id].k % syms.length] : null;
}
// ---------- overhead floor plan ----------
function buildPlan(floor) {
  const ds = DESKS.filter(d => d.floor === floor);
  $('#plan').innerHTML = planSVG(ds.map(d => ({ id: d.id, name: d.name, analyst: d.analyst, hue: d.hue, person: topPerson(d.analyst, 0, 0) })), floor);
}
function setFloorView(v) {
  S.floorView = v; store.set('floorView', v);
  $('#desks').hidden = v === 'plan'; $('#plan').hidden = v !== 'plan';
  $$('#viewSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === v));
}
function updatePlan() {
  const now = Date.now();
  for (const g of $$('#plan .pdesk')) {
    const id = g.dataset.desk, st = S.desk[id], sym = focusSym(id), pr = (sym && S.prox[id]?.[sym]) || { p: 0, note: '' };
    const alert = st.alertUntil > now;
    g.classList.toggle('alert', alert); g.classList.toggle('vp', alert && st.vp); g.classList.toggle('focus', !alert && pr.p >= 0.8); g.classList.toggle('off', !deskActive(deskById[id], settings));
    const t = g.querySelector('.pnote'); if (t) t.textContent = alert && st.sig ? `${st.sig.sym} ${st.sig.dir.toUpperCase()} fired · ${pct(st.sig.conf)}` : sym ? `${sym} · ${Math.round(pr.p * 100)}% close` : '…';
    const m = g.querySelector('.pmeter'); if (m) m.setAttribute('width', (Math.max(0.02, pr.p) * 120).toFixed(0));
  }
}
function deskLevels(id, sym) {
  const c = S.ctxs[sym]; if (!c) return [];
  if (['sweep', 'aplus', 'silver', 'smt', 'fvg', 'mss'].includes(id)) {
    try { return prep(c).pools(c.b.length - 1).slice(0, 6).map(p => ({ p: p.p, c: p.side === 'high' ? 'rgba(255,120,120,.7)' : 'rgba(80,220,160,.7)' })); } catch { return []; }
  }
  return [];
}
function updateDesk(el, id, scan) {
  const d = deskById[id], st = S.desk[id], sym = focusSym(id), now = Date.now();
  const pr = (sym && S.prox[id]?.[sym]) || { p: 0, note: 'waiting for data' };
  const alert = st.alertUntil > now;
  el.classList.toggle('alert', alert); el.classList.toggle('vp', alert && st.vp);
  el.classList.toggle('focus', !alert && pr.p >= 0.8);
  el.classList.toggle('off', !deskActive(d, settings));
  const bub = el.querySelector('.bubble');
  let html, cls = '';
  if (alert && st.sig) { const s = st.sig; html = `<b>${s.sym} ${s.dir.toUpperCase()} fired!</b> ${s.type === 'limit' ? 'Limit' : 'Entry'} <span class="mono">${fmtP(s.sym, s.entry)}</span> · ${pct(s.conf)} ${st.vp ? '→ sent to the VP' : '→ on the board'}`; cls = 'fire'; }
  else if (!sym) html = 'Waiting for market data…';
  else { html = `<b>${sym}</b> · ${esc(pr.note)}${pr.p >= 0.8 ? ' · <b>getting close</b>' : ''}`; if (pr.p >= 0.8) cls = 'close'; }
  if (bub.innerHTML !== html) { bub.innerHTML = html; bub.className = 'bubble ' + cls + (scan ? ' pop' : ''); }
  const watch = el.querySelector('.watch');
  const rows = deskSyms(id).map(s => ({ s, p: S.prox[id]?.[s]?.p || 0 }));
  watch.innerHTML = `<div class="wh"><span>WATCHLIST</span><span>${hhmm(now)}</span></div>` + rows.map(r => `<div class="wr ${r.s === sym ? 'on' : ''}"><span>${r.s}</span><span class="wb"><i class="${r.p >= 0.9 ? 'max' : r.p >= 0.7 ? 'hi' : ''}" style="width:${Math.round(r.p * 100)}%"></i></span></div>`).join('');
  const x = S.stats[id] || {};
  el.querySelector('.ws-stats').textContent = `${x.today ?? 0} today · ${x.wr == null ? '—' : pct(x.wr)} win`;
}
function updateFloor(scan) {
  if (!isDeskFloor(S.scene)) return;
  if (S.floorView === 'plan') updatePlan();
  for (const el of $$('#desks .ws')) updateDesk(el, el.dataset.desk, scan);
  // neighbours turn to look at a desk that just fired
  const els = $$('#desks .ws'), hot = els.findIndex(e => e.classList.contains('alert'));
  els.forEach((e, i) => { e.classList.toggle('look-l', hot >= 0 && i > hot && !e.classList.contains('alert')); e.classList.toggle('look-r', hot >= 0 && i < hot && !e.classList.contains('alert')); });
  // forming list
  const list = [];
  for (const d of DESKS.filter(d => d.floor === S.scene)) for (const [sym, p] of Object.entries(S.prox[d.id] || {})) list.push({ d, sym, ...p });
  list.sort((a, b) => b.p - a.p);
  $('#forming').innerHTML = list.slice(0, 7).map(x => `<li data-desk="${x.d.id}"><span><b>${x.sym}</b> ${x.side ? `<span class="dir ${x.side}">${x.side}</span>` : ''} ${esc(x.d.name)}<br><small>${esc(x.note)}</small></span><span class="meter"><i style="width:${Math.round(x.p * 100)}%;background:${x.p >= 0.9 ? 'var(--short)' : x.p >= 0.7 ? 'var(--warn)' : 'var(--accent)'}"></i></span><span class="num">${Math.round(x.p * 100)}</span></li>`).join('') || '<li class="empty">Desks are warming up…</li>';
}
function chatterLine(d, text, cls = '') {
  S.chatter.unshift({ t: Date.now(), who: d.analyst, text, cls });
  S.chatter.length = Math.min(S.chatter.length, 40);
  const li = document.createElement('li'); if (cls) li.className = cls;
  li.innerHTML = `<span class="t">${hhmm(Date.now())}</span><span class="who" style="color:hsl(${d.hue} 70% 70%)">${esc(d.analyst)}</span><span>${esc(text)}</span>`;
  const ol = $('#chatter'); if (!ol) return;
  ol.prepend(li); while (ol.children.length > 24) ol.lastChild.remove();
}
const VERBS = ['Checking', 'Scanning', 'Re-running', 'Watching', 'Measuring', 'Updating'];
function scanStep() {
  const syms = symsOn(); if (!syms.length) return;
  for (const d of DESKS) S.desk[d.id].k++;
  if (isDeskFloor(S.scene)) {
    updateFloor(true);
    const ds = DESKS.filter(d => d.floor === S.scene), d = ds[Math.floor(Math.random() * ds.length)], sym = focusSym(d.id), p = S.prox[d.id]?.[sym];
    if (p) chatterLine(d, `${p.p >= 0.8 ? 'Close on' : p.p < 0.2 ? 'Nothing yet on' : VERBS[S.desk[d.id].k % VERBS.length]} ${sym}: ${p.note}`, p.p >= 0.8 ? 'vp' : '');
  }
  if (S.scene === 'ph') vpTalk();
  if (S.scene === 'shot' && S.desk.turtle.k % 3 === 0) F.renderShot(); else if (S.scene === 'shot') F.scTalk();
  if (S.scene === 'board') renderHeat();
  if (S.scene === 'lobby' && Math.random() < 0.35) {
    const e = $$('.elev')[Math.floor(Math.random() * 3)], n = e?.querySelector('.elev-num');
    if (e) { if (e.classList.contains('open')) e.classList.remove('open'); else { n.textContent = ['1', '2', '3', '4', '5', '6', '7', 'PH', 'B1', 'G'][Math.floor(Math.random() * 10)]; if (n.textContent === 'G') e.classList.add('open'); } }
  }
}

// ---------- trade board ----------
function tileHTML(s) {
  const d = deskById[s.desk];
  const lv = s.zPath ? [['Pair', s.pair], ['Entry', fmtP(s.sym, s.entry)], [s.desk === 'ou' ? 's' : 'z', s.zEntry.toFixed(2)], ['Exit', `${s.desk === 'ou' ? 's' : 'z'} ${s.zExit ?? 0}`]] :
    [[s.type === 'limit' ? 'Limit' : 'Entry', fmtP(s.sym, s.entry)], ['Stop', fmtP(s.sym, s.stop)], ['TP1', fmtP(s.sym, s.tp1)], ['TP2', fmtP(s.sym, s.tp2)]];
  return `<li class="tile ${s.vp ? 'vp' : ''} ${S.fresh.has(s.id) ? 'fresh' : ''}" data-sig="${esc(s.id)}" tabindex="0">
    <div class="tt"><span class="dir ${s.dir}">${s.dir}</span><span class="sym">${esc(s.sym)}</span>${s.grade ? `<span class="grade">${esc(s.grade)}</span>` : ''}<span class="conf ${s.vp ? 'hi' : ''}">${pct(s.conf)}${s.vp ? ' ★VP' : ''}${s.sc ? ' ◆SC' : ''}</span>${F.onFocus(s) ? '<span class="fbadge">FOCUS</span>' : ''}<span class="tm">${when(s.t)}</span></div>
    <div class="who">${esc(d.analyst)} · ${esc(d.name)} · <span class="st ${s.status}">${esc(status(s))}</span></div>
    <div class="lv">${lv.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div></li>`;
}
function renderBoard() {
  $$('#boardFilter button').forEach(b => b.setAttribute('aria-pressed', b.dataset.bf === S.boardFilter));
  const f = S.boardFilter;
  const list = S.sigs.filter(s => f === 'all' || (f === 'vp' ? s.vp : f === 'sc' ? s.sc : f === 'focus' ? F.onFocus(s) : deskById[s.desk].floor === f)).slice(0, 120);
  $('#tiles').innerHTML = list.map(tileHTML).join('') || '<li class="empty">No setups in the loaded data yet.</li>';
  renderHeat();
}
function renderHeat() {
  const syms = symsOn();
  let h = `<div class="hm" style="--n:${syms.length}"><span></span>${syms.map(s => `<span class="h">${s}</span>`).join('')}`;
  for (const d of DESKS) {
    h += `<span class="rl">${esc(d.name)}</span>`;
    for (const s of syms) {
      const p = S.prox[d.id]?.[s]?.p || 0, col = p >= 0.9 ? `rgba(255,93,93,${0.4 + p * 0.5})` : p >= 0.7 ? `rgba(255,181,71,${0.3 + p * 0.5})` : `rgba(91,140,255,${0.08 + p * 0.6})`;
      h += `<span class="c" style="background:${col}" title="${esc(d.name)} on ${s}: ${Math.round(p * 100)} · ${esc(S.prox[d.id]?.[s]?.note || '')}"></span>`;
    }
  }
  $('#heat').innerHTML = h + '</div>';
}

// ---------- VP office ----------
function validity(s) { return s.t + (s.type === 'limit' ? 60 : 15) * 60e3 + (S.delay || 600) * 1000; }
function renderVP() {
  if (!$('#vpPerson').firstChild) { $('#vpPerson').innerHTML = personSVG('Vivian'); $('#vpWindow').innerHTML = windowStrip('vp'); }
  const calls = [...S.extraCalls, ...S.sigs.filter(s => s.vp)].slice(0, 30);
  const now = Date.now();
  $('#vpCalls').innerHTML = calls.length ? calls.map(s => {
    const live = now < validity(s) && ['pending', 'open'].includes(s.status), i = INSTR[s.sym], risk = s.zPath ? null : Math.abs(s.entry - s.stop);
    const plan = planLine(s);
    return `<li class="call ${S.fresh.has(s.id) ? 'fresh' : ''} ${live ? '' : 'done'}" data-sig="${esc(s.id)}" tabindex="0">
      <div class="ct"><span class="dir ${s.dir}">${s.dir}</span><span class="sym">${esc(s.sym)}</span>${s.grade ? `<span class="grade">${esc(s.grade)}</span>` : ''}<span class="big">${pct(s.conf)}</span>${F.onFocus(s) ? '<span class="fbadge">FOCUS</span>' : ''}<span class="st ${live ? 'open' : s.status}">${live ? 'TAKE IT NOW · valid to ' + hhmm(validity(s)) : esc(status(s))}</span><span class="tm" style="margin-left:auto;color:var(--ink-2)">${when(s.t)}</span></div>
      <p class="say">${s.test ? '<b>Test call.</b> ' : ''}${live ? 'Take it: ' : ''}${plan}</p>
      <small class="sub">${esc(deskById[s.desk].analyst)} (${esc(deskById[s.desk].name)}) · ${confLine(s)}</small></li>`;
  }).join('') : `<li class="empty">No trade has reached 60% yet. Vivian is reviewing every setup the desks send up; she'll call you the moment one qualifies.</li>`;
  const passed = S.sigs.filter(s => !s.vp).slice(0, 10);
  $('#vpPassed').innerHTML = passed.map(s => `<li data-sig="${esc(s.id)}"><span class="dir ${s.dir}">${s.dir}</span><b>${esc(s.sym)}</b> ${esc(deskById[s.desk].name)} <span class="conf">${pct(s.conf)}</span><span style="color:var(--ink-2)">${when(s.t)} · ${s.vpDup ? 'already called this market' : s.ev <= 0 ? 'negative expectancy' : 'below 60%'}</span></li>`).join('') || '<li class="empty">Nothing reviewed yet.</li>';
  const res = S.sigs.filter(s => s.vp && ['win', 'loss', 'timeout'].includes(s.status));
  const w = res.filter(s => s.status === 'win').length, r = res.reduce((a, s) => a + s.r, 0);
  $('#vpRecord').innerHTML = `<div><b>${res.length}</b><small>calls resolved</small></div><div><b>${res.length ? pct(w / res.length) : '—'}</b><small>hit TP1 first</small></div><div><b>${res.length ? rTxt(r / res.length) : '—'}</b><small>avg per call</small></div>`;
  vpTalk();
}
function planLine(s) {
  const i = INSTR[s.sym];
  if (s.zPath) { const k = s.desk === 'ou' ? 's' : 'z'; return `${esc(s.legs)}. Exit at |${k}| ${s.zExit ?? 0}, stop at |${k}| ${s.zStop ?? 3.5}.`; }
  const risk = Math.abs(s.entry - s.stop);
  return `${s.type === 'limit' ? 'Limit' : 'Market'} <b class="num">${fmtP(s.sym, s.entry)}</b>, stop <b class="num">${fmtP(s.sym, s.stop)}</b>, TP1 <b class="num">${fmtP(s.sym, s.tp1)}</b> (${(Math.abs(s.tp1 - s.entry) / risk).toFixed(1)}R), TP2 <b class="num">${fmtP(s.sym, s.tp2)}</b>. Risk $${Math.round(risk * i.mpv)} per ${i.micro}${s.size ? `, size ×${s.size.toFixed(2)}` : ''}.`;
}
function confLine(s) {
  const w = s.confWhy || {};
  return `${w.n ? `${w.n} earlier ${s.sym} setups from this desk hit TP1 ${pct(w.rate)}` : 'few earlier setups on this market'}${w.agree ? `, ${w.agree} other desk${w.agree > 1 ? 's' : ''} agree` : ''}${w.against ? `, ${w.against} disagree` : ''}`;
}
let vpK = 0;
function vpTalk() {
  const b = $('#vpBubble'), p = $('#vpPerson'); if (!b) return;
  const live = [...S.extraCalls, ...S.sigs.filter(s => s.vp)].find(s => Date.now() < validity(s) && ['pending', 'open'].includes(s.status));
  p.classList.toggle('calling', !!live); p.classList.add('thinking');
  const scr = $('#vpScreens');
  if (scr) {
    const r = S.sigs[vpK % Math.max(1, Math.min(8, S.sigs.length))];
    scr.innerHTML = r ? `<div class="vps"><small>REVIEWING</small><b>${esc(r.sym)} ${r.dir.toUpperCase()}</b><span>${esc(deskById[r.desk].name)}</span><div class="g"><i style="width:${Math.round(r.conf * 100)}%;background:${r.vp ? 'var(--gold)' : '#3f7bd8'}"></i><em></em></div><b class="${r.vp ? 'ok' : ''}">${pct(r.conf)} ${r.vp ? 'CALL' : 'PASS'}</b></div>
      <div class="vps"><small>DESKS FIRING TODAY</small>${FLOORS.map(f => `<span>${esc(f.name)}: <b>${S.sigs.filter(s => deskById[s.desk].floor === f.id && ny(s.t).date === today()).length}</b></span>`).join('')}<span>VP calls: <b class="ok">${S.sigs.filter(s => s.vp && ny(s.t).date === today()).length}</b></span></div>` : '';
  }
  if (live) { b.className = 'bubble vp-bubble fire'; b.innerHTML = `<b>Take ${live.sym} ${live.dir.toUpperCase()}</b> at ${fmtP(live.sym, live.entry)}, stop ${fmtP(live.sym, live.stop)}. I'm ${pct(live.conf)} on this one.`; return; }
  const recent = S.sigs.slice(0, 8);
  const forming = [];
  for (const d of DESKS) for (const [sym, x] of Object.entries(S.prox[d.id] || {})) forming.push({ d, sym, ...x });
  forming.sort((a, z) => z.p - a.p);
  const lines = [
    ...recent.slice(0, 3).map(s => `Reviewed ${deskById[s.desk].analyst}'s ${s.sym} ${s.dir}: ${pct(s.conf)}. ${s.vp ? 'Called it.' : 'Passing, I need 60%.'}`),
    ...forming.slice(0, 3).map(x => `Watching ${x.d.analyst} on ${x.sym}: ${x.note}.`),
    `Nothing at 60% right now. ${sessionText().txt.toLowerCase()}.`,
  ];
  b.className = 'bubble vp-bubble'; b.textContent = lines[vpK++ % lines.length];
}

// ---------- drawers ----------
function openView(v, refresh) {
  S.view = v;
  const dr = $('#drawer'), body = $('#dBody');
  if (v.type === 'desk') body.innerHTML = deskView(deskById[v.id]);
  else { const s = [...S.extraCalls, ...S.sigs].find(x => x.id === v.id); if (!s) return closeView(); body.innerHTML = sigView(s); }
  dr.hidden = false;
  if (!refresh) { body.parentElement.scrollTop = 0; dr.querySelector('.x').focus(); }
  const cv = body.querySelector('.fig canvas');
  if (cv) { const s = [...S.extraCalls, ...S.sigs].find(x => x.id === v.id); if (S.ctxs[s.sym]) { const draw = () => drawChart(cv, S.ctxs[s.sym].b, s.test ? null : s, x => fmtP(s.sym, x)); draw(); S.ro?.disconnect(); S.ro = new ResizeObserver(draw); S.ro.observe(cv); } }
}
function closeView() { S.view = null; S.ro?.disconnect(); $('#drawer').hidden = true; }
function deskView(d) {
  const st = S.stats[d.id] || {}, sigs = S.sigs.filter(s => s.desk === d.id);
  const rows = symsOn().map(sym => {
    const c = S.ctxs[sym], p = S.prox[d.id]?.[sym] || {}, mine = sigs.filter(s => s.sym === sym), res = mine.filter(s => ['win', 'loss', 'timeout'].includes(s.status));
    return `<tr><td><b>${sym}</b><br><small class="sub">${esc(INSTR[sym].name)}</small></td><td class="n">${fmtP(sym, c.b.at(-1).c)}</td><td>${esc(p.note || '')}</td><td class="n">${Math.round((p.p || 0) * 100)}</td><td class="n">${mine.length}</td><td class="n">${res.length ? pct(res.filter(s => s.status === 'win').length / res.length) : '—'}</td></tr>`;
  }).join('');
  return `<h2 id="dTitle">${esc(d.analyst)} · ${esc(d.name)}</h2><p class="sub">${esc(FLOORS.find(f => f.id === d.floor).name)} · ${deskActive(d, settings) ? 'in a live window, setups can fire' : 'outside the windows, prepping levels'}</p>
    <div class="rule"><b>The rule.</b> ${esc(d.rule)}<br><small class="sub">From: ${esc(d.source)}${d.url ? ` · <a href="${esc(d.url)}" target="_blank" rel="noopener">read the paper</a>` : ''}</small></div>
    ${c0(d)}
    <div class="big-lv"><div><small>Setups, last 5 days</small><b>${st.n ?? 0}</b></div><div><small>Hit TP1 first</small><b>${st.wr == null ? '—' : pct(st.wr)}</b></div><div><small>Average</small><b>${st.avg == null ? '—' : rTxt(st.avg)}</b></div><div><small>Sent to the VP</small><b>${sigs.filter(s => s.vp).length}</b></div></div>
    <h3>What ${esc(d.analyst)} sees right now</h3>
    <div class="scroll"><table><thead><tr><th>Market</th><th class="n">Last</th><th>Reading</th><th class="n">Close</th><th class="n">Setups</th><th class="n">Win</th></tr></thead><tbody>${rows}</tbody></table></div>
    <h3>Setups found</h3>
    ${sigs.length ? `<div class="scroll"><table><thead><tr><th>Time (NY)</th><th>Market</th><th>Side</th><th class="n">Entry</th><th class="n">Conf.</th><th>Result</th></tr></thead><tbody>
    ${sigs.slice(0, 60).map(s => `<tr class="trow" data-sig="${esc(s.id)}" tabindex="0"><td>${when(s.t)}</td><td><b>${esc(s.sym)}</b>${s.grade ? ` <span class="grade">${esc(s.grade)}</span>` : ''}</td><td><span class="dir ${s.dir}">${s.dir}</span></td><td class="n">${fmtP(s.sym, s.entry)}</td><td class="n">${pct(s.conf)}${s.vp ? ' ★' : ''}</td><td><span class="st ${s.status}">${esc(status(s))}</span></td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">No setups in the loaded data yet.</p>'}
    <p class="sub" style="margin-top:14px">Results replay each setup on the following 5-minute bars: a win is TP1 before the stop (same-bar ties count as losses), limits must fill within an hour, trades still open after four hours close at market. No costs or slippage.</p>`;
}
function c0(d) { const r = S.ctxs[symsOn()[0]]?.read?.[d.id]; return r && Object.keys(r).length ? `<p class="sub">Live readings on ${symsOn()[0]}: ${Object.entries(r).map(([k, v]) => `${esc(k)} <b class="num">${esc(v)}</b>`).join(' · ')}</p>` : ''; }
function sigView(s) {
  const d = deskById[s.desk], i = INSTR[s.sym], risk = s.zPath ? null : Math.abs(s.entry - s.stop);
  const zk = s.desk === 'ou' ? 's' : 'z';
  const lv = s.zPath ? `<div><small>Entry (${esc(s.sym)})</small><b>${fmtP(s.sym, s.entry)}</b></div><div><small>${s.desk === 'ou' ? 'OU s-score' : 'Spread z'}</small><b>${s.zEntry.toFixed(2)}</b></div><div><small>Exit</small><b>|${zk}| = ${s.zExit ?? 0}</b></div><div><small>Stop</small><b>|${zk}| = ${s.zStop ?? 3.5}</b></div>` :
    `<div><small>${s.type === 'limit' ? 'Limit entry' : 'Entry'}</small><b>${fmtP(s.sym, s.entry)}</b></div><div><small>Stop</small><b style="color:var(--short)">${fmtP(s.sym, s.stop)}</b></div><div><small>TP1 · ${(Math.abs(s.tp1 - s.entry) / risk).toFixed(1)}R</small><b style="color:var(--long)">${fmtP(s.sym, s.tp1)}</b></div><div><small>TP2 · ${(Math.abs(s.tp2 - s.entry) / risk).toFixed(1)}R</small><b style="color:var(--long)">${fmtP(s.sym, s.tp2)}</b></div>`;
  const w = s.confWhy || {};
  return `<h2 id="dTitle">${esc(s.sym)} ${s.dir} · ${esc(d.name)}${s.grade ? ` <span class="grade">${esc(s.grade)}</span>` : ''}</h2>
    <p class="sub">${esc(i.name)} futures · ${esc(s.session || '')} · ${when(s.t)} New York · <span class="st ${s.status}">${esc(status(s))}</span></p>
    <div class="confbox"><b>${s.vp ? 'VP call' : 'VP passed'}${s.sc ? ' · Shot Caller call' : ''} · confidence ${pct(s.conf)}</b><div class="confbar"><i style="width:${Math.round(s.conf * 100)}%"></i></div>
      <small class="sub">${w.n != null ? `Desk record before this setup: ${w.nd} resolved setups (${w.deskRate == null ? '—' : pct(w.deskRate)} hit TP1), ${w.n} on ${esc(s.sym)} (${w.rate == null ? '—' : pct(w.rate)}). ${w.agree ? w.agree + ' other desk(s) agreed. ' : ''}${w.against ? w.against + ' disagreed. ' : ''}Expected value ${s.ev >= 0 ? '+' : ''}${s.ev.toFixed(2)}R.` : 'Test call.'} The white line marks 60%. This is an estimate from recent history, not a guarantee.</small></div>
    <div class="big-lv">${lv}</div>
    ${risk ? `<p class="sub">Risk per contract: <b class="num">$${Math.round(risk * i.pv).toLocaleString()}</b> on ${i.sym}, <b class="num">$${Math.round(risk * i.mpv).toLocaleString()}</b> on ${i.micro}.</p>` : ''}
    <div class="fig"><canvas></canvas></div>
    <h3>Why ${esc(d.analyst)} flagged it</h3><ul class="why">${s.why.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <div class="toolbar"><button class="btn" data-copy="${esc(s.id)}">Copy trade plan</button><button class="btn ghost" data-open-desk="${s.desk}">Open ${esc(d.analyst)}'s desk</button></div>`;
}
function planText(s) {
  const d = deskById[s.desk];
  const lv = s.zPath ? `${s.legs}. Entry ${s.zEntry.toFixed(2)}, exit |${s.zExit ?? 0}|, stop |${s.zStop ?? 3.5}|.` : `${s.type === 'limit' ? 'Limit' : 'Entry'} ${fmtP(s.sym, s.entry)}, stop ${fmtP(s.sym, s.stop)}, TP1 ${fmtP(s.sym, s.tp1)}, TP2 ${fmtP(s.sym, s.tp2)}.`;
  return `${s.vp ? 'VP CALL: ' : s.sc ? 'SHOT CALLER: ' : ''}${s.sym} ${s.dir.toUpperCase()} - ${d.name}${s.grade ? ' (' + s.grade + ')' : ''} - ${pct(s.conf)} - ${when(s.t)} NY\n${lv}\n${s.why.join('; ')}`;
}

// ---------- alerts ----------
let actx = null;
function tone(seq) {
  if (!settings.sound || !actx) return;
  try { seq.forEach(([hz, at, len], k) => { const o = actx.createOscillator(), g = actx.createGain(); o.type = 'sine'; o.frequency.value = hz; o.connect(g); g.connect(actx.destination); const t = actx.currentTime + at; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.start(t); o.stop(t + len + 0.02); }); } catch {}
}
const ding = () => tone([[1046, 0, 0.6]]);
const vpChime = () => tone([[784, 0, 0.18], [988, 0.18, 0.18], [1318, 0.36, 0.5]]);
const blip = dir => tone(dir === 'long' ? [[660, 0, 0.12], [880, 0.14, 0.14]] : [[660, 0, 0.12], [440, 0.14, 0.14]]);
function toast(msg, vp, id) { const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (vp ? ' vp' : ''); t.dataset.sig = id || ''; clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 6000); }
function push(s) {
  const d = deskById[s.desk], title = `${s.vp ? 'VP CALL ' : s.sc ? 'SHOT CALLER ' : ''}${s.sym} ${s.dir.toUpperCase()} ${Math.round(s.conf * 100)}% - ${d.name}`;
  if (settings.notify && 'Notification' in window && Notification.permission === 'granted') {
    try { const n = new Notification(title, { body: planText(s).split('\n').slice(1).join('\n'), tag: s.id, requireInteraction: !!s.vp }); n.onclick = () => { window.focus(); go(s.vp ? 'ph' : s.sc ? 'shot' : 'board'); openView({ type: 'sig', id: s.id }); }; } catch {}
  }
  if (settings.ntfy) fetch('https://ntfy.sh/' + encodeURIComponent(settings.ntfy), { method: 'POST', body: planText(s), headers: { Title: title.replace(/[^\x20-\x7e]/g, ''), Tags: s.vp ? 'star' : (s.dir === 'long' ? 'green_circle' : 'red_circle'), Priority: s.vp ? '5' : '3' } }).catch(() => {});
}
function celebrate(s) {
  const st = S.desk[s.desk]; st.alertUntil = Date.now() + 35e3; st.vp = !!s.vp; st.sig = s;
  const d = deskById[s.desk];
  if (deskById[s.desk].floor === S.scene) chatterLine(d, `${s.sym} ${s.dir.toUpperCase()} fired at ${fmtP(s.sym, s.entry)}. ${pct(s.conf)} confidence, ${s.vp ? 'sending it up to Vivian.' : s.sc ? 'Dominic is calling it.' : 'posting it to the board.'}`, s.vp || s.sc ? 'vp' : 'fire');
}
function handleNew() {
  const fresh = [];
  for (const s of S.sigs) {
    if (S.seen.has(s.id)) continue;
    S.seen.add(s.id);
    const b = S.ctxs[s.sym].b, recent = s.t >= b[Math.max(0, b.length - 4)].t;
    if (!recent || (S.modeUsed === 'demo' && S.first)) continue;
    if (['loss', 'win', 'timeout', 'unfilled'].includes(s.status)) continue;
    fresh.push(s);
  }
  S.first = false;
  store.set('seen', [...S.seen].slice(-4000));
  if (!fresh.length) return;
  fresh.forEach(s => { S.fresh.add(s.id); celebrate(s); });
  const vps = fresh.filter(s => s.vp || s.sc);
  const top = vps[0] || fresh[0];
  if (vps.length) { $('.vpbtn').classList.remove('ping'); void $('.vpbtn').offsetWidth; $('.vpbtn').classList.add('ping'); }
  toast(vps.length ? `${top.vp ? 'VP' : 'Shot Caller'}: take ${top.sym} ${top.dir} at ${fmtP(top.sym, top.entry)} (${pct(top.conf)})` : `${fresh.length > 1 ? fresh.length + ' setups posted. ' : ''}${top.sym} ${top.dir} from ${deskById[top.desk].analyst}, ${pct(top.conf)} (VP passed)`, !!vps.length, top.id);
  const unseen = S.sigs.filter(s => s.vp && S.fresh.has(s.id)).length;
  document.title = unseen ? `(${unseen}) VP call · Quant Office` : 'Quant Office · futures trading tower';
  if (!S.alertsOn) return;
  const fo = settings.focusOnly && F.focusActive();
  const eligible = fresh.filter(s => !settings.muted.includes(s.desk) && (fo ? F.onFocus(s) : settings.alertSyms.includes(s.sym)) && (settings.notifyLevel === 'all' || s.vp || (settings.notifyLevel === 'vpsc' && s.sc)));
  if (vps.some(s => eligible.includes(s))) vpChime(); else if (eligible.length) blip(eligible[0].dir);
  eligible.slice(0, 5).forEach(push);
}

// ---------- data cycle ----------
let timer = null;
async function refresh() {
  clearTimeout(timer);
  S.loading = true;
  let mode = settings.mode;
  let res = await loadAll(settings, mode, (a, b) => { const p = $('#veilBar'); if (p) p.style.width = (a / b * 100) + '%'; });
  if (mode === 'live' && Object.keys(res.data).length < 2) { console.warn('Live feed failed', res.errors); mode = 'demo'; res = await loadAll(settings, 'demo'); }
  if (mode !== S.modeUsed) { S.seen = new Set(); S.first = true; }
  S.modeUsed = mode; S.delay = res.delay;
  const ctxs = {};
  for (const [sym, v] of Object.entries(res.data)) if (v.b.length > 60) ctxs[sym] = makeCtx(sym, v.b, v.d, settings);
  S.ctxs = ctxs;
  S.sigs = shotCalls(scoreAll(runDesks(ctxs, settings)));
  S.stats = deskStats(S.sigs);
  S.prox = computeProx(ctxs, settings);
  S.loading = false; S.updated = Date.now();
  $('.loading-veil')?.classList.add('gone');
  feedPill(); setTickers(); handleNew(); renderScene(); badges();
  timer = setTimeout(refresh, mode === 'demo' ? 20e3 : 30e3);
}
function feedPill() {
  const p = $('#feed');
  if (S.modeUsed === 'demo') { p.textContent = settings.mode === 'live' ? 'Live feed unavailable · simulated' : 'Simulated feed'; p.className = 'pill warn'; return; }
  p.textContent = `Live · ~${Math.round((S.delay || 600) / 60)} min delayed · ${hhmm(S.updated)}`; p.className = 'pill ok';
}
function badges() {
  const d = today(), td = S.sigs.filter(s => ny(s.t).date === d);
  $('#vpCount').textContent = td.filter(s => s.vp).length + S.extraCalls.length;
  const set = (go, n) => { const b = $(`.elev-panel [data-go=${go}]`); if (!b) return; b.querySelector('.bd')?.remove(); if (n) b.insertAdjacentHTML('beforeend', `<span class="bd">${n}</span>`); };
  const fresh = [...S.fresh].map(id => S.sigs.find(s => s.id === id)).filter(Boolean);
  set('ph', fresh.filter(s => s.vp).length); set('board', fresh.length);
  for (const f of DESK_FLOORS) set(f, fresh.filter(s => deskById[s.desk].floor === f).length);
  set('shot', fresh.filter(s => s.sc).length);
  const fb = $('#focusBar'), ft = F.focusText();
  fb.hidden = !ft; if (ft) fb.innerHTML = `<b>SESSION FOCUS</b> ${esc(ft)}`;
  document.body.classList.toggle('has-focus', !!ft);
  $$('.elev-panel button').forEach(b => b.classList.toggle('here', b.dataset.go === S.scene));
}

// ---------- scenes & elevator ----------
function renderScene() {
  document.body.dataset.scene = S.scene;
  if (S.scene === 'street') renderStreet();
  else if (S.scene === 'lobby') renderLobby();
  else if (isDeskFloor(S.scene)) { if (S.built !== S.scene) { buildFloor(S.scene); S.built = S.scene; } else updateFloor(false); }
  else if (S.scene === 'board') renderBoard();
  else if (S.scene === 'ph') renderVP();
  else if (S.scene === 'shot') F.renderShot();
  else if (S.scene === 'ceo') F.renderCeo();
  else if (S.scene === 'log') F.renderLog();
  else if (S.scene === 'dir') F.renderDir();
  else if (S.scene === 'garage') F.renderGarage();
  if (S.view) openView(S.view, true);
  badges(); tick();
}
let moving = false;
async function go(id, instant) {
  if (!SCENES.includes(id) || moving || id === S.scene) { if (id === S.scene) renderScene(); return; }
  history.replaceState(null, '', '#' + id);
  const inside = id !== 'street' && S.scene !== 'street';
  if (instant || (!inside && id !== 'lobby' && S.scene !== 'street') || (S.scene === 'street' && id === 'street')) { S.scene = id; renderScene(); scrollTo(0, 0); return; }
  moving = true;
  const el = $('#elevator'), num = $('#elevNum'), arrow = $('#elevArrow');
  const from = ORDER.indexOf(S.scene === 'street' ? 'lobby' : S.scene), to = ORDER.indexOf(id);
  arrow.textContent = to >= from ? '▲' : '▼'; num.textContent = LABEL[S.scene] || 'G';
  el.classList.add('run'); await new Promise(r => setTimeout(r, 30)); el.classList.add('closed');
  await new Promise(r => setTimeout(r, 560));
  const steps = Math.abs(to - from), per = Math.max(110, Math.min(260, 1400 / Math.max(1, steps)));
  for (let k = 1; k <= steps; k++) { await new Promise(r => setTimeout(r, per)); num.textContent = LABEL[ORDER[from + (to > from ? k : -k)]]; }
  S.scene = id; renderScene(); scrollTo(0, 0);
  await new Promise(r => setTimeout(r, 200)); ding();
  el.classList.remove('closed'); await new Promise(r => setTimeout(r, 600)); el.classList.remove('run');
  moving = false;
}

// ---------- animation loop ----------
let lastT = performance.now(), lastDraw = 0;
function frame(t) {
  const dt = Math.min(100, t - lastT); lastT = t;
  moveTickers(dt);
  if (isDeskFloor(S.scene) && S.floorView === 'office' && t - lastDraw > 40 && !document.hidden) {
    lastDraw = t;
    for (const el of $$('#desks .ws')) {
      const id = el.dataset.desk, st = S.desk[id], sym = focusSym(id);
      st.phase = (st.phase + dt / 2600) % 1;
      drawMonitor(el.querySelector('canvas'), S.ctxs[sym], id, st.phase, deskLevels(id, sym), st.alertUntil > Date.now());
    }
  }
  requestAnimationFrame(frame);
}

// ---------- settings ----------
function openSettings() {
  const f = $('#setForm');
  f.mode.value = settings.mode; f.notifyLevel.value = settings.notifyLevel; f.sound.checked = settings.sound; f.notify.checked = settings.notify; f.ntfy.value = settings.ntfy; f.focusOnly.checked = settings.focusOnly;
  const chips = (name, list) => INSTRUMENTS.map(i => `<label><input type="checkbox" name="${name}" value="${i.sym}" ${list.includes(i.sym) ? 'checked' : ''}> ${i.sym} <small class="sub">${esc(i.name)}</small></label>`).join('');
  $('#setInstr').innerHTML = chips('in', settings.instruments); $('#setAlertSym').innerHTML = chips('as', settings.alertSyms);
  $('#setSess').innerHTML = settings.sessions.map(s => `<div class="sess-row"><b>${esc(s.name)}</b><label>Window start<input type="time" name="${s.id}-start" value="${esc(s.start)}"></label><label>Window end<input type="time" name="${s.id}-end" value="${esc(s.end)}"></label><label>Range open<input type="time" name="${s.id}-open" value="${esc(s.open)}"></label></div>`).join('') + '<button class="btn ghost" type="button" id="resetSess">Reset to defaults</button>';
  $('#setMute').innerHTML = DESKS.map(d => `<label><input type="checkbox" name="mute" value="${d.id}" ${settings.muted.includes(d.id) ? 'checked' : ''}> ${esc(d.name)}</label>`).join('');
  $('#settings').showModal();
}
function saveSettings() {
  const f = $('#setForm'), before = JSON.stringify([settings.mode, settings.instruments, settings.sessions]);
  Object.assign(settings, { mode: f.mode.value, notifyLevel: f.notifyLevel.value, sound: f.sound.checked, notify: f.notify.checked, ntfy: f.ntfy.value.trim().replace(/[^\w-]/g, ''), focusOnly: f.focusOnly.checked });
  settings.instruments = $$('#setForm [name=in]:checked').map(x => x.value);
  settings.alertSyms = $$('#setForm [name=as]:checked').map(x => x.value);
  settings.muted = $$('#setForm [name=mute]:checked').map(x => x.value);
  settings.sessions = settings.sessions.map(s => ({ ...s, start: f[`${s.id}-start`].value || s.start, end: f[`${s.id}-end`].value || s.end, open: f[`${s.id}-open`].value || s.open }));
  store.set('settings', settings);
  if (settings.notify && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  S.built = null;
  if (JSON.stringify([settings.mode, settings.instruments, settings.sessions]) !== before) refresh(); else renderScene();
  toast('Settings saved');
}
async function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); await actx.resume(); } catch {} }

// ---------- events ----------
document.addEventListener('click', e => {
  const vb = e.target.closest('[data-view]'); if (vb) { setFloorView(vb.dataset.view); updateFloor(false); return; }
  const t = e.target.closest('[data-go],[data-desk],[data-sig],[data-close],[data-copy],[data-open-desk],[data-bf],#toast');
  if (!t) return;
  unlockAudio();
  if (t.id === 'toast') { if (t.dataset.sig) openView({ type: 'sig', id: t.dataset.sig }); t.classList.remove('show'); return; }
  if (t.dataset.go) go(t.dataset.go);
  else if (t.dataset.desk) openView({ type: 'desk', id: t.dataset.desk });
  else if (t.dataset.openDesk) openView({ type: 'desk', id: t.dataset.openDesk });
  else if (t.dataset.sig) { S.fresh.delete(t.dataset.sig); badges(); openView({ type: 'sig', id: t.dataset.sig }); }
  else if (t.dataset.close !== undefined) closeView();
  else if (t.dataset.copy) { const s = [...S.extraCalls, ...S.sigs].find(x => x.id === t.dataset.copy); navigator.clipboard?.writeText(planText(s)).then(() => toast('Trade plan copied'), () => toast('Copy was blocked by the browser')); }
  else if (t.dataset.bf) { S.boardFilter = t.dataset.bf; renderBoard(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.view) closeView();
  if (e.key === 'Enter' && e.target.matches('[data-sig],[data-desk],.fband')) e.target.click();
});
$('#bellBtn').addEventListener('click', async () => {
  S.alertsOn = !S.alertsOn; store.set('alertsOn', S.alertsOn);
  if (S.alertsOn) { await unlockAudio(); if (settings.notify && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission().catch(() => {}); vpChime(); toast(`Alerts on: ${settings.notifyLevel === 'vp' ? 'VP calls' : settings.notifyLevel === 'vpsc' ? 'VP and Shot Caller calls' : 'every setup'} for ${settings.focusOnly && F.focusActive() ? 'the session focus' : settings.alertSyms.join(', ')}. Keep this tab open.`); }
  else toast('Alerts off');
  bell();
});
function bell() { const b = $('#bellBtn'); b.setAttribute('aria-pressed', S.alertsOn); b.textContent = S.alertsOn ? 'Alerts on' : 'Alerts off'; }
$('#setBtn').addEventListener('click', openSettings);
$('#setForm').addEventListener('submit', e => { if (e.submitter?.value === 'save') saveSettings(); });
$('#setForm').addEventListener('click', e => { if (e.target.id === 'resetSess') { settings.sessions = DEFAULT_SESSIONS.map(s => ({ ...s })); openSettings(); } });
$('#testAlert').addEventListener('click', async () => {
  await unlockAudio();
  if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission().catch(() => {});
  const sym = symsOn()[0] || 'NQ', c = S.ctxs[sym], px = c ? c.b.at(-1).c : 25800, tk = INSTR[sym].tick * 20;
  const s = { id: 'test' + Date.now(), test: true, desk: 'aplus', sym, dir: 'long', grade: 'A+', t: Date.now(), type: 'limit', entry: px, stop: px - tk, tp1: px + 2.4 * tk, tp2: px + 4 * tk, conf: 0.66, ev: 0.6, vp: true, status: 'pending', session: 'Test', why: ['This is a test call from Settings, not a real setup'], confWhy: {} };
  const prev = { ntfy: settings.ntfy, notify: settings.notify }; const f = $('#setForm');
  settings.ntfy = f.ntfy.value.trim().replace(/[^\w-]/g, ''); settings.notify = f.notify.checked;
  S.extraCalls.unshift(s); S.fresh.add(s.id); celebrate(s); vpChime(); push(s);
  Object.assign(settings, prev);
  $('#settings').close(); toast(`VP test call: ${sym} long (check your notifications${settings.ntfy ? ' and phone' : ''})`, true, s.id); badges();
  if (S.scene === 'ph') renderVP(); else go('ph');
});
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (SCENES.includes(h) && h !== S.scene) go(h); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.updated && Date.now() - S.updated > 40e3) refresh(); });

// ---------- v3 floors ----------
function celebrateCar(name) { vpChime(); toast(`Milestone unlocked: ${name}!`, true); document.body.classList.add('confetti'); setTimeout(() => document.body.classList.remove('confetti'), 4000); }
F.initFloors({ S, settings, store, go, toast, fmtP, when, status, symsOn, validity, planLine, celebrateCar,
  onFocus: () => { badges(); S.built = null; }, onJournal: () => badges() });
F.logEvents(); F.ceoEvents(); F.garageEvents(); F.dirEvents();

// ---------- boot ----------
document.body.insertAdjacentHTML('beforeend', '<div class="loading-veil"><div style="text-align:center"><b style="font:800 34px \'Big Shoulders Display\';color:var(--gold);letter-spacing:2px">QUANT OFFICE</b><div style="color:var(--ink-2)">Opening the building and loading the tape…</div><div class="bar"><i id="veilBar"></i></div></div></div>');
bell(); renderScene();
setInterval(tick, 1000);
setInterval(scanStep, 1600);
setInterval(() => { if (!S.loading) { if (S.scene === 'street') renderStreet(); if (S.scene === 'ph') renderVP(); badges(); } }, 15e3);
requestAnimationFrame(frame);
refresh();
}
