// WebSocket message handling: lobby (create/join/ready/start), reconnect, in-game input, disconnect.
import crypto from 'node:crypto';
import { destroyRoom, freeSeat, makeCode, rooms } from './rooms.mjs';
import { getGameMode, getMap } from '../src/maps/registry.js';
import { L } from '../src/i18n/index.js';
import { PERSONAS } from '../src/llm/ai.js';
import { STAMINA_DICE, formatMoney } from '../src/core/state.js';
import { Room } from './room.mjs';
import { DEFAULT_MAX_SEATS, HARD_MAX_SEATS } from './config.mjs';
import { serializeState } from './serialize.mjs';
import { handleOp } from './ops.mjs';
import { runTrade } from './trade.mjs';

export function onMessage(ws, msg) {
  const t = msg.t || msg.type;
  switch (t) {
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
      ws.send(JSON.stringify({ t: 'roomList', list }));
      break;
    }
    // ---------- 建房 / 加入 ----------
    case 'create': {
      if (ws._room) return;
      const code = makeCode();
      const room = new Room(code);
      if (msg.mapId) room.mapId = getMap(msg.mapId).id;
      if (msg.mode) room.modeId = getGameMode(msg.mode).id;
      if (msg.maxSeats) room.maxSeats = Math.max(2, Math.min(HARD_MAX_SEATS, Number(msg.maxSeats) || DEFAULT_MAX_SEATS));
      const name = String(msg.name || L('Người chơi', 'Player')).slice(0, 12);
      const sessionToken = crypto.randomUUID();
      room.slots.push({ seat: 0, name, isAI: false, ready: true, tokenIdx: 0, sessionToken });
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
      const err = (m) => room ? room.send(ws, { t: 'error', msg: m }) : ws.send(JSON.stringify({ t: 'error', msg: m }));
      if (!room) return err(L('Phòng không tồn tại, hãy kiểm tra lại mã phòng', 'Room not found — please check the room code'));
      const name = String(msg.name || L('Người chơi', 'Player')).slice(0, 12);
      const reqToken = typeof msg.sessionToken === 'string' && msg.sessionToken ? msg.sessionToken : null;

      // 对局中：优先 sessionToken 重连，回退断线同名座位（解除 AI 托管）
      if (room.started) {
        let slot = reqToken
          ? room.slots.find(s => !s.isAI && s.sessionToken === reqToken)
          : null;
        if (!slot) {
          slot = room.slots.find(s => !s.isAI && s.name === name && (!room.conns.has(s.seat) || room.aiManaged.has(s.seat)));
        }
        if (!slot) {
          slot = room.slots.find(s => !s.isAI && s.name === name);
        }
        if (!slot) return err(L('Trận đấu đã bắt đầu; hãy dùng đúng tên cũ để kết nối lại', 'Match already started; use your original name to reconnect'));
        const seat = slot.seat;
        const old = room.conns.get(seat);
        if (old && old !== ws) try { old.close(); } catch { /* */ }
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
        room.send(ws, {
          t: 'begin',
          mapId: room.mapId,
          mode: room.modeId,
          sessionToken: slot.sessionToken,
          state: serializeState(room.game, room.round),
          yourSeat: seat,
          roster,
          rejoin: true,
        });
        if (room._roundTimer) {
          room.send(ws, { t: 'roundTimer', ...room._roundTimer });
        }
        // 重放该座位正在等待的 ask
        for (const [reqId, e] of room.pending) {
          if (e.cat === 'prompt' && e.seat === seat) {
            room.send(ws, { t: 'ask', reqId, kind: e.kind, ...(e.ctx || {}) });
          }
        }
        room.log(L(`🔄 ${slot.name} đã kết nối lại`, `🔄 ${slot.name} reconnected`), 'turn');
        room.update();
        break;
      }

      // 大厅内：若携带已存在的 sessionToken，恢复原座位
      if (reqToken) {
        const existing = room.slots.find(s => !s.isAI && s.sessionToken === reqToken);
        if (existing) {
          const old = room.conns.get(existing.seat);
          if (old && old !== ws) try { old.close(); } catch { /* */ }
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

      if (room.slots.length >= room.maxSeats) return err(L('Phòng đã đầy', 'Room is full'));
      const seat = freeSeat(room);
      const sessionToken = crypto.randomUUID();
      room.slots.push({ seat, name, isAI: false, ready: false, tokenIdx: seat % 8, sessionToken });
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
      if (Number.isInteger(idx) && idx >= 0 && idx < 8) {
        slot.tokenIdx = idx;
        room.broadcastLobby();
      }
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
        room.send(targetWs, { t: 'kicked', msg: L('Bạn đã bị chủ phòng mời ra khỏi phòng', 'You were removed from the room by the host') });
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
      if (room.slots.length >= room.maxSeats) return room.send(ws, { t: 'error', msg: L(`Tối đa ${room.maxSeats} người chơi`, `Max ${room.maxSeats} players`) });
      const seat = freeSeat(room);
      const used = new Set(room.slots.map(s => s.name));
      const persona = PERSONAS.find(p => !used.has(p.name)) || PERSONAS[seat % PERSONAS.length];
      room.slots.push({ seat, name: persona.name, isAI: true, ready: true, tokenIdx: seat % 8 });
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
      if (room.slots.length < 2) return room.send(ws, { t: 'error', msg: L('Cần ít nhất 2 người chơi để bắt đầu', 'At least 2 players required to start') });
      room.start();
      break;
    }

    // ---------- 局内 ----------
    case 'resp': {
      ws._room?.resolvePrompt(msg.reqId, msg.value);
      break;
    }
    case 'op': {
      const room = ws._room;
      if (room?.started) handleOp(room, ws._seat, msg);
      break;
    }
    case 'endRound': {
      const room = ws._room;
      if (!room?.started) return;
      const seat = ws._seat;
      if (room.roundEnded.has(seat)) break;
      const p = room.game.players[seat];
      room.roundEnded.add(seat);
      room.broadcast({ t: 'playerEnded', seat, stamina: p?.stamina || 0 });
      room.log(L(`${p?.name || 'Người chơi'} kết thúc lượt`, `${p?.name || 'Player'} ended their turn`), 'muted');
      room._checkRoundEnd();
      break;
    }
    case 'roll': {
      const room = ws._room;
      if (!room?.started) return;
      const seat = ws._seat;
      room._enqueueOp(seat, async () => {
        const p = room.game.players[seat];
        if (!p || p.bankrupt || room.roundEnded.has(seat)) return;
        // 每回合每位玩家只能主动掷骰一次（双数追加由服务器内部处理）
        if (room.rolledThisRound?.has(seat)) {
          room.sendSeat(seat, { t: 'error', msg: L('Bạn đã tung xúc xắc trong vòng này', 'You already rolled this round') });
          return;
        }
        const useStamina = room.game.mode?.enableStamina !== false;
        if (useStamina && (p.stamina || 0) < STAMINA_DICE) {
          room.sendSeat(seat, { t: 'error', msg: L(`Không đủ thể lực, cần ${STAMINA_DICE}`, `Not enough stamina (need ${STAMINA_DICE})`) });
          return;
        }
        room.rolledThisRound?.add(seat);
        await room._executePlayerRoll(p, room.engine, room.brain);
        await room._autoFreeDraw(p);
        if (!p.bankrupt && room.game.bankShouldPitchPledge(p) && (p.isAI || room.aiManaged.has(seat))) {
          const accept = await room.brain.decideBuy?.(p, -1)?.then?.(() => false) || false;
          if (accept) {
            const r = room.game.pledgeSharesForLoan(p, 5);
            if (r) room.log(L(`${p.name} cầm cố 5 lô cổ phần công ty, vay ${formatMoney(r.loan)}`, `${p.name} pledged 5 company shares for ${formatMoney(r.loan)}`), 'card');
          }
        }
        room.update();
      });
      break;
    }
    case 'trade': {
      const room = ws._room;
      if (!room?.started) return;
      const seat = ws._seat;
      const err = (m) => room.send(ws, { t: 'error', msg: m });
      const { buyerId, sellerId } = msg;
      const tileIdx = msg.tileIdx | 0;
      if (seat !== buyerId && seat !== sellerId) return err(L('Chỉ có thể khởi tạo giao dịch mà bạn tham gia', 'You can only initiate trades you are part of'));
      const g = room.game;
      const buyer = g.players[buyerId], seller = g.players[sellerId];
      if (!buyer || !seller || buyerId === sellerId) return err(L('Đối tác giao dịch không hợp lệ', 'Invalid trade counterparty'));
      if (!g.tiles[tileIdx]) return err(L('Tài sản không hợp lệ', 'Invalid property'));
      const p = Math.max(1, Math.round(Number(msg.price) || 0));
      if (!g.canTrade(buyer, seller, tileIdx, p)) return err(L('Giao dịch không hợp lệ: thiếu tiền mặt hoặc tài sản không thể chuyển nhượng', 'Invalid trade: insufficient cash or property cannot be traded'));
      runTrade(room, { buyerId, sellerId, tileIdx, price: p, initiator: seat });
      break;
    }
    case 'tradeResp': {
      const room = ws._room;
      const e = room?.pending.get(msg.reqId);
      if (!e || e.cat !== 'trade') return;
      clearTimeout(e.timer);
      room.pending.delete(msg.reqId);
      e.resolve(!!msg.accept);
      break;
    }
    case 'chat': {
      const room = ws._room;
      if (!room) return;
      const name = room.slots.find(s => s.seat === ws._seat)?.name || L(`Người chơi ${ws._seat + 1}`, `Player ${ws._seat + 1}`);
      room.broadcast({ t: 'chat', seat: ws._seat, name, text: String(msg.text || '').slice(0, 200) });
      break;
    }
  }
}

export function onClose(ws) {
  const room = ws._room;
  if (!room) return;
  const seat = ws._seat;
  room.conns.delete(seat);
  if (room.conns.size === 0) return destroyRoom(room.code);

  if (!room.started) {
    // 大厅中离开：移除座位，必要时移交房主
    room.slots = room.slots.filter(s => s.seat !== seat);
    if (room.hostSeat === seat) room.hostSeat = Math.min(...room.conns.keys());
    room.broadcastLobby();
  } else {
    // 游戏中掉线：AI 托管
    room.aiManaged.add(seat);
    const p = room.game.players[seat];
    if (p) p.isAI = true;
    room.resolveSeatDefaults(seat);
    room.log(L(`🔌 ${p?.name ?? `Người chơi ${seat + 1}`} mất kết nối, AI tạm điều khiển`, `🔌 ${p?.name ?? `Player ${seat + 1}`} disconnected — AI taking over`), 'bad');
    room.update();
  }
}
