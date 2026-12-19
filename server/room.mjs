// Room: one online match. Owns GameState + Engine and seat I/O. The Engine talks to the same match adapter as
// the offline game (src/match/matchAdapter.js); this file only supplies the network view and the network input.
import { DEFAULT_MAP_ID } from '../src/maps/registry.js';
import { ASK_TIMEOUT, DEFAULT_MAX_SEATS, SPEED } from './config.mjs';
import { serializeState } from './serialize.mjs';
import { AIBrain, PERSONAS } from '../src/llm/ai.js';
import { GameState } from '../src/core/state.js';
import { Engine } from '../src/core/engine.js';
import { cryptoShuffle } from '../src/core/rng.js';
import { tr } from '../src/i18n/index.js';
import { createMatchAdapter, DECISIONS } from '../src/match/matchAdapter.js';
import { encodeArgs } from '../src/match/wire.js';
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
    this.match = null;
    this.pending = new Map();
    this.aiManaged = new Set();
    this.reqSeq = 1;
    this.round = 0;
    this.activeSeat = null;
    this.turnPhase = null;
    this.turnTimer = null;
    this._firstTurnFx = null;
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
    const p = this.game?.players?.[seat];
    return this.started && !this.destroyed && !!this.match && !!p && this.match.canAct(p, null);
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
        this.sendSeat(seat, { t: 'askDone', reqId });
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
      this.sendSeat(seat, { t: 'askDone', reqId: id });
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

    this.match = createMatchAdapter({
      game: this.game,
      brain: this.brain,
      view: makeNetView(this),
      human: makeNetHuman(this),
      isBot: (p) => !this.isHumanOnline(p.id),
    });
    this.engine = new Engine(this.game, this.match);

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

// ---------- Network view: every presentation call goes to all browsers as `fx` ----------
// The browsers replay it on the same BrowserPresenter the offline game uses. The server waits roughly as long
// as the animation takes, so the match keeps the offline pace; seats the computer took over go fast.
export function makeNetView(room) {
  const isFastBot = (seat = room.activeSeat) => seat != null && room.aiManaged.has(seat);
  const wait = (ms, fastMs) => room.sleep((isFastBot() ? fastMs : ms) / SPEED);
  const fx = (m, args) => room.broadcast({ t: 'fx', m, a: encodeArgs(room.game, args) });

  /** How long the browsers need to show each call (ms; fast-bot ms). */
  const PACE = {
    animateDice: (d1, d2, opts) => [opts?.duration ? Math.round((opts.duration + (opts.holdSec || 0.45)) * 1000) : 2200, 450],
    animateMove: (p, from, steps) => [Math.min(1000, 200 + Math.abs(steps) * 90), 220],
    animateTeleport: () => [3600, 500],
    showCard: () => [3600, 600],
    showHoloNotice: (opts) => [opts?.duration || 3200, 350],
    onTurnOrderRoll: () => [300, 80],
    onTurnOrderTie: () => [1400, 1400],
    onTurnOrderDone: () => [2000, 2000],
    presentAction: (p, action, r) => (r?.ok ? [(r.cast ? 1200 : 0) + (r.tele ? 3600 : 0), r.tele ? 500 : 0] : [0, 0]),
  };

  const special = {
    log: (html, cls) => room.log(html, cls),
    update: () => room.update(),
    pause: (ms) => wait(ms, Math.min(ms, 80)),
    say: (p, text) => room.say(p?.id, text),

    phase(name, p) {
      if (p && typeof p.id === 'number') room.activeSeat = p.id;
      room.turnPhase = name;
      if (name === 'turnStart' || name === 'roundEnd') {
        if (name === 'roundEnd') room.round++;
        room.broadcast({ t: 'state', state: room.noteStateSent(room.snapshot({ includeKline: name === 'roundEnd' })) });
      }
      fx('phase', [name, p]);
    },

    onTurnOrderStart(...args) {
      room.turnPhase = 'firstTurn';
      room._firstTurnFx = { t: 'fx', m: 'onTurnOrderStart', a: encodeArgs(room.game, args) };
      room.broadcast(room._firstTurnFx);
    },

    async onTurnOrderDone(...args) {
      room._firstTurnFx = null;
      fx('onTurnOrderDone', args);
      room.update();
      await wait(2000, 2000);
    },

    async presentAction(p, action, r) {
      if (!r?.ok) return;
      fx('presentAction', [p, action, r]);
      if (r.kline || r.market) room.update({ includeKline: !!r.kline });
      const [ms, fast] = PACE.presentAction(p, action, r);
      if (ms) await wait(ms, fast);
    },

    gameOver(w) {
      room.activeSeat = null;
      room.turnPhase = 'over';
      room.turnTimer = null;
      room.update();
      fx('gameOver', [w]);
    },
  };

  return new Proxy(special, {
    get(target, name) {
      if (name in target) return target[name];
      if (typeof name !== 'string') return undefined;
      return async (...args) => {
        fx(name, args);
        const pace = PACE[name]?.(...args);
        if (pace && (pace[0] || pace[1])) await wait(pace[0], pace[1]);
      };
    },
  });
}

// ---------- Network input: a decision for a person is asked in their browser ----------
export function makeNetHuman(room) {
  const turnTimeoutMs = () => {
    const baseSec = Math.max(15, Number(room.game?.mode?.turnTimerSec) || 60);
    return Math.round((baseSec * 1000) / SPEED);
  };
  const askMs = () => Math.round(ASK_TIMEOUT / SPEED);
  const timeouts = {
    waitFirstTurnRoll: () => Math.round(FIRST_TURN_TIMEOUT / SPEED),
    waitRoll: turnTimeoutMs,
    waitEndTurn: turnTimeoutMs,
    askAuction: () => Math.round(AUCTION_TIMEOUT / SPEED),
  };

  return {
    async decide(kind, p, args) {
      const def = DECISIONS[kind]?.def;
      const t0 = Date.now();
      if (kind === 'waitFirstTurnRoll' || kind === 'waitRoll' || kind === 'waitEndTurn') {
        room.activeSeat = room.match.state.activeId;
        room.turnPhase = room.match.state.phase;
      }
      const v = await room.ask(kind, p.id, { a: encodeArgs(room.game, args) }, def, (timeouts[kind] || askMs)());
      const g = room.game;
      switch (kind) {
        case 'waitFirstTurnRoll': return true;
        case 'waitEndTurn': return null;
        case 'waitRoll': {
          const opSeconds = Math.max(0, (Date.now() - t0) / 1000);
          if (room.turnPhase === 'jailRoll' || p.inJail || !v || typeof v !== 'object') return { type: 'roll', opSeconds };
          if (v.type === 'remote' && (p.items?.remote || 0) > 0) {
            return { type: 'remote', total: Math.max(1, Math.min(6, Math.round(Number(v.total) || 1))), opSeconds };
          }
          return { type: 'roll', boost: !!v.boost && (p.items?.boost || 0) > 0, opSeconds };
        }
        case 'promptJail': return (v === 'card' || v === 'pay' || v === 'roll') ? v : 'roll';
        case 'askAuction': {
          const n = Math.round(Number(v?.bid ?? v) || 0);
          return Number.isFinite(n) && n > 0 ? Math.min(n, p.money) : 0;
        }
        default: return !!v;
      }
    },
  };
}
