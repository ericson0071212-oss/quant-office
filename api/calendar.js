// Vercel serverless function: GET /api/calendar → this week's USD events.
import { getCalendar } from '../lib/calendar.js';

export default async function handler(req, res) {
  try {
    const body = await getCalendar();
    res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');
    res.status(200).json(body);
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) });
  }
}
