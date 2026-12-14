// Background scanner: runs the desks on the server side and pushes A / B / C calls (and WATCH heads-ups) to ntfy,
// so alerts reach your phone even when no browser tab is open. Run by GitHub Actions every 5 minutes
// during the session windows (.github/workflows/scan.yml), or by hand: NTFY_TOPIC=... node scripts/scan.js
import { DEFAULT_SESSIONS, INSTRUMENTS, INSTR, DESKS } from '../public/js/config.js';
import { makeCtx, runDesks, scoreAll, shotCalls, LTF_SYMS } from '../public/js/engine.js';
import { tierAll, sizeMult, TIERS } from '../public/js/callouts.js';
import { replayOk, replaySummary } from '../public/js/league.js';
import { ny, hhmm, sessionAt, toMin } from '../public/js/time.js';
import { regimeAdjust, newsWindow, parseFF, fallbackEvents, freshness, sizePlan, invalidation, alertRef } from '../public/js/edge.js';
import { handle } from '../lib/yahoo.js';
import { getCalendar } from '../lib/calendar.js';

const topic = (process.env.NTFY_TOPIC || '').trim().replace(/[^\w-]/g, '');
const dry = !topic || process.argv.includes('--dry');
const alertSyms = (process.env.ALERT_SYMS || 'NQ,ES,YM,RTY,GC,SI,CL').split(',').map(s => s.trim().toUpperCase());
const level = process.env.NOTIFY_LEVEL || 'tiered';
const watchOn = (process.env.WATCH_ALERTS || 'on') !== 'off';
const risk = +process.env.RISK_USD || 250;
const now = Date.now(), sessions = DEFAULT_SESSIONS;
const deskName = id => DESKS.find(d => d.id === id)?.name || id;
const log = (...a) => console.log(new Date(now).toISOString(), ...a);

async function sent() {
  if (dry) return '';
  try { const r = await fetch(`https://ntfy.sh/${topic}/json?poll=1&since=4h`); return r.ok ? await r.text() : ''; } catch { return ''; }
}
async function post(title, body, { priority = 4, tags = '' } = {}) {
  log(dry ? '[dry] would send:' : 'sending:', title, '|', body.replace(/\n/g, ' / '));
  if (dry) return;
  const r = await fetch(`https://ntfy.sh/${topic}`, { method: 'POST', body, headers: { Title: title.replace(/[^\x20-\x7e]/g, ''), Priority: String(priority), Tags: tags } });
  if (!r.ok) log('ntfy error', r.status);
}

const n = ny(now), cur = sessionAt(now, sessions);
if (!cur && !process.argv.includes('--any-time')) { log(`outside session windows (${hhmm(now)} NY), nothing to do`); process.exit(0); }

const data = {};
await Promise.all(INSTRUMENTS.map(async ({ sym }) => {
  try {
    const [m5, d1, m1] = await Promise.all([handle({ sym, interval: '5m' }), handle({ sym, interval: '1d' }).catch(() => ({ bars: [] })), LTF_SYMS.includes(sym) ? handle({ sym, interval: '1m' }).catch(() => null) : null]);
    const bars = rows => rows.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
    data[sym] = { b: bars(m5.bars), d: bars(d1.bars), b1: m1 ? bars(m1.bars) : null, src: m5.source };
  } catch (e) { log('load failed', sym, e.message); }
}));
const settings = { sessions, instruments: INSTRUMENTS.map(i => i.sym) };
const ctxs = {};
for (const [sym, v] of Object.entries(data)) if (v.b.length > 60) ctxs[sym] = makeCtx(sym, v.b, v.d, settings);
const fr = freshness({ ctxs, now, updated: now });
log(`loaded ${Object.keys(ctxs).length} markets, data ${fr.level}${fr.age != null ? `, ${Math.round(fr.age)} min behind` : ''}, ${dry ? 'DRY RUN (no NTFY_TOPIC)' : 'live'}`);
const already = await sent();

// session-open check: one message in the first 15 minutes after each open
if (cur) {
  const sinceOpen = (n.min - toMin(cur.open || cur.start) + 1440) % 1440, key = alertRef(`open-${n.date}-${cur.id}`);
  if (sinceOpen <= 15 && !already.includes(key)) await post(`${cur.name} check (background) ✓`, `Background scanner is running.\nData ${fr.level === 'ok' ? 'OK' : fr.why}${fr.lastT ? `, last bar ${hhmm(fr.lastT)} NY` : ''}.\n${key}`, { priority: 3, tags: 'white_check_mark' });
}
if (!fr.tradable) { log('data not tradable, holding alerts:', fr.why); process.exit(0); }

let events = [];
try { events = parseFF((await getCalendar()).events); } catch (e) { log('calendar failed', e.message); }
events = [...events, ...fallbackEvents(now)].sort((a, b) => a.t - b.t);
const nw = newsWindow(events, now, { before: 5, after: 5 });
if (nw.active) { log('news pause:', nw.active.title); process.exit(0); }

