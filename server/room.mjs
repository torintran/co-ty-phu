// Room: one online match. Owns GameState + Engine, the turn-based NetAdapter, and seat I/O.
import { DEFAULT_MAP_ID } from '../src/maps/registry.js';
import { ASK_TIMEOUT, DEFAULT_MAX_SEATS, SPEED } from './config.mjs';
import { serializeState } from './serialize.mjs';
import { AIBrain, PERSONAS } from '../src/llm/ai.js';
import { GameState } from '../src/core/state.js';
import { Engine } from '../src/core/engine.js';
import { cryptoShuffle } from '../src/core/rng.js';
import { tr } from '../src/i18n/index.js';
import { aiEndTurnOps } from './aiOps.mjs';
import { RoomDestroyedError, destroyRoom, rooms } from './rooms.mjs';

const FIRST_TURN_TIMEOUT = 30_000;
const AUCTION_TIMEOUT = 30_000;

// ---------- 房间 ----------
export class Room {
  constructor(code) {
    this.code = code;
    this.slots = [];
    this.conns = new Map();
    this.hostSeat = 0;
    this.mapId = DEFAULT_MAP_ID;
    this.modeId = 'party';
    this.maxSeats = DEFAULT_MAX_SEATS;
    this.started = false;
    this.game = null;
    this.engine = null;
    this.brain = null;
    this.pending = new Map();
    this.aiManaged = new Set();
    this.reqSeq = 1;
    this.round = 0;
    this.activeSeat = null;
    this.turnPhase = null;
    this.turnTimer = null;
    this._firstTurnState = null;
    this._waitRollAt = 0;
    this._opQueue = new Map();
    this._sleeps = new Set();
    this.destroyed = false;
    this._destroyTimer = null;
    this._emptyTimer = null;
    this.lastActivity = Date.now();
    this._lastStateJson = null;
  }

  // ---------- 发送 ----------
  send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  sendSeat(seat, obj) { this.send(this.conns.get(seat), obj); }
  broadcast(obj, exceptSeat = -1) {
    const s = JSON.stringify(obj);
    for (const [seat, ws] of this.conns) if (seat !== exceptSeat && ws.readyState === 1) ws.send(s);
  }
  snapshot(opts = {}) {
    return serializeState(this.game, {
      round: this.round,
      activeSeat: this.activeSeat,
      turnPhase: this.turnPhase,
      turnTimer: this.turnTimer,
      includeKline: !!opts.includeKline,
    });
  }
  log(html, cls = '') { this.broadcast({ t: 'log', html, cls }); }
  // Full-state push. Skips the send when the snapshot is byte-for-byte the one
  // every connected client already holds (about a third of engine updates in a
  // bot game change nothing), so the socket stays free for the messages that matter.
  update(opts = {}) {
    const json = JSON.stringify(this.snapshot(opts));
    if (json === this._lastStateJson) return;
    this._lastStateJson = json;
    const s = `{"t":"state","state":${json}}`;
    for (const ws of this.conns.values()) if (ws.readyState === 1) ws.send(s);
  }
  /** Remember a snapshot that went out inside another message (begin/turnStart/newRound). */
  noteStateSent(state) { this._lastStateJson = JSON.stringify(state); return state; }
  say(seat, text) { if (text) this.broadcast({ t: 'say', seat, text }); }

  sleep(ms) {
    if (this.destroyed) return Promise.reject(new RoomDestroyedError());
    const wait = Math.max(0, Math.round(ms));
    return new Promise((resolve, reject) => {
      const cancel = (err) => {
        clearTimeout(timer);
        reject(err);
      };
      const timer = setTimeout(() => {
        this._sleeps.delete(cancel);
        resolve();
      }, wait);
      this._sleeps.add(cancel);
    });
  }

  _enqueueOp(seat, fn) {
    if (this.destroyed) return Promise.resolve();
    const prev = this._opQueue.get(seat) || Promise.resolve();
    const next = prev
      .then(() => { if (!this.destroyed) return fn(); })
      .catch(err => console.error(`[op queue seat ${seat}]`, err));
    this._opQueue.set(seat, next);
    return next;
  }

  broadcastLobby() {
    this.broadcast({
      t: 'lobby',
      code: this.code,
      host: this.hostSeat,
      mapId: this.mapId,
      mode: this.modeId,
      maxSeats: this.maxSeats,
      players: this.slots.map(s => ({
        seat: s.seat,
        name: s.name,
        isAI: s.isAI,
        ready: !!s.ready,
        tokenIdx: s.tokenIdx ?? (s.seat % 8),
      })),
    });
  }

  /** 人类座位是否在线（未连接或已托管则走 AI） */
  isHumanOnline(seat) { return this.conns.has(seat) && !this.aiManaged.has(seat); }

