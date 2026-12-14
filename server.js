// Local / self-hosted server: serves the site and the /api/bars data proxy.
// Run: node server.js  (Node 18+), then open http://localhost:3000
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize as norm } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from './lib/yahoo.js';
import { getCalendar } from './lib/calendar.js';
import { ask, askEnabled } from './lib/ask.js';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const port = process.env.PORT || 3000;

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/ask') {
    if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ enabled: askEnabled() })); }
    let raw = ''; for await (const ch of req) raw += ch;
    try { const body = await ask(JSON.parse(raw || '{}')); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); }
    catch (e) { res.writeHead(e.status || 502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: String(e.message || e) })); }
    return;
  }
  if (url.pathname === '/api/calendar') {
    try { const body = await getCalendar(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); }
    catch (e) { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: String(e.message || e) })); }
    return;
  }
  if (url.pathname === '/api/bars') {
    try {
      const body = await handle(Object.fromEntries(url.searchParams));
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=15' });
      res.end(JSON.stringify(body));
    } catch (e) {
      res.writeHead(e.status || 502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: String(e.message || e) }));
    }
    return;
  }
  let p = norm(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  const file = join(root, p);
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
}).listen(port, () => console.log(`Quant Office running at http://localhost:${port}`));
