import { INSTRUMENTS, INSTR, DESKS, FLOORS, WINGS, DEFAULT_SESSIONS } from './config.js';
import { ny, hhmm, toMin, inWin, marketOpen, sessionAt } from './time.js';
import { makeCtx, runDesks, deskStats, deskActive, loadAll, scoreAll, VP_THRESHOLD } from './engine.js';
import { computeProx } from './prox.js';
import { drawChart } from './chart.js';
import { drawMonitor } from './monitors.js';
import { personSVG, topPerson } from './people.js';
import { buildingSVG, lobbySVG, windowStrip, skyAt, planSVG, floor3dSVG, SCREENS } from './scenes.js';
import * as F from './floors.js';
import { shotCalls } from './engine.js';
import * as CO from './callouts.js';
import { prep } from './ict.js';
import { DEEP } from './deep.js';
import { DEEP2 } from './deep2.js';
Object.assign(DEEP, DEEP2);
import * as LV from './live.js';
import * as IN from './insight.js';
import * as CX from './context.js';
import { regimeAdjust, alertRef } from './edge.js';
import * as LG from './league.js';
import * as TL from './tools.js';

{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('qo.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('qo.' + k, JSON.stringify(v)); } catch {} },
};
const DEF = { mode: 'live', instruments: INSTRUMENTS.map(i => i.sym), sessions: DEFAULT_SESSIONS, sound: true, notify: true, ntfy: '', muted: [], alertSyms: ['NQ', 'ES', 'YM', 'RTY', 'GC', 'SI', 'CL'], notifyLevel: 'tiered', focusOnly: true, mentor: true, watchAlerts: true, ltf: true, quota: CO.QUOTA.n, calloutsV: 1 };
const settings = { ...DEF, ...store.get('settings', {}) };
// Callouts plan (Dec 14): bring saved settings onto the new defaults once.
if (!(settings.calloutsV >= 1)) {
  settings.alertSyms = [...new Set([...(settings.alertSyms || []), 'YM', 'RTY', 'GC', 'CL'])];
  const ids = new Set(settings.sessions.map(x => x.id));
  settings.sessions = [...settings.sessions, ...DEFAULT_SESSIONS.filter(x => !ids.has(x.id)).map(x => ({ ...x }))];
  if (['vp', 'vpsc'].includes(settings.notifyLevel)) settings.notifyLevel = 'tiered';
  settings.calloutsV = 1; store.set('settings', settings);
  const lc = store.get('liveCfg', null); if (lc && lc.before === 10 && lc.after === 10) store.set('liveCfg', { ...lc, before: 5, after: 5 });
  const ru = store.get('rules', null); if (ru && +ru.maxTrades < 5) store.set('rules', { ...ru, maxTrades: 6 });
}
const deskById = Object.fromEntries(DESKS.map(d => [d.id, d]));
const called = s => !!s.tier && !s.tierOff; // an A, B or C call
const tierBadge = s => called(s) ? `<span class="tier t${s.tier}" title="${esc(CO.TIERS[s.tier].long)}">${s.tier}</span>` : s.watch ? '<span class="tier tW" title="Paper desk: heads-up only">WATCH</span>' : '';
const tfBadge = s => s.tf ? `<span class="tag tf">${s.tf}</span>` : '';
const ORDER = ['garage', 'dir', 'lobby', 'quant', 'ict', 'board', 'lab', 'log', 'ceo', 'shot', 'risk', 'macro', 'ph'];
const SCENES = ['street', ...ORDER];
const LABEL = { garage: 'P', dir: 'B1', lobby: 'G', quant: '1', ict: '2', board: '3', lab: '4', log: '5', ceo: '6', shot: '7', risk: '8', macro: '9', ph: 'PH' };
const DESK_FLOORS = ['quant', 'ict', 'lab'];
const isDeskFloor = id => DESK_FLOORS.includes(id);
const S = {
  scene: SCENES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'street',
  alertsOn: store.get('alertsOn', false), seen: new Set(store.get('seen', [])), fresh: new Set(), first: true,
  ctxs: {}, sigs: [], stats: {}, prox: {}, modeUsed: settings.mode, delay: null, updated: null, loading: true,
  desk: {}, chatter: [], view: null, boardFilter: 'all', extraCalls: [], focus: store.get('focus', null), tabs: {}, more: {}, floorView: store.get('floorView', '3d') === 'plan' ? 'plan' : '3d', solo: null,
};
S.wing = store.get('wing', {});
const wingOf = floor => { const f = FLOORS.find(x => x.id === floor); const w = S.wing[floor]; return f?.wings.some(x => x.id === w) ? w : f?.wings[0].id; };
const roomDesks = (floor = S.scene) => DESKS.filter(d => d.floor === floor && d.wing === wingOf(floor));
function setWing(floor, w, rebuild = true) { S.wing[floor] = w; store.set('wing', S.wing); if (rebuild && S.scene === floor) { S.built = null; renderScene(); } }
for (const d of DESKS) S.desk[d.id] = { k: DESKS.indexOf(d) * 3, phase: Math.random(), alertUntil: 0, vp: false, sig: null };
const fmtP = (sym, v) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: INSTR[sym].dp, maximumFractionDigits: INSTR[sym].dp });
const when = t => { const n = ny(t); return `${n.dow} ${hhmm(t)}`; };
const dur = m => m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
const rTxt = r => (r >= 0 ? '+' : '') + r.toFixed(2) + 'R';
const pct = x => Math.round(x * 100) + '%';
const today = () => ny(Date.now()).date;
const status = s => ({ win: `Hit TP1 ${rTxt(s.r)}`, loss: 'Stopped −1R', timeout: s.timeExit ? `Closed on time ${rTxt(s.r)}` : `Timed out ${rTxt(s.r)}`, unfilled: 'Limit not filled', pending: 'Waiting for fill', open: 'In play' }[s.status] || s.status);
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
  { const c = $('#chipTxt'); if (c) { const cur = sessionAt(now, settings.sessions); c.textContent = !open ? 'Closed' : cur ? `${cur.name.replace(' open', '')} live` : st.txt.split(' · ')[1]?.toLowerCase().replace(/^\w/, m => m.toUpperCase()) || 'Open'; $('#statusChip').dataset.state = S.modeUsed === 'demo' ? 'sim' : open ? 'live' : 'closed'; } }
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
  $('#streetStats').innerHTML = `<div><b>${td.length}</b><small>setups today</small></div><div><b style="color:var(--gold)">${td.filter(called).length}</b><small>calls today</small></div>`;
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
  const extra = { ph: `${td.filter(called).length} calls today`, shot: `${td.filter(s => s.sc).length} calls today`, ceo: F.focusActive() ? 'focus set' : 'no focus yet', log: `${F.J.trades().length} trades`, lab: `${cnt('lab')} setups`, board: `${td.length} posted`, ict: `${cnt('ict')} setups`, quant: `${cnt('quant')} setups`, dir: 'search', garage: '' };
  const byId = Object.fromEntries(F.LEVELS.map(x => [x[0], x]));
  const DEPTS = [['Decisions', ['ph', 'shot']], ['Trading desks', ['quant', 'ict', 'lab']], ['Desk performance', ['board']], ['Markets', ['macro']], ['Your desk', ['ceo', 'log', 'risk', 'garage']], ['Find anything', ['dir']]];
  const lb = $('#lobbyBoard');
  if (lb) lb.innerHTML = tickerItems().slice(0, 8).map((it, k) => `<text x="${k < 4 ? 590 : 750}" y="${196 + (k % 4) * 28}" class="lb-row" fill="${it.up ? '#3cf0a8' : '#ff6b6b'}">${esc(it.txt.replace(/ [▲▼].*$/, ''))} ${it.up ? '▲' : '▼'}</text>`).join('');
  const hot = []; for (const d of DESKS) for (const [sym, x] of Object.entries(S.prox[d.id] || {})) hot.push({ d, sym, p: x.p }); hot.sort((a, b) => b.p - a.p);
  const live = S.sigs.find(s => s.vp && Date.now() < validity(s) && ['pending', 'open'].includes(s.status)), fo = F.focusText();
  const glance = `<li class="glance"><button data-go="ceo"><small>Focus</small><b>${fo ? esc(fo.split(' · ')[0]) : 'Not set'}</b></button><button data-go="ph"><small>Live call</small><b>${live ? `${live.sym} ${live.dir}` : 'None'}</b></button>${hot[0] ? `<button data-go="${hot[0].d.floor}"><small>Hottest desk</small><b>${esc(hot[0].d.analyst)} · ${hot[0].sym}</b></button>` : ''}</li>`;
  $('#directory').innerHTML = glance + DEPTS.map(([dep, ids]) => `<li class="dept">${dep}</li>` + ids.map(id => { const [, n, name, sub] = byId[id]; return `<li><button class="dir-item" data-go="${id}"><span class="n">${n}</span><span><b>${name}</b><small>${sub}</small></span><span class="cnt">${extra[id] || ''}</span></button></li>`; }).join('')).join('');
}