  /** Whether seat is currently allowed to perform active-turn actions (ops / trade). */
  canSeatAct(seat) {
    return this.started
      && !this.destroyed
      && this.activeSeat === seat
      && (this.turnPhase === 'waitRoll' || this.turnPhase === 'endTurn');
  }

  /** 向人类座位发问，挂起等 resp；超时或断线用默认值，房间销毁时 reject */
  ask(kind, seat, ctx, def, timeoutMs = ASK_TIMEOUT) {
    if (this.destroyed) return Promise.reject(new RoomDestroyedError());
    const ms = Math.max(2000, Math.round(timeoutMs));
    const sec = Math.max(1, Math.round(ms / 1000));
    const deadline = Date.now() + ms;
    this.turnTimer = { deadline, sec, seat };
    this.broadcast({ t: 'turnTimer', deadline, sec, seat });

    return new Promise((resolve, reject) => {
      const reqId = this.reqSeq++;
      const finish = (val) => {
        if (this.turnTimer?.seat === seat && this.turnTimer?.deadline === deadline) {
          this.turnTimer = null;
        }
        resolve(val);
      };
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        finish(def);
      }, ms);
      this.pending.set(reqId, { cat: 'prompt', kind, seat, ctx, resolve: finish, reject, timer, def });
      this.sendSeat(seat, { t: 'ask', reqId, kind, ...(ctx || {}) });
      this.broadcast({ t: 'wait', playerId: seat, kind }, seat);
    });
  }

  resolvePrompt(seat, reqId, value) {
    const e = this.pending.get(reqId);
    if (!e || e.cat !== 'prompt' || e.seat !== seat) return false;
    clearTimeout(e.timer);
    this.pending.delete(reqId);
    e.resolve(value);
    return true;
  }

  resolvePromptByKind(seat, kind, value) {
    for (const [reqId, e] of this.pending) {
      if (e.cat === 'prompt' && e.seat === seat && e.kind === kind) {
        clearTimeout(e.timer);
        this.pending.delete(reqId);
        e.resolve(value);
        return true;
      }
    }
    return false;
  }

  /** 座位掉线时，解挂该座位所有等待中的问答（用默认值） */
  resolveSeatDefaults(seat) {
    for (const [id, e] of this.pending) {
      if (e.seat !== seat) continue;
      clearTimeout(e.timer);
      this.pending.delete(id);
      e.resolve(e.def);
    }
  }

  // ---------- 开局 ----------
  async start() {
    this.started = true;
    const sorted = [...this.slots].sort((a, b) => a.seat - b.seat);
    const newConns = new Map();
    let newHostSeat = 0;
    sorted.forEach((s, i) => {
      if (s.seat === this.hostSeat) newHostSeat = i;
      const ws = this.conns.get(s.seat);
      if (ws) { ws._seat = i; newConns.set(i, ws); }
      s.seat = i;
    });
    this.hostSeat = newHostSeat;
    this.slots = sorted;
    this.conns = newConns;

    const personas = cryptoShuffle(PERSONAS);
    let pi = 0;
    const configs = this.slots.map(s => ({
      name: s.name,
      isAI: s.isAI,
      tokenKind: s.tokenIdx ?? (s.seat % 8),
      persona: s.isAI ? personas[pi++ % personas.length].id : undefined,
    }));
    this.game = new GameState(configs, { mapId: this.mapId, mode: this.modeId });
    this.brain = new AIBrain({ enabled: false, chat: async () => null }, this.game);

    const adapter = makeNetAdapter(this);
    this.engine = new Engine(this.game, adapter);

    const roster = this.slots.map(s => ({
      seat: s.seat,
      name: s.name,
      isAI: s.isAI,
      tokenIdx: s.tokenIdx ?? (s.seat % 8),
    }));
    const initState = this.noteStateSent(this.snapshot({ includeKline: true }));
    for (const [seat, ws] of this.conns) {
      this.send(ws, {
        t: 'begin',
        mapId: this.mapId,
        mode: this.modeId,
        state: initState,
        yourSeat: seat,
        roster,
      });
    }

    try {
      await this.engine.run();
    } catch (err) {
      if (err instanceof RoomDestroyedError || err?.name === 'RoomDestroyedError') {
        return;
      }
      console.error(`[room ${this.code}] engine error:`, err);
      this.log(tr('server.room.internalServerErrorMatchTerminated'), 'bad');
    }
    if (!this.destroyed) {
      this._destroyTimer = setTimeout(() => {
        if (rooms.get(this.code) === this) destroyRoom(this.code);
      }, 30_000);
    }
  }
}

