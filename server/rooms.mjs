// Room registry: room codes, creation/destruction, freeing seats.
import { CODE_CHARS, DEFAULT_MAX_SEATS } from './config.mjs';
export const rooms = new Map();

export function makeCode() {
  for (let tries = 0; tries < 50; tries++) {
    const c = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    if (!rooms.has(c)) return c;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

export function destroyRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  if (room._roundTimerHandle) clearTimeout(room._roundTimerHandle);
  for (const e of room.pending.values()) clearTimeout(e.timer);
  for (const ws of room.conns.values()) { try { ws.close(); } catch { /* 忽略 */ } }
  rooms.delete(code);
  console.log(`[room ${code}] destroyed`);
}

export function freeSeat(room) {
  const cap = room.maxSeats || DEFAULT_MAX_SEATS;
  for (let i = 0; i < cap; i++) if (!room.slots.some(s => s.seat === i)) return i;
  return -1;
}
