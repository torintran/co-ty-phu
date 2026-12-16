// Room registry: room codes, creation/destruction, freeing seats.
import { CODE_CHARS, DEFAULT_MAX_SEATS, LOBBY_IDLE_TTL_MS } from './config.mjs';
import { cryptoRandomInt } from '../src/core/rng.js';
export const rooms = new Map();

export class RoomDestroyedError extends Error {
  constructor() {
    super('Room destroyed');
    this.name = 'RoomDestroyedError';
  }
}

export function makeCode() {
  for (let tries = 0; tries < 50; tries++) {
    const c = Array.from({ length: 4 }, () => CODE_CHARS[cryptoRandomInt(0, CODE_CHARS.length - 1)]).join('');
    if (!rooms.has(c)) return c;
  }
  return Array.from({ length: 6 }, () => CODE_CHARS[cryptoRandomInt(0, CODE_CHARS.length - 1)]).join('');
}

export function destroyRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  room.destroyed = true;
  if (room._destroyTimer) {
    clearTimeout(room._destroyTimer);
    room._destroyTimer = null;
  }
  if (room._emptyTimer) {
    clearTimeout(room._emptyTimer);
    room._emptyTimer = null;
  }
  const err = new RoomDestroyedError();
  for (const e of room.pending.values()) {
    clearTimeout(e.timer);
    if (e.reject) e.reject(err);
    else if (e.resolve) e.resolve(e.def);
  }
  room.pending.clear();
  if (room._sleeps) {
    for (const cancel of room._sleeps) cancel(err);
    room._sleeps.clear();
  }
  for (const ws of room.conns.values()) {
    ws._room = null;
    try { ws.close(1001, 'Room closed'); } catch { /* ignore */ }
  }
  room.conns.clear();
  rooms.delete(code);
  console.log(`[room ${code}] destroyed`);
}

export function pruneIdleLobbies(now = Date.now()) {
  for (const [code, room] of rooms) {
    if (!room.started && now - (room.lastActivity || 0) > LOBBY_IDLE_TTL_MS) {
      console.log(`[room ${code}] expired (idle lobby)`);
      destroyRoom(code);
    }
  }
}

export function freeSeat(room) {
  const cap = room.maxSeats || DEFAULT_MAX_SEATS;
  for (let i = 0; i < cap; i++) if (!room.slots.some(s => s.seat === i)) return i;
  return -1;
}