// ---------- 网络适配器（直接驱动 core Engine.run()） ----------
export function makeNetAdapter(room) {
  const turnTimeoutMs = () => {
    const baseSec = Math.max(15, Number(room.game?.mode?.turnTimerSec) || 60);
    return Math.round((baseSec * 1000) / SPEED);
  };

  const isFastBot = (seat = room.activeSeat) => seat != null && room.aiManaged.has(seat);

  return {
    log: (html, cls) => room.log(html, cls),
    update: () => room.update(),
    pause: (ms) => room.sleep((isFastBot() ? Math.min(ms, 80) : ms) / SPEED),

    phase(name, player) {
      if (player && typeof player.id === 'number') {
        room.activeSeat = player.id;
      }
      room.turnPhase = name;
      room.broadcast({
        t: 'phase',
        phase: name,
        playerId: player?.id ?? room.activeSeat,
        turn: room.game.turn,
        turnOrder: room.game.turnOrder || [],
      });
      if (name === 'turnStart' && player) {
        room.broadcast({
          t: 'turnStart',
          seat: player.id,
          turn: room.game.turn,
          turnOrder: room.game.turnOrder || [],
          state: room.noteStateSent(room.snapshot()),
        });
      } else if (name === 'roundEnd') {
        room.round++;
        room.broadcast({
          t: 'newRound',
          round: room.round,
          state: room.noteStateSent(room.snapshot({ includeKline: true })),
        });
      }
    },

    // ---------- Roll for first turn ----------
    async onTurnOrderStart(contenders, round, lastRolls) {
      const ids = contenders.map(p => p.id);
      const lastObj = Object.fromEntries(lastRolls || []);
      room.turnPhase = 'firstTurn';
      room._firstTurnState = { round, contenders: ids, lastRolls: lastObj, scores: {} };
      room.broadcast({ t: 'firstTurnStart', round, contenders: ids, lastRolls: lastObj });
    },

    async waitFirstTurnRoll(p, { round, contenders, scores }) {
      room.activeSeat = p.id;
      room.turnPhase = 'firstTurn';
      room._firstTurnState = {
        round,
        contenders: contenders.map(c => c.id),
        lastRolls: room._firstTurnState?.lastRolls || {},
        scores: Object.fromEntries(scores || []),
      };
      if (!room.isHumanOnline(p.id)) {
        await room.sleep((isFastBot(p.id) ? 80 : 360) / SPEED);
        return;
      }
      await room.ask('firstTurnRoll', p.id, { round }, true, Math.round(FIRST_TURN_TIMEOUT / SPEED));
    },

    async onTurnOrderRoll(p, rec, roundScores) {
      const scoresObj = Object.fromEntries(roundScores || []);
      if (room._firstTurnState) {
        room._firstTurnState.scores = scoresObj;
        room._firstTurnState.lastRolls[p.id] = rec;
      }
      room.broadcast({
        t: 'firstTurnRoll',
        playerId: p.id,
        d1: rec.d1,
        d2: rec.d2,
        total: rec.total,
        round: rec.round,
        scores: scoresObj,
      });
      await room.sleep((isFastBot(p.id) ? 80 : 300) / SPEED);
    },

    async onTurnOrderTie(leaders, max, round) {
      room.broadcast({
        t: 'firstTurnTie',
        leaders: leaders.map(p => p.id),
        max,
        round,
      });
      await room.sleep(1400 / SPEED);
    },

    async onTurnOrderDone(finalOrder, lastRolls, firstRoundTotals) {
      room._firstTurnState = null;
      room.broadcast({
        t: 'firstTurnDone',
        order: finalOrder,
        lastRolls: Object.fromEntries(lastRolls || []),
        firstRoundTotals: Object.fromEntries(firstRoundTotals || []),
      });
      room.update();
      await room.sleep(2000 / SPEED);
    },

    // ---------- Animations & notices ----------
    async animateDice(d1, d2, opts) {
      const fast = isFastBot();
      const sendOpts = fast ? { duration: 0.35, holdSec: 0.15 } : (opts || null);
      room.broadcast({ t: 'dice', d1, d2, playerId: room.activeSeat, opts: sendOpts });
      const ms = fast
        ? 450
        : (opts?.duration ? Math.round((opts.duration + (opts.holdSec || 0.45)) * 1000) : 2200);
      await room.sleep(ms / SPEED);
    },

    async animateMove(p, from, steps) {
      room.broadcast({ t: 'move', player: p.id, from, steps });
      const ms = isFastBot(p.id) ? 220 : Math.min(1000, 200 + Math.abs(steps) * 90);
      await room.sleep(ms / SPEED);
    },

    async animateTeleport(p, from, to) {
      room.broadcast({ t: 'tele', player: p.id, from, to, playerName: p.name });
      await room.sleep((isFastBot(p.id) ? 500 : 3600) / SPEED);
    },

    async showCard(p, card, deck) {
      room.broadcast({ t: 'card', player: p.id, card, deck });
      await room.sleep((isFastBot(p.id) ? 600 : 3600) / SPEED);
    },

    async showHoloNotice(opts) {
      const fast = isFastBot();
      const payload = fast ? { ...(opts || {}), duration: Math.min(opts?.duration || 3200, 900) } : (opts || {});
      room.broadcast({ t: 'holoNotice', ...payload });
      await room.sleep((fast ? 350 : (opts?.duration || 3200)) / SPEED);
    },

    onItemCast(p, item) {
      room.broadcast({ t: 'itemCast', playerId: p.id, item, name: p.name });
    },

    // ---------- Interactive turn phases & prompts ----------
    async waitRoll(p) {
      room.activeSeat = p.id;
      room._waitRollAt = Date.now();
      const isJailRoll = room.turnPhase === 'jailRoll';
      if (!room.isHumanOnline(p.id)) {
        await room.sleep((isFastBot(p.id) ? 60 : 300) / SPEED);
        if (isJailRoll) return { type: 'roll' };
        const act = (await room.brain?.decideRoll?.(p)) || { type: 'roll' };
        if (act.say) room.say(p.id, act.say);
        return {
          type: act.type === 'remote' ? 'remote' : 'roll',
          boost: !!act.boost,
          total: act.total,
          opSeconds: 0,
        };
      }
      const res = await room.ask(
        'roll',
        p.id,
        {
          inJail: !!p.inJail,
          jailRoll: isJailRoll,
          canRemote: !isJailRoll && !p.inJail && (p.items?.remote || 0) > 0,
          canBoost: !isJailRoll && !p.inJail && (p.items?.boost || 0) > 0,
        },
        { type: 'roll' },
        turnTimeoutMs(),
      );
      const opSeconds = Math.max(0, (Date.now() - room._waitRollAt) / 1000);
      if (isJailRoll || !res || typeof res !== 'object') {
        return { type: 'roll', opSeconds };
      }
      if (res.type === 'skip') return { type: 'skip', opSeconds };
      if (res.type === 'remote') {
        const total = Math.max(1, Math.min(6, Math.round(Number(res.total) || 1)));
        return { type: 'remote', total, opSeconds };
      }
      return { type: 'roll', boost: !!res.boost, opSeconds };
    },

    async waitEndTurn(p) {
      room.activeSeat = p.id;
      room.turnPhase = 'endTurn';
      if (!room.isHumanOnline(p.id)) {
        await room.sleep((isFastBot(p.id) ? 60 : 250) / SPEED);
        aiEndTurnOps(room, p);
        return;
      }
      await room.ask('endTurn', p.id, {}, null, turnTimeoutMs());
    },

    async promptBuy(p, tileIdx) {
      if (!room.isHumanOnline(p.id)) {
        const r = await room.brain.decideBuy(p, tileIdx);
        if (r?.say) room.say(p.id, r.say);
        return !!r?.buy;
      }
      return !!(await room.ask('buy', p.id, { tileIdx }, false, Math.round(ASK_TIMEOUT / SPEED)));
    },

    async promptJail(p, ctx) {
      if (!room.isHumanOnline(p.id)) {
        return await room.brain.decideJail(p, ctx);
      }
      const choice = await room.ask('jail', p.id, ctx, 'roll', Math.round(ASK_TIMEOUT / SPEED));
      return (choice === 'card' || choice === 'pay' || choice === 'roll') ? choice : 'roll';
    },

    async promptItemUse(p, item, ctx) {
      if (!room.isHumanOnline(p.id)) {
        return !!(await room.brain.decideItemUse(p, item, ctx));
      }
      return !!(await room.ask('itemUse', p.id, { item, ...(ctx || {}) }, false, Math.round(ASK_TIMEOUT / SPEED)));
    },

    async promptBankPledge(p, ctx) {
      if (!room.isHumanOnline(p.id)) return false;
      return !!(await room.ask('bankPledge', p.id, ctx || {}, false, Math.round(ASK_TIMEOUT / SPEED)));
    },

    async askAuction(tileIdx, minBid, bidder) {
      if (!room.isHumanOnline(bidder.id)) return 0;
      return await room.ask('auction', bidder.id, { tileIdx, minBid }, 0, Math.round(AUCTION_TIMEOUT / SPEED));
    },

    gameOver(w) {
      room.activeSeat = null;
      room.turnPhase = 'over';
      room.turnTimer = null;
      room.broadcast({ t: 'over', winnerId: w.id });
    },
  };
}
