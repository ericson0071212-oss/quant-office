import { INSTRUMENTS, INSTR, DESKS, FLOORS, DEFAULT_SESSIONS } from './config.js';
import { ny, hhmm, toMin, inWin, marketOpen, sessionAt } from './time.js';
import { makeCtx, runDesks, deskStats, deskActive, loadAll } from './engine.js';
import { drawChart } from './chart.js';

{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('qo.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('qo.' + k, JSON.stringify(v)); } catch {} },
};
const DEF = { mode: 'live', instruments: INSTRUMENTS.map(i => i.sym), sessions: DEFAULT_SESSIONS, sound: true, notify: true, ntfy: '', minGrade: 'A', muted: [], alertSyms: ['NQ', 'ES', 'GC', 'SI'] };
const settings = { ...DEF, ...store.get('settings', {}) };
const S = {
  floor: location.hash === '#floor-2' ? 'ict' : location.hash === '#floor-1' ? 'quant' : store.get('floor', 'quant'),
  feed: store.get('feed', 'floor'), alertsOn: store.get('alertsOn', false),
  seen: new Set(store.get('seen', [])), fresh: new Set(), first: true,
  ctxs: {}, sigs: [], stats: {}, modeUsed: settings.mode, delay: null, errors: [], loading: true, updated: null, view: null,
};
const deskById = Object.fromEntries(DESKS.map(d => [d.id, d]));
const GRADE = { 'A+': 3, A: 2, B: 1 };
const fmtP = (sym, v) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: INSTR[sym].dp, maximumFractionDigits: INSTR[sym].dp });
const when = t => { const n = ny(t); return `${n.dow} ${n.date.slice(5).replace('-', '/')} ${hhmm(t)}`; };
const dur = m => m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
const rTxt = r => (r >= 0 ? '+' : '') + r.toFixed(2) + 'R';
const status = s => ({ win: `Hit TP1 ${rTxt(s.r)}`, loss: 'Stopped −1R', timeout: `Timed out ${rTxt(s.r)}`, unfilled: 'Limit not filled', pending: 'Waiting for fill', open: 'In play' }[s.status] || s.status);

// ---------- header, clock, timeline ----------
function tick() {
  const now = Date.now(), n = ny(now);
  $('#clock').textContent = `${hhmm(now)}:${String(new Date(now).getSeconds()).padStart(2, '0')}`;
  const open = marketOpen(now);
  $('#mkt').textContent = open ? 'Futures open' : 'Futures closed';
  $('#mkt').className = 'pill ' + (open ? 'ok' : 'bad');
  const x = ((n.min - 1080 + 1440) % 1440) / 1440 * 100;
  const needle = $('#needle'); if (needle) needle.style.left = x + '%';
  const cur = sessionAt(now, settings.sessions);
  let txt;
  if (!open) txt = 'Futures are closed. Desks reopen with Globex on Sunday at 18:00 New York time.';
  else if (cur) txt = `${cur.name} window is live. Desks on shift for another ${dur((toMin(cur.end) - n.min + 1440) % 1440)}.`;
  else {
    const nx = settings.sessions.map(s => ({ s, m: (toMin(s.start) - n.min + 1440) % 1440 })).sort((a, b) => a.m - b.m)[0];
    txt = `Desks are marking levels. ${nx.s.name} window starts in ${dur(nx.m)} (${nx.s.start} New York).`;
  }
  $('#nextSess').textContent = txt;
}
function timeline() {
  const pos = m => ((m - 1080 + 1440) % 1440) / 1440 * 100;
  const cols = { asia: '#2f4a7a', london: '#3d6b5a', ny: '#7a4a3a' };
  let h = '';
  for (const s of settings.sessions) {
    const a = pos(toMin(s.start)), w = ((toMin(s.end) - toMin(s.start) + 1440) % 1440) / 1440 * 100;
    h += `<div class="tl-seg" style="left:${a}%;width:${w}%;background:${cols[s.id] || '#444'}" title="${esc(s.name)} ${esc(s.start)}–${esc(s.end)}">${esc(s.name.replace(' open', ''))}</div>`;
  }
  for (const [a, z] of deskById.silver.windows) h += `<div class="tl-seg sb" style="left:${pos(toMin(a))}%;width:${(toMin(z) - toMin(a)) / 14.4}%" title="Silver Bullet ${a}–${z}"></div>`;
  for (const hr of [21, 0, 3, 6, 9, 12, 15]) h += `<span class="tl-hour" style="left:${pos(hr * 60)}%">${String(hr).padStart(2, '0')}</span>`;
  h += '<div class="tl-now" id="needle"></div>';
  $('#track').innerHTML = h;
  tick();
}

