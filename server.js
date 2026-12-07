/**
 * Abu Ali Studio — zero-dependency static server.
 *
 * Serves the studio SPA from /public and exposes two tiny JSON endpoints:
 *   GET /api/health  → liveness probe
 *   GET /api/config  → optional bootstrap config (Supabase URL + publishable key)
 *                      read from data/config.json (git-ignored).
 *
 * All AI / Supabase / GitHub / Pollinations calls happen directly from the
 * browser (each of those APIs supports CORS), so this server never needs
 * outbound internet access and never sees your secret API keys.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, fs.existsSync(path.join(__dirname, 'dist/index.html')) ? 'dist' : 'public');
const CONFIG_FILE = path.join(__dirname, 'data', 'config.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readBootstrapConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    // Only ever expose non-secret bootstrap fields.
    return {
      supabaseUrl: typeof raw.supabaseUrl === 'string' ? raw.supabaseUrl : '',
      supabaseKey: typeof raw.supabaseKey === 'string' ? raw.supabaseKey : '',
      studioName: typeof raw.studioName === 'string' ? raw.studioName : '',
    };
  } catch {
    return { supabaseUrl: '', supabaseKey: '', studioName: '' };
  }
}

function serveStatic(req, res, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    res.writeHead(400); res.end('Bad request'); return;
  }
  if (decoded.includes('\0')) { res.writeHead(400); res.end('Bad request'); return; }

  let filePath = path.normalize(path.join(PUBLIC_DIR, decoded));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }

  let stat = null;
  try { stat = fs.statSync(filePath); } catch { /* fall through */ }
  if (stat && stat.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    try { stat = fs.statSync(filePath); } catch { stat = null; }
  }
  if (!stat) {
    // SPA fallback for extension-less routes; real 404 for missing assets.
    if (!path.extname(decoded)) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
      try { stat = fs.statSync(filePath); } catch { stat = null; }
    }
    if (!stat) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  }

  const ext = path.extname(filePath).toLowerCase();
  const isVendor = decoded.startsWith('/vendor/');
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': isVendor ? 'public, max-age=86400' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => { try { res.destroy(); } catch { /* noop */ } });
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname === '/api/health') {
    return sendJSON(res, 200, { ok: true, name: 'abu-ali-studio', version: '1.0.0', time: new Date().toISOString() });
  }
  if (u.pathname === '/api/config') {
    return sendJSON(res, 200, readBootstrapConfig());
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain' }); res.end('Method not allowed'); return;
  }
  serveStatic(req, res, u.pathname === '/' ? '/index.html' : u.pathname);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[abu-ali-studio] Port ${PORT} is already in use. Set PORT=xxxx and retry.`);
  } else {
    console.error('[abu-ali-studio] Server error:', err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`[abu-ali-studio] Personal AI Studio running at http://${HOST}:${PORT}`);
});
