// Market room (floor 9): regime, volatility forecast, overnight inventory, key level map, cross-asset tape.
import { INSTR } from './config.js';
import { ny, hhmm } from './time.js';
import * as LV from './live.js';
import { regimeAt, volForecast, keyLevels, inventory, tapeOf, sessionsOf } from './edge.js';

let A;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AUX = ['DXY', 'TNX', 'VIX', 'VXN', 'VIX3M'];
const C = { aux: {}, at: 0, lvSym: 'NQ' };
const RG_TXT = { trend: 'Trend day: price is travelling efficiently. Vivian adds weight to trend and breakout desks and trims mean-reversion desks.', range: 'Range day: quiet and two-sided. Vivian favours mean-reversion desks and trims breakouts.', chop: 'High-volatility chop: big swings, little progress. Vivian trims everyone, mean reversion most. Size down or sit out.', mixed: 'Mixed: no clear character yet. Desks are weighed on their records alone.' };

export function initContext(api) {
  A = api;
  document.addEventListener('click', e => { const b = e.target.closest('[data-lvsym]'); if (b) { C.lvSym = b.dataset.lvsym; render(); } });
  loadAux(); setInterval(loadAux, 60e3);
}
async function loadAux() {
  if (A.S.modeUsed === 'demo' || document.hidden && Date.now() - C.at < 5 * 60e3) return;
  const out = {};
  await Promise.all(AUX.map(async k => { try { const r = await fetch(`/api/bars?sym=${k}&interval=5m`); const j = await r.json(); if (r.ok && j.bars?.length) out[k] = j.bars.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v })); } catch {} }));
  if (Object.keys(out).length) { C.aux = out; C.at = Date.now(); LV.setTape(tapeOf(out)); if (A.S.scene === 'macro') render(); }
}
export const auxData = () => C.aux;
export const auxLast = k => C.aux[k]?.at(-1)?.c ?? null;

function symCtx(sym) {
  const c = A.S.ctxs[sym]; if (!c) return null;
  const b = c.b, rg = regimeAt(b, b.length - 1), { todayRth, today } = sessionsOf(b);
  const day = todayRth;
  const iv = sym === 'NQ' ? auxLast('VXN') ?? auxLast('VIX') : ['ES', 'YM', 'RTY'].includes(sym) ? auxLast('VIX') : null;
  const vf = volForecast({ price: b.at(-1).c, iv, daily: c.d || [], todayHigh: day.length ? Math.max(...day.map(x => x.h)) : null, todayLow: day.length ? Math.min(...day.map(x => x.l)) : null });
  return { c, b, rg, vf, iv, inv: inventory(b, INSTR[sym].tick), kl: keyLevels(sym, b, c.d || []) };
}
const f = (sym, v) => v == null || !isFinite(v) ? '—' : A.fmtP(sym, v);
const pts = (sym, v) => v == null || !isFinite(v) ? '—' : `${Number(v).toFixed(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 1 : INSTR[sym].dp)} pts`;