// ---------- floors and desks ----------
function todayCount(floor) {
  const d = ny(Date.now()).date;
  return S.sigs.filter(s => deskById[s.desk].floor === floor && ny(s.t).date === d).length;
}
function floorsNav() {
  $('#floors').innerHTML = FLOORS.map((f, k) => `<button class="floor-btn" data-floor="${f.id}" aria-pressed="${S.floor === f.id}">
    <span class="lvl">${k + 1}</span><span><b>${esc(f.name)}</b><small>${esc(f.short)} · ${DESKS.filter(d => d.floor === f.id).length} desks</small></span>
    ${todayCount(f.id) ? `<span class="badge" title="Alerts today">${todayCount(f.id)}</span>` : ''}</button>`).join('');
  $('#floorBlurb').textContent = FLOORS.find(f => f.id === S.floor).blurb;
}
function spark(sym, n = 48) {
  const b = S.ctxs[sym]?.b; if (!b?.length) return '';
  const v = b.slice(-n).map(x => x.c), lo = Math.min(...v), hi = Math.max(...v);
  return v.map((c, k) => `${(48 + k * 92 / (v.length - 1)).toFixed(1)},${(60 - (c - lo) / (hi - lo || 1) * 36).toFixed(1)}`).join(' ');
}
function deskSVG(d, on, hot, last) {
  const sym = last?.sym || 'NQ', col = last ? (last.dir === 'long' ? 'var(--long)' : 'var(--short)') : '#7fa6ff';
  const read = Object.entries(S.ctxs[sym]?.read?.[d.id] || {}).slice(0, 3);
  const glow = on ? 0.9 : 0.35;
  return `<svg viewBox="0 0 300 150" aria-hidden="true">
    <defs><radialGradient id="g${d.id}" cx=".5" cy=".3" r=".7"><stop offset="0" stop-color="hsl(${d.hue} 70% 60%)" stop-opacity="${on ? .22 : .06}"/><stop offset="1" stop-color="hsl(${d.hue} 70% 60%)" stop-opacity="0"/></radialGradient></defs>
    <rect width="300" height="150" fill="url(#g${d.id})"/>
    <rect x="8" y="80" width="284" height="34" rx="6" fill="#2a3038"/><rect x="8" y="80" width="284" height="4" rx="2" fill="#38404a"/>
    <g opacity="${glow}">
      <rect x="40" y="16" width="112" height="62" rx="5" fill="#0a0c10"/><rect x="44" y="20" width="104" height="54" rx="3" fill="#0c1726"/>
      <polyline points="${spark(sym)}" fill="none" stroke="${col}" stroke-width="1.6"/>
      <text class="screen-txt" x="50" y="31">${esc(sym)}${last ? (last.dir === 'long' ? ' ▲' : ' ▼') : ''}</text>
      <rect x="160" y="16" width="100" height="62" rx="5" fill="#0a0c10"/><rect x="164" y="20" width="92" height="54" rx="3" fill="#0c1726"/>
      ${read.map(([k, v], n) => `<text class="screen-txt" x="170" y="${34 + n * 13}" opacity=".85">${esc(k)} ${esc(v)}</text>`).join('')}
    </g>
    <rect x="92" y="78" width="8" height="4" fill="#0a0c10"/><rect x="206" y="78" width="8" height="4" fill="#0a0c10"/>
    ${hot ? '<rect x="40" y="16" width="220" height="62" rx="5" fill="none" stroke="var(--short)" stroke-width="2"/>' : ''}
    <ellipse cx="150" cy="150" rx="70" ry="20" fill="#0d0f12"/>
    <path d="M100 150c4-28 24-40 50-40s46 12 50 40z" fill="hsl(${d.hue} 35% 38%)"/>
    <circle cx="150" cy="100" r="17" fill="hsl(${(d.hue * 7) % 40 + 15} 30% ${on ? 26 : 18}%)"/>
    <circle cx="262" cy="94" r="7" fill="#e8e4da" opacity=".8"/><circle cx="262" cy="94" r="4.5" fill="#4a2f22"/>
  </svg>`;
}
function renderDesks() {
  const g = $('#desks');
  if (S.loading && !S.sigs.length) { g.innerHTML = `<div class="loading"><div>Opening the office and loading market data…<div class="bar"><i id="prog"></i></div></div></div>`; return; }
  const now = Date.now();
  g.innerHTML = DESKS.filter(d => d.floor === S.floor).map(d => {
    const st = S.stats[d.id] || {}, on = deskActive(d, settings), last = st.last;
    const hot = last && now - last.t < 20 * 60e3 + (S.delay || 0) * 1000;
    return `<button class="desk ${on ? 'on' : ''} ${hot ? 'hot' : ''}" data-desk="${d.id}" aria-label="${esc(d.name)} desk">
      ${deskSVG(d, on, hot, last)}
      <div class="meta"><h3><span class="lamp"></span>${esc(d.name)}</h3>
      <div class="who">${esc(d.analyst)} · ${hot ? 'Setup just fired' : on ? 'On shift, scanning' : 'Off shift, marking levels'}${settings.muted.includes(d.id) ? ' · muted' : ''}</div>
      <div class="stats"><div><b>${st.today ?? 0}</b><small>today</small></div><div><b>${st.wr == null ? '—' : Math.round(st.wr * 100) + '%'}</b><small>5-day win</small></div><div><b>${st.avg == null ? '—' : rTxt(st.avg)}</b><small>avg / trade</small></div></div>
      <p class="last">${last ? `Last: ${esc(last.sym)} ${last.dir} · ${when(last.t)}` : 'No setups in the loaded data yet'}</p></div></button>`;
  }).join('');
}
function alertItem(s) {
  const d = deskById[s.desk], lv = s.zPath ? [['Pair', s.pair], ['Entry', fmtP(s.sym, s.entry)], ['z', s.zEntry.toFixed(2)], ['Exit', 'z = 0']] :
    [[s.type === 'limit' ? 'Limit' : 'Entry', fmtP(s.sym, s.entry)], ['Stop', fmtP(s.sym, s.stop)], ['TP1', fmtP(s.sym, s.tp1)], ['TP2', fmtP(s.sym, s.tp2)]];
  return `<li class="alert ${S.fresh.has(s.id) ? 'fresh' : ''}" data-sig="${esc(s.id)}" tabindex="0">
    <div class="a-top"><span class="dir ${s.dir}">${s.dir}</span><span class="sym">${esc(s.sym)}</span>${s.grade ? `<span class="grade">${esc(s.grade)}</span>` : ''}<span class="st ${s.status}">${esc(status(s))}</span><span class="a-time">${when(s.t)}</span></div>
    <div class="a-desk">${esc(d.name)} · ${esc(s.session)}</div>
    <div class="lv">${lv.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div></li>`;
}
function renderFeed() {
  document.querySelectorAll('#feedFilter button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === S.feed));
  const list = S.sigs.filter(s => S.feed === 'all' || deskById[s.desk].floor === S.floor).slice(0, 80);
  $('#alerts').innerHTML = list.length ? list.map(alertItem).join('') : `<li class="empty">${S.loading ? 'Loading…' : 'No setups yet. Desks alert here during the Asia, London and New York windows.'}</li>`;
}
function renderFeedPill() {
  const p = $('#feed');
  if (S.loading && !S.updated) { p.textContent = 'Loading data…'; p.className = 'pill'; return; }
  if (S.modeUsed === 'demo') { p.textContent = settings.mode === 'live' ? 'Live feed unavailable · simulated data' : 'Simulated feed'; p.className = 'pill warn'; return; }
  const dl = S.delay ? `delayed ${Math.round(S.delay / 60)} min` : 'CME delayed ~10 min';
  p.textContent = `Live · ${dl} · updated ${hhmm(S.updated)}`; p.className = 'pill ok';
}
function render() { floorsNav(); renderDesks(); renderFeed(); renderFeedPill(); if (S.view) openView(S.view, true); }

// ---------- drawer: desk and signal views ----------
function openView(v, refresh) {
  S.view = v;
  const dr = $('#drawer'), body = $('#dBody');
  if (v.type === 'desk') body.innerHTML = deskView(deskById[v.id]);
  else { const s = S.sigs.find(x => x.id === v.id); if (!s) { closeView(); return; } body.innerHTML = sigView(s); }
  dr.hidden = false;
  if (!refresh) { body.parentElement.scrollTop = 0; dr.querySelector('.x').focus(); }
  const cv = body.querySelector('canvas');
  if (cv) { const s = S.sigs.find(x => x.id === v.id); const draw = () => drawChart(cv, S.ctxs[s.sym].b, s, x => fmtP(s.sym, x)); draw(); S.ro?.disconnect(); S.ro = new ResizeObserver(draw); S.ro.observe(cv); }
}
function closeView() { S.view = null; S.ro?.disconnect(); $('#drawer').hidden = true; }
function deskView(d) {
  const st = S.stats[d.id] || {}, on = deskActive(d, settings);
  const sigs = S.sigs.filter(s => s.desk === d.id);
  const bySym = {};
  for (const s of sigs) { const x = bySym[s.sym] || (bySym[s.sym] = { n: 0, w: 0, res: 0, r: 0 }); x.n++; if (['win', 'loss', 'timeout'].includes(s.status)) { x.res++; x.r += s.r; if (s.status === 'win') x.w++; } }
  const rows = INSTRUMENTS.filter(i => settings.instruments.includes(i.sym) && S.ctxs[i.sym]).map(i => {
    const c = S.ctxs[i.sym], rd = c.read[d.id] || {}, x = bySym[i.sym];
    return `<tr><td><b>${i.sym}</b><br><small class="sub">${esc(i.name)}</small></td><td class="n">${fmtP(i.sym, c.b.at(-1)?.c)}</td>
      <td><div class="kv">${Object.entries(rd).map(([k, v]) => `<span>${esc(k)} <b>${esc(v)}</b></span>`).join('')}</div></td>
      <td class="n">${x ? x.n : 0}</td><td class="n">${x?.res ? Math.round(x.w / x.res * 100) + '%' : '—'}</td><td class="n">${x?.res ? rTxt(x.r / x.res) : '—'}</td></tr>`;
  }).join('');
  return `<h2 id="dTitle">${esc(d.name)} desk</h2><p class="sub">${esc(d.analyst)} · ${esc(FLOORS.find(f => f.id === d.floor).name)} · ${on ? 'on shift now' : 'off shift'}</p>
    <div class="rule"><b>The rule.</b> ${esc(d.rule)}<br><small class="sub">From: ${esc(d.source)}</small></div>
    <div class="big-lv"><div><small>Setups, last 5 days</small><b>${st.n ?? 0}</b></div><div><small>Win rate (resolved)</small><b>${st.wr == null ? '—' : Math.round(st.wr * 100) + '%'}</b></div><div><small>Average result</small><b>${st.avg == null ? '—' : rTxt(st.avg)}</b></div><div><small>Total</small><b>${st.res ? rTxt(st.r) : '—'}</b></div></div>
    <h3>Desk readings and research by market</h3>
    <div class="scroll"><table><thead><tr><th>Market</th><th class="n">Last</th><th>Readings</th><th class="n">Setups</th><th class="n">Win</th><th class="n">Avg</th></tr></thead><tbody>${rows}</tbody></table></div>
    <h3>Setups found</h3>
    ${sigs.length ? `<div class="scroll"><table><thead><tr><th>Time (NY)</th><th>Market</th><th>Side</th><th class="n">Entry</th><th class="n">Stop</th><th class="n">TP1</th><th>Result</th></tr></thead><tbody>
    ${sigs.slice(0, 60).map(s => `<tr class="trow" data-sig="${esc(s.id)}" tabindex="0"><td>${when(s.t)}</td><td><b>${esc(s.sym)}</b>${s.grade ? ` <span class="grade">${esc(s.grade)}</span>` : ''}</td><td><span class="dir ${s.dir}">${s.dir}</span></td><td class="n">${fmtP(s.sym, s.entry)}</td><td class="n">${s.zPath ? 'z 3.5' : fmtP(s.sym, s.stop)}</td><td class="n">${s.zPath ? 'z 0' : fmtP(s.sym, s.tp1)}</td><td><span class="st ${s.status}">${esc(status(s))}</span></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="sub">No setups in the loaded data. The desk keeps scanning during each session window.</p>'}
    <p class="sub" style="margin-top:14px">Results replay each setup on the following 5-minute bars: a win is TP1 before the stop (same-bar ties count as losses), limits must fill within an hour, and trades still open after four hours are closed at market. No costs or slippage.</p>`;
}
function sigView(s) {
  const d = deskById[s.desk], i = INSTR[s.sym], risk = s.zPath ? null : Math.abs(s.entry - s.stop);
  const lv = s.zPath ? `<div><small>Entry (${esc(s.sym)})</small><b>${fmtP(s.sym, s.entry)}</b></div><div><small>Spread z</small><b>${s.zEntry.toFixed(2)}</b></div><div><small>Exit</small><b>z = 0</b></div><div><small>Stop</small><b>|z| = 3.5</b></div>` :
    `<div><small>${s.type === 'limit' ? 'Limit entry' : 'Entry'}</small><b>${fmtP(s.sym, s.entry)}</b></div><div><small>Stop</small><b style="color:var(--short)">${fmtP(s.sym, s.stop)}</b></div>
     <div><small>TP1 · ${(Math.abs(s.tp1 - s.entry) / risk).toFixed(1)}R</small><b style="color:var(--long)">${fmtP(s.sym, s.tp1)}</b></div><div><small>TP2 · ${(Math.abs(s.tp2 - s.entry) / risk).toFixed(1)}R</small><b style="color:var(--long)">${fmtP(s.sym, s.tp2)}</b></div>`;
  const money = risk ? `<p class="sub">Risk per contract: <b class="num">$${(risk * i.pv).toLocaleString('en-US', { maximumFractionDigits: 0 })}</b> on ${i.sym}, <b class="num">$${(risk * i.mpv).toLocaleString('en-US', { maximumFractionDigits: 0 })}</b> on ${i.micro} (${fmtP(s.sym, risk)} points).</p>` : '';
  return `<h2 id="dTitle">${esc(s.sym)} ${s.dir} · ${esc(d.name)}${s.grade ? ` <span class="grade">${esc(s.grade)}</span>` : ''}</h2>
    <p class="sub">${esc(i.name)} futures · ${esc(s.session)} · bar of ${when(s.t)} New York · <span class="st ${s.status}">${esc(status(s))}</span></p>
    <div class="big-lv">${lv}</div>${money}
    <div class="fig"><canvas></canvas></div>
    <h3>Why the desk flagged it</h3><ul class="why">${s.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
    <div class="toolbar"><button class="btn" data-copy="${esc(s.id)}">Copy trade plan</button><button class="btn ghost" data-open-desk="${s.desk}">Open the ${esc(d.name)} desk</button></div>`;
}
function planText(s) {
  const d = deskById[s.desk];
  const lv = s.zPath ? `${s.legs}. Entry z ${s.zEntry.toFixed(2)}, exit z 0, stop |z| 3.5.` :
    `${s.type === 'limit' ? 'Limit' : 'Entry'} ${fmtP(s.sym, s.entry)}, stop ${fmtP(s.sym, s.stop)}, TP1 ${fmtP(s.sym, s.tp1)}, TP2 ${fmtP(s.sym, s.tp2)}.`;
  return `${s.sym} ${s.dir.toUpperCase()} - ${d.name}${s.grade ? ' (' + s.grade + ')' : ''} - ${when(s.t)} NY\n${lv}\n${s.why.join('; ')}`;
}

// ---------- alerts ----------
let actx = null;
function beep(dir) {
  if (!settings.sound || !actx) return;
  try {
    const f = dir === 'long' ? [660, 880] : [660, 440];
    f.forEach((hz, k) => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = hz; o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime + k * 0.18; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16); o.start(t); o.stop(t + 0.17); });
  } catch {}
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 4200); }
async function push(s) {
  const d = deskById[s.desk], title = `${s.sym} ${s.dir.toUpperCase()} - ${d.name}${s.grade ? ' ' + s.grade : ''}`;
  if (settings.notify && 'Notification' in window && Notification.permission === 'granted') {
    try { const n = new Notification(title, { body: planText(s).split('\n').slice(1).join('\n'), tag: s.id }); n.onclick = () => { window.focus(); openView({ type: 'sig', id: s.id }); }; } catch {}
  }
  if (settings.ntfy) {
    fetch('https://ntfy.sh/' + encodeURIComponent(settings.ntfy), { method: 'POST', body: planText(s), headers: { Title: title.replace(/[^\x20-\x7e]/g, ''), Tags: s.dir === 'long' ? 'green_circle' : 'red_circle', Priority: '4' } }).catch(() => {});
  }
}
function handleNew() {
  const fresh = [];
  for (const s of S.sigs) {
    if (S.seen.has(s.id)) continue;
    S.seen.add(s.id);
    const b = S.ctxs[s.sym].b, recent = s.t >= b[Math.max(0, b.length - 4)].t;
    if (!recent || S.modeUsed === 'demo' && S.first) continue;
    if (settings.muted.includes(s.desk) || !settings.alertSyms.includes(s.sym)) continue;
    if (s.desk === 'aplus' && (GRADE[s.grade] || 0) < GRADE[settings.minGrade]) continue;
    if (['loss', 'win', 'timeout', 'unfilled'].includes(s.status)) continue;
    fresh.push(s);
  }
  S.first = false;
  store.set('seen', [...S.seen].slice(-3000));
  if (!fresh.length) return;
  fresh.forEach(s => S.fresh.add(s.id));
  const s = fresh[0];
  toast(`${fresh.length > 1 ? fresh.length + ' new setups. ' : ''}${s.sym} ${s.dir} on the ${deskById[s.desk].name} desk`);
  document.title = `(${S.fresh.size}) Quant Office`;
  if (S.alertsOn) { beep(s.dir); fresh.slice(0, 5).forEach(push); }
}