// ---------- desk floors ----------
function buildFloor(floor) {
  const f = FLOORS.find(x => x.id === floor);
  $('#floorNum').textContent = LABEL[floor];
  $('#floorName').textContent = f.name;
  const wg = WINGS[wingOf(floor)];
  $('#floorBlurb').textContent = `${wg.name}: ${wg.blurb} ${f.blurb} Every analyst scans all markets nonstop; setups fire only inside their windows.`; $('#floorBlurb').classList.remove('open');
  renderWingTabs(floor);
  $('#wall').innerHTML = windowStrip(floor);
  const ds = roomDesks(floor);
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
  build3d(floor);
  setFloorView(S.floorView === 'desk' ? '3d' : S.floorView);
  updateFloor(true);
}
// Rooms (wings) on each desk floor: tabs with today's setups and a dot when a desk in the room is firing.
function renderWingTabs(floor) {
  const el = $('#wingTabs'); if (!el) return;
  const f = FLOORS.find(x => x.id === floor), d0 = today(), cur = wingOf(floor), now = Date.now();
  el.innerHTML = f.wings.map(w => {
    const ds = DESKS.filter(d => d.wing === w.id), n = S.sigs.filter(s => ds.some(d => d.id === s.desk) && ny(s.t).date === d0 && !s.paper).length;
    const hot = ds.some(d => S.desk[d.id].alertUntil > now), paper = ds.filter(d => LG.isPaper(d.id)).length;
    return `<button class="wing ${w.id === cur ? 'on' : ''} ${hot ? 'hot' : ''}" data-wing="${w.id}" aria-pressed="${w.id === cur}"><b>${esc(w.name)}</b><small>${ds.length} desk${ds.length > 1 ? 's' : ''}${n ? ` · ${n} today` : ''}${paper === ds.length ? ' · paper' : ''}</small></button>`;
  }).join('');
  const on = el.querySelector('.on'); if (on) el.scrollLeft = Math.max(0, on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2);
}
const PAIR_A = ['NQ', 'ES', 'GC', 'RTY'], SMT_OK = ['NQ', 'ES', 'YM', 'RTY', 'GC', 'SI'];
const DESK_SYMS = { gsr: ['GC'], nqes: ['NQ'], vixts: ['ES', 'NQ'], cugold: ['ES', 'NQ'], tom: ['ES', 'NQ'], overnight: ['NQ', 'ES', 'YM', 'RTY'], opex: ['NQ', 'ES', 'YM', 'RTY'], eia: ['CL'] };
function deskSyms(id) { const on = symsOn(); return id === 'pairs' ? on.filter(s => PAIR_A.includes(s)) : id === 'smt' ? on.filter(s => SMT_OK.includes(s)) : DESK_SYMS[id] ? on.filter(s => DESK_SYMS[id].includes(s)) : on; }
function focusSym(id) {
  let syms = deskSyms(id); const f = F.focusActive();
  if (f) { const fs = syms.filter(s => f.markets.includes(s)); if (fs.length) syms = S.desk[id].k % 4 === 3 ? syms : fs; } // the session focus gets 3 of every 4 looks
  return syms.length ? syms[S.desk[id].k % syms.length] : null;
}
// ---------- overhead floor plan ----------
function build3d(floor) {
  $('#floor3d').innerHTML = floor3dSVG(roomDesks(floor), floor, personSVG);
}
// Phone roster: the same desks as the 3D room, as large tappable rows.
function renderRoster() {
  const el = $('#roster'); if (!el) return;
  const now = Date.now();
  el.innerHTML = roomDesks().map(d => {
    const st = S.desk[d.id] || {}, sym = focusSym(d.id), pr = (sym && S.prox[d.id]?.[sym]) || { p: 0, note: '' };
    const alert = st.alertUntil > now, off = !deskActive(d, settings);
    const right = alert && st.sig ? `<span class="dir ${st.sig.dir}">${st.sig.dir}</span> ${esc(st.sig.sym)}` : sym ? `${esc(sym)} <b>${Math.round(pr.p * 100)}%</b>` : '';
    return `<li><button class="ro${alert ? ' alert' : ''}${off ? ' off' : ''}" data-desk3="${d.id}"><span class="ro-who"><b>${esc(d.analyst)}</b><small>${esc(d.name)}</small></span><span class="ro-r"><span class="ro-sym">${right}</span><span class="meter sm"><i style="width:${Math.round(pr.p * 100)}%"></i></span></span><span class="ro-go" aria-hidden="true">›</span></button></li>`;
  }).join('');
}
function update3d() {
  renderRoster();
  const now = Date.now();
  for (const g of $$('#floor3d .d3')) {
    const id = g.dataset.desk3, st = S.desk[id], sym = focusSym(id), pr = (sym && S.prox[id]?.[sym]) || { p: 0, note: '' };
    const alert = st.alertUntil > now;
    g.classList.toggle('alert', alert); g.classList.toggle('vp', alert && st.vp); g.classList.toggle('focus', !alert && pr.p >= 0.8); g.classList.toggle('off', !deskActive(deskById[id], settings));
    g.querySelector('.d3-sym').textContent = alert && st.sig ? `${st.sig.sym} ${st.sig.dir.toUpperCase()}` : sym ? `${sym} ${Math.round(pr.p * 100)}%` : '';
    g.querySelector('.d3-meter').setAttribute('width', (Math.max(0.01, pr.p) * 160).toFixed(0));
    g.querySelector('title').textContent = `${deskById[id].analyst}: ${sym || ''} ${pr.note || ''}. Click to open the desk.`;
    const m = SCREENS[id], b = sym && S.ctxs[sym]?.b;
    if (m && b) {
      const xs = b.slice(-40).map(x => x.c), lo = Math.min(...xs), hi = Math.max(...xs);
      const pts = xs.map((c, i) => { const u = 0.06 + 0.88 * i / (xs.length - 1), v = 0.12 + 0.76 * (c - lo) / ((hi - lo) || 1); return `${(m.o[0] + (m.u[0] - m.o[0]) * u + (m.v[0] - m.o[0]) * v).toFixed(1)},${(m.o[1] + (m.u[1] - m.o[1]) * u + (m.v[1] - m.o[1]) * v).toFixed(1)}`; }).join(' ');
      const sp = g.querySelector('.spark'); sp.setAttribute('points', pts); sp.classList.toggle('dn', xs.at(-1) < xs[0]);
    }
    const syms = deskSyms(id);
    g.querySelectorAll('.wl').forEach(l => { const s2 = syms[+l.dataset.r]; const p = s2 ? S.prox[id]?.[s2]?.p || 0 : 0; l.style.strokeDasharray = `${Math.max(0.03, p).toFixed(2)} 1`; l.classList.toggle('hi', p >= 0.7); l.classList.toggle('on', s2 === sym); });
  }
}
function enterDesk(id) {
  const g = $(`#floor3d [data-desk3="${id}"]`), svg = $('#floor3d svg');
  const go2 = () => { S.solo = id; setFloorView('desk'); updateFloor(true); scrollTo({ top: 0 }); };
  if (S.floorView === '3d' && g && svg && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const r = g.getBoundingClientRect(), R0 = svg.getBoundingClientRect();
    svg.style.transformOrigin = `${((r.left + r.width / 2 - R0.left) / R0.width * 100).toFixed(1)}% ${((r.top + r.height / 2 - R0.top) / R0.height * 100).toFixed(1)}%`;
    svg.classList.add('zoom'); setTimeout(() => { svg.classList.remove('zoom'); go2(); }, 480);
  } else go2();
}
function openDeskRoom(id) {
  const d = deskById[id]; if (!d) return;
  if (S.scene === d.floor) { if (wingOf(d.floor) !== d.wing) { setWing(d.floor, d.wing); } setTimeout(() => enterDesk(id), 60); }
  else { setWing(d.floor, d.wing, false); S.built = null; go(d.floor); setTimeout(() => enterDesk(id), 1800); }
}
function leaveDesk() {
  S.solo = null; setFloorView(store.get('floorView', '3d') === 'plan' ? 'plan' : '3d');
  const svg = $('#floor3d svg'); svg?.classList.add('zoomout'); setTimeout(() => svg?.classList.remove('zoomout'), 500); updateFloor(false);
}
function stepDesk(k) { const ds = roomDesks(), i = ds.findIndex(d => d.id === S.solo); S.solo = ds[(i + k + ds.length) % ds.length].id; setFloorView('desk'); updateFloor(true); }

