import { databentoEnabled, databentoBars } from './databento.js';
// Server-side proxy for Yahoo Finance chart data (futures only).
// Browsers can't call Yahoo directly (no CORS), so the site asks /api/bars.

export const SYMBOLS = {
  NQ: 'NQ=F', ES: 'ES=F', YM: 'YM=F', RTY: 'RTY=F',
  GC: 'GC=F', SI: 'SI=F', CL: 'CL=F', HG: 'HG=F',
  // context only (cross-asset tape, implied vol): not traded by the desks
  DXY: 'DX-Y.NYB', TNX: '^TNX', VIX: '^VIX', VXN: '^VXN', VIX3M: '^VIX3M',
};
const INTERVALS = { '1m': '5d', '5m': '5d', '15m': '1mo', '1d': '6mo' };

const cache = new Map(); // key -> {at, body}
const TTL = { '1m': 20e3, '5m': 25e3, '15m': 60e3, '1d': 15 * 60e3 };

async function fetchYahoo(ticker, interval, range) {
  const qs = `interval=${interval}&range=${range}&includePrePost=true`;
  let lastErr;
  for (const host of ['query1', 'query2']) {
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?${qs}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; QuantOffice/1.0)', Accept: 'application/json' },
      });
      if (!r.ok) throw new Error(`Yahoo ${host} HTTP ${r.status}`);
      return await r.json();
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

export function normalize(json, interval = '5m') {
  const step = { '1m': 60, '5m': 300, '15m': 900 }[interval];
  const res = json?.chart?.result?.[0];
  if (!res) throw new Error(json?.chart?.error?.description || 'No data');
  const ts = res.timestamp || [];
  const q = res.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if ([o, h, l, c].some(v => v == null || !isFinite(v))) continue;
    const v = q.volume?.[i] || 0;
    // Yahoo appends a live tick with an off-grid timestamp: fold it into its 5-min bar.
    const t = (step ? Math.floor(ts[i] / step) * step : ts[i]) * 1000;
    const prev = bars[bars.length - 1];
    if (prev && prev[0] === t) { prev[2] = Math.max(prev[2], h); prev[3] = Math.min(prev[3], l); prev[4] = c; prev[5] = Math.max(prev[5], v); continue; }
    bars.push([t, o, h, l, c, v]);
  }
  const m = res.meta || {};
  return { price: m.regularMarketPrice, prevClose: m.chartPreviousClose, delay: m.exchangeDataDelayedBy ?? null, bars };
}

export async function getBars(sym, interval) {
  const ticker = SYMBOLS[sym];
  if (!ticker) throw Object.assign(new Error('Unknown symbol'), { status: 400 });
  const range = INTERVALS[interval];
  if (!range) throw Object.assign(new Error('Unknown interval'), { status: 400 });
  const key = sym + interval;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL[interval]) return hit.body;
  const body = { sym, interval, source: 'yahoo', ...normalize(await fetchYahoo(ticker, interval, range), interval) };
  cache.set(key, { at: Date.now(), body });
  return body;
}

export async function handle(query) {
  const sym = String(query.sym || '').toUpperCase();
  const interval = String(query.interval || '5m');
  if (databentoEnabled() && !['DXY', 'TNX', 'VIX', 'VXN', 'VIX3M'].includes(sym)) {
    try { return await databentoBars(sym, interval); }
    catch (e) { const y = await getBars(sym, interval); return { ...y, source: 'yahoo', note: 'Databento failed: ' + e.message }; }
  }
  return getBars(sym, interval);
}
