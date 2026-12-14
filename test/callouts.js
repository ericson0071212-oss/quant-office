// Callouts: LTF desks, A/B/C grades, quota fill, sizing by grade. Runs on the simulated feed.
import assert from 'node:assert';
import { DEFAULT_SESSIONS, INSTRUMENTS, DESKS } from '../public/js/config.js';
import { demoBars } from '../public/js/data.js';
import { makeCtx, runDesks, scoreAll, shotCalls, LTF_SYMS } from '../public/js/engine.js';
import { tierAll, assignTiers, tierStats, todayCalls, sizeMult, QUOTA } from '../public/js/callouts.js';
import { replayOk, replaySummary } from '../public/js/league.js';
import { tradingDay, ny, toMin } from '../public/js/time.js';
import { newsWindow } from '../public/js/edge.js';

const settings = { sessions: DEFAULT_SESSIONS, instruments: INSTRUMENTS.map(i => i.sym) };
const syms = ['NQ', 'ES', 'YM', 'RTY', 'GC', 'SI', 'CL'];
let days = {}, ltfN = 0, total = 0;
for (const at of ['2026-12-08T20:30:00Z', '2026-12-09T20:30:00Z', '2026-12-10T20:30:00Z', '2026-12-11T20:30:00Z']) {
  const now = Date.parse(at), ctxs = {}, ltf = {};
  for (const { sym } of INSTRUMENTS) ctxs[sym] = makeCtx(sym, demoBars(sym, '5m', now), demoBars(sym, '1d', now), settings);
  for (const sym of LTF_SYMS) ltf[sym] = demoBars(sym, '1m', now);
  const t0 = performance.now();
  const raw = runDesks(ctxs, settings, { ltf });
  const paper = Object.fromEntries(DESKS.map(d => [d.id, !!d.needsFlow || (!!d.paper && !replayOk(replaySummary(raw, d.id)))]));
  const sigs = shotCalls(scoreAll(raw, { eligible: s => !paper[s.desk] }));
  const { stats, off } = tierAll(sigs, { syms });
  const ms = performance.now() - t0;
  total += sigs.length; ltfN += sigs.filter(s => s.tf).length;
  for (const s of sigs) {
    if (s.tf) { assert(s.i >= 0 && s.i < ctxs[s.sym].b.length, 'ltf pinned to a 5m bar'); assert(ctxs[s.sym].b[s.i].t <= s.t); }
    if (s.tier === 'C' && !s.tierOff) assert(ny(s.t).min >= toMin(QUOTA.by), 'C only after 11:00');
    if (s.paper) assert(!s.tier, 'paper desks never get a grade');
  }
  const d = tradingDay(now), c = todayCalls(sigs, syms, now);
  days[d] = { calls: c.length, A: c.filter(s => s.tier === 'A').length, B: c.filter(s => s.tier === 'B').length, C: c.filter(s => s.tier === 'C').length, watch: sigs.filter(s => s.watch && tradingDay(s.t) === d).length, ms: Math.round(ms), B_rec: `${stats.B.n} ${stats.B.avg?.toFixed(2)}R${off.B ? ' OFF' : ''}`, C_rec: `${stats.C.n} ${stats.C.avg?.toFixed(2)}R${off.C ? ' OFF' : ''}` };
}
console.table(days);
console.log(`signals ${total}, of which 1m/3m ${ltfN}`);
assert(ltfN > 0, 'lower-timeframe desks fire');

// Quota: 5 weak-ish setups after 11:00 fill to the quota and no further.
const base = Date.parse('2026-12-10T16:05:00Z'); // 11:05 NY
const mk = (k, conf, sym = 'NQ') => ({ id: 'x' + k, desk: 'fvg', sym, t: base + k * 31 * 60e3, dir: 'long', conf, ev: 0.2, confWhy: { nd: 9 }, status: 'open' });
const q = Array.from({ length: 8 }, (_, k) => mk(k, 0.46));
assignTiers(q, { syms: ['NQ'] });
assert.equal(q.filter(s => s.tier === 'C').length, 5, 'quota fills to 5');
const early = [{ ...mk(0, 0.47), t: Date.parse('2026-12-10T14:40:00Z') }]; // 9:40 NY
assignTiers(early, { syms: ['NQ'] }); assert.equal(early[0].tier, null, 'no C before 11:00');
const b = [mk(0, 0.55), mk(0.5, 0.56)]; b[1].t = b[0].t + 10 * 60e3; assignTiers(b, { syms: ['NQ'] });
assert.deepEqual(b.map(s => s.tier), ['B', null], 'B calls spaced 30 min per market');
assert.equal(sizeMult({ tier: 'B' }), 0.5); assert.equal(sizeMult({ tier: 'C' }), 0.25); assert.equal(sizeMult({ tier: 'A' }), 1);
// auto switch-off: 15 losing B results
const losing = Array.from({ length: 16 }, (_, k) => ({ ...mk(k, 0.55), id: 'L' + k, tier: 'B', status: 'loss', r: -1 }));
assert(tierStats(losing).B.off, 'losing B tier switches off');
assert.equal(newsWindow([{ impact: 'High', t: 1e6 }], 1e6 + 6 * 60e3).active, null, 'news pause is 5 minutes after');
console.log('callouts tests passed');
