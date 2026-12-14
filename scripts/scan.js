// Background scanner: runs the desks on the server side and pushes VP / Shot Caller calls to ntfy,
// so alerts reach your phone even when no browser tab is open. Run by GitHub Actions every 5 minutes
// during the session windows (.github/workflows/scan.yml), or by hand: NTFY_TOPIC=... node scripts/scan.js
import { DEFAULT_SESSIONS, INSTRUMENTS, INSTR, DESKS } from '../public/js/config.js';
import { makeCtx, runDesks, scoreAll, shotCalls } from '../public/js/engine.js';
import { ny, hhmm, sessionAt, toMin } from '../public/js/time.js';
import { regimeAdjust, newsWindow, parseFF, fallbackEvents, freshness, sizePlan, invalidation, alertRef } from '../public/js/edge.js';
import { handle } from '../lib/yahoo.js';
import { getCalendar } from '../lib/calendar.js';

const topic = (process.env.NTFY_TOPIC || '').trim().replace(/[^\w-]/g, '');
const dry = !topic || process.argv.includes('--dry');
const alertSyms = (process.env.ALERT_SYMS || 'NQ,ES,GC,SI').split(',').map(s => s.trim().toUpperCase());
const level = process.env.NOTIFY_LEVEL || 'vpsc';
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
    const [m5, d1] = await Promise.all([handle({ sym, interval: '5m' }), handle({ sym, interval: '1d' }).catch(() => ({ bars: [] }))]);
    const bars = rows => rows.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
    data[sym] = { b: bars(m5.bars), d: bars(d1.bars), src: m5.source };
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
const nw = newsWindow(events, now, { before: 10, after: 10 });
if (nw.active) { log('news pause:', nw.active.title); process.exit(0); }

// New desks start on paper (two-week forward test) and never alert from here; promotions made in the app are per-browser.
const paperDesk = Object.fromEntries(DESKS.map(d => [d.id, !!d.paper]));
const sigs = shotCalls(scoreAll(runDesks(ctxs, settings, { events }), { eligible: s => !paperDesk[s.desk], adjust: s => regimeAdjust(s, ctxs[s.sym]) }));
const validTo = s => s.t + (s.type === 'limit' ? 60 : 15) * 60e3 + 600e3;
const fresh = sigs.filter(s => {
  const b = ctxs[s.sym]?.b; if (!b) return false;
  return (s.vp || (level === 'vpsc' && s.sc) || level === 'all') && alertSyms.includes(s.sym) && ['pending', 'open'].includes(s.status) && s.t >= b[Math.max(0, b.length - 4)].t && now < validTo(s);
});
log(`${sigs.length} setups, ${sigs.filter(s => s.vp).length} VP calls, ${fresh.length} fresh to alert`);
for (const s of fresh.slice(0, 4)) {
  const key = alertRef(s.id);
  if (already.includes(key)) { log('already sent', s.id); continue; }
  const i = INSTR[s.sym], p = sizePlan(s, { riskUsd: risk, maxMicro: 40 });
  const lv = s.zPath ? `${s.legs}. Exit |z| ${s.zExit ?? 0}, stop |z| ${s.zStop ?? 3.5}.` : `${s.type === 'limit' ? 'Limit' : 'Entry'} ${s.entry.toFixed(i.dp)}, stop ${s.stop.toFixed(i.dp)}, TP1 ${s.tp1.toFixed(i.dp)}, TP2 ${s.tp2.toFixed(i.dp)}.`;
  const body = [`${s.vp ? 'VP CALL' : 'SHOT CALLER'}: ${s.sym} ${s.dir.toUpperCase()} - ${deskName(s.desk)} - ${Math.round(s.conf * 100)}% - ${hhmm(s.t)} NY`, lv,
    p && !p.tooBig ? `Size ${p.micro} ${p.microSym} = $${Math.round(p.micro * p.perMicro)} risk` : '', s.zPath ? '' : invalidation(s, hhmm(validTo(s))),
    `Data as of ${hhmm(fr.lastT)} NY. Sent by the background scanner: check your desk lock in the app.`, key].filter(Boolean).join('\n');
  await post(`${s.vp ? 'VP CALL ' : 'SHOT CALLER '}${s.sym} ${s.dir.toUpperCase()} ${Math.round(s.conf * 100)}% - ${deskName(s.desk)}`, body, { priority: s.vp ? 5 : 4, tags: s.vp ? 'star' : 'large_blue_diamond' });
}
