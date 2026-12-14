// Vercel serverless function: POST /api/ask {question, context} → {answer}. 501 when no API key is set.
import { ask, askEnabled } from '../lib/ask.js';

export default async function handler(req, res) {
  if (req.method === 'GET') return res.status(200).json({ enabled: askEnabled() });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    res.status(200).json(await ask(body));
  } catch (e) {
    res.status(e.status || 502).json({ error: String(e.message || e) });
  }
}