export function render() {
  if (!A || !$('#macroTop')) return;
  const nq = symCtx('NQ'), es = symCtx('ES'), tp = LV.tape();
  const flow = tp ? (() => { let off = 0, on = 0; if (tp.TNX) (tp.TNX.ch1h > 0.02 ? off++ : tp.TNX.ch1h < -0.02 && on++); if (tp.DXY) (tp.DXY.pc1h > 0.001 ? off++ : tp.DXY.pc1h < -0.001 && on++); if (tp.VIX) (tp.VIX.pc1h > 0.03 ? off++ : tp.VIX.pc1h < -0.03 && on++); return off >= 2 ? ['Risk-off', 'bad', 'Yields, dollar or VIX are rising: index longs fight the flow.'] : on >= 2 ? ['Risk-on', 'ok', 'Yields, dollar and VIX are easing: tailwind for index longs.'] : ['Neutral', '', 'No strong cross-asset push in the last hour.']; })() : ['—', '', A.S.modeUsed === 'demo' ? 'Cross-asset data needs the live feed.' : 'Loading the dollar, yields and VIX…'];
  const tile = (k, v, sub, cls = '') => `<div class="${cls}"><small>${k}</small><b>${v}</b><span>${sub}</span></div>`;
  $('#macroTop').innerHTML = `<div class="risk-top macro-top">${tile('NQ day type', nq?.rg ? cap(nq.rg.kind) : '—', nq?.rg ? `efficiency ${nq.rg.er.toFixed(2)} · vol ${Math.round(nq.rg.volPct * 100)}th pct` : '')}
    ${tile('NQ expected range', nq?.vf.fc ? pts('NQ', nq.vf.fc) : '—', nq?.vf.used != null ? `${Math.round(nq.vf.used * 100)}% used so far` : nq?.iv ? `VXN ${nq.iv.toFixed(1)}` : 'from ATR')}
    ${tile('ES day type', es?.rg ? cap(es.rg.kind) : '—', es?.vf.fc ? `expected range ${pts('ES', es.vf.fc)}` : '')}
    ${tile('Macro flow', flow[0], flow[2], flow[1] === 'bad' ? 'neg' : flow[1] === 'ok' ? 'pos' : '')}</div>`;
  const block = (sym, x) => !x ? '' : `<section class="ctx-sym"><h3>${sym} <small class="sub">${f(sym, x.b.at(-1).c)} · bar ${hhmm(x.b.at(-1).t)}</small></h3>
    ${x.rg ? `<p><b class="rg ${x.rg.kind}">${cap(x.rg.kind)}</b> ${esc(RG_TXT[x.rg.kind])}</p>` : ''}
    <div class="big-lv"><div><small>Expected range</small><b>${pts(sym, x.vf.fc)}</b></div><div><small>Range so far (RTH)</small><b>${pts(sym, x.vf.sofar)}</b></div><div><small>Typical 5-min stop</small><b>${pts(sym, x.vf.stop)}</b></div><div><small>Typical target</small><b>${pts(sym, x.vf.target)}</b></div></div>
    <p class="sub">${x.vf.implied ? `Implied ${pts(sym, x.vf.implied)} from ${sym === 'NQ' && auxLast('VXN') != null ? 'VXN' : 'VIX'} ${x.iv?.toFixed(1)}, realised ATR ${pts(sym, x.vf.atr)}. ${x.vf.ratio > 1.15 ? 'Options expect more movement than recent days: widen stops, cut size.' : x.vf.ratio < 0.85 ? 'Options expect a calmer day than recent ones: tighter targets.' : 'Implied and realised agree.'}` : `ATR ${pts(sym, x.vf.atr)}; implied vol loads with the live feed.`} ${x.vf.used > 0.9 ? '<b>Most of today\'s expected range is already done: fade extremes, don\'t chase breakouts.</b>' : ''}</p>
    ${x.inv ? `<h4>Overnight inventory</h4><p>${esc(x.inv.read)}</p><p class="sub">Yesterday's value ${f(sym, x.inv.VAL)}–${f(sym, x.inv.VAH)}, POC ${f(sym, x.inv.POC)}, settle ${f(sym, x.inv.settle)}. ${Math.round(x.inv.longShare * 100)}% of overnight volume traded above the settle. Overnight range ${f(sym, x.inv.onLow)}–${f(sym, x.inv.onHigh)}.</p>` : '<p class="sub">Overnight inventory needs a full prior regular session in the loaded bars.</p>'}</section>`;
  const tapeRows = tp ? [['DXY', 'Dollar index', 3], ['TNX', '10Y yield %', 3], ['VIX', 'VIX', 2], ['VXN', 'VXN (Nasdaq vol)', 2], ['VIX3M', 'VIX 3-month', 2]].filter(([k]) => tp[k]).map(([k, n, dp]) => `<tr><td><b>${k}</b> <small class="sub">${n}</small></td><td class="n">${tp[k].last.toFixed(dp)}</td><td class="n ${tp[k].ch1h >= 0 ? 'pos' : 'neg'}">${k === 'TNX' ? `${(tp[k].ch1h * 100).toFixed(1)}bp` : `${(tp[k].pc1h * 100).toFixed(2)}%`}</td><td class="n ${tp[k].chDay >= 0 ? 'pos' : 'neg'}">${k === 'TNX' ? `${(tp[k].chDay * 100).toFixed(1)}bp` : `${(tp[k].pcDay * 100).toFixed(2)}%`}</td></tr>`).join('') : '';
  const cl = A.S.ctxs.CL; const clRow = cl ? (() => { const b = cl.b, last = b.at(-1), h = b.find(x => x.t >= last.t - 3600e3) || b[0]; return `<tr><td><b>CL</b> <small class="sub">Crude oil</small></td><td class="n">${last.c.toFixed(2)}</td><td class="n ${last.c >= h.c ? 'pos' : 'neg'}">${((last.c - h.c) / h.c * 100).toFixed(2)}%</td><td class="n">—</td></tr>`; })() : '';
  const day = $('#macroDay');
  if (day) day.innerHTML = `${block('NQ', nq)}${block('ES', es)}
    <section class="ctx-sym"><h3>Cross-asset tape</h3><p class="sub">${esc(flow[2])} Each VP and Shot Caller call also warns you when the macro flow fights it.</p>
    <div class="scroll"><table class="score"><thead><tr><th>Market</th><th class="n">Last</th><th class="n">1 hour</th><th class="n">Today</th></tr></thead><tbody>${tapeRows}${clRow}</tbody></table></div></section>`;
  const lv = $('#macroLevels');
  if (lv) {
    const syms = A.symsOn(), sym = syms.includes(C.lvSym) ? C.lvSym : syms[0], x = sym ? symCtx(sym) : null, kl = x?.kl;
    const mx = kl ? Math.max(...kl.zones.map(z => z.heat)) : 1;
    lv.innerHTML = `<div class="seg lvseg">${syms.map(s => `<button data-lvsym="${s}" aria-pressed="${s === sym}">${s}</button>`).join('')}</div>
      ${kl ? `<p class="sub">Levels within ${pts(sym, kl.atr * 0.08)} of each other merge into one zone; the heat score adds them up (prior day and weekly/monthly opens count double, round numbers half). Hot zones are where reactions are most likely. Price ${f(sym, kl.px)}.</p>
      <ol class="zones">${kl.zones.slice(0, 10).sort((a, b) => b.mid - a.mid).map(z => `<li class="${z.dist > 0 ? 'above' : 'below'}"><span class="zp num">${f(sym, z.mid)}</span><span class="zh"><i style="width:${Math.round(z.heat / mx * 100)}%"></i></span><span class="zn">${z.items.map(i => esc(i.name)).join(' · ')}</span><span class="zd num">${z.dist >= 0 ? '+' : ''}${pts(sym, z.dist)}</span></li>`).join('')}</ol>` : '<p class="sub">No bars loaded for this market.</p>'}`;
  }
}
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
