// Tools for you (ideas 40-47): position size calculator, correlation guard, voice notes,
// daily recap card, streaks and badges, mentor mode.
import { INSTR, INSTRUMENTS } from './config.js';
import { ny, hhmm, tradingDay } from './time.js';
import { calc } from './journal.js';
import { DEEP } from './deep.js';
import { DEEP2 } from './deep2.js';

let A = null;
export function initTools(api) { A = api; if (typeof document !== 'undefined') wire(); }
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = v => (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString();
const trades = () => A.store.get('trades', []);
const rules = () => ({ risk: 250, dailyLoss: 500, maxTrades: 3, minRR: 1.5, ...A.store.get('rules', {}) });

// ---------- 47. Mentor mode: the concept behind each setup in two lines ----------
export const mentorOn = () => A?.settings.mentor !== false;
export function mentor(s) {
  const d = DEEP[s.desk] || DEEP2[s.desk]; if (!d) return null;
  return { concept: d.summary, watch: d.manage || d.works || '' };
}
export function mentorHTML(s) { if (!mentorOn()) return ''; const m = mentor(s); return m ? `<div class="mentor"><small>Mentor</small><b>The idea:</b> ${esc(m.concept)}<br><b>Manage it:</b> ${esc(m.watch)}</div>` : ''; }
export function mentorText(s) { if (!mentorOn()) return ''; const m = mentor(s); return m ? `Idea: ${m.concept}\nManage: ${m.watch}` : ''; }

// ---------- 41. Correlation guard ----------
const GROUP = { NQ: 'eq', ES: 'eq', YM: 'eq', RTY: 'eq', GC: 'metal', SI: 'metal', HG: 'cu', CL: 'oil' };
export function openRisk(t) { const c = calc(t), i = INSTR[t.sym]; if (!c.open || t.stop == null || t.stop === '') return 0; return Math.abs(t.entry - t.stop) * (t.micro ? i.mpv : i.pv) * (+t.qty || 1); }
// Open trades that are really the same bet as this setup (same group, same direction).
export function correlated(s) {
  return trades().filter(t => calc(t).open && t.sig !== s.id && GROUP[t.sym] === GROUP[s.sym] && t.dir === s.dir);
}
export function corrGuard(s) {
  const same = correlated(s); if (!same.length) return null;
  const used = same.reduce((a, t) => a + openRisk(t), 0), left = Math.max(0, rules().risk - used);
  return { same, used, left, msg: `Same bet as your open ${same.map(t => `${t.sym} ${t.dir}`).join(' and ')}${used ? ` (${usd(used)} at risk)` : ''}` };
}

// ---------- 40. Position size calculator ----------
export function sizeFor(sym, pts, risk, maxMicro = 40) {
  const i = INSTR[sym]; if (!i || !(pts > 0)) return null;
  const perMicro = pts * i.mpv, perMini = pts * i.pv, micro = Math.min(maxMicro, Math.floor(risk / perMicro)), mini = Math.floor(risk / perMini);
  return { micro, mini, perMicro, perMini, ticks: pts / i.tick, i };
}
export function renderSize(el = $('#riskSize')) {
  if (!el || !A) return;
  if (!el.querySelector('#sizeForm')) {
    const st = A.store.get('sizeCalc', { sym: 'NQ', unit: 'pts', stop: 20, risk: rules().risk });
    el.innerHTML = `<form class="sz" id="sizeForm" onsubmit="return false">
      <label>Market<select name="sym">${INSTRUMENTS.map(i => `<option value="${i.sym}" ${i.sym === st.sym ? 'selected' : ''}>${i.sym} / ${i.micro}</option>`).join('')}</select></label>
      <label>Stop distance<span class="sz-in"><input name="stop" type="number" inputmode="decimal" min="0" step="any" value="${esc(st.stop)}"><select name="unit"><option value="pts" ${st.unit === 'pts' ? 'selected' : ''}>points</option><option value="ticks" ${st.unit === 'ticks' ? 'selected' : ''}>ticks</option></select></span></label>
      <label>Risk $<input name="risk" type="number" inputmode="numeric" min="0" step="10" value="${esc(st.risk)}"></label>
    </form><div class="sz-out" id="szOut"></div>
    <p class="sub">On iPhone, add the site to your Home Screen and this is one tap away under More. A web app can't put a widget on the lock screen, but every phone alert already carries the size for your risk.</p>`;
  }
  sizeOut();
}
function sizeOut() {
  const f = $('#sizeForm'), out = $('#szOut'); if (!f || !out) return;
  const st = { sym: f.sym.value, unit: f.unit.value, stop: +f.stop.value || 0, risk: +f.risk.value || 0 };
  A.store.set('sizeCalc', st);
  const pts = st.unit === 'ticks' ? st.stop * INSTR[st.sym].tick : st.stop, ev = A.evalNow?.(), cap = ev?.plan?.maxMicro || 40;
  const r = sizeFor(st.sym, pts, st.risk, cap), lim = ev ? Math.min(st.risk, Math.max(0, ev.dayLeft)) : st.risk;
  out.innerHTML = r ? `<div class="sz-big"><b>${r.micro}</b><span>${esc(r.i.micro)}</span></div><div class="sz-lines"><span>${usd(r.micro * r.perMicro)} at risk (${usd(r.perMicro)} per contract, ${r.ticks.toFixed(0)} ticks)</span><span>${r.mini ? `or ${r.mini} ${esc(st.sym)} at ${usd(r.perMini)} each` : `1 ${esc(st.sym)} would risk ${usd(r.perMini)}: too much`}</span>${r.micro >= cap ? `<span class="warn">Capped at your plan's ${cap} micros.</span>` : ''}${ev && lim < st.risk ? `<span class="warn">Only ${usd(lim)} left before today's loss limit: ${Math.floor(lim / r.perMicro)} ${esc(r.i.micro)} max.</span>` : ''}</div>` : '<p class="sub">Enter a stop distance.</p>';
}

// ---------- 44. Voice notes ----------
const EMO = { fomo: /fomo|fear of missing|chas/i, revenge: /revenge|get it back|make it back/i, greedy: /greed|too big|oversiz/i, scared: /scared|afraid|nervous|hesitat/i, patient: /patient|waited|discipline/i, confident: /confident|calm|clear/i, tired: /tired|sleepy|exhausted/i, bored: /bored|boredom/i };
const MIST = { 'moved stop': /moved (my |the )?stop/i, 'early exit': /(cut|closed|took) (it )?(too )?early|early exit/i, 'late entry': /late entry|entered late|chased/i, 'no stop': /no stop/i, 'broke a rule': /broke (a |my )?rule/i, 'followed the plan': /followed (the |my )?plan/i };
export function noteFromSpeech(text) {
  const t = text.trim(), sentences = t.split(/(?<=[.!?])\s+|\s+(?=next time|lesson)/i);
  const lesson = sentences.find(x => /next time|should|lesson|learn|need to|going to/i.test(x)) || null;
  return { text: t, emotions: Object.keys(EMO).filter(k => EMO[k].test(t)), mistakes: Object.keys(MIST).filter(k => MIST[k].test(t)), lesson };
}
let rec = null;
export function renderVoice(el = $('#tlVoice')) {
  if (!el || !A) return;
  if (!el.querySelector('#vnText')) {
    const can = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    el.innerHTML = `<div class="vn"><button class="btn primary" id="vnRec">🎙 Record a voice note</button><span class="sub" id="vnState">${can ? 'Talk through the trade: what you saw, how you felt, what you\'d do next time.' : 'This browser has no speech recognition: tap the box and use the keyboard\'s microphone instead.'}</span></div>
    <textarea id="vnText" rows="3" maxlength="1500" placeholder="Your words land here…"></textarea>
    <div class="vn-actions"><button class="btn" id="vnSave">Turn into notes</button><span class="sub">Quinn picks out feelings, mistakes and the lesson. The lesson joins your Lessons tab.</span></div>
    <ol class="vn-list" id="vnList"></ol>`;
  }
  const notes = A.store.get('voiceNotes', []).slice(-12).reverse();
  el.querySelector('#vnList').innerHTML = notes.map(n => `<li><span class="t">${esc(n.date)} ${esc(n.time || '')}</span><p>${esc(n.text)}</p>${n.emotions?.length || n.mistakes?.length ? `<div class="chips">${[...(n.emotions || []), ...(n.mistakes || [])].map(x => `<span class="chip on">${esc(x)}</span>`).join('')}</div>` : ''}${n.lesson ? `<p class="vn-lesson"><b>Lesson:</b> ${esc(n.lesson)}</p>` : ''}</li>`).join('') || '<li class="empty">No voice notes yet.</li>';
}
function startRec() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R) { $('#vnText')?.focus(); return; }
  rec = new R(); rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true;
  const base = $('#vnText').value;
  rec.onresult = e => { let s = ''; for (let k = 0; k < e.results.length; k++) s += e.results[k][0].transcript; $('#vnText').value = (base ? base + ' ' : '') + s; };
  rec.onend = () => { rec = null; const b = $('#vnRec'); if (b) b.textContent = '🎙 Record a voice note'; };
  rec.onerror = e => { const st = $('#vnState'); if (st) st.textContent = e.error === 'not-allowed' ? 'Microphone permission was declined.' : 'Recording stopped.'; };
  rec.start(); $('#vnRec').textContent = '■ Stop';
}
function saveVoice() {
  const t = $('#vnText')?.value.trim(); if (!t) return;
  const n = { ...noteFromSpeech(t), date: ny(Date.now()).date, time: hhmm(Date.now()) };
  const all = A.store.get('voiceNotes', []); all.push(n); A.store.set('voiceNotes', all.slice(-200));
  if (n.lesson) { const ls = A.store.get('lessons', []); ls.push({ date: n.date, text: n.lesson, voice: true }); A.store.set('lessons', ls.slice(-200)); }
  A.toast(`Saved${n.lesson ? ' with a lesson' : ''}${n.emotions.length ? ': ' + n.emotions.join(', ') : ''}`); $('#vnText').value = ''; renderVoice(); if (n.lesson) A.onLessons?.();
}

