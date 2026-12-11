// Vercel serverless function: GET /api/bars?sym=NQ&interval=5m
import { handle } from '../lib/yahoo.js';

export default async function handler(req, res) {
  try {
    const body = await handle(req.query || {});
    res.setHeader('Cache-Control', 's-maxage=25, stale-while-revalidate=30');
    res.status(200).json(body);
  } catch (e) {
    res.status(e.status || 502).json({ error: String(e.message || e) });
  }
}
