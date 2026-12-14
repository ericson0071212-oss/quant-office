// Real-time CME data through Databento (paid). Used instead of Yahoo when the server has
// DATA_PROVIDER=databento and DATABENTO_API_KEY set. Same {bars:[[t,o,h,l,c,v]]} shape as Yahoo.
const ROOT = { NQ: 'NQ', ES: 'ES', YM: 'YM', RTY: 'RTY', GC: 'GC', SI: 'SI', CL: 'CL', HG: 'HG' };
export const databentoEnabled = () => process.env.DATA_PROVIDER === 'databento' && !!process.env.DATABENTO_API_KEY;

async function getRange(sym, schema, startMs) {
  const qs = new URLSearchParams({ dataset: 'GLBX.MDP3', symbols: `${ROOT[sym]}.c.0`, stype_in: 'continuous', schema, start: new Date(startMs).toISOString(), encoding: 'json', pretty_px: 'true', pretty_ts: 'true' });
  const auth = Buffer.from(process.env.DATABENTO_API_KEY + ':').toString('base64');
  const r = await fetch(`https://hist.databento.com/v0/timeseries.get_range?${qs}`, { headers: { Authorization: `Basic ${auth}` } });
  if (!r.ok) throw Object.assign(new Error(`Databento HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`), { status: 502 });
  return (await r.text()).split('\n').filter(Boolean).map(l => JSON.parse(l));
}
export async function databentoBars(sym, interval) {
  if (!ROOT[sym]) throw Object.assign(new Error('Unknown symbol'), { status: 400 });
  const now = Date.now();
  if (interval === '1d') {
    const rows = await getRange(sym, 'ohlcv-1d', now - 190 * 86400e3);
    return { sym, interval, source: 'databento', delay: 0, bars: rows.map(x => [Date.parse(x.hd.ts_event), +x.open, +x.high, +x.low, +x.close, +x.volume]) };
  }
  const rows = await getRange(sym, 'ohlcv-1m', now - 5 * 86400e3);
  const step = interval === '1m' ? 60e3 : 300e3, bars = [];
  for (const x of rows) {
    const t = Math.floor(Date.parse(x.hd.ts_event) / step) * step, o = +x.open, h = +x.high, l = +x.low, c = +x.close, v = +x.volume;
    const p = bars.at(-1);
    if (p && p[0] === t) { p[2] = Math.max(p[2], h); p[3] = Math.min(p[3], l); p[4] = c; p[5] += v; } else bars.push([t, o, h, l, c, v]);
  }
  return { sym, interval, source: 'databento', delay: 0, price: bars.at(-1)?.[4], bars };
}
