// Economic calendar proxy: the Forex Factory weekly JSON feed (free, no key).
// The feed throttles heavy use, so results are cached for 30 minutes.
let cache = null;
export async function getCalendar() {
  if (cache && Date.now() - cache.at < 30 * 60e3) return cache.body;
  const urls = ['https://nfs.faireconomy.media/ff_calendar_thisweek.json'];
  let events = [], err = null;
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; QuantOffice/1.0)', Accept: 'application/json' } });
      if (!r.ok) throw new Error(`calendar HTTP ${r.status}`);
      const j = await r.json();
      if (Array.isArray(j)) events = events.concat(j.filter(e => e && e.country === 'USD').map(({ title, country, date, impact, forecast, previous }) => ({ title, country, date, impact, forecast, previous })));
    } catch (e) { err = e; }
  }
  if (!events.length && err) { if (cache) return cache.body; throw err; }
  const body = { source: 'forexfactory', events };
  cache = { at: Date.now(), body };
  return body;
}
