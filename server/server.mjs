// Online authoritative server entry: one port serves HTTP (dist/) + WebSocket (/ws and /).
// Run: node server/server.mjs  (PORT env sets the port, default 8081; DF_FAST=1 speeds up turns for simulations)
// Module map: config.mjs (constants) · static.mjs (HTTP files) · protocol.mjs (WebSocket messages, lobby)
//   rooms.mjs (room registry) · room.mjs (Room: round loop, landing, cards) · ops.mjs (in-turn player ops)
//   trade.mjs (trade negotiation) · aiOps.mjs (AI end-of-turn ops) · serialize.mjs (state snapshot)
import http from 'node:http';
import { WebSocketServer } from 'ws';
import {
  FAST,
  MAX_CONNECTIONS,
  MAX_CONNS_PER_IP,
  MAX_PAYLOAD,
  MSG_RATE_MAX,
  MSG_RATE_WINDOW_MS,
  PORT,
  WS_HEARTBEAT_MS,
} from './config.mjs';
import { serveStatic } from './static.mjs';
import { onMessage, onClose } from './protocol.mjs';
import { destroyRoom, pruneIdleLobbies, rooms } from './rooms.mjs';

const server = http.createServer(serveStatic);
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_PAYLOAD,
  perMessageDeflate: false,
});
const connsByIp = new Map();
let shuttingDown = false;

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

server.on('upgrade', (req, socket, head) => {
  if (shuttingDown) {
    socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname !== '/ws' && urlObj.pathname !== '/') {
      socket.destroy();
      return;
    }
    const ip = getClientIp(req);
    const ipCount = connsByIp.get(ip) || 0;
    if (wss.clients.size >= MAX_CONNECTIONS || ipCount >= MAX_CONNS_PER_IP) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    socket.setNoDelay(true);
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws._ip = ip;
      connsByIp.set(ip, (connsByIp.get(ip) || 0) + 1);
      wss.emit('connection', ws, req);
    });
  } catch {
    socket.destroy();
  }
});

server.listen(PORT, () => {
  console.log(`[server] http + ws listening on :${PORT} (/ws & /)${FAST ? ' (FAST)' : ''}`);
});

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws._rateCount = 0;
  ws._rateReset = Date.now() + MSG_RATE_WINDOW_MS;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    // Fast-path ping/pong: respond immediately without rate-limit penalty
    if ((msg.t || msg.type) === 'ping') {
      if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'pong', ts: Number(msg.ts) || 0 }));
      return;
    }
    const now = Date.now();
    if (now >= ws._rateReset) {
      ws._rateCount = 0;
      ws._rateReset = now + MSG_RATE_WINDOW_MS;
    }
    if (++ws._rateCount > MSG_RATE_MAX) {
      if (ws._rateCount > MSG_RATE_MAX * 3) {
        try { ws.close(1008, 'Rate limit exceeded'); } catch { /* ignore */ }
      }
      return;
    }
    try { onMessage(ws, msg); } catch (err) { console.error('onMessage error:', err); }
  });

  ws.on('close', () => {
    const ip = ws._ip;
    if (ip) {
      const next = (connsByIp.get(ip) || 1) - 1;
      if (next <= 0) connsByIp.delete(ip);
      else connsByIp.set(ip, next);
    }
    onClose(ws);
  });
  ws.on('error', () => { /* close 事件会随后到来 */ });
});

// Dead-peer heartbeat + idle lobby reaper
const heartbeatTimer = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* ignore */ }
  }
  pruneIdleLobbies();
}, WS_HEARTBEAT_MS);
heartbeatTimer.unref();

// Graceful shutdown for Docker/Kubernetes SIGTERM & local SIGINT
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] received ${signal}, shutting down gracefully...`);
  clearInterval(heartbeatTimer);
  for (const code of [...rooms.keys()]) destroyRoom(code);
  for (const ws of wss.clients) {
    try { ws.close(1001, 'Server shutting down'); } catch { /* ignore */ }
  }
  wss.close();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

