// Market data: live bars from /api/bars, or a clearly-labelled simulated feed.
import { INSTRUMENTS, INSTR } from './config.js';
import { marketOpen } from './time.js';

const toBars = rows => rows.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));

export async function fetchLive(sym, interval) {
  const r = await fetch(`/api/bars?sym=${sym}&interval=${interval}`, { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.bars) throw new Error(j.error || `HTTP ${r.status}`);
  return { bars: toBars(j.bars), delay: j.delay, price: j.price };
}

// ---------- Simulated feed (demo mode) ----------
// Deterministic per timestamp, so reloading shows the same history.
function rnd(seed) { let h = 2166136261 ^ seed; h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function gauss(seed) { const u = Math.max(rnd(seed), 1e-9), v = rnd(seed * 7 + 3); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const BASE = { NQ: 25800, ES: 7030, YM: 49100, RTY: 2650, GC: 3680, SI: 42.8, CL: 80.9, HG: 5.49 };
const VOL = { NQ: 0.0011, ES: 0.0008, YM: 0.0007, RTY: 0.0012, GC: 0.0007, SI: 0.0013, CL: 0.0014, HG: 0.001 };
const GROUP = { NQ: 1, ES: 1, YM: 1, RTY: 1, GC: 2, SI: 2, CL: 3, HG: 4 };
function sessionBoost(t) {
  const d = new Date(t), m = (d.getUTCHours() * 60 + d.getUTCMinutes() + 24 * 60 - 300) % (24 * 60); // approx NY
  if (m >= 570 && m < 660) return 2.2; if (m >= 180 && m < 300) return 1.6; if (m >= 1200 && m < 1320) return 1.3; return 0.8;
}
export function demoBars(sym, interval, now = Date.now()) {
  const step = interval === '1d' ? 86400e3 : interval === '1m' ? 60e3 : 5 * 60e3;
  const n = interval === '1d' ? 130 : interval === '1m' ? 2 * 1440 : 5 * 288;
  const end = Math.floor(now / step) * step;
  const out = [];
  let p = BASE[sym], drift = 0;
  const si = INSTRUMENTS.findIndex(x => x.sym === sym) + 1, tick = INSTR[sym].tick;
  const round = x => Math.round(x / tick) * tick;
  for (let k = n; k >= 0; k--) {
    const t = end - k * step;
    if (interval !== '1d' && !marketOpen(t)) continue;
    const slot = Math.floor(t / step);
    const vol = VOL[sym] * (interval === '1d' ? 12 : sessionBoost(t)) * (interval === '1m' ? 0.45 : 1);
    if (slot % 48 === 0) drift = (rnd(slot * 31 + GROUP[sym]) - 0.5) * 0.6; // regime shifts give trends
    const common = gauss(slot * 13 + GROUP[sym] * 1000), own = gauss(slot * 17 + si * 7919);
    const ret = vol * (0.8 * common + 0.6 * own + drift);
    const o = p, c = p * (1 + ret);
    const w1 = Math.abs(gauss(slot * 19 + si)) * vol * p * 0.5, w2 = Math.abs(gauss(slot * 23 + si)) * vol * p * 0.5;
    out.push({ t, o: round(o), h: round(Math.max(o, c) + w1), l: round(Math.min(o, c) - w2), c: round(c), v: Math.round(1000 * sessionBoost(t) * (1 + rnd(slot + si))) });
    p = c;
  }
  // make the most recent bar "in progress"
  if (out.length && interval !== '1d') {
    const last = out[out.length - 1], frac = (now - last.t) / step;
    const c = last.o + (last.c - last.o) * Math.min(frac * 1.3, 1);
    last.c = round(c); last.h = Math.max(last.h, last.c); last.l = Math.min(last.l, last.c);
  }
  return out;
}