// ---------- 46. Streaks and badges (for rules, not profit) ----------
export function dayRecords() {
  const r = rules(), byDay = {}, ck = A.store.get('checklist', {});
  for (const t of trades()) { const d = tradingDay(t.t); (byDay[d] ||= []).push(t); }
  const ckDays = new Set(Object.entries(ck).filter(([, v]) => Object.values(v || {}).filter(Boolean).length >= 5).map(([k]) => k.slice(0, 10)));
  const days = [...new Set([...Object.keys(byDay), ...ckDays])].sort();
  return days.map(d => {
    const ts = byDay[d] || [], closed = ts.filter(t => !calc(t).open), pnl = closed.reduce((a, t) => a + calc(t).pnl, 0);
    // null = no trades that day: it neither counts toward nor breaks a streak.
    const stop = closed.length ? closed.every(t => { const c = calc(t); return c.r == null || c.r >= -1.1; }) : null;
    const calm = ts.length ? ts.length <= r.maxTrades && pnl >= -r.dailyLoss && !hasRevenge(ts) : null;
    return { d, n: ts.length, stop, calm, why: ts.every(t => t.why || t.notes), checklist: ckDays.has(d), pnl };
  });
}
function hasRevenge(ts) { const s = [...ts].sort((a, b) => a.t - b.t); for (let k = 1; k < s.length; k++) { const p = calc(s[k - 1]); if (!p.open && p.pnl < 0 && s[k].t - (s[k - 1].tx || s[k - 1].t) < 10 * 60e3) return true; } return false; }
const streak = (rows, key) => { let n = 0; for (let k = rows.length - 1; k >= 0; k--) { const v = rows[k][key]; if (v == null) continue; if (v) n++; else break; } return n; };
export function badges(rows = dayRecords()) {
  const best = key => { let m = 0, c = 0; for (const x of rows) { if (x[key] == null) continue; c = x[key] ? c + 1 : 0; m = Math.max(m, c); } return m; };
  const whys = trades().filter(t => t.why).length;
  return [
    { id: 'stop5', name: 'Stop keeper', need: '5 days in a row with every stop respected', got: best('stop') >= 5, prog: Math.min(5, streak(rows, 'stop')) / 5 },
    { id: 'calm5', name: 'Calm hands', need: '5 days with no tilt: within your trade count and loss limit, no revenge trades', got: best('calm') >= 5, prog: Math.min(5, streak(rows, 'calm')) / 5 },
    { id: 'check5', name: 'Pre-flight', need: 'Pre-market checklist done 5 days in a row', got: best('checklist') >= 5, prog: Math.min(5, streak(rows, 'checklist')) / 5 },
    { id: 'why10', name: 'Why first', need: '10 trades logged with a reason', got: whys >= 10, prog: Math.min(10, whys) / 10 },
    { id: 'stop20', name: 'Iron stops', need: '20 trading days with every stop respected', got: rows.filter(x => x.stop).length >= 20, prog: Math.min(20, rows.filter(x => x.stop).length) / 20 },
    { id: 'calm10', name: 'Professional', need: '10 calm days in a row', got: best('calm') >= 10, prog: Math.min(10, streak(rows, 'calm')) / 10 },
  ];
}
export function renderStreaks(el = $('#ceoStreak')) {
  if (!el || !A) return;
  const rows = dayRecords(), b = badges(rows);
  const tile = (k, label, sub) => `<div class="stk"><b>${streak(rows, k)}</b><span>${label}</span><small>${sub}</small></div>`;
  el.innerHTML = `<div class="stks">${tile('stop', 'day stop streak', 'every stop respected')}${tile('calm', 'calm days', 'no tilt, within limits')}${tile('checklist', 'checklist days', 'pre-flight done')}</div>
    <p class="sub">Streaks reward following your rules, not profit. A red day where you respected every stop still counts.</p>
    <ul class="badges">${b.map(x => `<li class="${x.got ? 'got' : ''}"><span class="bdg">${x.got ? '★' : '☆'}</span><span><b>${esc(x.name)}</b><small>${esc(x.need)}</small></span><span class="meter sm"><i style="width:${Math.round(x.prog * 100)}%"></i></span></li>`).join('')}</ul>`;
}