function buildPlan(floor) {
  const ds = roomDesks(floor);
  $('#plan').innerHTML = planSVG(ds.map(d => ({ id: d.id, name: d.name, analyst: d.analyst, hue: d.hue, person: topPerson(d.analyst, 0, 0) })), floor);
}
function setFloorView(v) {
  if (v !== 'desk') { S.solo = null; store.set('floorView', v); }
  S.floorView = v;
  $('#desks').hidden = v !== 'desk'; $('#plan').hidden = v !== 'plan'; $('#floor3d').hidden = v !== '3d';
  $('#soloBar').hidden = v !== 'desk'; $('#deskSide').hidden = v !== 'desk';
  $('#floor').classList.toggle('mode-desk', v === 'desk'); $('#floor').classList.toggle('mode-3d', v === '3d');
  $$('#desks .ws').forEach(w => w.classList.toggle('sel', w.dataset.desk === S.solo));
  if (v === 'desk' && S.solo) {
    const d = deskById[S.solo];
    $('#soloName').innerHTML = `<b>${esc(d.analyst)}</b> · ${esc(d.name)}`;
    $('#deskSide').innerHTML = deskView(d).replace('id="dTitle"', '');
  }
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
  if (S.floorView === '3d') update3d();
  if (!scan) renderWingTabs(S.scene);
  for (const el of $$('#desks .ws')) updateDesk(el, el.dataset.desk, scan);
  // neighbours turn to look at a desk that just fired
  const els = $$('#desks .ws'), hot = els.findIndex(e => e.classList.contains('alert'));
  els.forEach((e, i) => { e.classList.toggle('look-l', hot >= 0 && i > hot && !e.classList.contains('alert')); e.classList.toggle('look-r', hot >= 0 && i < hot && !e.classList.contains('alert')); });
  // forming list
  const list = [];
  for (const d of roomDesks()) for (const [sym, p] of Object.entries(S.prox[d.id] || {})) if (deskSyms(d.id).includes(sym)) list.push({ d, sym, ...p });
  list.sort((a, b) => b.p - a.p);
  $('#forming').innerHTML = list.slice(0, S.more.forming ? 12 : 4).map(x => `<li data-desk="${x.d.id}"><span><b>${x.sym}</b> ${x.side ? `<span class="dir ${x.side}">${x.side}</span>` : ''} ${esc(x.d.name)}<br><small>${esc(x.note)}</small></span><span class="meter"><i style="width:${Math.round(x.p * 100)}%;background:${x.p >= 0.9 ? 'var(--short)' : x.p >= 0.7 ? 'var(--warn)' : 'var(--accent)'}"></i></span><span class="num">${Math.round(x.p * 100)}</span></li>`).join('') || '<li class="empty">Desks are warming up…</li>';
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
    const ds = roomDesks(), d = ds[Math.floor(Math.random() * ds.length)], sym = focusSym(d.id), p = S.prox[d.id]?.[sym];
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
  return `<li class="tile ${s.vp ? 'vp' : ''} ${s.paper ? 'paper' : ''} ${S.fresh.has(s.id) ? 'fresh' : ''}" data-sig="${esc(s.id)}" tabindex="0">
    <div class="tt"><span class="dir ${s.dir}">${s.dir}</span><span class="sym">${esc(s.sym)}</span>${tierBadge(s)}${tfBadge(s)}${s.paper ? '<span class="tag paper">paper</span>' : ''}${s.grade ? `<span class="grade">${esc(s.grade)}</span>` : ''}<span class="conf ${s.vp ? 'hi' : ''}">${pct(s.conf)}${s.vp ? ' ★VP' : ''}${s.sc ? ' ◆SC' : ''}</span>${F.onFocus(s) ? '<span class="fbadge">FOCUS</span>' : ''}<span class="tm">${when(s.t)}</span></div>
    <div class="who">${esc(d.analyst)} · ${esc(d.name)} <small class="sub">${esc(WINGS[d.wing]?.name || '')}</small> · <span class="st ${s.status}">${esc(status(s))}</span></div>
    <div class="lv">${lv.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div></li>`;
}
function renderBoard() {
  $$('#boardFilter button').forEach(b => b.setAttribute('aria-pressed', b.dataset.bf === S.boardFilter));
  const f = S.boardFilter;
  const list = S.sigs.filter(s => f === 'paper' ? s.paper : !s.paper && (f === 'all' || (f === 'vp' ? called(s) : f === 'sc' ? s.sc : f === 'focus' ? F.onFocus(s) : deskById[s.desk].floor === f))).slice(0, S.more.tiles ? 120 : 24);
  $('#tiles').innerHTML = list.map(tileHTML).join('') || '<li class="empty">No setups in the loaded data yet.</li>';
  renderHeat(); LG.renderLeague(); LG.renderWalk();
}
function renderHeat() {
  const syms = symsOn();
  let h = `<div class="hm" style="--n:${syms.length}"><span></span>${syms.map(s => `<span class="h">${s}</span>`).join('')}`;
  let wg = null;
  for (const d of DESKS) {
    if (d.wing !== wg) { wg = d.wing; h += `<span class="hw">${esc(WINGS[wg].name)}</span>`; }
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
  const allCalls = [...S.extraCalls, ...S.sigs.filter(called)];
  const now = Date.now();
  const isLive = s => now < validity(s) && ['pending', 'open'].includes(s.status);
  const callHTML = s => {
    const live = now < validity(s) && ['pending', 'open'].includes(s.status), i = INSTR[s.sym], risk = s.zPath ? null : Math.abs(s.entry - s.stop);
    const plan = planLine(s), lk = LV.locked(), ch = live ? LV.chaseState(s) : { state: 'ok' }, gone = ch.state === 'missed';
    return `<li class="call ${S.fresh.has(s.id) ? 'fresh' : ''} ${live && !gone && !lk ? '' : 'done'} ${gone ? 'missed' : ''}" data-sig="${esc(s.id)}" tabindex="0">
      <div class="ct"><span class="dir ${s.dir}">${s.dir}</span><span class="sym">${esc(s.sym)}</span>${tierBadge(s)}${tfBadge(s)}${s.grade ? `<span class="grade">${esc(s.grade)}</span>` : ''}<span class="big">${pct(s.conf)}</span>${F.onFocus(s) ? '<span class="fbadge">FOCUS</span>' : ''}<span class="st ${live && !gone && !lk ? 'open' : s.status}">${live ? (lk ? 'DESK LOCKED' : gone ? "MISSED IT · DON'T CHASE" : 'TAKE IT NOW · valid to ' + hhmm(validity(s))) : esc(status(s))}</span><span class="tm" style="margin-left:auto;color:var(--ink-2)">${when(s.t)}</span></div>
      <p class="say">${s.test ? '<b>Test call.</b> ' : ''}${live ? 'Take it: ' : ''}${plan}</p>
      <small class="sub">${esc(deskById[s.desk].analyst)} (${esc(deskById[s.desk].name)}) · ${confLine(s)}</small></li>`;
  };
  const liveC = allCalls.filter(isLive), recent = allCalls.filter(s => !isLive(s));
  $('#vpCalls').innerHTML = (liveC.length ? liveC.map(callHTML).join('') : `<li class="quiet"><b>No live call right now.</b><span>Vivian is reviewing every setup the desks send up. A calls need 60%, B calls 50%, and after 11:00 she fills your quota from the best setups left.</span></li>`) + (recent.length ? `<li class="subhead">Most recent</li>` + recent.slice(0, 2).map(callHTML).join('') : '');
  $('#vpHist').innerHTML = recent.slice(0, 40).map(callHTML).join('') || '<li class="empty">No calls yet.</li>';
  const passed = S.sigs.filter(s => !called(s)).slice(0, 10);
  $('#vpPassed').innerHTML = passed.map(s => `<li data-sig="${esc(s.id)}"><span class="dir ${s.dir}">${s.dir}</span><b>${esc(s.sym)}</b> ${esc(deskById[s.desk].name)} <span class="conf">${pct(s.conf)}</span><span style="color:var(--ink-2)">${when(s.t)} · ${s.paper ? 'paper desk' + (s.watch ? ', sent as WATCH' : '') : s.tierOff ? `${s.tier} calls are switched off (losing record)` : s.vpDup ? 'already called this market' : s.ev <= 0 ? 'negative expectancy' : (s.confWhy?.nd || 0) < 5 ? 'desk has too short a record' : s.conf < 0.45 ? 'below 45%' : s.conf < 0.5 ? 'below 50% (quota full or before 11:00)' : 'market already called in the last 30 min'}</span></li>`).join('') || '<li class="empty">Nothing reviewed yet.</li>';
  const res = S.sigs.filter(s => called(s) && ['win', 'loss', 'timeout'].includes(s.status));
  renderQuota(); renderTiers();
  const w = res.filter(s => s.status === 'win').length, r = res.reduce((a, s) => a + s.r, 0);
  $('#vpRecord').innerHTML = `<div><b>${res.length}</b><small>calls resolved</small></div><div><b>${res.length ? pct(w / res.length) : '—'}</b><small>hit TP1 first</small></div><div><b>${res.length ? rTxt(r / res.length) : '—'}</b><small>avg per call</small></div>`;
  IN.renderAsk();
  vpTalk();
}
function planLine(s) {
  const i = INSTR[s.sym];
  if (s.zPath) { const k = s.desk === 'ou' ? 's' : 'z'; return `${esc(s.legs)}. Exit at |${k}| ${s.zExit ?? 0}, stop at |${k}| ${s.zStop ?? 3.5}.`; }
  const risk = Math.abs(s.entry - s.stop);
  return `${s.type === 'limit' ? 'Limit' : 'Market'} <b class="num">${fmtP(s.sym, s.entry)}</b>, stop <b class="num">${fmtP(s.sym, s.stop)}</b>, TP1 <b class="num">${fmtP(s.sym, s.tp1)}</b> (${(Math.abs(s.tp1 - s.entry) / risk).toFixed(1)}R), TP2 <b class="num">${fmtP(s.sym, s.tp2)}</b>. Risk $${Math.round(risk * i.mpv)} per ${i.micro}${s.size ? `, size ×${s.size.toFixed(2)}` : ''}.${s.test ? '' : `<span class="pl">${LV.planExtra(s)}</span>`}`;
}
// Daily quota meter: calls made today in your markets against the quota.
function renderQuota() {
  const el = $('#vpQuota'); if (!el) return;
  const q = settings.quota ?? CO.QUOTA.n, calls = CO.todayCalls(S.sigs, settings.alertSyms), n = calls.length, by = { A: 0, B: 0, C: 0 };
  calls.forEach(s => by[s.tier]++);
  const m = ny(Date.now()).min, after = m >= toMin(CO.QUOTA.by);
  el.innerHTML = q ? `<div class="q-bar"><i style="width:${Math.min(100, n / q * 100)}%"></i></div><span><b>${n} of ${q}</b> calls today (${by.A} A · ${by.B} B · ${by.C} C). ${n >= q ? 'Quota met.' : after ? 'Quota fill is on: the best setups left are called as C at quarter size.' : `If you're short at ${CO.QUOTA.by} NY, Vivian fills the rest.`}</span>` : `<span><b>${n}</b> calls today (${by.A} A · ${by.B} B · ${by.C} C). Quota fill is off in Settings.</span>`;
}
// Per-grade record, with the automatic switch-off.
function renderTiers() {
  const el = $('#vpTiers'); if (!el || !S.tiers) return;
  const { stats, off } = S.tiers, force = settings.tierForce || {};
  el.innerHTML = `<p class="sub">Every graded call's result, from the loaded days plus every earlier result this browser has seen. B or C switches itself off once it has ${CO.OFF_RULE.minN} results with a negative average R, and back on when the record turns positive. Size: A full, B half, C a quarter.</p>
    <div class="scroll"><table class="score"><thead><tr><th>Grade</th><th class="n">Results</th><th class="n">Hit TP1</th><th class="n">Avg R</th><th class="n">Total R</th><th>Status</th></tr></thead><tbody>
    ${['A', 'B', 'C'].map(t => { const x = stats[t], st = t === 'A' ? 'always on' : force[t] === 'on' ? 'forced on' : force[t] === 'off' ? 'switched off by you' : off[t] ? 'auto off: losing' : 'on'; return `<tr><td>${tierBadge({ tier: t })} <b>${esc(CO.TIERS[t].long)}</b> <small class="sub">${CO.TIERS[t].size === 1 ? 'full' : CO.TIERS[t].size === 0.5 ? 'half' : 'quarter'} size</small></td><td class="n">${x.n}</td><td class="n">${pct(x.wr)}</td><td class="n ${(x.avg ?? 0) >= 0 ? 'pos' : 'neg'}">${x.n ? rTxt(x.avg) : '—'}</td><td class="n ${x.total >= 0 ? 'pos' : 'neg'}">${x.n ? rTxt(x.total) : '—'}</td><td>${esc(st)}${t === 'A' ? '' : ` <select data-tierforce="${t}"><option value="">auto</option><option value="on" ${force[t] === 'on' ? 'selected' : ''}>always on</option><option value="off" ${force[t] === 'off' ? 'selected' : ''}>off</option></select>`}</td></tr>`; }).join('')}</tbody></table></div>`;
}
function confLine(s) {
  const w = s.confWhy || {};
  return `${w.n ? `${w.n} earlier ${s.sym} setups from this desk hit TP1 ${pct(w.rate)}` : 'few earlier setups on this market'}${w.agree ? `, ${w.agree} other desk${w.agree > 1 ? 's' : ''} agree` : ''}${w.against ? `, ${w.against} disagree` : ''}`;
}
let vpK = 0;
function vpTalk() {
  const b = $('#vpBubble'), p = $('#vpPerson'); if (!b) return;
  const live = [...S.extraCalls, ...S.sigs.filter(called)].find(s => Date.now() < validity(s) && ['pending', 'open'].includes(s.status));
  p.classList.toggle('calling', !!live); p.classList.add('thinking');
  const scr = $('#vpScreens');
  if (scr) {
    const r = S.sigs[vpK % Math.max(1, Math.min(8, S.sigs.length))];
    scr.innerHTML = r ? `<div class="vps"><small>REVIEWING</small><b>${esc(r.sym)} ${r.dir.toUpperCase()}</b><span>${esc(deskById[r.desk].name)}</span><div class="g"><i style="width:${Math.round(r.conf * 100)}%;background:${r.vp ? 'var(--gold)' : '#3f7bd8'}"></i><em></em></div><b class="${r.vp ? 'ok' : ''}">${pct(r.conf)} ${r.vp ? 'CALL' : 'PASS'}</b></div>
      <div class="vps"><small>DESKS FIRING TODAY</small>${FLOORS.map(f => `<span>${esc(f.name)}: <b>${S.sigs.filter(s => deskById[s.desk].floor === f.id && ny(s.t).date === today()).length}</b></span>`).join('')}<span>Calls: <b class="ok">${S.sigs.filter(s => called(s) && ny(s.t).date === today()).length}</b></span></div>` : '';
  }
  if (live) { b.className = 'bubble vp-bubble fire'; b.innerHTML = `<b>Take ${live.sym} ${live.dir.toUpperCase()}</b> at ${fmtP(live.sym, live.entry)}${live.stop != null && isFinite(live.stop) ? `, stop ${fmtP(live.sym, live.stop)}` : ' (pairs trade, plan below)'}. I'm ${pct(live.conf)} on this one.`; return; }
  const recent = S.sigs.slice(0, 8);
  const forming = [];
  for (const d of DESKS) for (const [sym, x] of Object.entries(S.prox[d.id] || {})) forming.push({ d, sym, ...x });
  forming.sort((a, z) => z.p - a.p);
  const lines = [
    ...recent.slice(0, 3).map(s => `Reviewed ${deskById[s.desk].analyst}'s ${s.sym} ${s.dir}: ${pct(s.conf)}. ${called(s) ? `Called it, grade ${s.tier}.` : 'Passing.'}`),
    ...forming.slice(0, 3).map(x => `Watching ${x.d.analyst} on ${x.sym}: ${x.note}.`),
    `Nothing at 60% right now. ${sessionText().txt.toLowerCase()}.`,
  ];
  b.className = 'bubble vp-bubble'; b.textContent = lines[vpK++ % lines.length];
}

// ---------- drawers ----------
function openView(v, refresh) {
  if (refresh && S.rp) return;
  if (!refresh) { clearInterval(S.rp); S.rp = null; }
  S.view = v;
  const dr = $('#drawer'), body = $('#dBody');
  if (v.type === 'desk') body.innerHTML = deskView(deskById[v.id]);
  else { const s = [...S.extraCalls, ...S.sigs].find(x => x.id === v.id); if (!s) return closeView(); body.innerHTML = sigView(s); }
  dr.hidden = false;
  if (!refresh) { body.parentElement.scrollTop = 0; dr.querySelector('.x').focus(); }
  const cv = body.querySelector('.fig canvas');
  if (cv) { const s = [...S.extraCalls, ...S.sigs].find(x => x.id === v.id); if (S.ctxs[s.sym]) { const draw = () => drawChart(cv, S.ctxs[s.sym].b, s.test ? null : s, x => fmtP(s.sym, x)); draw(); S.ro?.disconnect(); S.ro = new ResizeObserver(draw); S.ro.observe(cv); } }
}
function closeView() { clearInterval(S.rp); S.rp = null; S.view = null; S.ro?.disconnect(); $('#drawer').hidden = true; }
function tabbed(key, tabs) {
  const cur = S.tabs[key] && tabs.some(t => t[0] === S.tabs[key]) ? S.tabs[key] : tabs[0][0];
  return `<div class="tabbed" data-tabkey="${key}"><div class="tabs" role="tablist">${tabs.map(([id, label]) => `<button role="tab" data-tab="${id}" aria-selected="${id === cur}">${label}</button>`).join('')}</div>
    ${tabs.map(([id, , html]) => `<div class="tabp" data-pane="${id}" ${id === cur ? '' : 'hidden'}>${html}</div>`).join('')}</div>`;
}
function deskView(d) {
  const st = S.stats[d.id] || {}, sigs = S.sigs.filter(s => s.desk === d.id), dp = DEEP[d.id] || {};
  const sym = focusSym(d.id), pr = (sym && S.prox[d.id]?.[sym]) || { p: 0, note: '' }, last = sigs[0];
  const live = deskActive(d, settings);
  const rows = symsOn().map(sym => {
    const c = S.ctxs[sym], p = S.prox[d.id]?.[sym] || {}, mine = sigs.filter(s => s.sym === sym), res = mine.filter(s => ['win', 'loss', 'timeout'].includes(s.status));
    return `<tr><td><b>${sym}</b></td><td class="n">${fmtP(sym, c.b.at(-1).c)}</td><td>${esc(p.note || '')}</td><td class="n"><span class="meter sm"><i style="width:${Math.round((p.p || 0) * 100)}%"></i></span></td><td class="n">${mine.length}</td><td class="n">${res.length ? pct(res.filter(s => s.status === 'win').length / res.length) : '—'}</td></tr>`;
  }).join('');
  const ls = LG.deskStatusLine(d.id), by = LG.bayes(LG.history(d.id));
  const overview = `<p class="lede">${esc(dp.summary || d.rule)}</p>
    <div class="desk-mode ${ls.cls}"><span>${esc(ls.txt)}</span>${ls.btn}</div>
    <div class="now-card"><small>${live ? 'Live now' : 'Prepping, outside its window'}</small><b>${sym ? esc(sym) : '—'} · ${Math.round(pr.p * 100)}% of the way to a setup</b><div class="confbar slim"><i style="width:${Math.round(pr.p * 100)}%"></i></div><span>${esc(pr.note || '')}</span></div>
    <div class="big-lv"><div><small>Setups, 5 days</small><b>${st.n ?? 0}</b></div><div><small>Hit TP1 first</small><b>${st.wr == null ? '—' : pct(st.wr)}</b></div><div><small>Average</small><b>${st.avg == null ? '—' : rTxt(st.avg)}</b></div><div><small>To the VP</small><b>${sigs.filter(s => s.vp).length}</b></div><div><small>Bayesian win rate</small><b>${pct(by.mean)}</b><span class="sub">80%: ${pct(by.lo)}–${pct(by.hi)} · ${by.n} results</span></div></div>
    ${last ? `<h3>Latest setup</h3><button class="last-sig" data-sig="${esc(last.id)}"><span class="dir ${last.dir}">${last.dir}</span><b>${esc(last.sym)}</b> at <span class="num">${fmtP(last.sym, last.entry)}</span><span class="sub">${when(last.t)} · ${pct(last.conf)} · ${esc(status(last))}</span></button>` : ''}`;
  const method = `${dp.how ? `<ol class="steps">${dp.how.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : `<p>${esc(d.rule)}</p>`}
    ${dp.math ? `<div class="mathbox"><small>The core formula</small><code>${esc(dp.math)}</code></div>` : ''}
    ${dp.works ? `<div class="wf"><div class="w"><small>Works best</small><p>${esc(dp.works)}</p></div><div class="f"><small>Struggles</small><p>${esc(dp.fails)}</p></div></div>` : ''}
    ${dp.manage ? `<div class="manage"><small>Managing the trade</small><p>${esc(dp.manage)}</p></div>` : ''}
    <p class="src">Source: ${esc(d.source)}${d.url ? ` · <a href="${esc(d.url)}" target="_blank" rel="noopener">read the paper</a>` : ''}</p>
    ${c0(d)}`;
  const markets = `<div class="scroll"><table><thead><tr><th>Market</th><th class="n">Last</th><th>Reading</th><th class="n">Close</th><th class="n">Setups</th><th class="n">Win</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  const setups = sigs.length ? `<div class="scroll"><table><thead><tr><th>Time (NY)</th><th>Market</th><th>Side</th><th class="n">Entry</th><th class="n">Conf.</th><th>Result</th></tr></thead><tbody>
    ${sigs.slice(0, 40).map(s => `<tr class="trow" data-sig="${esc(s.id)}" tabindex="0"><td>${when(s.t)}</td><td><b>${esc(s.sym)}</b>${s.grade ? ` <span class="grade">${esc(s.grade)}</span>` : ''}</td><td><span class="dir ${s.dir}">${s.dir}</span></td><td class="n">${fmtP(s.sym, s.entry)}</td><td class="n">${pct(s.conf)}${s.vp ? ' ★' : ''}</td><td><span class="st ${s.status}">${esc(status(s))}</span></td></tr>`).join('')}</tbody></table></div>
    <p class="sub">Each setup is replayed on the next 5-minute bars: a win is TP1 before the stop (ties count as losses), limits must fill within an hour, and trades still open after four hours close at market. No costs or slippage.</p>` : '<p class="sub">No setups in the loaded data yet.</p>';
  return `<h2 id="dTitle">${esc(d.analyst)} · ${esc(d.name)}</h2><p class="sub">${esc(FLOORS.find(f => f.id === d.floor).name)} · ${esc(WINGS[d.wing].name)} room</p>
    ${tabbed('desk', [['overview', 'Overview', overview], ['method', 'How it works', method], ['markets', 'Markets', markets], ['setups', `Setups <i class="cnt">${sigs.length}</i>`, setups]])}`;
}
function c0(d) { const r = S.ctxs[symsOn()[0]]?.read?.[d.id]; return r && Object.keys(r).length ? `<p class="sub">Live readings on ${symsOn()[0]}: ${Object.entries(r).map(([k, v]) => `${esc(k)} <b class="num">${esc(v)}</b>`).join(' · ')}</p>` : ''; }
function sigView(s) {
  const d = deskById[s.desk], i = INSTR[s.sym], risk = s.zPath ? null : Math.abs(s.entry - s.stop);
  const zk = s.desk === 'ou' ? 's' : 'z';
  const lv = s.zPath ? `<div><small>Entry (${esc(s.sym)})</small><b>${fmtP(s.sym, s.entry)}</b></div><div><small>${s.desk === 'ou' ? 'OU s-score' : 'Spread z'}</small><b>${s.zEntry.toFixed(2)}</b></div><div><small>Exit</small><b>|${zk}| = ${s.zExit ?? 0}</b></div><div><small>Stop</small><b>|${zk}| = ${s.zStop ?? 3.5}</b></div>` :
    `<div><small>${s.type === 'limit' ? 'Limit entry' : 'Entry'}</small><b>${fmtP(s.sym, s.entry)}</b></div><div><small>Stop</small><b style="color:var(--short)">${fmtP(s.sym, s.stop)}</b></div><div><small>TP1 · ${(Math.abs(s.tp1 - s.entry) / risk).toFixed(1)}R</small><b style="color:var(--long)">${fmtP(s.sym, s.tp1)}</b></div><div><small>TP2 · ${(Math.abs(s.tp2 - s.entry) / risk).toFixed(1)}R</small><b style="color:var(--long)">${fmtP(s.sym, s.tp2)}</b></div>`;
  const w = s.confWhy || {};
  return `<h2 id="dTitle">${esc(s.sym)} ${s.dir} · ${esc(d.name)}${s.grade ? ` <span class="grade">${esc(s.grade)}</span>` : ''}${s.paper ? ' <span class="tag paper">paper</span>' : ''}</h2>
    <p class="sub">${esc(i.name)} futures · ${esc(s.session || '')} · ${when(s.t)} New York · <span class="st ${s.status}">${esc(status(s))}</span></p>
    ${s.paper ? `<p class="paper-note">${esc(LG.deskStatusLine(s.desk).txt)} ${LG.deskStatusLine(s.desk).btn}</p>` : ''}
    <div class="confbox"><b>${s.paper ? 'Paper setup' + (s.watch ? ' · WATCH alert' : '') : called(s) ? `${CO.TIERS[s.tier].long}, ${s.tier === 'A' ? 'full' : s.tier === 'B' ? 'half' : 'quarter'} size` : 'VP passed'}${s.sc ? ' · Shot Caller call' : ''}${s.tf ? ` · ${s.tf} chart` : ''} · confidence ${pct(s.conf)}</b><div class="confbar"><i style="width:${Math.round(s.conf * 100)}%"></i></div>
      <small class="sub">${w.n != null ? `Desk record before this setup: ${w.nd} resolved setups (${w.deskRate == null ? '—' : pct(w.deskRate)} hit TP1), ${w.n} on ${esc(s.sym)} (${w.rate == null ? '—' : pct(w.rate)}). ${w.agree ? w.agree + ' other desk(s) agreed. ' : ''}${w.against ? w.against + ' disagreed. ' : ''}${s.ctxWhy?.length ? 'Context: ' + esc(s.ctxWhy.join(', ')) + '. ' : ''}Expected value ${s.ev >= 0 ? '+' : ''}${s.ev.toFixed(2)}R.` : 'Test call.'} The white line marks 60%. This is an estimate from recent history, not a guarantee.</small></div>
    <div class="big-lv">${lv}</div>
    ${risk ? `<p class="sub">Risk per contract: <b class="num">$${Math.round(risk * i.pv).toLocaleString()}</b> on ${i.sym}, <b class="num">$${Math.round(risk * i.mpv).toLocaleString()}</b> on ${i.micro}.</p>` : ''}
    <div class="fig"><canvas></canvas></div>
    <h3>Why ${esc(d.analyst)} flagged it</h3><ul class="why">${s.why.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    ${s.test ? '' : TL.mentorHTML(s)}
    ${s.test || s.zPath ? '' : `<h3>Your trade</h3><p class="sub">${LV.planExtra(s)}</p>${LV.takeForm(s)}`}
    <div class="toolbar">${s.test ? '' : `<button class="btn" data-replay="${esc(s.id)}">▶ Replay</button>`}<button class="btn" data-copy="${esc(s.id)}">Copy trade plan</button><button class="btn ghost" data-open-desk="${s.desk}">Open ${esc(d.analyst)}'s desk</button></div>`;
}
function planText(s) {
  const d = deskById[s.desk];
  const lv = s.zPath ? `${s.legs}. Entry ${s.zEntry.toFixed(2)}, exit |${s.zExit ?? 0}|, stop |${s.zStop ?? 3.5}|.` : `${s.type === 'limit' ? 'Limit' : 'Entry'} ${fmtP(s.sym, s.entry)}, stop ${fmtP(s.sym, s.stop)}, TP1 ${fmtP(s.sym, s.tp1)}, TP2 ${fmtP(s.sym, s.tp2)}.`;
  const tag = callTag(s);
  return `${tag ? tag + ': ' : ''}${s.sym} ${s.dir.toUpperCase()} - ${d.name}${s.grade ? ' (' + s.grade + ')' : ''}${s.tf ? ' [' + s.tf + ']' : ''} - ${pct(s.conf)} - ${when(s.t)} NY\n${lv}\n${s.why.join('; ')}`;
}
// "A CALL (VP)", "B CALL · HALF SIZE", "C CALL · QUOTA FILL · QUARTER SIZE", "WATCH · PAPER DESK"
function callTag(s) {
  if (s.tier && !s.tierOff) return s.tier === 'A' ? `A CALL (${s.vp ? 'VP' : 'SHOT CALLER'})` : s.tier === 'B' ? 'B CALL · HALF SIZE' : 'C CALL · QUOTA FILL · QUARTER SIZE';
  if (s.watch) return 'WATCH · PAPER DESK';
  return s.vp ? 'VP CALL' : s.sc ? 'SHOT CALLER' : '';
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
  const d = deskById[s.desk], tag = callTag(s), title = `${tag ? tag + ' ' : ''}${s.sym} ${s.dir.toUpperCase()} ${Math.round(s.conf * 100)}%${s.tf ? ' ' + s.tf : ''} - ${d.name}`;
  const lines = planText(s).split('\n');
  notify({ title, body: LV.alertBody(s, lines.slice(1).join('\n')), phoneBody: LV.alertBody(s, planText(s)) + (TL.mentorText(s) ? '\n' + TL.mentorText(s) : ''), tag: s.id, sticky: s.tier === 'A', priority: s.tier === 'A' ? 5 : s.tier ? 4 : s.watch ? 2 : 3, tags: s.tier === 'A' ? 'star' : s.tier === 'B' ? 'b' : s.tier === 'C' ? 'c' : s.watch ? 'eyes' : (s.dir === 'long' ? 'green_circle' : 'red_circle'), onclick: () => { go(s.tier && !s.tierOff ? (s.sc && !s.vp ? 'shot' : 'ph') : 'board'); openView({ type: 'sig', id: s.id }); } });
}
// One place for every alert channel: page notification (or the service worker on iPhone home-screen apps) and ntfy phone push.
async function notify({ title, body, phoneBody, tag, sticky, priority = 3, tags = '', onclick }) {
  if (settings.notify && 'Notification' in window && Notification.permission === 'granted') {
    let ok = false;
    try { const n = new Notification(title, { body, tag, requireInteraction: !!sticky }); n.onclick = () => { window.focus(); onclick?.(); }; ok = true; } catch {}
    if (!ok) { try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.showNotification(title, { body, tag, requireInteraction: !!sticky, data: { url: location.href } }); } catch {} }
  }
  if (settings.ntfy) {
    const topic = 'https://ntfy.sh/' + encodeURIComponent(settings.ntfy), ref = tag ? alertRef(tag) : null;
    if (ref) { try { const r = await fetch(topic + '/json?poll=1&since=4h'); if (r.ok && (await r.text()).includes(ref)) return; } catch {} }
    fetch(topic, { method: 'POST', body: (phoneBody || body) + (ref ? '\n' + ref : ''), headers: { Title: title.replace(/[^\x20-\x7e]/g, ''), Tags: tags, Priority: String(priority) } }).catch(() => {});
  }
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
    if (s.paper && !(s.watch && settings.watchAlerts !== false)) continue; // paper desks only send WATCH heads-ups
    fresh.push(s);
  }
  S.first = false;
  store.set('seen', [...S.seen].slice(-4000));
  if (!fresh.length) return;
  fresh.forEach(s => { S.fresh.add(s.id); celebrate(s); });
  const isCall = called;
  const vps = fresh.filter(isCall).sort((a, b) => a.tier.localeCompare(b.tier));
  const top = vps[0] || fresh[0];
  if (vps.length) { $('.vpbtn').classList.remove('ping'); void $('.vpbtn').offsetWidth; $('.vpbtn').classList.add('ping'); }
  toast(vps.length ? `${callTag(top)}: take ${top.sym} ${top.dir} at ${fmtP(top.sym, top.entry)} (${pct(top.conf)}${top.tier !== 'A' ? `, ${top.tier === 'B' ? 'half' : 'quarter'} size` : ''})` : `${fresh.length > 1 ? fresh.length + ' setups posted. ' : ''}${top.watch ? 'WATCH: ' : ''}${top.sym} ${top.dir} from ${deskById[top.desk].analyst}, ${pct(top.conf)}${top.watch ? ' (paper desk)' : ' (VP passed)'}`, !!vps.length, top.id);
  const unseen = S.sigs.filter(s => called(s) && S.fresh.has(s.id)).length;
  document.title = unseen ? `(${unseen}) call${unseen > 1 ? 's' : ''} · Quant Office` : 'Quant Office · futures trading tower';
  if (!S.alertsOn) return;
  const fo = settings.focusOnly && F.focusActive();
  const lvl = settings.notifyLevel, wants = s => s.watch ? settings.watchAlerts !== false : lvl === 'all' || s.vp || (lvl === 'vpsc' && s.sc) || (lvl === 'tiered' && isCall(s));
  const eligible = fresh.filter(s => !settings.muted.includes(s.desk) && (fo ? F.onFocus(s) : settings.alertSyms.includes(s.sym)) && wants(s));
  const held = eligible.map(s => LV.gate(s)).filter(Boolean);
  const ok = eligible.filter(s => !LV.gate(s));
  if (held.length && !ok.length) LV.gateNote(held[0]);
  if (ok.some(s => s.tier === 'A')) vpChime(); else if (ok.some(isCall)) ding(); else if (ok.length) blip(ok[0].dir);
  ok.slice(0, 5).forEach(push);
}

