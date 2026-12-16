// Server constants: paths, port, speed flags, timeouts, seat limits, stamina rules.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DIST_DIR = path.resolve(__dirname, '..', 'dist');

export const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

export const PORT = Number(process.env.PORT || 8081);

export const FAST = !!process.env.DF_FAST;

export const SPEED = FAST ? 4 : 1;

export const ASK_TIMEOUT = 60_000;

export const DEFAULT_MAX_SEATS = 8;

export const HARD_MAX_SEATS = 8;

export const STAMINA_CARD = 5;

export const STAMINA_BANK = 5;

export const STAMINA_STOCK = 5;

export const STAMINA_COMPANY = 5;

export const STAMINA_BLACKMARKET = 5;

export const STAMINA_DRAW = 5;

export const STAMINA_INVEST = 5;

export const STAMINA_MORTGAGE = 5;

export const STAMINA_SELLHOUSE = 5;

export const delay = (ms) => new Promise(r => setTimeout(r, ms));

export const ownable = (t) => !!t && ['property', 'railroad', 'utility'].includes(t.type);

export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// Security & resource limits
export const MAX_PAYLOAD = 32 * 1024;          // 32 KiB max WebSocket message size
export const MAX_ROOMS = 100;                  // Max concurrent rooms in memory
export const MAX_CONNECTIONS = 500;            // Max total concurrent WebSocket connections
export const MAX_CONNS_PER_IP = 20;            // Max concurrent WebSocket connections per IP
export const WS_HEARTBEAT_MS = 30_000;         // Dead-peer ping/pong interval
export const LOBBY_IDLE_TTL_MS = 30 * 60_000;  // Expire unstarted idle lobbies after 30 min
export const MSG_RATE_WINDOW_MS = 1000;        // Per-socket message rate window
export const MSG_RATE_MAX = 30;                // Max messages per socket per window
export const CHAT_COOLDOWN_MS = 500;           // Minimum interval between chat messages
export const EMPTY_MATCH_GRACE_MS = FAST ? 10_000 : 2 * 60_000; // Keep empty started match alive for rejoin
export const EMPTY_LOBBY_GRACE_MS = FAST ? 5_000 : 30_000;      // Keep empty lobby alive briefly for refresh
