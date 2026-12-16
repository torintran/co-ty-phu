// HTTP handler: GET /health and static files from dist/ (SPA fallback).
import path from 'node:path';
import fs from 'node:fs';
import { DIST_DIR, MIME_TYPES } from './config.mjs';
import { rooms } from './rooms.mjs';

const DIST_PREFIX = DIST_DIR.endsWith(path.sep) ? DIST_DIR : DIST_DIR + path.sep;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

// ---------- 单端口 HTTP (dist/) + WebSocket (/ws & /) ----------
export function serveStatic(req, res) {
  let pathname;
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    pathname = decodeURIComponent(urlObj.pathname);
  } catch {
    res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (pathname === '/health') {
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(DIST_DIR, relPath);
  if (filePath !== DIST_DIR && !filePath.startsWith(DIST_PREFIX)) {
    res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const sendFile = (target) => {
    const ext = path.extname(target).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = { ...SECURITY_HEADERS, 'Content-Type': mime };
    if (target.includes(`${path.sep}assets${path.sep}`)) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    } else if (ext === '.html') {
      headers['Cache-Control'] = 'no-cache';
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = fs.createReadStream(target);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end();
    });
    stream.pipe(res);
  };

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) {
      sendFile(filePath);
      return;
    }
    // SPA fallback to dist/index.html for routes without a file extension
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (!path.extname(pathname) && fs.existsSync(indexHtml)) {
      sendFile(indexHtml);
      return;
    }
    res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });
}