// ---------- 45. Daily recap card (shareable image) ----------
export function recapData(date = tradingDay(Date.now())) {
  const ts = trades().filter(t => tradingDay(t.t) === date), closed = ts.filter(t => !calc(t).open);
  const pnl = closed.reduce((a, t) => a + calc(t).pnl, 0), best = [...closed].sort((a, b) => calc(b).pnl - calc(a).pnl)[0];
  const lesson = [...A.store.get('lessons', [])].reverse().find(l => l.date === date || l.date === ny(Date.now()).date)?.text || '';
  const g = A.store.get('garage', {}), ev = A.evalNow?.(), target = ev?.plan?.target || g.evalTarget || 3000, prog = ev ? Math.max(0, ev.profit) / target : 0;
  const wins = closed.filter(t => calc(t).pnl > 0).length, rs = dayRecords().find(x => x.d === date);
  return { date, n: ts.length, pnl, best, lesson, prog, target, wins, losses: closed.length - wins, stop: rs?.stop ?? true, calm: rs?.calm ?? true };
}
export function drawRecap(cv, r = recapData()) {
  const W = 1080, H = 1350; cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0b1424'); bg.addColorStop(1, '#05080f'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#c9a96a'; g.lineWidth = 3; g.strokeRect(40, 40, W - 80, H - 80);
  g.fillStyle = '#c9a96a'; g.font = '600 34px Georgia, serif'; g.fillText('QUANT OFFICE · DAILY RECAP', 90, 130);
  g.fillStyle = '#9aa6b8'; g.font = '32px Inter, system-ui, sans-serif'; g.fillText(new Date(r.date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), 90, 182);
  g.fillStyle = r.pnl >= 0 ? '#2fd39a' : '#ff5d5d'; g.font = '700 150px Georgia, serif'; g.fillText(r.n ? usd(r.pnl) : 'No trades', 90, 380);
  g.fillStyle = '#eef0f4'; g.font = '40px Inter, system-ui, sans-serif'; g.fillText(r.n ? `${r.n} trade${r.n > 1 ? 's' : ''} · ${r.wins} won · ${r.losses} lost` : 'Sat on hands: that counts too', 90, 450);
  let y = 560;
  const row = (label, val) => { g.fillStyle = '#c9a96a'; g.font = '600 28px Inter, system-ui, sans-serif'; g.fillText(label.toUpperCase(), 90, y); g.fillStyle = '#eef0f4'; g.font = '40px Inter, system-ui, sans-serif'; wrap(g, val, 90, y + 52, W - 180, 50); y += 170; };
  if (r.best) { const c = calc(r.best); row('Best trade', `${r.best.sym} ${r.best.dir} · ${usd(c.pnl)}${c.r != null ? ` · ${(c.r >= 0 ? '+' : '') + c.r.toFixed(1)}R` : ''}`); }
  row('Lesson', r.lesson || '—');
  row('Rules', `${r.stop ? '✓ Stops respected' : '✗ A stop was broken'}   ${r.calm ? '✓ No tilt' : '✗ Tilt'}`);
  g.fillStyle = '#c9a96a'; g.font = '600 28px Inter, system-ui, sans-serif'; g.fillText('GARAGE · EVAL PROGRESS', 90, H - 230);
  g.fillStyle = '#1a2130'; g.fillRect(90, H - 200, W - 180, 34); g.fillStyle = '#c9a96a'; g.fillRect(90, H - 200, (W - 180) * Math.min(1, r.prog), 34);
  g.fillStyle = '#9aa6b8'; g.font = '30px Inter, system-ui, sans-serif'; g.fillText(`${Math.round(Math.min(1, r.prog) * 100)}% of the ${usd(r.target)} target · next stop: the Mustang`, 90, H - 120);
}
function wrap(g, text, x, y, w, lh) { let line = ''; for (const word of String(text).split(' ')) { const t = line ? line + ' ' + word : word; if (g.measureText(t).width > w && line) { g.fillText(line, x, y); line = word; y += lh; } else line = t; } g.fillText(line, x, y); }
export function renderRecap(el = $('#ceoRecap')) {
  if (!el || !A) return;
  el.innerHTML = `<div class="recap"><canvas id="recapCv" aria-label="Today's recap card"></canvas><div class="recap-act"><button class="btn primary" id="recapShare">Share</button><button class="btn" id="recapSave">Download</button><span class="sub">P&amp;L, best trade, lesson and garage progress. Nothing leaves your phone unless you share it.</span></div></div>`;
  drawRecap($('#recapCv'));
}
async function shareRecap(save) {
  const cv = $('#recapCv'); if (!cv) return;
  const blob = await new Promise(r => cv.toBlob(r, 'image/png')), file = new File([blob], `recap-${ny(Date.now()).date}.png`, { type: 'image/png' });
  if (!save && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Quant Office daily recap' }); return; } catch { return; } }
  const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1500);
}

function wire() {
  document.addEventListener('input', e => { if (e.target.closest('#sizeForm')) sizeOut(); });
  document.addEventListener('change', e => { if (e.target.closest('#sizeForm')) sizeOut(); });
  document.addEventListener('click', e => {
    if (e.target.closest('#vnRec')) { if (rec) rec.stop(); else startRec(); }
    else if (e.target.closest('#vnSave')) saveVoice();
    else if (e.target.closest('#recapShare')) shareRecap(false);
    else if (e.target.closest('#recapSave')) shareRecap(true);
  });
}
