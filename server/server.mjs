// Online authoritative server entry: one port serves HTTP (dist/) + WebSocket (/ws and /).
// Run: node server/server.mjs  (PORT env sets the port, default 8081; DF_FAST=1 speeds up turns for simulations)
// Module map: config.mjs (constants) · static.mjs (HTTP files) · protocol.mjs (WebSocket messages, lobby)
//   rooms.mjs (room registry) · room.mjs (Room: round loop, landing, cards) · ops.mjs (in-turn player ops)
//   trade.mjs (trade negotiation) · aiOps.mjs (AI end-of-turn ops) · serialize.mjs (state snapshot)
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { PORT, FAST } from './config.mjs';
import { serveStatic } from './static.mjs';
import { onMessage, onClose } from './protocol.mjs';

const server = http.createServer(serveStatic);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname !== '/ws' && urlObj.pathname !== '/') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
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
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    try { onMessage(ws, msg); } catch (err) { console.error('onMessage error:', err); }
  });
  ws.on('close', () => onClose(ws));
  ws.on('error', () => { /* close 事件会随后到来 */ });
});

