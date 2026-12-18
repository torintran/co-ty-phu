// HTTP handler: GET /health and static files from dist/ (SPA fallback).
// Files are sent with a Content-Length and honour byte ranges (206). Chrome cannot seek or
// `loop` an <audio> element when the server ignores Range, which made the BGM stop after one play.
// Text files are compressed once (brotli or gzip) and kept in memory.
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { DIST_DIR, MIME_TYPES } from './config.mjs';
import { rooms } from './rooms.mjs';

const DIST_PREFIX = DIST_DIR.endsWith(path.sep) ? DIST_DIR : DIST_DIR + path.sep;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.gltf', '.txt', '.md']);
const COMPRESS_MIN_BYTES = 1024;
const COMPRESS_MAX_BYTES = 8 * 1024 * 1024;
const COMPRESSED_CACHE_MAX = 200;
// `${file}|${mtimeMs}|${encoding}` -> Buffer
const compressedCache = new Map();

function etagOf(stat) {
  return `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
}

function cacheControlFor(target, ext) {
  if (target.includes(`${path.sep}assets${path.sep}`)) return 'public, max-age=31536000, immutable';
  if (ext === '.html') return 'no-cache';
  // Unhashed files from public/ (audio, models, card art): keep a day, then revalidate by ETag.
  return 'public, max-age=86400';
}

function pickEncoding(req) {
  const ae = String(req.headers['accept-encoding'] || '');
  if (/\bbr\b/.test(ae)) return 'br';
  if (/\bgzip\b/.test(ae)) return 'gzip';
  return null;
}

const brotliAsync = promisify(zlib.brotliCompress);
const gzipAsync = promisify(zlib.gzip);
const compressing = new Map();

// Compression runs on libuv's thread pool, never on the event loop, so the first
// visitor after a restart can't stall every running game (sync brotli of the
// three.js bundle alone takes ~50 ms, more on a CPU-limited pod).
function getCompressed(target, stat, encoding) {
  const key = `${target}|${stat.mtimeMs}|${encoding}`;
  const hit = compressedCache.get(key);
  if (hit) return Promise.resolve(hit);
  let job = compressing.get(key);
  if (job) return job;
  job = fs.promises.readFile(target)
    .then(raw => (encoding === 'br'
      ? brotliAsync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } })
      : gzipAsync(raw, { level: 9 })))
    .then(buf => {
      if (compressedCache.size >= COMPRESSED_CACHE_MAX) {
        compressedCache.delete(compressedCache.keys().next().value);
      }
      compressedCache.set(key, buf);
      return buf;
    })
    .finally(() => compressing.delete(key));
  compressing.set(key, job);
  return job;
}

/** Parse one "bytes=a-b" range. Returns {start,end}, 'invalid' (416) or null (send whole file). */
export function parseRange(header, size) {
  if (!header || typeof header !== 'string') return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null; // multi-range or other unit
  let start;
  let end;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (suffix === 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return 'invalid';
  return { start, end };
}

function notFound(res) {
  res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
}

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

  const fail = () => {
    if (!res.headersSent) {
      res.writeHead(500, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end();
  };

  const sendFile = (target, stat) => {
    const ext = path.extname(target).toLowerCase();
    const etag = etagOf(stat);
    const headers = {
      ...SECURITY_HEADERS,
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': cacheControlFor(target, ext),
      ETag: etag,
      'Last-Modified': new Date(stat.mtimeMs).toUTCString(),
    };

    const inm = req.headers['if-none-match'];
    if (inm && inm.split(',').some((t) => t.trim() === etag || t.trim() === '*')) {
      res.writeHead(304, headers);
      res.end();
      return;
    }

    const compressible = COMPRESSIBLE.has(ext);
    if (compressible) headers.Vary = 'Accept-Encoding';
    const encoding = compressible && stat.size >= COMPRESS_MIN_BYTES && stat.size <= COMPRESS_MAX_BYTES
      ? pickEncoding(req) : null;
    if (encoding) {
      getCompressed(target, stat, encoding).then((body) => {
        if (res.destroyed) return;
        headers['Content-Encoding'] = encoding;
        headers['Content-Length'] = body.length;
        res.writeHead(200, headers);
        res.end(req.method === 'HEAD' ? undefined : body);
      }, fail);
      return;
    }

    headers['Accept-Ranges'] = 'bytes';
    let range = parseRange(req.headers.range, stat.size);
    const ifRange = req.headers['if-range'];
    if (range && ifRange && ifRange !== etag) range = null; // file changed since: send it whole
    if (range === 'invalid') {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }
    let start = 0;
    let end = stat.size - 1;
    if (range) {
      ({ start, end } = range);
      headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    }
    headers['Content-Length'] = stat.size === 0 ? 0 : end - start + 1;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD' || stat.size === 0) { res.end(); return; }
    const stream = fs.createReadStream(target, { start, end });
    stream.on('error', fail);
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  };

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) {
      sendFile(filePath, stat);
      return;
    }
    // SPA fallback to dist/index.html for routes without a file extension
    if (path.extname(pathname)) { notFound(res); return; }
    const indexHtml = path.join(DIST_DIR, 'index.html');
    fs.stat(indexHtml, (err2, st2) => {
      if (!err2 && st2.isFile()) sendFile(indexHtml, st2);
      else notFound(res);
    });
  });
}
