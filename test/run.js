// Smoke test: run every desk on the simulated feed and print what each finds.
import { DEFAULT_SESSIONS, INSTRUMENTS, DESKS } from '../public/js/config.js';
import { demoBars } from '../public/js/data.js';
import { makeCtx, runDesks, deskStats, scoreAll, shotCalls } from '../public/js/engine.js';

const settings = { sessions: DEFAULT_SESSIONS, instruments: INSTRUMENTS.map(i => i.sym) };
const now = Date.parse(process.argv[2] || '2026-12-10T17:00:00Z');
const ctxs = {};
for (const { sym } of INSTRUMENTS) ctxs[sym] = makeCtx(sym, demoBars(sym, '5m', now), demoBars(sym, '1d', now), settings);
const t0 = performance.now();
const sigs = shotCalls(scoreAll(runDesks(ctxs, settings)));
const ms = performance.now() - t0;
const st = deskStats(sigs);
let bad = 0;
for (const d of DESKS) {
  const x = st[d.id];
  console.log(d.id.padEnd(8), 'signals', String(x.n).padStart(3), 'resolved', String(x.res).padStart(3), 'win%', x.wr == null ? '—' : (x.wr * 100).toFixed(0), 'avgR', x.avg == null ? '—' : x.avg.toFixed(2));
}
for (const s of sigs) {
  if (s.zPath) continue;
  const L = s.dir === 'long' ? 1 : -1;
  if (!(L * (s.entry - s.stop) > 0) || !(L * (s.tp1 - s.entry) > 0)) { bad++; if (bad < 6) console.log('BAD levels', s.desk, s.sym, s.dir, s.entry, s.stop, s.tp1); }
}
console.log('VP calls', sigs.filter(s => s.vp).length, 'Shot Caller calls', sigs.filter(s => s.sc).length);
console.log(`total ${sigs.length} signals in ${ms.toFixed(0)} ms, bad level sets: ${bad}`);
console.log('sample:', JSON.stringify({ ...sigs.find(s => s.desk === 'aplus') , zPath: undefined }, null, 0));
process.exit(bad ? 1 : 0);