// ---------- data cycle ----------
let timer = null;
async function refresh() {
  clearTimeout(timer);
  timer = setTimeout(refresh, 60e3); // safety net: keep polling even if this round throws
  try { await refreshOnce(); } catch (e) { console.error('refresh failed', e); S.loading = false; $('.loading-veil')?.classList.add('gone'); LV.update(); }
}
async function refreshOnce() {
  S.loading = true;
  let mode = settings.mode;
  let res = await loadAll(settings, mode, (a, b) => { const p = $('#veilBar'); if (p) p.style.width = (a / b * 100) + '%'; });
  if (mode === 'live' && Object.keys(res.data).length < 2) { console.warn('Live feed failed', res.errors); mode = 'demo'; res = await loadAll(settings, 'demo'); }
  if (mode !== S.modeUsed) { S.seen = new Set(); S.first = true; }
  S.modeUsed = mode; S.delay = res.delay;
  const ctxs = {};
  for (const [sym, v] of Object.entries(res.data)) if (v.b.length > 60) ctxs[sym] = makeCtx(sym, v.b, v.d, settings);
  S.ctxs = ctxs;
  const ev = LV.calendar()?.events || [], aux = mode === 'demo' ? null : CX.auxData();
  const ltf = Object.fromEntries(Object.entries(res.data).filter(([k, v]) => v.b1?.length && ctxs[k]).map(([k, v]) => [k, v.b1]));
  const raw = runDesks(ctxs, settings, { events: ev, aux, ltf: settings.ltf === false ? null : ltf });
  LG.prime(raw);
  S.sigs = shotCalls(scoreAll(raw, scoreOpts(ctxs, aux)));
  tierUp();
  S.stats = deskStats(S.sigs);
  S.prox = computeProx(ctxs, settings);
  S.loading = false; S.updated = Date.now();
  $('.loading-veil')?.classList.add('gone');
  LV.update();
  feedPill(); setTickers(); handleNew(); renderScene(); badges();
  clearTimeout(timer); timer = setTimeout(refresh, mode === 'demo' ? 20e3 : 30e3);
}
function scoreOpts(ctxs = S.ctxs, aux = S.modeUsed === 'demo' ? null : CX.auxData()) {
  return { eligible: s => LG.isLive(s.desk), adjust: s => (LV.regimeOn() ? regimeAdjust(s, ctxs[s.sym]) : 0) + LG.contextAdjust(s, ctxs, aux) };
}
// Re-score after a desk goes live, goes on paper or is reinstated (no reload needed).
// Grades every call A / B / C (quota fill), marks WATCH setups from paper desks, and keeps each grade's record.
function tierUp() {
  const stored = store.get('tierLog', {});
  S.tiers = CO.tierAll(S.sigs, { syms: settings.alertSyms, stored, force: settings.tierForce || {}, quota: settings.quota ?? CO.QUOTA.n });
  if (CO.recordTiers(S.sigs, stored)) store.set('tierLog', stored);
}
function rescore() { LG.prime(S.sigs); S.sigs = shotCalls(scoreAll(S.sigs, scoreOpts())); tierUp(); S.stats = deskStats(S.sigs); S.built = null; renderScene(); badges(); }
function feedPill() {
  const p = $('#feed');
  if (S.modeUsed === 'demo') { p.textContent = settings.mode === 'live' ? 'Live feed unavailable · simulated' : 'Simulated feed'; p.className = 'pill warn'; return; }
  p.textContent = `Live · ~${Math.round((S.delay || 600) / 60)} min delayed · ${hhmm(S.updated)}`; p.className = 'pill ok';
}
function badges() {
  const d = today(), td = S.sigs.filter(s => ny(s.t).date === d);
  $('#vpCount').textContent = td.filter(called).length + S.extraCalls.length;
  { const tb = $('#tbVp'); if (tb) tb.textContent = $('#vpCount').textContent === '0' ? '' : $('#vpCount').textContent; }
  const set = (go, n) => { const b = $(`.elev-panel [data-go=${go}]`); if (!b) return; b.querySelector('.bd')?.remove(); if (n) b.insertAdjacentHTML('beforeend', `<span class="bd">${n}</span>`); };
  const fresh = [...S.fresh].map(id => S.sigs.find(s => s.id === id)).filter(Boolean);
  set('ph', fresh.filter(called).length); set('board', fresh.length);
  for (const f of DESK_FLOORS) set(f, fresh.filter(s => deskById[s.desk].floor === f).length);
  set('shot', fresh.filter(s => s.sc).length);
  const fb = $('#focusBar'), ft = F.focusText();
  fb.hidden = !ft; if (ft) fb.innerHTML = `<b>SESSION FOCUS</b> ${esc(ft)}`;
  document.body.classList.toggle('has-focus', !!ft);
  $$('.elev-panel button').forEach(b => b.classList.toggle('here', b.dataset.go === S.scene));
}