// ---------- data cycle ----------
let timer = null;
async function refresh() {
  clearTimeout(timer);
  S.loading = true; renderFeedPill();
  let mode = settings.mode;
  let res = await loadAll(settings, mode, (a, b) => { const p = $('#prog'); if (p) p.style.width = (a / b * 100) + '%'; });
  if (mode === 'live' && Object.keys(res.data).length < 2) { console.warn('Live feed failed', res.errors); mode = 'demo'; res = await loadAll(settings, 'demo'); }
  if (mode !== S.modeUsed) { S.seen = new Set(); S.first = true; }
  S.modeUsed = mode; S.delay = res.delay; S.errors = res.errors;
  const ctxs = {};
  for (const [sym, v] of Object.entries(res.data)) if (v.b.length > 50) ctxs[sym] = makeCtx(sym, v.b, v.d, settings);
  S.ctxs = ctxs;
  S.sigs = runDesks(ctxs, settings);
  S.stats = deskStats(S.sigs);
  S.loading = false; S.updated = Date.now();
  handleNew();
  render();
  timer = setTimeout(refresh, mode === 'demo' ? 30e3 : 60e3);
}

// ---------- settings ----------
function openSettings() {
  const f = $('#setForm');
  f.mode.value = settings.mode; f.sound.checked = settings.sound; f.notify.checked = settings.notify; f.ntfy.value = settings.ntfy; f.minGrade.value = settings.minGrade;
  $('#setInstr').innerHTML = INSTRUMENTS.map(i => `<label><input type="checkbox" name="in" value="${i.sym}" ${settings.instruments.includes(i.sym) ? 'checked' : ''}> ${i.sym} <small class="sub">${esc(i.name)}</small></label>`).join('');
  $('#setSess').innerHTML = settings.sessions.map(s => `<div class="sess-row"><b>${esc(s.name)}</b>
    <label>Window start<input type="time" name="${s.id}-start" value="${esc(s.start)}"></label><label>Window end<input type="time" name="${s.id}-end" value="${esc(s.end)}"></label><label>Range open<input type="time" name="${s.id}-open" value="${esc(s.open)}"></label></div>`).join('') +
    '<button class="btn ghost" type="button" id="resetSess">Reset to defaults</button>';
  $('#setAlertSym').innerHTML = INSTRUMENTS.map(i => `<label><input type="checkbox" name="as" value="${i.sym}" ${settings.alertSyms.includes(i.sym) ? 'checked' : ''}> ${i.sym}</label>`).join('');
  $('#setMute').innerHTML = DESKS.map(d => `<label><input type="checkbox" name="mute" value="${d.id}" ${settings.muted.includes(d.id) ? 'checked' : ''}> ${esc(d.name)}</label>`).join('');
  $('#settings').showModal();
}
function saveSettings() {
  const f = $('#setForm'), before = JSON.stringify([settings.mode, settings.instruments, settings.sessions]);
  settings.mode = f.mode.value; settings.sound = f.sound.checked; settings.notify = f.notify.checked; settings.ntfy = f.ntfy.value.trim().replace(/[^\w-]/g, ''); settings.minGrade = f.minGrade.value;
  settings.instruments = [...f.querySelectorAll('[name=in]:checked')].map(x => x.value);
  settings.muted = [...f.querySelectorAll('[name=mute]:checked')].map(x => x.value);
  settings.alertSyms = [...f.querySelectorAll('[name=as]:checked')].map(x => x.value);
  settings.sessions = settings.sessions.map(s => ({ ...s, start: f[`${s.id}-start`].value || s.start, end: f[`${s.id}-end`].value || s.end, open: f[`${s.id}-open`].value || s.open }));
  store.set('settings', settings);
  if (settings.notify && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  timeline();
  if (JSON.stringify([settings.mode, settings.instruments, settings.sessions]) !== before) refresh(); else render();
  toast('Settings saved');
}

// ---------- events ----------
document.addEventListener('click', e => {
  const t = e.target.closest('[data-floor],[data-desk],[data-sig],[data-close],[data-copy],[data-open-desk],#feedFilter button');
  if (!t) return;
  if (t.dataset.floor) { S.floor = t.dataset.floor; store.set('floor', S.floor); history.replaceState(null, '', S.floor === 'ict' ? '#floor-2' : '#floor-1'); render(); }
  else if (t.dataset.desk) openView({ type: 'desk', id: t.dataset.desk });
  else if (t.dataset.openDesk) openView({ type: 'desk', id: t.dataset.openDesk });
  else if (t.dataset.sig) { S.fresh.delete(t.dataset.sig); document.title = S.fresh.size ? `(${S.fresh.size}) Quant Office` : 'Quant Office · futures desks'; openView({ type: 'sig', id: t.dataset.sig }); renderFeed(); }
  else if (t.dataset.close !== undefined) closeView();
  else if (t.dataset.copy) { const s = S.sigs.find(x => x.id === t.dataset.copy); navigator.clipboard?.writeText(planText(s)).then(() => toast('Trade plan copied'), () => toast('Copy was blocked by the browser')); }
  else if (t.dataset.f) { S.feed = t.dataset.f; store.set('feed', S.feed); renderFeed(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.view) closeView();
  if (e.key === 'Enter' && e.target.matches('[data-sig]')) e.target.click();
});
$('#bellBtn').addEventListener('click', async () => {
  S.alertsOn = !S.alertsOn; store.set('alertsOn', S.alertsOn);
  if (S.alertsOn) {
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); await actx.resume(); } catch {}
    if (settings.notify && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission().catch(() => {});
    beep('long'); toast('Alerts on. Keep this tab open; desks scan every minute.');
  } else toast('Alerts off');
  bell();
});
function bell() { const b = $('#bellBtn'); b.setAttribute('aria-pressed', S.alertsOn); b.textContent = S.alertsOn ? 'Alerts on' : 'Alerts off'; }
$('#setBtn').addEventListener('click', openSettings);
$('#setForm').addEventListener('submit', e => { if (e.submitter?.value === 'save') saveSettings(); });
$('#setForm').addEventListener('click', e => { if (e.target.id === 'resetSess') { settings.sessions = DEFAULT_SESSIONS.map(s => ({ ...s })); openSettings(); } });
$('#testAlert').addEventListener('click', async () => {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); await actx.resume(); } catch {}
  const f = $('#setForm'); const prev = { ...settings };
  settings.sound = f.sound.checked; settings.notify = f.notify.checked; settings.ntfy = f.ntfy.value.trim().replace(/[^\w-]/g, '');
  if (settings.notify && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission().catch(() => {});
  const s = { id: 'test' + Date.now(), desk: 'aplus', sym: 'NQ', dir: 'long', grade: 'A+', t: Date.now(), type: 'limit', entry: 21404, stop: 21393, tp1: 21428, tp2: 21462, why: ['Test alert from Quant Office settings'] };
  beep('long'); push(s); toast('Test alert sent' + (settings.ntfy ? ' (check your phone)' : ''));
  Object.assign(settings, { sound: prev.sound, notify: prev.notify, ntfy: prev.ntfy });
});
window.addEventListener('hashchange', () => { if (location.hash === '#floor-1' || location.hash === '#floor-2') { S.floor = location.hash === '#floor-2' ? 'ict' : 'quant'; render(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.updated && Date.now() - S.updated > 70e3) refresh(); });

bell(); timeline(); render();
setInterval(tick, 1000);
setInterval(() => { if (!S.loading) { renderDesks(); } }, 30e3);
refresh();
}
