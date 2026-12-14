// Tests for the live-trading helpers in public/js/edge.js.
import assert from 'node:assert/strict';
import { DEFAULT_SESSIONS, INSTRUMENTS, DESKS } from '../public/js/config.js';
import { demoBars } from '../public/js/data.js';
import { makeCtx, runDesks, scoreAll, shotCalls } from '../public/js/engine.js';
import * as E from '../public/js/edge.js';

const now = Date.parse('2026-12-14T15:00:00Z'); // Mon 10:00 NY
const H = 3600e3;
const T = (h, o) => ({ id: 'x' + h + Math.random(), t: now - h * H, sym: 'NQ', micro: true, dir: 'long', qty: 2, entry: 25000, stop: 24980, target: 25040, ...o });
// freshness
{
  const ctxs = { NQ: { b: [{ t: now - 12 * 60e3 }] }, ES: { b: [{ t: now - 13 * 60e3 }] } };
  assert.equal(E.freshness({ ctxs, now, updated: now - 20e3 }).level, 'ok');
  assert.equal(E.freshness({ ctxs: { NQ: { b: [{ t: now - 40 * 60e3 }] } }, syms: ['NQ'], now, updated: now }).level, 'stale');
  assert.equal(E.freshness({ ctxs, now, mode: 'demo' }).level, 'sim');
}
// eval state, lock and EOD trailing floor
{
  const cfg = { ...E.DEFAULT_EVAL, plan: 'flex-50', start: '2026-12-01' };
  const win = T(24 * 5, { exit: 25040, tx: now - 24 * 5 * H + 600e3, qty: 20 }); // +1600
  let st = E.evalState([win], cfg, { dailyLoss: 500, maxTrades: 3 }, now);
  assert.equal(st.balance, 51600); assert.equal(st.floor, 49600); assert.equal(st.lock, null);
  const big = T(24 * 4, { exit: 25060, tx: now - 24 * 4 * H + 600e3, qty: 20 }); // +2400 → peak 54000 → floor locks at 50100
  st = E.evalState([win, big], cfg, {}, now);
  assert.equal(st.floor, 50100);
  const loss = T(1, { exit: 24980, tx: now - 0.5 * H, qty: 20 }); // -800 today
  st = E.evalState([win, loss], cfg, { dailyLoss: 500, maxTrades: 5 }, now);
  assert.equal(st.dayPnl, -800); assert.ok(st.lock && /daily loss/.test(st.lock.why));
  assert.ok(st.cons);
}
// plan sizing and chase
{
  const s = { sym: 'NQ', dir: 'long', entry: 25000, stop: 24980, tp1: 25040, status: 'open' };
  const p = E.sizePlan(s, { riskUsd: 250, maxMicro: 40 });
  assert.equal(p.micro, 6); // 20 pts × $2 = $40 per micro
  assert.equal(E.chase(s, 25025).state, 'missed');
  assert.equal(E.chase(s, 25012).state, 'late');
  assert.equal(E.chase(s, 25002).state, 'ok');
}
// news windows and fallback calendar
{
  const evs = [{ t: now + 5 * 60e3, title: 'CPI', impact: 'High' }];
  assert.ok(E.newsWindow(evs, now).active);
  assert.equal(E.newsWindow(evs, now - 30 * 60e3).active, null);
  const fb = E.fallbackEvents(now); assert.ok(fb.some(e => /FOMC/.test(e.title)));
  const nfp = fb.find(e => /payrolls/.test(e.title)); assert.ok(nfp);
}
// tilt
{
  const l1 = T(2, { exit: 24980, tx: now - 1.9 * H }), r1 = T(1.85, { qty: 6, exit: 24980, tx: now - 1.5 * H });
  const tl = E.tilt([l1, r1], { now: now - 1.4 * H, sessions: DEFAULT_SESSIONS });
  assert.ok(tl.flags.some(f => f.kind === 'revenge')); assert.ok(tl.flags.some(f => f.kind === 'sizeup')); assert.ok(tl.cooldown);
}
// edge map, why audit, mood
{
  const ts = []; for (let k = 0; k < 40; k++) ts.push(T(k * 7 + 1, { exit: k % 3 ? 25040 : 24980, tx: now - (k * 7 + 0.5) * H, why: k % 2 ? 'swept the low, fvg' : 'gut feel, fomo' }));
  const em = E.edgeMap(ts, { sessions: DEFAULT_SESSIONS }); assert.equal(em.n, 40); assert.ok(em.ready);
  const wa = E.whyAudit(ts); assert.ok(wa.list.length >= 2);
  const ms = E.moodStats({ '2026-12-14': { mood: 4, sleep: 7 } }, ts); assert.ok(ms.n >= 0);
}
// Monte Carlo
{
  const plan = E.EVAL_PLANS['flex-50'];
  const good = E.evalSim({ rs: [1.5, 1.5, -1, 1.5, -1], risk: 200, plan, start: 50000, perDay: 2 });
  const bad = E.evalSim({ rs: [1, -1, -1, -1], risk: 400, plan, start: 50000, perDay: 2 });
  assert.ok(good.pPass > 0.6, JSON.stringify(good)); assert.ok(bad.pBlow > 0.6, JSON.stringify(bad));
  const br = E.bestRisk({ rs: [1.5, -1, 1.2, -1, 2], plan, start: 50000, perDay: 2, riskPerMicro: 40 }); assert.ok(br.top);
  const pp = E.payoutPlan({ plan, passed: false, avgWinDay: 600, winDayRate: 0.55 }); assert.ok(pp.steps.at(-1).total >= 5000);
}
// market context on simulated bars
{
  const settings = { sessions: DEFAULT_SESSIONS, instruments: INSTRUMENTS.map(i => i.sym) };
  const b = demoBars('NQ', '5m', now), d = demoBars('NQ', '1d', now);
  const rg = E.regimeAt(b, b.length - 1); assert.ok(['trend', 'range', 'chop', 'mixed'].includes(rg.kind));
  const kl = E.keyLevels('NQ', b, d); assert.ok(kl.zones.length > 3);
  const inv = E.inventory(b, 0.25); assert.ok(inv && inv.VAH > inv.VAL);
  const vf = E.volForecast({ price: 25000, iv: 22, daily: d, todayHigh: 25100, todayLow: 24900 }); assert.ok(vf.fc > 0);
  const ctxs = {}; for (const { sym } of INSTRUMENTS) ctxs[sym] = makeCtx(sym, demoBars(sym, '5m', now), demoBars(sym, '1d', now), settings);
  const sigs = shotCalls(scoreAll(runDesks(ctxs, settings), { adjust: s => E.regimeAdjust(s, ctxs[s.sym]) }));
  assert.ok(sigs.some(s => s.regime));
  const tape = E.tapeOf({ TNX: demoBars('ES', '5m', now).map(x => ({ ...x, c: x.c / 1000 })) }); assert.ok(tape.TNX);
  const rep = E.weeklyReport({ sigs, trades: [], now, deskName: id => DESKS.find(x => x.id === id)?.name });
  assert.ok(rep.focus);
  const ex = E.explain('why did the VP pass on ES at 9:45?', { sigs, now, deskName: id => id, analyst: id => id }); assert.ok(ex.text.length > 20);
  console.log('sample explain:', ex.text);
}
console.log('edge tests passed');