// ---------- scenes & elevator ----------
const PLACE = { street: ['Street', 'Arrival'], lobby: ['Ground floor', 'Lobby'], quant: ['Level 1', 'Quant floor'], ict: ['Level 2', 'ICT / SMC floor'], board: ['Level 3', 'Trade board'], lab: ['Level 4', 'Research lab'], log: ['Level 5', 'Trade log'], ceo: ['Level 6', 'CEO office'], shot: ['Level 7', 'Shot Caller'], risk: ['Level 8', 'Risk office'], macro: ['Level 9', 'Market room'], ph: ['Penthouse', 'VP office'], dir: ['Lower level B1', 'Directory'], garage: ['Parking level P', 'Garage'] };
const EYEBROW = { quant: 'Level 1 · Trading floor', ict: 'Level 2 · Trading floor', lab: 'Level 4 · Quantitative research', board: 'Level 3 · Operations', log: 'Level 5 · Risk and review', ceo: 'Level 6 · Executive office', shot: 'Level 7 · Index futures desk', risk: 'Level 8 · Risk and compliance', macro: 'Level 9 · Strategy', dir: 'Lower level · Directory', garage: 'Parking level · Milestones' };
function renderScene() {
  document.body.dataset.scene = S.scene;
  const pl = PLACE[S.scene] || PLACE.street; $('#hudLocN').textContent = pl[0]; $('#hudLoc').textContent = pl[1];
  const sec = isDeskFloor(S.scene) ? $('#floor') : $('#' + S.scene); sec?.querySelectorAll('.floor-title h2').forEach(h => h.dataset.eyebrow = EYEBROW[S.scene] || '');
  if (S.scene === 'street') renderStreet();
  else if (S.scene === 'lobby') renderLobby();
  else if (isDeskFloor(S.scene)) { if (S.built !== S.scene) { buildFloor(S.scene); S.built = S.scene; } else updateFloor(false); }
  else if (S.scene === 'board') renderBoard();
  else if (S.scene === 'ph') renderVP();
  else if (S.scene === 'shot') F.renderShot();
  else if (S.scene === 'ceo') { F.renderCeo(); IN.renderCeoExtra(); TL.renderStreaks(); TL.renderRecap(); }
  else if (S.scene === 'log') { F.renderLog(); IN.renderLogExtra(); TL.renderVoice(); }
  else if (S.scene === 'dir') F.renderDir();
  else if (S.scene === 'garage') F.renderGarage();
  else if (S.scene === 'risk') { LV.renderRisk(); TL.renderSize(); }
  else if (S.scene === 'macro') LV.renderMacro();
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
  if (isDeskFloor(S.scene) && S.floorView === 'desk' && t - lastDraw > 40 && !document.hidden) {
    lastDraw = t;
    for (const el of $$('#desks .ws.sel')) {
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
  f.mode.value = settings.mode; f.notifyLevel.value = settings.notifyLevel; f.sound.checked = settings.sound; f.notify.checked = settings.notify; f.ntfy.value = settings.ntfy; f.focusOnly.checked = settings.focusOnly; f.mentor.checked = settings.mentor !== false; f.watchAlerts.checked = settings.watchAlerts !== false; f.ltf.checked = settings.ltf !== false; f.quota.value = settings.quota ?? CO.QUOTA.n;
  const chips = (name, list) => INSTRUMENTS.map(i => `<label><input type="checkbox" name="${name}" value="${i.sym}" ${list.includes(i.sym) ? 'checked' : ''}> ${i.sym} <small class="sub">${esc(i.name)}</small></label>`).join('');
  $('#setInstr').innerHTML = chips('in', settings.instruments); $('#setAlertSym').innerHTML = chips('as', settings.alertSyms);
  $('#setSess').innerHTML = settings.sessions.map(s => `<div class="sess-row"><b>${esc(s.name)}</b><label>Window start<input type="time" name="${s.id}-start" value="${esc(s.start)}"></label><label>Window end<input type="time" name="${s.id}-end" value="${esc(s.end)}"></label><label>Range open<input type="time" name="${s.id}-open" value="${esc(s.open)}"></label></div>`).join('') + '<button class="btn ghost" type="button" id="resetSess">Reset to defaults</button>';
  $('#setMute').innerHTML = Object.values(WINGS).map(w => `<div class="mute-grp"><small>${esc(w.name)}</small>${DESKS.filter(d => d.wing === w.id).map(d => `<label><input type="checkbox" name="mute" value="${d.id}" ${settings.muted.includes(d.id) ? 'checked' : ''}> ${esc(d.name)}</label>`).join('')}</div>`).join('');
  $('#settings').showModal();
}
function saveSettings() {
  const f = $('#setForm'), before = JSON.stringify([settings.mode, settings.instruments, settings.sessions, settings.ltf, settings.quota, settings.alertSyms]);
  Object.assign(settings, { mode: f.mode.value, notifyLevel: f.notifyLevel.value, sound: f.sound.checked, notify: f.notify.checked, ntfy: f.ntfy.value.trim().replace(/[^\w-]/g, ''), focusOnly: f.focusOnly.checked, mentor: f.mentor.checked, watchAlerts: f.watchAlerts.checked, ltf: f.ltf.checked, quota: Math.max(0, Math.min(12, Math.round(+f.quota.value || 0))) });
  settings.instruments = $$('#setForm [name=in]:checked').map(x => x.value);
  settings.alertSyms = $$('#setForm [name=as]:checked').map(x => x.value);
  settings.muted = $$('#setForm [name=mute]:checked').map(x => x.value);
  settings.sessions = settings.sessions.map(s => ({ ...s, start: f[`${s.id}-start`].value || s.start, end: f[`${s.id}-end`].value || s.end, open: f[`${s.id}-open`].value || s.open }));
  store.set('settings', settings);
  if (settings.notify && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  S.built = null;
  if (JSON.stringify([settings.mode, settings.instruments, settings.sessions, settings.ltf, settings.quota, settings.alertSyms]) !== before) refresh(); else renderScene();
  toast('Settings saved');
}
async function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); await actx.resume(); } catch {} }

