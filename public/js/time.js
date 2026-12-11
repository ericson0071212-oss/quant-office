// New York clock helpers. Everything in the app runs on New York time.
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short',
});
const cache = new Map();
export function ny(t) {
  const k = Math.floor(t / 60000);
  let v = cache.get(k);
  if (v) return v;
  const p = {};
  for (const x of fmt.formatToParts(new Date(k * 60000))) p[x.type] = x.value;
  const hh = +p.hour, mm = +p.minute;
  v = { date: `${p.year}-${p.month}-${p.day}`, hh, mm, min: hh * 60 + mm, dow: p.weekday };
  if (cache.size > 50000) cache.clear();
  cache.set(k, v);
  return v;
}
export const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
// CME trading day starts at 18:00 New York: bars after 18:00 belong to the next date.
export function tradingDay(t) { return ny(t + 6 * 3600e3).date; }
export function inWin(min, start, end) {
  const a = toMin(start), b = toMin(end);
  return a <= b ? min >= a && min < b : min >= a || min < b;
}
export function sessionAt(t, sessions) {
  const m = ny(t).min;
  return sessions.find(s => inWin(m, s.start, s.end)) || null;
}
export const hhmm = t => { const n = ny(t); return `${String(n.hh).padStart(2, '0')}:${String(n.mm).padStart(2, '0')}`; };
export function marketOpen(t) {
  // CME Globex: Sun 18:00 – Fri 17:00 NY, daily halt 17:00–18:00.
  const n = ny(t);
  if (n.dow === 'Sat') return false;
  if (n.dow === 'Sun') return n.min >= 18 * 60;
  if (n.dow === 'Fri') return n.min < 17 * 60;
  return !(n.min >= 17 * 60 && n.min < 18 * 60);
}
