// WebSocket message handling: lobby (create/join/ready/start), reconnect, in-game input, disconnect.
import crypto from 'node:crypto';
import { destroyRoom, freeSeat, makeCode, rooms } from './rooms.mjs';
import { getGameMode, getMap } from '../src/maps/registry.js';
import { tr } from '../src/i18n/index.js';
import { PERSONAS } from '../src/llm/ai.js';
import { Room } from './room.mjs';
import { CHAT_COOLDOWN_MS, DEFAULT_MAX_SEATS, EMPTY_LOBBY_GRACE_MS, EMPTY_MATCH_GRACE_MS, HARD_MAX_SEATS, MAX_ROOMS } from './config.mjs';
import { handleOp } from './ops.mjs';
import { runTrade } from './trade.mjs';

const TOKEN_COUNT = 8;

/** Sanitize player-supplied display names: trim, strip HTML/control chars, cap at 12 chars. */
function sanitizeName(raw, fallback = '') {
  const cleaned = String(raw ?? '')
    .replace(/[<>&"'`]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 12);
  return cleaned || fallback;
}

function safeSend(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

/** Pick a preferred token (0..7) if free, else the lowest unused token in the room. */
function pickFreeToken(room, preferred = null) {
  const used = new Set(room.slots.map((s) => s.tokenIdx));
  if (Number.isInteger(preferred) && preferred >= 0 && preferred < TOKEN_COUNT && !used.has(preferred)) {
    return preferred;
  }
  for (let i = 0; i < TOKEN_COUNT; i++) {
    if (!used.has(i)) return i;
  }
  return 0;
}

export function onMessage(ws, msg) {
  const t = msg.t || msg.type;
  switch (t) {
    // ---------- Ping / Pong (RTT measurement) ----------
    case 'ping': {
      safeSend(ws, { t: 'pong', ts: Number(msg.ts) || 0 });
      break;
    }
    // ---------- 房间列表 ----------
    case 'listRooms': {
      const list = [];
      for (const [code, room] of rooms) {
        if (room.started) continue;
        const humans = room.slots.filter(s => !s.isAI).length;
        list.push({
          code,
          name: room.slots[0]?.name || '?',
          humans,
          seats: room.slots.length,
          maxSeats: room.maxSeats,
          mapId: room.mapId,
          mode: room.modeId,
        });
      }
      safeSend(ws, { t: 'roomList', list });
      break;
    }
    // ---------- 建房 / 加入 ----------
    case 'create': {
      if (ws._room) return;
      if (rooms.size >= MAX_ROOMS) {
        safeSend(ws, { t: 'error', msg: 'Server room capacity reached. Please try again later.' });
        return;
      }
      const code = makeCode();
      const room = new Room(code);
      if (msg.mapId) room.mapId = getMap(msg.mapId).id;
      if (msg.mode) room.modeId = getGameMode(msg.mode).id;
      if (msg.maxSeats) room.maxSeats = Math.max(2, Math.min(HARD_MAX_SEATS, Number(msg.maxSeats) || DEFAULT_MAX_SEATS));
      const name = sanitizeName(msg.name, tr('common.player'));
      const sessionToken = crypto.randomUUID();
      const tokenIdx = pickFreeToken(room, msg.tokenIdx != null ? Number(msg.tokenIdx) : null);
      room.slots.push({ seat: 0, name, isAI: false, ready: true, tokenIdx, sessionToken });
      room.conns.set(0, ws);
      ws._room = room;
      ws._seat = 0;
      rooms.set(code, room);
      room.send(ws, {
        t: 'room',
        code,
        seat: 0,
        host: true,
        sessionToken,
        mapId: room.mapId,
        mode: room.modeId,
        maxSeats: room.maxSeats,
      });
      room.broadcastLobby();
      console.log(`[room ${code}] created by ${name} (map=${room.mapId}, mode=${room.modeId})`);
      break;
    }
    case 'join': {
      if (ws._room) return;
      const code = String(msg.code || '').toUpperCase();
      const room = rooms.get(code);
      const err = (m) => room ? room.send(ws, { t: 'error', msg: m }) : safeSend(ws, { t: 'error', msg: m });
      if (!room) return err(tr('server.protocol.roomNotFoundPleaseCheck'));
      room.lastActivity = Date.now();
      const name = sanitizeName(msg.name, tr('common.player'));
      const reqToken = typeof msg.sessionToken === 'string' && msg.sessionToken ? msg.sessionToken : null;

      // 对局中：优先 sessionToken 重连；未携带有效 token 时仅允许接管已断线/AI 托管的同名座位（并轮换新 token），严禁踢掉在线玩家
      if (room.started) {
        let matchedByToken = false;
        let slot = reqToken
          ? room.slots.find(s => !s.isAI && s.sessionToken === reqToken)
          : null;
        if (slot) {
          matchedByToken = true;
        } else {
          const nameLower = name.toLowerCase();
          slot = room.slots.find(s => !s.isAI && s.name.toLowerCase() === nameLower && (!room.conns.has(s.seat) || room.aiManaged.has(s.seat)));
          if (slot) {
            // Rotate a fresh sessionToken when reclaiming a disconnected/AI-managed seat by name
            slot.sessionToken = crypto.randomUUID();
          }
        }
        if (!slot) return err(tr('server.protocol.matchAlreadyStartedUseYour'));
        if (room._emptyTimer) {
          clearTimeout(room._emptyTimer);
          room._emptyTimer = null;
        }
        const seat = slot.seat;
        const old = room.conns.get(seat);
        if (old && old !== ws) {
          old._room = null;
          try { old.close(1000, 'Reconnected elsewhere'); } catch { /* */ }
        }
        room.conns.set(seat, ws);
        room.aiManaged.delete(seat);
        if (room.game?.players?.[seat]) room.game.players[seat].isAI = false;
        ws._room = room;
        ws._seat = seat;
        const roster = room.slots.map(s => ({
          seat: s.seat,
          name: s.name,
          isAI: s.isAI,
          tokenIdx: s.tokenIdx ?? (s.seat % 8),
        }));
        const beginPayload = {
          t: 'begin',
          mapId: room.mapId,
          mode: room.modeId,
          sessionToken: slot.sessionToken,
          state: room.snapshot({ includeKline: true }),
          yourSeat: seat,
          host: room.hostSeat,
          roster,
          rejoin: true,
        };
        room.send(ws, beginPayload);
        if (room._firstTurnState) {
          room.send(ws, { t: 'firstTurnStart', ...room._firstTurnState });
        }
        if (room.turnTimer) {
          room.send(ws, { t: 'turnTimer', ...room.turnTimer });
        }
        // 重放该座位正在等待的 ask (含 prompt 与 trade)
        for (const [reqId, e] of room.pending) {
          if (e.seat !== seat) continue;
          if (e.cat === 'prompt') {
            room.send(ws, { t: 'ask', reqId, kind: e.kind, ...(e.ctx || {}) });
          } else if (e.cat === 'trade' && e.ctx) {
            room.send(ws, { t: 'ask', reqId, kind: 'trade', ...e.ctx });
          }
        }
        room.log(tr('server.protocol.reconnected', { slotName: slot.name }), 'turn');
        room.update();
        break;
      }

      // 大厅内：若携带已存在的 sessionToken，恢复原座位
      if (reqToken) {
        const existing = room.slots.find(s => !s.isAI && s.sessionToken === reqToken);
        if (existing) {
          if (room._emptyTimer) {
            clearTimeout(room._emptyTimer);
            room._emptyTimer = null;
          }
          const old = room.conns.get(existing.seat);
          if (old && old !== ws) {
            old._room = null;
            try { old.close(1000, 'Reconnected elsewhere'); } catch { /* */ }
          }
          room.conns.set(existing.seat, ws);
          ws._room = room;
          ws._seat = existing.seat;
          room.send(ws, {
            t: 'room',
            code,
            seat: existing.seat,
            host: existing.seat === room.hostSeat,
            sessionToken: existing.sessionToken,
            mapId: room.mapId,
            mode: room.modeId,
            maxSeats: room.maxSeats,
          });
          room.broadcastLobby();
          break;
        }
      }

      if (room._emptyTimer) {
        clearTimeout(room._emptyTimer);
        room._emptyTimer = null;
      }
      if (room.slots.length >= room.maxSeats) return err(tr('server.protocol.roomIsFull'));
      const seat = freeSeat(room);
      const sessionToken = crypto.randomUUID();
      const tokenIdx = pickFreeToken(room, msg.tokenIdx != null ? Number(msg.tokenIdx) : null);
      room.slots.push({ seat, name, isAI: false, ready: false, tokenIdx, sessionToken });
      room.conns.set(seat, ws);
      ws._room = room;
      ws._seat = seat;
      room.send(ws, {
        t: 'room',
        code,
        seat,
        host: false,
        sessionToken,
        mapId: room.mapId,
        mode: room.modeId,
        maxSeats: room.maxSeats,
      });
      room.broadcastLobby();
      break;
    }

    // ---------- 大厅 ----------
    case 'setConfig': {
      const room = ws._room;
      if (!room || room.started || ws._seat !== room.hostSeat) return;
      if (msg.mapId) room.mapId = getMap(msg.mapId).id;
      if (msg.mode) room.modeId = getGameMode(msg.mode).id;
      if (msg.maxSeats != null) {
        const n = Math.max(room.slots.length, Math.min(HARD_MAX_SEATS, Number(msg.maxSeats) || DEFAULT_MAX_SEATS));
        room.maxSeats = Math.max(2, n);
      }
      room.broadcastLobby();
      break;
    }
    case 'ready': {
      const room = ws._room;
      if (!room || room.started) return;
      const slot = room.slots.find(s => s.seat === ws._seat);
      if (!slot) return;
      slot.ready = msg.ready != null ? !!msg.ready : !slot.ready;
      room.broadcastLobby();
      break;
    }
    case 'setToken': {
      const room = ws._room;
      if (!room || room.started) return;
      const slot = room.slots.find(s => s.seat === ws._seat);
      if (!slot) return;
      const idx = Number(msg.tokenIdx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= TOKEN_COUNT) return;
      const takenBy = room.slots.find(s => s.seat !== slot.seat && s.tokenIdx === idx);
      if (takenBy) {
        room.send(ws, { t: 'error', msg: tr('server.protocol.tokenAlreadyTaken', { name: takenBy.name }) });
        room.broadcastLobby();
        return;
      }
      slot.tokenIdx = idx;
      room.broadcastLobby();
      break;
    }
    case 'setName': {
      const room = ws._room;
      if (!room || room.started) return;
      room.lastActivity = Date.now();
      const slot = room.slots.find(s => s.seat === ws._seat);
      if (!slot) return;
      const nextName = sanitizeName(msg.name);
      if (!nextName) {
        room.send(ws, { t: 'error', msg: tr('server.protocol.nameRequired') });
        return;
      }
      const dup = room.slots.find(s => s.seat !== slot.seat && s.name.toLowerCase() === nextName.toLowerCase());
      if (dup) {
        room.send(ws, { t: 'error', msg: tr('server.protocol.nameAlreadyTaken') });
        return;
      }
      slot.name = nextName;
      room.broadcastLobby();
      break;
    }
    case 'kick': {
      const room = ws._room;
      if (!room || room.started || ws._seat !== room.hostSeat) return;
      const targetSeat = Number(msg.seat);
      if (!Number.isInteger(targetSeat) || targetSeat === room.hostSeat) return;
      const idx = room.slots.findIndex(s => s.seat === targetSeat);
      if (idx < 0) return;
      room.slots.splice(idx, 1);
      const targetWs = room.conns.get(targetSeat);
      if (targetWs) {
        room.send(targetWs, { t: 'kicked', msg: tr('server.protocol.youWereRemovedFromThe') });
        room.conns.delete(targetSeat);
        targetWs._room = null;
        try { targetWs.close(); } catch { /* */ }
      }
      room.broadcastLobby();
      break;
    }
    case 'addAI': {
      const room = ws._room;
      if (!room || room.started || ws._seat !== room.hostSeat) return;
      if (room.slots.length >= room.maxSeats) return room.send(ws, { t: 'error', msg: tr('server.protocol.maxPlayers', { roomMaxSeats: room.maxSeats }) });
      const seat = freeSeat(room);
      const used = new Set(room.slots.map(s => s.name));
      const persona = PERSONAS.find(p => !used.has(p.name)) || PERSONAS[seat % PERSONAS.length];
      room.slots.push({ seat, name: persona.name, isAI: true, ready: true, tokenIdx: pickFreeToken(room) });
      room.broadcastLobby();
      break;
    }
    case 'removeAI': {
      const room = ws._room;
      if (!room || room.started || ws._seat !== room.hostSeat) return;
      const idx = [...room.slots].reverse().findIndex(s => s.isAI);
      if (idx < 0) return;
      room.slots.splice(room.slots.length - 1 - idx, 1);
      room.broadcastLobby();
      break;
    }
    case 'start': {
      const room = ws._room;
      if (!room || room.started || ws._seat !== room.hostSeat) return;
      if (room.slots.length < 2) return room.send(ws, { t: 'error', msg: tr('server.protocol.atLeast2PlayersRequired') });
      room.start();
      break;
    }

    // ---------- 局内 ----------
    case 'resp': {
      ws._room?.resolvePrompt(ws._seat, msg.reqId, msg.value);
      break;
    }
    case 'firstTurnRoll': {
      const room = ws._room;
      if (!room?.started) return;
      const seat = ws._seat;
      if (room.activeSeat !== seat || room.turnPhase !== 'firstTurn') {
        room.send(ws, { t: 'error', msg: 'Not your turn to roll.' });
        return;
      }
      room.resolvePromptByKind(seat, 'firstTurnRoll', true);
      break;
    }
    case 'op': {
      const room = ws._room;
      if (room?.started) handleOp(room, ws._seat, msg);
      break;
    }
    case 'endTurn':
    case 'endRound': {
      const room = ws._room;
      if (!room?.started) return;
      const seat = ws._seat;
      if (room.activeSeat !== seat || room.turnPhase !== 'endTurn') {
        room.send(ws, { t: 'error', msg: 'Not your turn to end.' });
        return;
      }
      room.resolvePromptByKind(seat, 'endTurn', null);
      break;
    }
    case 'roll': {
      const room = ws._room;
      if (!room?.started) return;
      const seat = ws._seat;
      if (room.activeSeat !== seat || (room.turnPhase !== 'waitRoll' && room.turnPhase !== 'jailRoll')) {
        room.send(ws, { t: 'error', msg: 'Not your turn to roll.' });
        return;
      }
      const action = (msg.action && typeof msg.action === 'object')
        ? msg.action
        : { type: msg.type || 'roll', boost: !!msg.boost, total: msg.total };
      room.resolvePromptByKind(seat, 'roll', action);
      break;
    }
    case 'trade': {
      const room = ws._room;
      if (!room?.started) return;
      const seat = ws._seat;
      const err = (m) => room.send(ws, { t: 'error', msg: m });
      if (!room.canSeatAct(seat)) return err('Not your turn to trade.');
      const { buyerId, sellerId } = msg;
      const tileIdx = msg.tileIdx | 0;
      if (!Number.isInteger(buyerId) || !Number.isInteger(sellerId)) return err(tr('server.protocol.invalidTradeCounterparty'));
      if (seat !== buyerId && seat !== sellerId) return err(tr('server.protocol.youCanOnlyInitiateTrades'));
      const g = room.game;
      const buyer = g.players[buyerId], seller = g.players[sellerId];
      if (!buyer || !seller || buyerId === sellerId) return err(tr('server.protocol.invalidTradeCounterparty'));
      if (!g.tiles[tileIdx]) return err(tr('server.protocol.invalidProperty'));
      const rawPrice = Number(msg.price);
      if (!Number.isFinite(rawPrice)) return err(tr('server.protocol.invalidTradeInsufficientCashOr'));
      const p = Math.max(1, Math.round(rawPrice));
      if (!g.canTrade(buyer, seller, tileIdx, p)) return err(tr('server.protocol.invalidTradeInsufficientCashOr'));
      runTrade(room, { buyerId, sellerId, tileIdx, price: p, initiator: seat });
      break;
    }
    case 'tradeResp': {
      const room = ws._room;
      const e = room?.pending.get(msg.reqId);
      if (!e || e.cat !== 'trade' || e.seat !== ws._seat) return;
      clearTimeout(e.timer);
      room.pending.delete(msg.reqId);
      e.resolve(!!msg.accept);
      break;
    }
    case 'leave': {
      handleLeave(ws, true);
      break;
    }
    case 'chat': {
      const room = ws._room;
      if (!room) return;
      const now = Date.now();
      if (now - (ws._lastChatAt || 0) < CHAT_COOLDOWN_MS) return;
      ws._lastChatAt = now;
      room.lastActivity = now;
      const name = room.slots.find(s => s.seat === ws._seat)?.name || tr('common.player2', { v: ws._seat + 1 });
      room.broadcast({ t: 'chat', seat: ws._seat, name, text: String(msg.text || '').slice(0, 200) });
      break;
    }
  }
}

function transferHostIfNeeded(room, leavingSeat) {
  if (room.hostSeat !== leavingSeat || room.conns.size === 0) return;
  const nextHost = Math.min(...room.conns.keys());
  room.hostSeat = nextHost;
  const hostName = room.slots.find(s => s.seat === nextHost)?.name || tr('common.player2', { v: nextHost + 1 });
  room.broadcast({ t: 'hostChanged', host: nextHost, hostName });
  if (room.started) {
    room.log(`👑 ${hostName}`, 'turn');
  }
  console.log(`[room ${room.code}] host transferred to seat ${nextHost} (${hostName})`);
}

function handleLeave(ws, explicitLeave = false) {
  const room = ws._room;
  if (!room) return;
  const seat = ws._seat;
  if (room.conns.get(seat) !== ws) return;
  room.conns.delete(seat);
  ws._room = null;
  ws._seat = -1;

  if (!room.started) {
    if (room.conns.size === 0) {
      if (explicitLeave) return destroyRoom(room.code);
      // Keep solo lobby briefly so a refreshing host can reclaim via sessionToken
      if (room._emptyTimer) clearTimeout(room._emptyTimer);
      room._emptyTimer = setTimeout(() => {
        if (room.conns.size === 0) destroyRoom(room.code);
      }, EMPTY_LOBBY_GRACE_MS);
      room._emptyTimer.unref?.();
      return;
    }
    // 大厅中离开：移除座位，必要时移交房主
    room.slots = room.slots.filter(s => s.seat !== seat);
    transferHostIfNeeded(room, seat);
    room.broadcastLobby();
    return;
  }

  // 游戏中掉线 / 离开：AI 托管，必要时移交房主，保留房间供重连
  room.aiManaged.add(seat);
  const p = room.game?.players?.[seat];
  if (p) p.isAI = true;
  room.resolveSeatDefaults(seat);
  transferHostIfNeeded(room, seat);
  room.log(tr('server.protocol.disconnectedAiTakingOver', { v: p?.name ?? tr('server.protocol.disconnectedAiTakingOver.player', { seat1: seat + 1 }) }), 'bad');
  room.update();

  if (room.conns.size === 0) {
    if (room._emptyTimer) clearTimeout(room._emptyTimer);
    room._emptyTimer = setTimeout(() => {
      if (room.conns.size === 0) destroyRoom(room.code);
    }, EMPTY_MATCH_GRACE_MS);
    room._emptyTimer.unref?.();
  }
}

export function onClose(ws) {
  handleLeave(ws, false);
}