// New desks start on paper. One whose replay is already positive (8+ results, positive average R) goes live
// now; the rest only send WATCH heads-ups. Order-flow desks stay on paper (no tick feed). Manual flips in the app are per-browser.
const ltf = Object.fromEntries(Object.entries(data).filter(([k, v]) => v.b1?.length && ctxs[k]).map(([k, v]) => [k, v.b1]));
const raw = runDesks(ctxs, settings, { events, ltf });
const paperDesk = Object.fromEntries(DESKS.map(d => [d.id, !!d.needsFlow || (!!d.paper && !replayOk(replaySummary(raw, d.id)))]));
const sigs = shotCalls(scoreAll(raw, { eligible: s => !paperDesk[s.desk], adjust: s => regimeAdjust(s, ctxs[s.sym]) }));
const { stats, off } = tierAll(sigs, { syms: alertSyms });
const validTo = s => s.t + (s.type === 'limit' ? 60 : 15) * 60e3 + 600e3;
const called = s => !!s.tier && !s.tierOff;
const wants = s => (s.watch ? watchOn : level === 'all' || s.vp || (level === 'vpsc' && s.sc) || (level === 'tiered' && called(s)));
const fresh = sigs.filter(s => {
  const b = ctxs[s.sym]?.b; if (!b) return false;
  return wants(s) && alertSyms.includes(s.sym) && ['pending', 'open'].includes(s.status) && s.t >= b[Math.max(0, b.length - 4)].t && now < validTo(s);
}).sort((a, b) => (a.tier || 'W').localeCompare(b.tier || 'W'));
log(`${sigs.length} setups (${sigs.filter(s => s.tf).length} on 1m/3m), calls A ${sigs.filter(s => called(s) && s.tier === 'A').length} B ${sigs.filter(s => called(s) && s.tier === 'B').length} C ${sigs.filter(s => called(s) && s.tier === 'C').length}, watch ${sigs.filter(s => s.watch).length}; B record ${stats.B.n} ${off.B ? 'OFF' : 'on'}, C record ${stats.C.n} ${off.C ? 'OFF' : 'on'}; ${fresh.length} fresh to alert`);
const tagOf = s => called(s) ? (s.tier === 'A' ? `A CALL (${s.vp ? 'VP' : 'SHOT CALLER'})` : s.tier === 'B' ? 'B CALL HALF SIZE' : 'C CALL QUOTA FILL QUARTER SIZE') : s.watch ? 'WATCH PAPER DESK' : s.vp ? 'VP CALL' : s.sc ? 'SHOT CALLER' : 'SETUP';
for (const s of fresh.slice(0, 4)) {
  const key = alertRef(s.id);
  if (already.includes(key)) { log('already sent', s.id); continue; }
  const i = INSTR[s.sym], p = s.watch ? null : sizePlan(s, { riskUsd: risk * sizeMult(s), maxMicro: 40 });
  const lv = s.zPath ? `${s.legs}. Exit |z| ${s.zExit ?? 0}, stop |z| ${s.zStop ?? 3.5}.` : `${s.type === 'limit' ? 'Limit' : 'Entry'} ${s.entry.toFixed(i.dp)}, stop ${s.stop.toFixed(i.dp)}, TP1 ${s.tp1.toFixed(i.dp)}, TP2 ${s.tp2.toFixed(i.dp)}.`;
  const body = [`${tagOf(s)}: ${s.sym} ${s.dir.toUpperCase()} - ${deskName(s.desk)}${s.tf ? ' [' + s.tf + ']' : ''} - ${Math.round(s.conf * 100)}% - ${hhmm(s.t)} NY`, lv,
    s.watch ? 'WATCH only: this desk is still on paper. No size.' : p && !p.tooBig ? `Size ${p.micro} ${p.microSym} = $${Math.round(p.micro * p.perMicro)} risk${sizeMult(s) < 1 ? ` (${s.tier} grade: ${TIERS[s.tier].size === 0.5 ? 'half' : 'quarter'} size)` : ''}` : '', s.zPath ? '' : invalidation(s, hhmm(validTo(s))),
    `Data as of ${hhmm(fr.lastT)} NY. Sent by the background scanner: check your desk lock in the app.`, key].filter(Boolean).join('\n');
  await post(`${tagOf(s)} ${s.sym} ${s.dir.toUpperCase()} ${Math.round(s.conf * 100)}% - ${deskName(s.desk)}`, body, { priority: s.tier === 'A' ? 5 : called(s) ? 4 : 2, tags: s.tier === 'A' ? 'star' : s.tier === 'B' ? 'b' : s.tier === 'C' ? 'c' : s.watch ? 'eyes' : 'large_blue_diamond' });
}