// ---------- events ----------
document.addEventListener('change', e => {
  const t = e.target?.dataset?.tierforce; if (!t) return;
  settings.tierForce = { ...(settings.tierForce || {}), [t]: e.target.value || undefined }; store.set('settings', settings);
  tierUp(); S.built = null; renderScene(); badges(); toast(`${t} calls: ${e.target.value || 'automatic'}`);
});
document.addEventListener('click', e => {
  const tb = e.target.closest('[data-tab]');
  if (tb) { const box = tb.closest('.tabbed') || tb.closest('[data-tabkey]').parentElement; const key = tb.closest('[data-tabkey]').dataset.tabkey; S.tabs[key] = tb.dataset.tab;
    box.querySelectorAll(':scope [data-tab]').forEach(b => b.setAttribute('aria-selected', b === tb)); box.querySelectorAll(':scope .tabp').forEach(p => { if (p.closest('.tabbed') === box || !p.closest('.tabbed')) p.hidden = p.dataset.pane !== tb.dataset.tab; }); return; }
  const mo = e.target.closest('[data-more]'); if (mo) { const k = mo.dataset.more; S.more[k] = !S.more[k]; mo.textContent = S.more[k] ? 'Show less' : (k === 'forming' ? 'Show all' : 'Show more'); mo.closest('section')?.classList.toggle('expanded', S.more[k]); if (k === 'tiles') renderBoard(); else updateFloor(false); return; }
  const ch = e.target.closest('#statusChip'); if (ch) { const pop = $('#chipPop'); pop.hidden = !pop.hidden; ch.setAttribute('aria-expanded', !pop.hidden); return; } else if (!e.target.closest('#chipPop')) $('#chipPop').hidden = true;
  const bl = e.target.closest('.floor-title p'); if (bl) { bl.classList.toggle('open'); return; }
  const vb = e.target.closest('[data-view]'); if (vb) { setFloorView(vb.dataset.view); updateFloor(false); return; }
  const wb = e.target.closest('[data-wing]'); if (wb) { const w = WINGS[wb.dataset.wing]; setWing(w.floor, w.id); return; }
  if (LG.leagueEvents(e)) return;
  const d3 = e.target.closest('[data-desk3]'); if (d3) { unlockAudio(); enterDesk(d3.dataset.desk3); return; }
  const so = e.target.closest('[data-solo]'); if (so) { if (so.dataset.solo === 'back') leaveDesk(); else stepDesk(so.dataset.solo === 'next' ? 1 : -1); return; }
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
// Setup replay: play the 5-minute bars forward from before the setup fired.
function replay(id) {
  const s = [...S.extraCalls, ...S.sigs].find(x => x.id === id), cv = $('#dBody .fig canvas'); if (!s || !cv || !S.ctxs[s.sym]) return;
  const b = S.ctxs[s.sym].b, end = Math.min(b.length, s.i + 46); let k = Math.max(20, s.i - 24);
  S.ro?.disconnect(); clearInterval(S.rp);
  const btn = $('#dBody [data-replay]'); if (btn) btn.textContent = '■ Stop';
  const draw = () => drawChart(cv, b.slice(0, k), { ...s, i: Math.min(s.i, k - 1), ...(k <= s.i ? { entry: s.entry, stop: s.stop, tp1: s.tp1, tp2: s.tp2 } : {}) }, x => fmtP(s.sym, x));
  S.rp = setInterval(() => {
    if (!$('#dBody .fig canvas') || S.view?.id !== id) return clearInterval(S.rp);
    k++; draw();
    if (k === s.i + 1) toast(`${s.sym} ${s.dir} fires here: ${s.type === 'limit' ? 'limit' : 'entry'} ${fmtP(s.sym, s.entry)}`);
    if (k >= end) { clearInterval(S.rp); S.rp = null; if (btn) btn.textContent = '▶ Replay'; toast(`Result: ${status(s)}`); }
  }, 180);
}
document.addEventListener('click', e => {
  const rp = e.target.closest('[data-replay]'); if (!rp) return;
  e.stopPropagation();
  if (S.rp) { clearInterval(S.rp); S.rp = null; rp.textContent = '▶ Replay'; openView(S.view, true); } else replay(rp.dataset.replay);
}, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.view) closeView();
  if (e.key === 'Enter' && e.target.matches('[data-sig],[data-desk],.fband')) e.target.click();
  if (e.key === 'Enter' && e.target.matches('[data-desk3]')) enterDesk(e.target.dataset.desk3);
  if (e.key === 'Escape' && !S.view && S.floorView === 'desk') leaveDesk();
});
$('#bellBtn').addEventListener('click', async () => {
  S.alertsOn = !S.alertsOn; store.set('alertsOn', S.alertsOn);
  if (S.alertsOn) { await unlockAudio(); if (settings.notify && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission().catch(() => {}); vpChime(); toast(`Alerts on: ${settings.notifyLevel === 'vp' ? 'VP calls' : settings.notifyLevel === 'vpsc' ? 'VP and Shot Caller calls' : settings.notifyLevel === 'tiered' ? 'A, B and C calls' : 'every setup'} for ${settings.focusOnly && F.focusActive() ? 'the session focus' : settings.alertSyms.join(', ')}. Keep this tab open.`); }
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
F.initFloors({ S, settings, store, go, toast, fmtP, when, status, symsOn, validity, planLine, celebrateCar, isLive: id => LG.isLive(id),
  onFocus: () => { badges(); S.built = null; }, onJournal: () => { badges(); LV.update(); if (S.scene === 'log') IN.renderLogExtra(); } });
F.logEvents(); F.ceoEvents(); F.garageEvents(); F.dirEvents();
LV.initLive({ S, settings, store, go, toast, fmtP, when, validity, notify, tone, vpChime, unlockAudio,
  onJournal: () => { badges(); if (S.scene === 'log') { F.renderLog(); IN.renderLogExtra(); } }, refreshView: () => { if (S.view) openView(S.view, true); },
  sessionNow: () => sessionAt(Date.now(), settings.sessions), renderRiskExtra: () => IN.renderRiskExtra(), renderMacroExtra: () => CX.render(), afterUpdate: () => IN.syncGarage() });
CX.initContext({ S, fmtP, symsOn });
LG.initLeague({ S, store, toast, rescore: () => rescore(), flowLive: () => false });
TL.initTools({ S, settings, store, toast, evalNow: () => LV.evalNow(), onLessons: () => { if (S.scene === 'log') F.renderLog(); } });
// Position size: Risk office, Size tab (also on the More sheet, the command bar and the z key).
function openSize() {
  $('#risk [data-tab=size]')?.click(); TL.renderSize(); if (S.scene !== 'risk') go('risk');
  let n = 0; const land = () => { if (S.scene !== 'risk' || !$('#risk').offsetParent) { if (++n < 30) setTimeout(land, 150); return; } setTimeout(() => { $('#risk .tabbed[data-tabkey=risk]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); if (!matchMedia('(max-width:700px)').matches) $('#sizeForm [name=stop]')?.focus({ preventScroll: true }); }, 250); }; land();
}
IN.initInsight({ S, settings, store, toast, when, go, sessionNow: () => sessionAt(Date.now(), settings.sessions), focusActive: () => F.focusActive(), celebrateCar, refresh });

// ---------- floor previews on the street ----------
const TIP = { risk: 'Morgan guards your Lucid limits and locks the desk when one is hit.', macro: 'Nadia reads the day: news, regime, volatility, levels and cross-asset flow.', ph: 'Vivian calls only setups at 60%+ confidence with positive expectancy.', shot: 'Dominic: NQ and ES only, quant desks only.', ceo: 'Harper sets the session focus and runs your debriefs.', log: 'Quinn logs your trades and reviews the rights and wrongs.', lab: 'Math-model desks: published papers and adaptive models.', board: 'Every setup, the weekly desk league and the walk-forward check.', ict: 'Three rooms: liquidity, structure and blocks, time and bias.', quant: 'Six rooms: trend, reversion, session clock, calendar, cross-asset, order flow.', lobby: 'Enter the building.', dir: 'Search and filter everything.', garage: 'TLX, then the Mustang, then the M2 Competition.' };
function tipStats(id) {
  const td = S.sigs.filter(s => ny(s.t).date === today());
  if (isDeskFloor(id)) { const ds = DESKS.filter(d => d.floor === id), n = td.filter(s => deskById[s.desk].floor === id).length, on = ds.filter(d => deskActive(d, settings)).length; return `<span>setups today</span> ${n} <span>desks live</span> ${on}/${ds.length}`; }
  if (id === 'ph') return `<span>calls today</span> ${td.filter(called).length}`;
  if (id === 'shot') return `<span>calls today</span> ${td.filter(s => s.sc).length}`;
  if (id === 'board') return `<span>posted today</span> ${td.length}`;
  if (id === 'log') return `<span>trades logged</span> ${F.J.trades().length}`;
  if (id === 'ceo') return F.focusActive() ? '<span>focus</span> set' : '<span>focus</span> not set';
  return '';
}
document.addEventListener('mousemove', e => {
  const tip = $('#floorTip'), b = S.scene === 'street' && e.target.closest?.('.fband');
  if (!b) { tip.classList.remove('show'); return; }
  const id = b.dataset.go, pl = PLACE[id] || ['', ''];
  if (tip.dataset.id !== id) { tip.dataset.id = id; tip.innerHTML = `<small>${esc(pl[0])}</small><b>${esc(pl[1])}</b><p>${esc(TIP[id] || '')}</p><div class="tip-stat">${tipStats(id)}</div>`; }
  const x = Math.min(innerWidth - 290, e.clientX + 18), y = Math.min(innerHeight - 140, e.clientY + 14);
  tip.style.left = x + 'px'; tip.style.top = y + 'px'; tip.classList.add('show');
});

// ---------- command bar (Ctrl/Cmd K) ----------
let cmdSel = 0, cmdItems = [];
function cmdBuild(q) {
  const toks = q.toLowerCase().split(/\s+/).filter(Boolean), out = [];
  const add = (grp, k, title, sub, run, text = '') => { const h = (title + ' ' + sub + ' ' + text).toLowerCase(); if (!toks.every(t => h.includes(t))) return; out.push({ grp, k, title, sub, run }); };
  for (const id of ['ph', 'macro', 'risk', 'shot', 'ceo', 'log', 'lab', 'board', 'ict', 'quant', 'lobby', 'dir', 'garage']) add('Floors', LABEL[id], PLACE[id][1], TIP[id] || '', () => go(id), PLACE[id][0]);
  add('Actions', '✎', 'Log a trade', 'Tell Quinn about a trade on floor 5', () => { go('log'); setTimeout(() => $('#quickLog input')?.focus(), 900); }, 'journal');
  add('Actions', '◎', 'Plan the session', 'Set the focus with Harper', () => { go('ceo'); setTimeout(() => $('#ceo [data-ceo=brief]')?.click(), 900); }, 'focus brief');
  add('Actions', '◷', 'Debrief the last session', 'Walk through it with Harper', () => { go('ceo'); setTimeout(() => $('#ceo [data-ceo=debrief]')?.click(), 900); }, 'review');
  add('Actions', '♪', S.alertsOn ? 'Turn alerts off' : 'Turn alerts on', 'Sound, desktop and phone notifications', () => $('#bellBtn').click(), 'notify');
  add('Actions', '?', 'Ask Vivian', 'Why did the VP call or pass a setup?', () => { go('ph'); setTimeout(() => $('#ph [data-tab=ask]')?.click(), 900); }, 'analyst ai explain why');
  add('Actions', '⚖', 'Position size', 'How many contracts for your stop and risk', openSize, 'calculator contracts micro risk');
  add('Actions', '🎙', 'Voice note', 'Talk through a trade; Quinn turns it into notes', () => { go('log'); setTimeout(() => $('#log [data-tab=voice]')?.click(), 900); }, 'journal record');
  add('Actions', '⚙', 'Settings', 'Markets, sessions, notifications, data feed', openSettings, 'preferences');
  add('Actions', '⇅', S.floorView === 'plan' ? '3D floor view' : 'Overhead view', 'Switch how desk floors are drawn', () => { setFloorView(S.floorView === 'plan' ? '3d' : 'plan'); updateFloor(false); }, 'plan 3d');
  for (const d of DESKS) add('Desks', LABEL[d.floor], `${d.analyst} · ${d.name}`, `${FLOORS.find(f => f.id === d.floor).name} · ${WINGS[d.wing].name}${LG.isPaper(d.id) ? ' · paper' : ''}`, () => openDeskRoom(d.id), d.rule + ' ' + WINGS[d.wing].name);
  const sigs = toks.length ? S.sigs : S.sigs.filter(s => s.vp || s.sc);
  for (const s of sigs.slice(0, 400)) add('Setups', s.vp ? '★' : s.sc ? '◆' : '·', `${s.sym} ${s.dir} · ${deskById[s.desk].name}`, `${when(s.t)} · ${pct(s.conf)} · ${status(s)}`, () => openView({ type: 'sig', id: s.id }), `${s.vp ? 'vp call' : ''} ${s.sc ? 'shot caller' : ''}`);
  const perGrp = {}; return out.filter(x => (perGrp[x.grp] = (perGrp[x.grp] || 0) + 1) <= (toks.length ? 12 : 6));
}
function cmdRender() {
  cmdItems = cmdBuild($('#cmdkQ').value); cmdSel = Math.min(cmdSel, Math.max(0, cmdItems.length - 1));
  let g = '', h = '';
  cmdItems.forEach((x, i) => { if (x.grp !== g) { g = x.grp; h += `<li class="grp">${esc(g)}</li>`; } h += `<li role="option" data-i="${i}" class="${i === cmdSel ? 'on' : ''}"><span class="k">${esc(x.k)}</span><span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span></li>`; });
  $('#cmdkList').innerHTML = h || '<li class="grp">No matches</li>';
  $('#cmdkList li.on')?.scrollIntoView({ block: 'nearest' });
}
function cmdOpen() { $('#cmdk').hidden = false; $('#cmdkQ').value = ''; cmdSel = 0; cmdRender(); $('#cmdkQ').focus(); }
function cmdClose() { $('#cmdk').hidden = true; }
function cmdRun(i) { const x = cmdItems[i]; if (!x) return; cmdClose(); x.run(); }
$('#cmdBtn').addEventListener('click', cmdOpen);
$('#cmdkQ').addEventListener('input', () => { cmdSel = 0; cmdRender(); });
$('#cmdkQ').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { cmdSel = Math.min(cmdItems.length - 1, cmdSel + 1); cmdRender(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { cmdSel = Math.max(0, cmdSel - 1); cmdRender(); e.preventDefault(); }
  else if (e.key === 'Enter') cmdRun(cmdSel);
  else if (e.key === 'Escape') cmdClose();
});
$('#cmdk').addEventListener('click', e => { const li = e.target.closest('[data-i]'); if (li) cmdRun(+li.dataset.i); else if (e.target.id === 'cmdk') cmdClose(); });
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#cmdk').hidden ? cmdOpen() : cmdClose(); return; }
  if (e.target.matches('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey || !$('#cmdk').hidden || $('#settings').open) return;
  if (e.key === '/') { e.preventDefault(); cmdOpen(); return; }
  if (e.key.toLowerCase() === 'z' && !S.view) { openSize(); return; }
  const map = { 1: 'quant', 2: 'ict', 3: 'board', 4: 'lab', 5: 'log', 6: 'ceo', 7: 'shot', 8: 'risk', 9: 'macro', g: 'lobby', v: 'ph', b: 'dir', p: 'garage' };
  const id = map[e.key.toLowerCase()]; if (id && !S.view) go(id);
});

// ---------- boot ----------
document.body.insertAdjacentHTML('beforeend', '<div class="loading-veil"><div style="text-align:center"><b style="font:800 34px \'Cormorant Garamond\',serif;color:var(--gold);letter-spacing:2px">QUANT OFFICE</b><div style="color:var(--ink-2)">Opening the building and loading the tape…</div><div class="bar"><i id="veilBar"></i></div></div></div>');
bell(); renderScene();
setInterval(tick, 1000);
setInterval(scanStep, 1600);
setInterval(() => { if (!S.loading) { if (S.scene === 'street') renderStreet(); if (S.scene === 'ph') renderVP(); badges(); } }, 15e3);
requestAnimationFrame(frame);
refresh();

// ---------- iPhone: bottom tab bar, sheets, swipe between desks ----------
const SHEET_FLOORS = [['ph', 'PH', 'VP office', 'Calls at 60%+'], ['macro', '9', 'Market room', 'News, regime, levels, macro'], ['risk', '8', 'Risk office', 'Lucid limits, desk lock, eval odds'], ['shot', '7', 'Shot Caller', 'NQ and ES, quant only'], ['ceo', '6', 'CEO office', 'Focus, plans, debriefs'], ['log', '5', 'Trade log', 'Log and review trades'], ['lab', '4', 'Research lab', 'Papers · adaptive models'], ['board', '3', 'Trade board', 'Setups · league · walk-forward'], ['ict', '2', 'ICT / SMC floor', 'Liquidity · structure · time'], ['quant', '1', 'Quant floor', '6 rooms, 31 desks'], ['lobby', 'G', 'Lobby', 'Building directory'], ['dir', 'B1', 'Directory', 'Search and filter'], ['garage', 'P', 'Garage', 'Your milestones']];
function openSheet(kind) {
  let html = '';
  if (kind === 'floors') html = `<h3>Take the elevator</h3><ul class="sheet-list">${SHEET_FLOORS.map(([id, n, name, sub]) => `<li><button data-go="${id}" class="${S.scene === id ? 'on' : ''}"><span class="n">${n}</span><span><b>${name}</b><small>${sub}</small></span></button></li>`).join('')}</ul>`;
  else html = `<h3>More</h3><ul class="sheet-list">
    <li><button data-act="size"><span class="n">⚖</span><span><b>Position size</b><small>Contracts for your stop and risk</small></span></button></li>
    <li><button data-act="search"><span class="n">⌕</span><span><b>Search</b><small>Jump to any desk, market or floor</small></span></button></li>
    <li><button data-act="bell"><span class="n">♪</span><span><b>${S.alertsOn ? 'Turn alerts off' : 'Turn alerts on'}</b><small>Sound and phone notifications for VP calls</small></span></button></li>
    <li><button data-act="settings"><span class="n">⚙</span><span><b>Settings</b><small>Markets, sessions, notifications</small></span></button></li>
    <li><button data-go="street"><span class="n">⌂</span><span><b>Street view</b><small>See the whole tower</small></span></button></li></ul>
    <p class="sheet-note">Tip: in Safari tap Share, then Add to Home Screen, to open the office like an app.</p>`;
  $('#sheetBody').innerHTML = html; $('#sheet').hidden = false; document.body.classList.add('sheet-open');
}
function closeSheet() { $('#sheet').hidden = true; document.body.classList.remove('sheet-open'); }
document.addEventListener('click', e => {
  const t = e.target.closest('[data-sheet]'); if (t) { e.stopPropagation(); openSheet(t.dataset.sheet); return; }
  if (!e.target.closest('#sheet')) return;
  if (e.target.closest('[data-sheet-close]')) { closeSheet(); return; }
  const a = e.target.closest('[data-act]');
  if (a) { closeSheet(); if (a.dataset.act === 'search') cmdOpen(); else if (a.dataset.act === 'size') openSize(); else if (a.dataset.act === 'bell') $('#bellBtn').click(); else openSettings(); e.stopPropagation(); return; }
  if (e.target.closest('[data-go]')) setTimeout(closeSheet, 0);
}, true);
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
{
  let sx = 0, sy = 0, st = 0;
  const fl = $('#floor');
  fl?.addEventListener('touchstart', e => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); }, { passive: true });
  fl?.addEventListener('touchend', e => {
    if (S.floorView !== 'desk' || e.target.closest('.scroll,.tabs,table')) return;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Date.now() - st < 600 && Math.abs(dx) > 70 && Math.abs(dy) < 45) stepDesk(dx < 0 ? 1 : -1);
  }, { passive: true });
}
}
