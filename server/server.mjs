// 联机对战权威服务器：单端口 HTTP (dist/) + WebSocket (/ws & /) + 同步回合制
// 运行：node server/server.mjs （环境变量 PORT 指定端口，默认 8081；DF_FAST=1 加快节奏，供仿真测试用）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  GameState, TILES, INDUSTRIES, ITEMS, formatMoney, ttc, GO_SALARY,
  STAMINA_DICE, STAMINA_BUY_LAND, STAMINA_BUILD,
  PARKING_DRAW_N, BUY_LAND_DRAW_CHANCE,
  LOTTERY_COST, LOTTERY_JACKPOT, LOTTERY_WIN_CHANCE,
  HOSPITAL_FEE, JAIL_INDEX, JAIL_FINE, INDUSTRY_STATES,
} from '../src/core/state.js';
import { Engine } from '../src/core/engine.js';
import { AIBrain, PERSONAS } from '../src/llm/ai.js';
import { L } from '../src/i18n/index.js';
import { DEFAULT_MAP_ID, getMap, getGameMode } from '../src/maps/registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const MIME_TYPES = {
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

const PORT = Number(process.env.PORT || 8081);
const FAST = !!process.env.DF_FAST;
const SPEED = FAST ? 4 : 1;
const ASK_TIMEOUT = 60_000;
const DEFAULT_MAX_SEATS = 8;
const HARD_MAX_SEATS = 34;

const STAMINA_CARD = 5;
const STAMINA_BANK = 5;
const STAMINA_STOCK = 5;
const STAMINA_COMPANY = 5;
const STAMINA_BLACKMARKET = 5;
const STAMINA_DRAW = 5;
const STAMINA_INVEST = 5;
const STAMINA_MORTGAGE = 5;
const STAMINA_SELLHOUSE = 5;

const delay = (ms) => new Promise(r => setTimeout(r, ms));
const ownable = (t) => !!t && ['property', 'railroad', 'utility'].includes(t.type);
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// ---------- 序列化 ----------
function serializeState(g, round = 0) {
  return {
    mapId: g.mapId,
    modeId: g.modeId,
    mode: g.modeId,
    players: g.players,
    owner: g.owner,
    houses: g.houses,
    mortgaged: [...g.mortgaged],
    industry: g.industry,
    marketHeat: g.marketHeat,
    newsMult: g.newsMult,
    kline: g.kline,
    newsBoard: g.newsBoard,
    blackMarket: g.blackMarket,
    chanceDeck: g.chanceDeck,
    chestDeck: g.chestDeck,
    turn: g.turn,
    round,
  };
}

// ---------- 房间 ----------
class Room {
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
    this.roundEnded = new Set();
    this._opQueue = new Map();
    this._roundResolver = null;
    this._roundTimerHandle = null;
    this._roundTimer = null;
  }

  // ---------- 发送 ----------
  send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  sendSeat(seat, obj) { this.send(this.conns.get(seat), obj); }
  broadcast(obj, exceptSeat = -1) {
    const s = JSON.stringify(obj);
    for (const [seat, ws] of this.conns) if (seat !== exceptSeat && ws.readyState === 1) ws.send(s);
  }
  log(html, cls = '') { this.broadcast({ t: 'log', html, cls }); }
  update() { this.broadcast({ t: 'state', state: serializeState(this.game, this.round) }); }
  say(seat, text) { if (text) this.broadcast({ t: 'say', seat, text }); }

  _enqueueOp(seat, fn) {
    const prev = this._opQueue.get(seat) || Promise.resolve();
    const next = prev.then(fn).catch(err => console.error(`[op queue seat ${seat}]`, err));
    this._opQueue.set(seat, next);
    return next;
  }

  _checkRoundEnd() {
    if (!this._roundResolver) return;
    const g = this.game;
    const alive = g.alivePlayers();
    const useStamina = g.mode?.enableStamina !== false;
    const allEnded = alive.every(p => this.roundEnded.has(p.id));
    const allExhausted = useStamina && alive.every(p => (p.stamina || 0) <= 0 || this.roundEnded.has(p.id));
    if (allEnded || allExhausted) {
      if (this._roundTimerHandle) {
        clearTimeout(this._roundTimerHandle);
        this._roundTimerHandle = null;
      }
      this._roundTimer = null;
      const resolve = this._roundResolver;
      this._roundResolver = null;
      resolve();
    }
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

  /** 向人类座位发问，挂起等 resp/tradeResp；超时或断线用默认值 */
  ask(kind, seat, ctx, def) {
    return new Promise((resolve) => {
      const reqId = this.reqSeq++;
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        resolve(def);
      }, ASK_TIMEOUT);
      this.pending.set(reqId, { cat: 'prompt', kind, seat, ctx, resolve, timer, def });
      this.sendSeat(seat, { t: 'ask', reqId, kind, ...ctx });
      this.broadcast({ t: 'wait', playerId: seat, kind }, seat);
    });
  }

  resolvePrompt(reqId, value) {
    const e = this.pending.get(reqId);
    if (!e || e.cat !== 'prompt') return;
    clearTimeout(e.timer);
    this.pending.delete(reqId);
    e.resolve(value);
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
    sorted.forEach((s, i) => {
      const ws = this.conns.get(s.seat);
      if (ws) { ws._seat = i; newConns.set(i, ws); }
      s.seat = i;
    });
    this.slots = sorted;
    this.conns = newConns;

    const personas = [...PERSONAS].sort(() => Math.random() - 0.5);
    let pi = 0;
    const configs = this.slots.map(s => ({
      name: s.name, isAI: s.isAI,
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
    for (const [seat, ws] of this.conns) {
      this.send(ws, {
        t: 'begin',
        mapId: this.mapId,
        mode: this.modeId,
        state: serializeState(this.game, this.round),
        yourSeat: seat,
        roster,
      });
    }
    this.log(L(
      `🎮 Trận đấu bắt đầu! ${roster.length} người chơi tham gia · Theo lượt đồng bộ`,
      `🎮 Game started! ${roster.length} players joined · Simultaneous turns`,
    ), 'turn');

    try {
      await this.runRoundLoop();
    } catch (err) {
      console.error(`[room ${this.code}] engine error:`, err);
      this.log(L('Lỗi nội bộ máy chủ, ván đấu kết thúc', 'Internal server error — match terminated'), 'bad');
    }
    setTimeout(() => destroyRoom(this.code), 30_000);
  }

  // ---------- 同步回合循环 ----------
  async runRoundLoop() {
    const g = this.game;
    const engine = this.engine;
    const brain = this.brain;
    const adapter = makeNetAdapter(this);

    while (!g.winner()) {
      this.roundEnded = new Set();
      this.rolledThisRound = new Set();
      this._doublesCount?.clear();
      const alive = g.alivePlayers();
      const timerSec = Math.max(10, Math.round((g.mode?.turnTimerSec || 60) / (FAST ? 4 : 1)));
      const deadline = Date.now() + timerSec * 1000;
      this._roundTimer = { deadline, sec: timerSec };

      this.broadcast({
        t: 'roundStart',
        round: this.round,
        roundTimer: this._roundTimer,
        players: alive.map(p => ({
          id: p.id, name: p.name, stamina: p.stamina,
          money: p.money, bankrupt: p.bankrupt,
        })),
        state: serializeState(g, this.round),
      });
      this.broadcast({ t: 'roundTimer', deadline, sec: timerSec });
      this.log(L(
        `—— Vòng ${this.round + 1} bắt đầu, ${alive.length} người chơi hành động đồng thời (${timerSec}s) ——`,
        `—— Round ${this.round + 1} begins — ${alive.length} players acting simultaneously (${timerSec}s) ——`,
      ), 'turn');

      const tasks = [];
      for (const p of alive) {
        if (this.roundEnded.has(p.id)) continue;
        tasks.push(this._runPlayerRound(p, engine, brain, adapter));
      }

      await new Promise(resolve => {
        this._roundResolver = resolve;
        this._roundTimerHandle = setTimeout(() => {
          this._roundTimerHandle = null;
          this._roundTimer = null;
          for (const p of g.alivePlayers()) {
            if (!this.roundEnded.has(p.id)) {
              this.resolveSeatDefaults(p.id);
              this.roundEnded.add(p.id);
              this.broadcast({ t: 'playerEnded', seat: p.id, stamina: p.stamina || 0, timeout: true });
              this.log(L(`⏱️ ${p.name} hết giờ suy nghĩ, tự động kết thúc lượt`, `⏱️ ${p.name} timed out — turn auto-ended`), 'muted');
            }
          }
          this._checkRoundEnd();
        }, timerSec * 1000);
        this._checkRoundEnd();
      });

      if (!g.winner()) {
        await this.advanceRound(g);
      }
    }

    let w = g.winner();
    if (!w) w = g.alivePlayers().sort((x, y) => g.netWorth(y) - g.netWorth(x))[0];
    this.broadcast({ t: 'over', winnerId: w.id });
  }

  async _runPlayerRound(p, engine, brain, adapter) {
    if (p.bankrupt) {
      this.roundEnded.add(p.id);
      this._checkRoundEnd();
      return;
    }
    try {
      if ((p.skipTurns || 0) > 0) {
        p.skipTurns--;
        this.log(L(`💤 ${p.name} đang ngủ đông, bỏ qua vòng này`, `💤 ${p.name} is hibernating and skips this round`), 'bad');
        this.update();
        this.roundEnded.add(p.id);
        this._checkRoundEnd();
        return;
      }

      if (p.isAI || this.aiManaged.has(p.id)) {
        await this._runAIPlayerRound(p, engine, brain, adapter);
        this.roundEnded.add(p.id);
        this._checkRoundEnd();
      }
    } catch (err) {
      console.error(`[player round ${p.id}]`, err);
      this.roundEnded.add(p.id);
      this._checkRoundEnd();
    }
  }

  async _runAIPlayerRound(p, engine, brain, adapter) {
    const useStamina = this.game.mode?.enableStamina !== false;
    await delay(300 / SPEED);
    if (!useStamina || (p.stamina || 0) >= STAMINA_DICE) {
      await this._executePlayerRoll(p, engine, brain);
    }
    await delay(200 / SPEED);
    if (!p.bankrupt) {
      aiEndTurnOps(this, p);
      await this._autoFreeDraw(p);
    }
  }

  async _executePlayerRoll(p, engine, brain) {
    const g = this.game;
    const useStamina = g.mode?.enableStamina !== false;
    if (useStamina && (p.stamina || 0) < STAMINA_DICE) return;

    if (p.inJail) {
      const res = await this._handleJailEscape(p, brain);
      // 'moved'：已用双数出狱并完成落地结算，本次掷骰结束；false：仍被扣留或已破产
      if (!res || res === 'moved' || p.bankrupt) return;
    }

    if (useStamina) {
      p.stamina = Math.max(0, (p.stamina || 0) - STAMINA_DICE);
    }

    const d1 = g.rollDie();
    const d2 = g.rollDie();
    const doubles = d1 === d2;
    let total = d1 + d2;

    this.broadcast({ t: 'dice', d1, d2, playerId: p.id });
    this.log(L(
      `${p.name} tung được <b>${d1}</b> + <b>${d2}</b>${doubles ? ' <span class="gold">Đôi!</span>' : ''}`,
      `${p.name} rolled <b>${d1}</b> + <b>${d2}</b>${doubles ? ' <span class="gold">Doubles!</span>' : ''}`,
    ));
    await delay(2600 / SPEED);

    if (doubles && this._doublesCount && this._doublesCount.get(p.id) >= 2) {
      this.log(L(
        `${p.name} tung đôi 3 lần liên tiếp, bị tạm giữ vì nghi thao túng thị trường!`,
        `${p.name} rolled doubles 3 times in a row — detained for market manipulation!`,
      ), 'bad');
      const from = p.position;
      g.sendToJail(p);
      this.broadcast({ t: 'tele', player: p.id, from, to: JAIL_INDEX, playerName: p.name });
      await delay(4200 / SPEED);
      this._doublesCount.delete(p.id);
      return;
    }
    if (doubles) {
      this._doublesCount = this._doublesCount || new Map();
      this._doublesCount.set(p.id, (this._doublesCount.get(p.id) || 0) + 1);
    } else {
      this._doublesCount?.delete(p.id);
    }

    const { from, passedGo, steps: moved } = g.moveSteps(p, total, { dice: true });
    this.broadcast({ t: 'move', player: p.id, from, steps: moved });
    await delay(Math.min(1000, 200 + Math.abs(total) * 90) / SPEED);

    if (passedGo) {
      this.log(L(
        `${p.name} qua điểm Xuất phát, nhận vốn <span class="gold">${formatMoney(GO_SALARY)}</span>`,
        `${p.name} passed GO and collected <span class="gold">${formatMoney(GO_SALARY)}</span>`,
      ), 'good');
      const loot = g.drawItemPack(p, 1);
      if (loot.length) this.log(L(`🎁 Tiếp tế Xuất phát: ${g.formatDrawLoot(loot)}`, `🎁 GO Supply: ${g.formatDrawLoot(loot)}`), 'card');
    }

    await this._resolveLanding(p, total, brain);
    this.update();

    if (!p.bankrupt && doubles && !p.inJail && (!useStamina || (p.stamina || 0) >= STAMINA_DICE)) {
      this.log(L(`${p.name} được thêm một lượt tung xúc xắc`, `${p.name} earned an extra roll`), 'good');
      await delay(400 / SPEED);
      await this._executePlayerRoll(p, engine, brain);
    }
  }

  async _handleJailEscape(p, brain = null) {
    const g = this.game;
    if (p.jailCards > 0) {
      p.jailCards--;
      p.inJail = false;
      p.jailTurns = 0;
      this.log(L(`${p.name} dùng thẻ Miễn tạm giữ và rời đi nhẹ nhàng!`, `${p.name} used a Bail Pass and walked free!`), 'good');
      return true;
    }
    if (p.money >= JAIL_FINE) {
      p.money -= JAIL_FINE;
      p.inJail = false;
      p.jailTurns = 0;
      this.log(L(`${p.name} nộp tiền bảo lãnh rời Cục Giám sát`, `${p.name} paid bail to leave Regulatory Custody`), 'good');
      return true;
    }
    const d1 = g.rollDie();
    const d2 = g.rollDie();
    this.broadcast({ t: 'dice', d1, d2, playerId: p.id });
    await delay(2600 / SPEED);
    this.log(L(`${p.name} tung được ${d1} + ${d2} tại Cục Giám sát`, `${p.name} rolled ${d1} + ${d2} in Custody`));
    if (d1 === d2) {
      p.inJail = false;
      p.jailTurns = 0;
      this.log(L(`${p.name} tung được đôi, được trả tự do!`, `${p.name} rolled doubles and walked free!`), 'good');
      const { from } = g.moveSteps(p, d1 + d2);
      this.broadcast({ t: 'move', player: p.id, from, steps: d1 + d2 });
      await delay(800 / SPEED);
      await this._resolveLanding(p, d1 + d2, brain);
      this.update();
      return 'moved';
    }
    p.jailTurns++;
    if (p.jailTurns >= 3) {
      p.inJail = false;
      p.jailTurns = 0;
      this.log(L(`${p.name} quá 3 lần không thoát được, bắt buộc nộp tiền bảo lãnh`, `${p.name} failed 3 times — forced to pay bail`), 'bad');
      const r = g.forcePay(p, JAIL_FINE, null);
      if (r.bankrupt) {
        this.log(L(`${p.name} không đủ tiền nộp bảo lãnh, phá sản!`, `${p.name} couldn't pay bail and went bankrupt!`), 'bad');
        return false;
      }
      return true;
    }
    this.log(L(`${p.name} chưa tung được đôi (lần ${p.jailTurns}/3)`, `${p.name} failed to roll doubles (${p.jailTurns}/3)`), 'bad');
    return false;
  }

  async _resolveLanding(p, diceSum, brain) {
    if (p.bankrupt) return;
    const g = this.game;
    const i = p.position;
    const t = g.tiles[i];
    this.log(L(`${p.name} đến <b>${t.name}</b>`, `${p.name} landed on <b>${t.name}</b>`));
    switch (t.type) {
      case 'go': break;
      case 'parking': {
        this.log(L('Nạp năng lượng tại Khu Nghỉ dưỡng, mở gói tiếp tế!', 'Recharging at the Resort — opening supply pack!'));
        const loot = g.drawItemPack(p, PARKING_DRAW_N);
        if (loot.length) this.log(L(`🎁 Quà nghỉ dưỡng: ${g.formatDrawLoot(loot)}`, `🎁 Resort Supply: ${g.formatDrawLoot(loot)}`), 'card');
        await delay(400 / SPEED);
        break;
      }
      case 'jail':
        this.log(L('Chỉ đi ngang qua cổng Cục Giám sát.', 'Just visiting Regulatory Custody.'));
        await delay(400 / SPEED);
        break;
      case 'lottery': {
        this.log(L(`${p.name} mua vé số cào (${formatMoney(LOTTERY_COST)})`, `${p.name} bought a lottery ticket (${formatMoney(LOTTERY_COST)})`));
        const r = g.forcePay(p, LOTTERY_COST, null);
        if (r.bankrupt) { this.log(L(`${p.name} không trả nổi tiền vé số, phá sản!`, `${p.name} couldn't afford the lottery ticket — bankrupt!`), 'bad'); break; }
        if (g.rng() < LOTTERY_WIN_CHANCE) {
          p.money += LOTTERY_JACKPOT;
          this.log(L(`🎉 ${p.name} TRÚNG ĐỘC ĐẮC! +${formatMoney(LOTTERY_JACKPOT)}`, `🎉 ${p.name} HIT THE JACKPOT! +${formatMoney(LOTTERY_JACKPOT)}`), 'good');
        } else {
          this.log(L('😞 Chúc bạn may mắn lần sau.', '😞 Better luck next time.'));
        }
        break;
      }
      case 'hospital': {
        const worth = g.netWorth(p);
        const fee = Math.max(HOSPITAL_FEE, HOSPITAL_FEE + Math.floor(worth * 0.03));
        this.log(L(`${p.name} khám tại Bệnh viện Đa khoa (${formatMoney(fee)}, gồm phí tài sản)`, `${p.name} visited General Hospital (${formatMoney(fee)}, incl. wealth fee)`));
        const r = g.forcePay(p, fee, null);
        if (r.bankrupt) this.log(L(`${p.name} không trả nổi viện phí, phá sản!`, `${p.name} couldn't pay hospital fees — bankrupt!`), 'bad');
        break;
      }
      case 'tax': {
        this.log(L(`${p.name} nộp ${t.name} <span class="bad">${formatMoney(t.amount)}</span>`, `${p.name} paid ${t.name} <span class="bad">${formatMoney(t.amount)}</span>`));
        const r = g.forcePay(p, t.amount, null);
        if (r.bankrupt) this.log(L(`${p.name} phá sản vì tiền thuế!`, `${p.name} went bankrupt from taxes!`), 'bad');
        break;
      }
      case 'gotojail': {
        this.log(L(`${p.name} vi phạm quy định, bị đưa đi điều tra ngay lập tức!`, `${p.name} violated rules and was sent straight to Custody!`), 'bad');
        g.sendToJail(p);
        this.broadcast({ t: 'tele', player: p.id, from: i, to: JAIL_INDEX, playerName: p.name });
        await delay(4200 / SPEED);
        break;
      }
      case 'chance':
      case 'chest': {
        const { card, deck } = g.drawCard(t.type, p);
        this.broadcast({ t: 'card', player: p.id, card, deck });
        await delay(4200 / SPEED);
        await this._applyCard(p, card, diceSum);
        break;
      }
      case 'property':
      case 'railroad':
      case 'utility':
        await this._resolveProperty(p, i, diceSum, brain);
        break;
    }
  }

  async _resolveProperty(p, i, diceSum, brain) {
    const g = this.game;
    const useStamina = g.mode?.enableStamina !== false;
    const t = g.tiles[i];
    const ownerId = g.owner[i];
    if (ownerId === p.id) {
      this.log(L('Tài sản của mình, ghé thăm kiểm tra một vòng.', 'Own property — stopping by for an inspection.'));
      await delay(300 / SPEED);
      return;
    }
    if (ownerId < 0) {
      if (p.money < t.price) {
        this.log(L(`${p.name} không đủ tiền mua ${t.name} (${formatMoney(t.price)})`, `${p.name} lacks funds to buy ${t.name} (${formatMoney(t.price)})`), 'bad');
        return;
      }
      let buy = false;
      if (p.isAI || this.aiManaged.has(p.id)) {
        const r = await brain.decideBuy(p, i);
        if (r.say) this.say(p.id, r.say);
        buy = r.buy;
      } else {
        buy = await this.ask('buy', p.id, { tileIdx: i }, false);
      }
      if (buy && (!useStamina || (p.stamina || 0) >= STAMINA_BUY_LAND)) {
        g.buyProperty(p, i);
        if (useStamina) {
          p.stamina = Math.max(0, (p.stamina || 0) - STAMINA_BUY_LAND);
        }
        this.log(L(
          `${p.name} mua <b>${t.name}</b> với giá <span class="gold">${formatMoney(t.price)}</span>!`,
          `${p.name} bought <b>${t.name}</b> for <span class="gold">${formatMoney(t.price)}</span>!`,
        ), 'good');
        if (g.rng() < BUY_LAND_DRAW_CHANCE) {
          const loot = g.drawItemPack(p, 1);
          if (loot.length) this.log(L(`🎁 Quà khai trương: ${g.formatDrawLoot(loot)}`, `🎁 Opening Gift: ${g.formatDrawLoot(loot)}`), 'card');
        }
      } else if (!p.isAI && !this.aiManaged.has(p.id)) {
        this.log(L(
          `${p.name} dừng tại đất vô chủ ${t.name} (cần thể lực ≥${STAMINA_BUY_LAND} để mua)`,
          `${p.name} landed on unowned ${t.name} (requires ≥${STAMINA_BUY_LAND} stamina to buy)`,
        ), 'muted');
      }
      return;
    }
    const owner = g.players[ownerId];
    if (g.isMortgaged(i)) {
      this.log(L(`${t.name} đang thế chấp tại ngân hàng, tạm ngừng thu tiền thuê.`, `${t.name} is mortgaged to the bank — no rent due.`));
      await delay(300 / SPEED);
      return;
    }
    let rent = g.calcRent(i, diceSum);
    this.log(L(
      `${t.name} thuộc về ${owner.name}, tiền thuê cần trả <span class="bad">${formatMoney(rent)}</span>`,
      `${t.name} belongs to ${owner.name} — rent due <span class="bad">${formatMoney(rent)}</span>`,
    ));
    if (rent > 0 && p.hedgeRent) {
      rent = Math.ceil(rent / 2);
      p.hedgeRent = false;
      this.log(L(`${p.name} kích hoạt ☂️Bảo hiểm Phòng vệ, giảm nửa tiền thuê còn ${formatMoney(rent)}`, `${p.name} triggered ☂️Rent Hedge — rent halved to ${formatMoney(rent)}`), 'good');
    }
    const r = g.forcePay(p, rent, owner);
    if (r.bankrupt) {
      this.log(L(
        `${p.name} dốc toàn bộ ${formatMoney(r.paid)} trả cho ${owner.name} và phá sản!`,
        `${p.name} paid all remaining ${formatMoney(r.paid)} to ${owner.name} and went bankrupt!`,
      ), 'bad');
    } else {
      this.log(L(`${p.name} trả ${formatMoney(r.paid)} cho ${owner.name}`, `${p.name} paid ${formatMoney(r.paid)} to ${owner.name}`));
    }
    if (r.soldHouses > 0) this.log(L(`${p.name} buộc phải bán ${r.soldHouses} công trình để xoay tiền`, `${p.name} had to sell ${r.soldHouses} building(s) to raise cash`), 'bad');
    if (r.mortgaged > 0) this.log(L(`${p.name} đã thế chấp ${r.mortgaged} bất động sản`, `${p.name} mortgaged ${r.mortgaged} property(ies)`), 'bad');
    if (r.borrowed > 0) this.log(L(`${p.name} vay khẩn cấp ngân hàng ${formatMoney(r.borrowed)}`, `${p.name} took an emergency bank loan of ${formatMoney(r.borrowed)}`), 'bad');
  }

  async _applyCard(p, card, diceSum) {
    const g = this.game;
    const a = card.action;
    this.log(L(`Thẻ sự kiện: ${card.text}`, `Card: ${card.text}`), 'card');
    switch (a.kind) {
      case 'money':
        if (a.amount >= 0) p.money += a.amount;
        else {
          const r = g.forcePay(p, -a.amount, null);
          if (r.bankrupt) this.log(L(`${p.name} phá sản vì không đủ tiền thanh toán!`, `${p.name} went bankrupt trying to pay!`), 'bad');
        }
        break;
      case 'moneyEach':
        for (const other of g.players) {
          if (other.id === p.id || other.bankrupt) continue;
          if (a.amount >= 0) {
            const r = g.forcePay(other, a.amount, p);
            if (r.bankrupt) this.log(L(`${other.name} bị thẻ này đẩy đến phá sản!`, `${other.name} was bankrupted by this card!`), 'bad');
          } else {
            const r = g.forcePay(p, -a.amount, other);
            if (r.bankrupt) { this.log(L(`${p.name} phá sản khi bồi thường!`, `${p.name} went bankrupt paying others!`), 'bad'); break; }
          }
        }
        break;
      case 'jailCard':
        p.jailCards++;
        break;
      case 'item':
        g.giveItem(p, a.item, a.n || 1);
        break;
      case 'jail': {
        const from = p.position;
        g.sendToJail(p);
        this.broadcast({ t: 'tele', player: p.id, from, to: JAIL_INDEX, playerName: p.name });
        await delay(4200 / SPEED);
        break;
      }
      case 'moveTo': {
        const from = p.position;
        const steps = (a.to - from + g.tiles.length) % g.tiles.length;
        if (steps > 0) {
          const r = g.moveSteps(p, steps);
          this.broadcast({ t: 'move', player: p.id, from, steps });
          await delay(Math.min(1000, 200 + Math.abs(steps) * 90) / SPEED);
          if (a.collectGo && r.passedGo) this.log(L(`Qua điểm Xuất phát, nhận vốn ${formatMoney(GO_SALARY)}`, `Passed GO and collected ${formatMoney(GO_SALARY)}`), 'good');
          this.update();
          await this._resolveLanding(p, diceSum, null);
        }
        break;
      }
      case 'moveSteps': {
        const from = p.position;
        g.moveSteps(p, a.steps);
        this.broadcast({ t: 'move', player: p.id, from, steps: a.steps });
        await delay(Math.min(1000, 200 + Math.abs(a.steps) * 90) / SPEED);
        this.update();
        await this._resolveLanding(p, diceSum, null);
        break;
      }
      case 'nearest': {
        const len = g.tiles.length;
        const from = p.position;
        const target = g.nearestOfType(from, a.target);
        const steps = (target - from + len) % len;
        if (steps > 0) {
          const r = g.moveSteps(p, steps);
          this.broadcast({ t: 'move', player: p.id, from, steps });
          await delay(Math.min(1000, 200 + steps * 90) / SPEED);
          if (r.passedGo) this.log(L(`Qua điểm Xuất phát, nhận vốn ${formatMoney(GO_SALARY)}`, `Passed GO and collected ${formatMoney(GO_SALARY)}`), 'good');
          this.update();
          await this._resolveLanding(p, diceSum, null);
        }
        break;
      }
      case 'industry': {
        const shift = g.setIndustryExtreme(g.rng, a.mode);
        const ind = g.groups[shift.key];
        const st = INDUSTRY_STATES[shift.to];
        if (ind && st) {
          this.log(L(
            `Ngành ${ind.icon}<b>${ind.name}</b> chuyển sang trạng thái ${st.icon}<b>${st.name}</b>!`,
            `${ind.icon}<b>${ind.name}</b> shifted to ${st.icon}<b>${st.name}</b>!`,
          ), 'card');
        }
        break;
      }
      case 'news': {
        const n = g.applyRandomNews(a.mode);
        const ind = n && g.groups[n.key];
        if (ind) {
          this.log(L(
            `📰 Tin thị trường: ${ind.icon}${ind.name} ${a.mode === 'up' ? 'tin tốt' : 'tin xấu'}, hệ số tin tức ${n.from.toFixed(2)}→${n.to.toFixed(2)}`,
            `📰 Market News: ${ind.icon}${ind.name} ${a.mode === 'up' ? 'bullish' : 'bearish'} news — multiplier ${n.from.toFixed(2)}→${n.to.toFixed(2)}`,
          ), 'card');
        }
        break;
      }
      case 'repair': {
        let houses = 0, hotels = 0;
        for (const i of g.playerProperties(p.id)) {
          if (g.tiles[i].type !== 'property') continue;
          if (g.houses[i] >= 5) hotels++; else houses += g.houses[i];
        }
        const cost = houses * a.house + hotels * a.hotel;
        this.log(L(
          `Cần bảo trì ${houses} công trình và ${hotels} cao ốc biểu tượng, tổng cộng <span class="bad">${formatMoney(cost)}</span>`,
          `Upkeep for ${houses} building(s) & ${hotels} landmark(s): <span class="bad">${formatMoney(cost)}</span>`,
        ));
        if (cost > 0) {
          const r = g.forcePay(p, cost, null);
          if (r.bankrupt) this.log(L(`${p.name} phá sản vì chi phí bảo trì!`, `${p.name} went bankrupt from repair costs!`), 'bad');
        }
        break;
      }
    }
  }

  async _autoFreeDraw(p) {
    const g = this.game;
    while (g.canFreeDraw(p)) {
      const r = g.takeDraw(p, 'free');
      if (!r?.got?.length) break;
      this.log(L(`🃏 Tiếp tế lượt: ${g.formatDrawLoot(r.got)}`, `🃏 Turn supply: ${g.formatDrawLoot(r.got)}`), 'card');
    }
  }

  async advanceRound(g) {
    for (const p of g.alivePlayers()) {
      g.applyTurnStart(p);
      if ((p.noBuildTurns || 0) > 0) p.noBuildTurns--;
    }
    g.tickMarket();
    if (g.rng() < 0.42) {
      const shift = g.randomIndustryShift();
      if (shift) {
        const ind = g.groups[shift.key];
        const st = shift.to > shift.from ? '📈' : '📉';
        this.log(L(
          `📰 <b>Tin nhanh ngành</b>: ${ind.icon}${ind.name} biến động chu kỳ ${st}`,
          `📰 <b>Industry News</b>: ${ind.icon}${ind.name} cycle shift ${st}`,
        ), 'card');
      }
    }
    this.round++;
    for (const p of g.alivePlayers()) {
      const audit = g.regulatorAudit(p);
      if (audit && audit.fine > 0) {
        this.log(L(`🕵️ Giám sát: ${audit.reason}, phạt ${formatMoney(audit.fine)}`, `🕵️ Regulator: ${audit.reason}, fine ${formatMoney(audit.fine)}`), 'bad');
        g.forcePay(p, audit.fine, null);
      } else if (audit && audit.fine === 0) {
        this.log(L(`🕵️ Giám sát: ${audit.reason}`, `🕵️ Regulator: ${audit.reason}`), 'good');
      }
    }
    this.broadcast({
      t: 'newRound',
      round: this.round,
      state: serializeState(g, this.round),
    });
    this.update();
  }
}

// ---------- 网络适配器（最小化，仅用于 Engine 构造兼容） ----------
function makeNetAdapter(room) {
  return {
    log: (html, cls) => room.log(html, cls),
    update: () => room.update(),
    pause: (ms) => delay(ms / SPEED),
    phase() {},
    animateDice() {},
    animateMove() {},
    animateTeleport() {},
    showCard() {},
    waitRoll() { return { type: 'roll' }; },
    waitEndTurn() {},
    promptBuy() { return false; },
    promptJail() { return 'roll'; },
    promptItemUse() { return false; },
    gameOver(w) { room.broadcast({ t: 'over', winnerId: w.id }); },
  };
}

// ---------- AI 回合末简单策略（建房/借贷/还贷/公司/拆迁卡） ----------
function aiEndTurnOps(room, p) {
  const g = room.game;
  if (p.bankrupt) return;
  const tiles = g.tiles;
  const groups = g.groups;
  const useStamina = g.mode?.enableStamina !== false;
  const hasStamina = (cost) => !useStamina || (p.stamina || 0) >= cost;
  const spendStamina = (cost) => { if (useStamina) p.stamina = Math.max(0, (p.stamina || 0) - cost); };
  // 银行
  if (hasStamina(STAMINA_BANK) && p.money < ttc(160) && g.creditLimit(p) - p.debt >= ttc(300)) {
    spendStamina(STAMINA_BANK);
    g.borrow(p, ttc(300));
    room.log(L(`${p.name} vay ngân hàng ${formatMoney(ttc(300))}`, `${p.name} borrowed ${formatMoney(ttc(300))} from the bank`), 'card');
  }
  if (hasStamina(STAMINA_BANK) && p.debt > 0 && p.money > ttc(800)) {
    spendStamina(STAMINA_BANK);
    const r = g.repay(p, p.debt);
    if (r > 0) room.log(L(`${p.name} trả nợ ngân hàng ${formatMoney(r)}`, `${p.name} repaid ${formatMoney(r)} in loans`));
  }
  // 建楼
  const target = p.money > ttc(1400) ? 5 : p.money > ttc(800) ? 3 : 2;
  for (let k = 0; k < 20; k++) {
    const sets = g.buildableSets(p.id);
    if (!sets.length) break;
    const c = sets.flatMap(s => s.tiles)
      .filter(i => g.houses[i] < target)
      .sort((a, b) => g.houses[a] - g.houses[b] || tiles[a].houseCost - tiles[b].houseCost);
    if (!c.length || !g.canBuild(p, c[0]) || p.money - tiles[c[0]].houseCost < ttc(150)) break;
    g.buyHouse(p, c[0]);
    room.log(L(
      `${p.name} dùng Giấy phép Xây dựng, nâng cấp công trình tại ${tiles[c[0]].name}`,
      `${p.name} used a Build Permit to upgrade ${tiles[c[0]].name}`,
    ), 'good');
  }
  // 公司（需公司卡）
  if (g.mode?.enableCompany && hasStamina(STAMINA_COMPANY)) {
    if (g.canFoundCompany(p) && p.money > ttc(900)) {
      const keys = g.stockGroups;
      const fav = room.brain.personaOf(p).favIndustry?.find(k => keys.includes(k));
      const ind = fav || keys[Math.floor(g.rng() * keys.length)];
      if (g.foundCompany(p, ind)) {
        spendStamina(STAMINA_COMPANY);
        room.log(L(
          `${p.name} dùng Giấy phép Công ty, thành lập công ty ${groups[ind].icon}${groups[ind].name}!`,
          `${p.name} used a Company Charter to found a ${groups[ind].icon}${groups[ind].name} company!`,
        ), 'good');
      }
    } else if (g.canUpgradeCompany(p) && p.money > ttc(900) && g.rng() < 0.6) {
      if (g.upgradeCompany(p)) {
        spendStamina(STAMINA_COMPANY);
        room.log(L(
          `${p.name} dùng Giấy phép Công ty, nâng cấp công ty lên Lv${p.company.level}`,
          `${p.name} used a Company Charter to upgrade company to Lv${p.company.level}`,
        ), 'good');
      }
    }
  }
  // IPO / 入股
  if (g.mode?.enableCompany && hasStamina(STAMINA_COMPANY) && g.canIPO(p) && p.money < ttc(900) && g.rng() < 0.5) {
    const r = g.doIPO(p);
    if (r) {
      spendStamina(STAMINA_COMPANY);
      room.log(L(`${p.name} IPO công ty, huy động ${formatMoney(r.raised)}`, `${p.name} took their company public (IPO), raising ${formatMoney(r.raised)}`), 'good');
    }
  }
  if (g.mode?.enableCompany && hasStamina(STAMINA_INVEST) && p.money > ttc(500)) {
    for (const f of g.players) {
      if (f.id === p.id || f.bankrupt || !f.company) continue;
      if (g.canInvestCompany(p, f, 1, true) || g.canInvestCompany(p, f, 1, false)) {
        const r = g.investCompany(p, f, 1, g.canInvestCompany(p, f, 1, true));
        if (r) {
          spendStamina(STAMINA_INVEST);
          room.log(L(`${p.name} góp vốn 1 lô vào công ty của ${f.name} (${formatMoney(r.cost)})`, `${p.name} invested 1 share in ${f.name}'s company (${formatMoney(r.cost)})`), 'good'); break;
        }
      }
    }
  }
  // 股市
  if (g.mode?.enableStocks) {
    let stockOps = 0;
    if (p.money < ttc(200)) {
      const held = g.stockIndustries().filter(k => (p.stocks?.[k] || 0) > 0)
        .sort((a, b) => g.sellStockPrice(b) - g.sellStockPrice(a));
      for (const k of held) {
        if (stockOps >= 2 || p.money >= ttc(280)) break;
        if (!hasStamina(STAMINA_STOCK)) break;
        spendStamina(STAMINA_STOCK);
        const r = g.sellStock(p, k, 1);
        if (r) {
          room.log(L(`${p.name} bán 1 lô cổ phiếu ${groups[k].icon}${groups[k].name} (+${formatMoney(r.gain)})`, `${p.name} sold 1 ${groups[k].icon}${groups[k].name} stock (+${formatMoney(r.gain)})`), 'card');
          stockOps++;
        }
      }
    }
    if (p.money > ttc(600) && stockOps < 3) {
      const cands = g.stockIndustries()
        .filter(k => g.canBuyStock(p, k, 1))
        .sort((a, b) => ((g.industry[b] ?? 1) - (g.industry[a] ?? 1)));
      for (const k of cands) {
        if (stockOps >= 3 || p.money < ttc(450)) break;
        if (p.money - g.stockPrice(k) < ttc(250)) continue;
        if (!hasStamina(STAMINA_STOCK)) break;
        spendStamina(STAMINA_STOCK);
        const r = g.buyStock(p, k, 1);
        if (r) {
          room.log(L(`${p.name} mua 1 lô cổ phiếu ${groups[k].icon}${groups[k].name} (${formatMoney(r.cost)})`, `${p.name} bought 1 ${groups[k].icon}${groups[k].name} stock (${formatMoney(r.cost)})`), 'good');
          stockOps++;
        }
      }
    }
  }
  // 拆迁卡
  if ((p.items.demolish || 0) > 0 && g.rng() < 0.5) {
    let best = -1, bestRent = 0;
    for (const other of g.players) {
      if (other.id === p.id || other.bankrupt) continue;
      for (const i of g.playerProperties(other.id)) {
        if (g.houses[i] > 0) {
          const r = g.calcRent(i);
          if (r > bestRent) { bestRent = r; best = i; }
        }
      }
    }
    if (best >= 0 && bestRent > ttc(100)) {
      g.useItem(p, 'demolish');
      g.houses[best]--;
      const owner = g.players[g.owner[best]];
      room.log(L(
        `${p.name} dùng 💥Thẻ Phá dỡ, hạ 1 cấp công trình tại ${tiles[best].name} của ${owner.name}!`,
        `${p.name} played 💥Demolish on ${owner.name}'s ${tiles[best].name}!`,
      ), 'bad');
    }
  }
  room.update();
}

// ---------- 回合内操作（op） ----------
function handleOp(room, seat, msg) {
  const g = room.game;
  const p = g.players[seat];
  const err = (m) => room.sendSeat(seat, { t: 'error', msg: m });
  if (!g || p.bankrupt) return;

  room._enqueueOp(seat, async () => {
    if (p.bankrupt) return;

    const done = executeOp(room, seat, msg, err);
    if (done) {
      room.log(done, msg.op === 'playCard' ? 'card' : 'good');
      if (msg.op === 'playCard' && msg.item) {
        room.broadcast({ t: 'itemCast', playerId: p.id, item: msg.item, name: p.name });
      }
      if (msg.op === 'intel') {
        room.broadcast({ t: 'itemCast', playerId: p.id, item: 'intel', name: p.name });
      }
      room.update();
      if (g.mode?.enableStamina !== false && (p.stamina || 0) <= 0 && !room.roundEnded.has(seat)) {
        room.log(L(`${p.name} hết thể lực, tự động kết thúc lượt`, `${p.name} ran out of stamina and ended their turn`), 'muted');
        room.roundEnded.add(seat);
        room._checkRoundEnd();
      }
      if (p.bankrupt && !room.roundEnded.has(seat)) {
        room.roundEnded.add(seat);
        room._checkRoundEnd();
      }
    }
  });
}

function executeOp(room, seat, msg, err) {
  const g = room.game;
  const p = g.players[seat];
  const tiles = g.tiles;
  const groups = g.groups;
  const useStamina = g.mode?.enableStamina !== false;
  const needStamina = (cost) => useStamina && (p.stamina || 0) < cost;
  const spendStamina = (cost) => { if (useStamina) p.stamina = Math.max(0, (p.stamina || 0) - cost); };
  const tileOk = (i) => Number.isInteger(i) && i >= 0 && i < tiles.length;
  const lowStamina = (need) => err(L(`Không đủ thể lực, cần ${need}`, `Not enough stamina (need ${need})`));

  switch (msg.op) {
    case 'build': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_BUILD)) return lowStamina(STAMINA_BUILD);
      if (!tileOk(i) || !g.canBuild(p, i)) {
        return err((p.items?.permit || 0) < 1
          ? L('Cần Giấy phép Xây dựng để nâng cấp công trình', 'Requires a Build Permit to upgrade')
          : L('Không thể xây dựng tại đây', 'Cannot build here'));
      }
      g.buyHouse(p, i);
      return L(`${p.name} dùng Giấy phép Xây dựng, nâng cấp công trình tại ${tiles[i].name}`, `${p.name} used a Build Permit to upgrade ${tiles[i].name}`);
    }
    case 'sellHouse': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_SELLHOUSE)) return err(L('Không đủ thể lực', 'Not enough stamina'));
      if (!tileOk(i) || !g.canSellHouse(p, i)) return err(L('Không có công trình nào để bán tại đây', 'No buildings to sell here'));
      spendStamina(STAMINA_SELLHOUSE);
      g.sellHouse(p, i);
      return L(`${p.name} bán 1 cấp công trình tại ${tiles[i].name}`, `${p.name} sold 1 building level on ${tiles[i].name}`);
    }
    case 'borrow': {
      const amt = Math.max(1, Math.round(Number(msg.amount) || 0));
      if (needStamina(STAMINA_BANK)) return lowStamina(STAMINA_BANK);
      if (!g.canBorrow(p, amt)) return err(L('Vượt quá hạn mức tín dụng', 'Exceeds credit limit'));
      spendStamina(STAMINA_BANK);
      g.borrow(p, amt);
      return L(`${p.name} vay ngân hàng ${formatMoney(amt)}`, `${p.name} borrowed ${formatMoney(amt)} from the bank`);
    }
    case 'repay': {
      const amt = Math.max(1, Math.round(Number(msg.amount) || 0));
      if (needStamina(STAMINA_BANK)) return lowStamina(STAMINA_BANK);
      const r = g.repay(p, amt);
      if (r <= 0) return err(L('Không có khoản nợ nào để trả', 'Nothing to repay'));
      spendStamina(STAMINA_BANK);
      return L(`${p.name} trả nợ ngân hàng ${formatMoney(r)}`, `${p.name} repaid ${formatMoney(r)} in loans`);
    }
    case 'mortgage': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_MORTGAGE)) return err(L('Không đủ thể lực', 'Not enough stamina'));
      if (!tileOk(i) || !g.canMortgage(p, i)) return err(L('Không thể thế chấp bất động sản này', 'Cannot mortgage this property'));
      spendStamina(STAMINA_MORTGAGE);
      g.mortgage(p, i);
      return L(`${p.name} thế chấp ${tiles[i].name} (+${formatMoney(g.mortgageValue(i))})`, `${p.name} mortgaged ${tiles[i].name} (+${formatMoney(g.mortgageValue(i))})`);
    }
    case 'unmortgage': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_MORTGAGE)) return err(L('Không đủ thể lực', 'Not enough stamina'));
      if (!tileOk(i) || !g.canUnmortgage(p, i)) return err(L('Không thể chuộc bất động sản này', 'Cannot unmortgage this property'));
      spendStamina(STAMINA_MORTGAGE);
      g.unmortgage(p, i);
      return L(`${p.name} chuộc lại ${tiles[i].name}`, `${p.name} unmortgaged ${tiles[i].name}`);
    }
    case 'foundCompany': {
      const ind = msg.industry;
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!groups[ind] || ind === 'railroad' || ind === 'utility') return err(L('Ngành không hợp lệ', 'Invalid industry'));
      if (!g.canFoundCompany(p)) {
        return err((p.items?.charter || 0) < 1
          ? L('Cần Giấy phép Công ty để thành lập', 'Requires a Company Charter to found')
          : L('Hiện không thể thành lập công ty', 'Cannot found a company right now'));
      }
      spendStamina(STAMINA_COMPANY);
      g.foundCompany(p, ind);
      return L(`${p.name} dùng Giấy phép Công ty, thành lập công ty ${groups[ind].icon}${groups[ind].name}!`, `${p.name} used a Company Charter to found a ${groups[ind].icon}${groups[ind].name} company!`);
    }
    case 'upgradeCompany': {
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!g.canUpgradeCompany(p)) {
        return err((p.items?.charter || 0) < 1
          ? L('Cần Giấy phép Công ty để nâng cấp', 'Requires a Company Charter to upgrade')
          : L('Không thể nâng cấp công ty', 'Cannot upgrade company'));
      }
      spendStamina(STAMINA_COMPANY);
      g.upgradeCompany(p);
      return L(`${p.name} dùng Giấy phép Công ty, nâng cấp công ty lên Lv${p.company.level}`, `${p.name} used a Company Charter to upgrade company to Lv${p.company.level}`);
    }
    case 'buyStock': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.canBuyStock(p, ind, n)) {
        return err(L('Không thể mua cổ phiếu (cần sở hữu đất ngành này, đủ tiền mặt và chưa vượt trần cổ phần)', 'Cannot buy stock (requires property in sector, enough cash, and within share caps)'));
      }
      spendStamina(STAMINA_STOCK);
      const r = g.buyStock(p, ind, n);
      return L(
        `${p.name} mua ${n} lô cổ phiếu ${groups[ind].icon}${groups[ind].name} (${formatMoney(r.cost)}), tiền thuê ×${r.boost.toFixed(2)}`,
        `${p.name} bought ${n} ${groups[ind].icon}${groups[ind].name} stock(s) (${formatMoney(r.cost)}), rent ×${r.boost.toFixed(2)}`,
      );
    }
    case 'sellStock': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.canSellStock(p, ind, n)) return err(L('Không thể bán cổ phiếu', 'Cannot sell stock'));
      spendStamina(STAMINA_STOCK);
      const r = g.sellStock(p, ind, n);
      return L(
        `${p.name} bán ${n} lô cổ phiếu ${groups[ind].icon}${groups[ind].name} (+${formatMoney(r.gain)}), tiền thuê ×${r.boost.toFixed(2)}`,
        `${p.name} sold ${n} ${groups[ind].icon}${groups[ind].name} stock(s) (+${formatMoney(r.gain)}), rent ×${r.boost.toFixed(2)}`,
      );
    }
    case 'openShort': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.openShort || !g.canOpenShort?.(p, ind, n)) {
        return err(L('Không thể bán khống (cần sở hữu đất ngành, không giữ vị thế mua và chưa vượt trần)', 'Cannot short (requires sector property, no long position, within short cap)'));
      }
      spendStamina(STAMINA_STOCK);
      const r = g.openShort(p, ind, n);
      if (!r) return err(L('Không thể bán khống', 'Cannot open short'));
      return L(
        `${p.name} bán khống ${n} lô ${groups[ind].icon}${groups[ind].name} (+${formatMoney(r.gain)}, chờ đóng)`,
        `${p.name} shorted ${n} ${groups[ind].icon}${groups[ind].name} (+${formatMoney(r.gain)}, open)`,
      );
    }
    case 'coverShort': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.coverShort || !g.canCoverShort?.(p, ind, n)) return err(L('Không thể đóng vị thế bán khống', 'Cannot cover short'));
      spendStamina(STAMINA_STOCK);
      const r = g.coverShort(p, ind, n);
      if (!r) return err(L('Không thể đóng vị thế bán khống', 'Cannot cover short'));
      return L(
        `${p.name} đóng bán khống ${n} lô ${groups[ind].icon}${groups[ind].name} (-${formatMoney(r.cost)})`,
        `${p.name} covered ${n} short ${groups[ind].icon}${groups[ind].name} (-${formatMoney(r.cost)})`,
      );
    }
    case 'ipo': {
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!g.canIPO(p)) return err(L('Chưa đủ điều kiện IPO', 'Not eligible for IPO yet'));
      spendStamina(STAMINA_COMPANY);
      const r = g.doIPO(p);
      return L(`${p.name} IPO công ty! Phát hành ${r.n} cổ phần, huy động ${formatMoney(r.raised)}`, `${p.name} launched an IPO! Issued ${r.n} shares, raising ${formatMoney(r.raised)}`);
    }
    case 'invest': {
      const founder = g.players[msg.founderId];
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      const fromFloat = !!msg.fromFloat;
      if (needStamina(STAMINA_INVEST)) return lowStamina(STAMINA_INVEST);
      if (!founder || !g.canInvestCompany(p, founder, n, fromFloat)) return err(L('Không thể góp vốn', 'Cannot invest'));
      spendStamina(STAMINA_INVEST);
      const r = g.investCompany(p, founder, n, fromFloat);
      return L(`${p.name} góp vốn ${n} cổ phần vào công ty của ${founder.name} (${formatMoney(r.cost)})`, `${p.name} bought ${n} share(s) in ${founder.name}'s company (${formatMoney(r.cost)})`);
    }
    case 'drawPack': {
      const mode = msg.mode === 'free' ? 'free' : 'paid';
      if (needStamina(STAMINA_DRAW)) return lowStamina(STAMINA_DRAW);
      const r = g.takeDraw(p, mode);
      if (!r) return err(mode === 'paid' ? L('Không thể rút bài trả phí (thiếu tiền hoặc hết lượt)', 'Cannot do paid draw (insufficient cash or limit reached)') : L('Đã hết lượt rút miễn phí', 'No free draws left'));
      spendStamina(STAMINA_DRAW);
      return mode === 'paid'
        ? L(`${p.name} rút bài trả phí (${formatMoney(r.cost)}): ${g.formatDrawLoot(r.got)}`, `${p.name} paid draw (${formatMoney(r.cost)}): ${g.formatDrawLoot(r.got)}`)
        : L(`${p.name} rút tiếp tế miễn phí: ${g.formatDrawLoot(r.got)}`, `${p.name} free supply draw: ${g.formatDrawLoot(r.got)}`);
    }
    case 'pledge': {
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 5)));
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!g.canPledgeShares(p, n)) return err(L('Không thể cầm cố cổ phần công ty', 'Cannot pledge company shares'));
      spendStamina(STAMINA_COMPANY);
      const r = g.pledgeSharesForLoan(p, n);
      return L(`${p.name} cầm cố ${r.n} lô cổ phần công ty, vay ${formatMoney(r.loan)}`, `${p.name} pledged ${r.n} company shares for ${formatMoney(r.loan)}`);
    }
    case 'intel': {
      const ind = msg.industry;
      const mode = msg.mode === 'down' ? 'down' : 'up';
      if ((p.items.intel || 0) <= 0) return err(L('Không có Thẻ Tin tức', 'No Market Intel card'));
      if (needStamina(STAMINA_CARD)) return lowStamina(STAMINA_CARD);
      if (!g.useItem(p, 'intel')) return err(L('Không có Thẻ Tin tức', 'No Market Intel card'));
      spendStamina(STAMINA_CARD);
      const r = g.applyNews(ind, mode);
      if (!r) return err(L('Ngành không hợp lệ', 'Invalid industry'));
      return L(
        `📰 ${p.name} tung ${mode === 'up' ? 'tin tốt' : 'tin xấu'}: ${groups[ind].icon}${groups[ind].name} ${r.from.toFixed(2)}→${r.to.toFixed(2)}`,
        `📰 ${p.name} published ${mode === 'up' ? 'bullish' : 'bearish'} news: ${groups[ind].icon}${groups[ind].name} ${r.from.toFixed(2)}→${r.to.toFixed(2)}`,
      );
    }
    case 'demolish':
      return executeOp(room, seat, { op: 'playCard', item: 'demolish', tileIdx: msg.tileIdx }, err);
    case 'playCard': {
      if (needStamina(STAMINA_CARD)) return lowStamina(STAMINA_CARD);
      const result = playCard(room, p, msg, err);
      if (!result) return undefined;
      spendStamina(STAMINA_CARD);
      return result;
    }
    case 'listCard': {
      const item = msg.item;
      const price = Math.max(1, Math.round(Number(msg.price) || ttc(10)));
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      if (!p.pendingListings?.length) return err(L('Không có thẻ chờ định giá', 'No pending cards to list'));
      const idx = p.pendingListings.findIndex(it => it === item || !item);
      if (idx < 0) return err(L('Thẻ này không nằm trong danh sách chờ định giá', 'Card is not in pending list'));
      const [target] = p.pendingListings.splice(idx, 1);
      g.listOnMarket(p, target, price);
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return L(
        `🏴 ${p.name} rao bán ${ITEMS[target]?.icon || '🃏'}${ITEMS[target]?.name || target} lên Chợ Đen (${formatMoney(price)})`,
        `🏴 ${p.name} listed ${ITEMS[target]?.icon || '🃏'}${ITEMS[target]?.name || target} on Black Market (${formatMoney(price)})`,
      );
    }
    case 'buyCard': {
      const listingId = Number(msg.listingId);
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      if (!g.canBuyFromMarket(p, listingId)) return err(L('Không thể mua (thiếu tiền / đầy bài / không thể tự mua của mình)', 'Cannot buy (insufficient cash / hand full / own listing)'));
      const r = g.buyFromMarket(p, listingId);
      if (!r) return err(L('Mua thất bại', 'Purchase failed'));
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return L(
        `🏴 ${p.name} mua ${ITEMS[r.item]?.icon || '🃏'}${ITEMS[r.item]?.name || r.item} từ Chợ Đen (${formatMoney(r.price)})`,
        `🏴 ${p.name} bought ${ITEMS[r.item]?.icon || '🃏'}${ITEMS[r.item]?.name || r.item} from Black Market (${formatMoney(r.price)})`,
      );
    }
    case 'unlistCard': {
      const listingId = Number(msg.listingId);
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      if (!g.canUnlist(p, listingId)) return err(L('Không thể gỡ bán (đầy bài hoặc không phải thẻ của bạn)', 'Cannot unlist (hand full or not your listing)'));
      const r = g.unlistFromMarket(p, listingId);
      if (!r) return err(L('Gỡ bán thất bại', 'Unlist failed'));
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return L(
        `🏴 ${p.name} gỡ ${ITEMS[r.item]?.icon || '🃏'}${ITEMS[r.item]?.name || r.item} khỏi Chợ Đen`,
        `🏴 ${p.name} unlisted ${ITEMS[r.item]?.icon || '🃏'}${ITEMS[r.item]?.name || r.item} from Black Market`,
      );
    }
    default:
      return err(L('Thao tác không hợp lệ', 'Unknown action'));
  }
}

/** Active item cards: returns log text (empty = failed & err sent) */
function playCard(room, p, msg, err) {
  const g = room.game;
  const tiles = g.tiles;
  const item = msg.item;
  if ((p.items[item] || 0) <= 0) { err(L('Không có thẻ vật phẩm này', 'You do not have this card')); return ''; }
  const aliveTarget = (id) => {
    const t = g.players[id];
    return t && t.id !== p.id && !t.bankrupt ? t : null;
  };
  const tradable = (i, pid) => ownable(tiles[i]) && g.owner[i] === pid && g.houses[i] === 0 && !g.isMortgaged(i);

  switch (item) {
    case 'demolish': {
      const i = msg.tileIdx;
      const o = g.owner[i];
      if (!(o >= 0 && o !== p.id && !g.players[o].bankrupt && g.houses[i] > 0)) { err(L('Mục tiêu phá dỡ không hợp lệ', 'Invalid demolish target')); return ''; }
      g.useItem(p, 'demolish');
      g.houses[i]--;
      return L(`💥 ${p.name} dùng Thẻ Phá dỡ, hạ 1 cấp công trình tại ${tiles[i].name} của ${g.players[o].name}!`, `💥 ${p.name} played Demolish on ${g.players[o].name}'s ${tiles[i].name}!`);
    }
    case 'equalize': {
      g.useItem(p, 'equalize');
      const alive = g.alivePlayers();
      const avg = Math.floor(alive.reduce((s, x) => s + x.money, 0) / alive.length);
      for (const x of alive) x.money = avg;
      return L(`⚖️ ${p.name} dùng Thẻ Bình quân Tiền, chia đều tiền mặt mọi người về ${formatMoney(avg)}!`, `⚖️ ${p.name} played Wealth Equalizer — everyone's cash is now ${formatMoney(avg)}!`);
    }
    case 'rob': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu chiếm đoạt không hợp lệ', 'Invalid heist target')); return ''; }
      const steal = Math.min(Math.floor(t.money * 0.2), ttc(300));
      if (steal <= 0) { err(L('Đối thủ không có tiền mặt để lấy', 'Target has no cash to steal')); return ''; }
      g.useItem(p, 'rob');
      t.money -= steal;
      p.money += steal;
      return L(`🥷 ${p.name} dùng Thẻ Chiếm đoạt, lấy ${formatMoney(steal)} từ ${t.name}!`, `🥷 ${p.name} played Heist Card and stole ${formatMoney(steal)} from ${t.name}!`);
    }
    case 'swap': {
      const a = msg.myTile, b = msg.targetTile;
      const tb = g.players[g.owner[b]];
      if (!(tradable(a, p.id) && tb && tb.id !== p.id && !tb.bankrupt && tradable(b, tb.id))) { err(L('Mục tiêu hoán đổi không hợp lệ', 'Invalid land swap target')); return ''; }
      g.useItem(p, 'swap');
      g.owner[a] = tb.id;
      g.owner[b] = p.id;
      return L(`🔁 ${p.name} dùng Thẻ Hoán đổi Đất, đổi ${tiles[a].name} lấy ${tiles[b].name} của ${tb.name}!`, `🔁 ${p.name} played Land Swap — traded ${tiles[a].name} for ${tb.name}'s ${tiles[b].name}!`);
    }
    case 'hibernate': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu ngủ đông không hợp lệ', 'Invalid hibernate target')); return ''; }
      g.useItem(p, 'hibernate');
      t.skipTurns = (t.skipTurns || 0) + 1;
      return L(`💤 ${p.name} dùng Thẻ Ngủ đông, ${t.name} sẽ bỏ qua 1 vòng!`, `💤 ${p.name} played Hibernate — ${t.name} will skip 1 round!`);
    }
    case 'bail': {
      if (!p.inJail) { err(L('Bạn không bị tạm giữ', 'You are not in Custody')); return ''; }
      g.useItem(p, 'bail');
      g.playBail(p);
      return L(`🔓 ${p.name} dùng Lệnh Bảo lãnh, lập tức tự do!`, `🔓 ${p.name} used Bail Order and walked free!`);
    }
    case 'subsidy': {
      g.useItem(p, 'subsidy');
      g.playSubsidy(p);
      return L(`🎁 ${p.name} nhận Trợ cấp Ngân sách +${formatMoney(ttc(200))}`, `🎁 ${p.name} claimed State Subsidy +${formatMoney(ttc(200))}`);
    }
    case 'debtCut': {
      g.useItem(p, 'debtCut');
      const cut = g.playDebtCut(p);
      return cut > 0
        ? L(`✂️ ${p.name} được Miễn giảm Nợ ${formatMoney(cut)}`, `✂️ ${p.name} had ${formatMoney(cut)} debt forgiven`)
        : L(`✂️ ${p.name} không có nợ để miễn`, `✂️ ${p.name} has no debt to forgive`);
    }
    case 'audit': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu kiểm toán không hợp lệ', 'Invalid audit target')); return ''; }
      g.useItem(p, 'audit');
      g.playAudit(p, t);
      return L(`🧾 ${p.name} kích hoạt Bão Kiểm toán lên ${t.name}, truy thu ${formatMoney(ttc(150))} tiền thuế`, `🧾 ${p.name} audited ${t.name} for ${formatMoney(ttc(150))} in back taxes`);
    }
    case 'poach': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu săn nhân tài không hợp lệ', 'Invalid poach target')); return ''; }
      const hasItems = Object.values(t.items || {}).some(v => v > 0);
      if (!hasItems) { err(L('Đối thủ không có thẻ vật phẩm nào', 'Target has no item cards')); return ''; }
      g.useItem(p, 'poach');
      const stolen = g.playPoach(p, t);
      return stolen
        ? L(`🧲 ${p.name} săn bài của ${t.name}, lấy được ${ITEMS[stolen]?.icon || '🃏'}${ITEMS[stolen]?.name || stolen}`, `🧲 ${p.name} poached ${ITEMS[stolen]?.icon || '🃏'}${ITEMS[stolen]?.name || stolen} from ${t.name}`)
        : L('🧲 Săn bài thất bại', '🧲 Poach failed');
    }
    case 'hedge': {
      g.useItem(p, 'hedge');
      g.playHedge(p);
      return L(`☂️ ${p.name} kích hoạt Bảo hiểm Phòng vệ: giảm nửa tiền thuê lần tới`, `☂️ ${p.name} activated Rent Hedge: next rent halved`);
    }
    case 'rush': {
      g.useItem(p, 'rush');
      g.playRush(p);
      return L(`⚡ ${p.name} kích hoạt Thẻ Thi công nhanh`, `⚡ ${p.name} activated Rush Build`);
    }
    case 'warp': {
      const tile = Number(msg.tileIdx);
      if (!(tile >= 0 && g.owner[tile] === p.id)) { err(L('Mục tiêu dịch chuyển không hợp lệ', 'Invalid warp target')); return ''; }
      g.useItem(p, 'warp');
      g.playWarp(p, tile);
      return L(`🌀 ${p.name} dịch chuyển đến ${tiles[tile].name}`, `🌀 ${p.name} warped to ${tiles[tile].name}`);
    }
    case 'doubleGo': {
      g.useItem(p, 'doubleGo');
      g.playDoubleGo(p);
      return L(`🏦 ${p.name} kích hoạt Gọi vốn Nhân đôi`, `🏦 ${p.name} activated Double GO`);
    }
    case 'freeze': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu đình chỉ không hợp lệ', 'Invalid freeze target')); return ''; }
      g.useItem(p, 'freeze');
      g.playFreeze(p, t);
      return L(`🛑 ${p.name} ban hành Lệnh Đình chỉ xây dựng đối với ${t.name}`, `🛑 ${p.name} issued a Construction Freeze on ${t.name}`);
    }
    case 'equalizeDebt': {
      g.useItem(p, 'equalizeDebt');
      const avg = g.playEqualizeDebt();
      return L(`💸 ${p.name} dùng Thẻ Bình quân Nợ, chia đều nợ của mọi người về ${formatMoney(avg)}`, `💸 ${p.name} played Debt Equalizer — everyone's debt is now ${formatMoney(avg)}`);
    }
    case 'reverse': {
      g.useItem(p, 'reverse');
      g.playReverse(p);
      return L(`🔄 ${p.name} kích hoạt Thẻ Đi ngược, lần tung tới đi lùi`, `🔄 ${p.name} activated Reverse Card — next move goes backward`);
    }
    default:
      err(L('Thẻ này không thể dùng chủ động', 'This card cannot be actively played'));
      return '';
  }
}

// ---------- 交易议价 ----------
async function runTrade(room, offer) {
  const g = room.game;
  const { buyerId, sellerId, tileIdx, price, initiator } = offer;
  const buyer = g.players[buyerId], seller = g.players[sellerId];
  const tileName = g.tiles[tileIdx].name;
  const buyerAI = !room.isHumanOnline(buyerId);
  const sellerAI = !room.isHumanOnline(sellerId);

  const execute = (finalPrice) => {
    if (!g.canTrade(buyer, seller, tileIdx, finalPrice)) {
      room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'reject', name: L('Hệ thống', 'System'), say: L('Điều kiện giao dịch đã thay đổi, không thể chốt', 'Trade conditions changed — cannot complete'), tileIdx, price: finalPrice });
      return;
    }
    g.executeTrade(buyer, seller, tileIdx, finalPrice);
    room.log(L(
      `🤝 Chốt giao dịch! ${buyer.name} mua <b>${tileName}</b> của ${seller.name} với giá <span class="gold">${formatMoney(finalPrice)}</span>`,
      `🤝 Deal closed! ${buyer.name} bought <b>${tileName}</b> from ${seller.name} for <span class="gold">${formatMoney(finalPrice)}</span>`,
    ), 'good');
    room.update();
  };
  const result = (seat, r, reqId = 0) => room.sendSeat(seat, {
    t: 'tradeResult', reqId, decision: r.decision, counterPrice: r.counterPrice || 0,
    say: r.say || '', name: sellerAI || r._bySeller ? seller.name : buyer.name, tileIdx, price,
  });

  if (sellerAI || buyerAI) {
    // 一方为 AI：由 AIBrain 评估
    const bySeller = sellerAI;
    const ai = bySeller ? seller : buyer;
    const r = bySeller
      ? await room.brain.evaluateTrade(buyer, seller, tileIdx, price)
      : await room.brain.evaluatePurchase(buyer, seller, tileIdx, price);
    if (r.say) room.say(ai.id, r.say);
    if (r.decision === 'accept') {
      execute(price);
      result(initiator, { decision: 'accept', say: r.say, _bySeller: bySeller });
    } else if (r.decision === 'reject') {
      room.log(L(`${ai.name} từ chối đề nghị của ${bySeller ? buyer.name : seller.name}`, `${ai.name} rejected ${bySeller ? buyer.name : seller.name}'s offer`));
      result(initiator, { decision: 'reject', say: r.say, _bySeller: bySeller });
    } else {
      // 还价：转达发起方，等 tradeResp
      const reqId = room.reqSeq++;
      const timer = setTimeout(() => {
        room.pending.delete(reqId);
        room.log(L(`${bySeller ? buyer.name : seller.name} không phản hồi giá đề xuất, hủy giao dịch`, `${bySeller ? buyer.name : seller.name} did not respond to the counter-offer — trade cancelled`));
      }, ASK_TIMEOUT);
      room.pending.set(reqId, {
        cat: 'trade', seat: initiator, timer, def: false,
        resolve: (accept) => {
          if (accept && g.canTrade(buyer, seller, tileIdx, r.counterPrice)) execute(r.counterPrice);
          else room.log(L(`${bySeller ? buyer.name : seller.name} từ chối mức giá đề xuất ${formatMoney(r.counterPrice)}`, `${bySeller ? buyer.name : seller.name} declined the counter-offer of ${formatMoney(r.counterPrice)}`));
        },
      });
      result(initiator, { decision: 'counter', counterPrice: r.counterPrice, say: r.say, _bySeller: bySeller }, reqId);
    }
    return;
  }

  // 人类 ↔ 人类：问卖方
  const reqId = room.reqSeq++;
  const timer = setTimeout(() => {
    room.pending.delete(reqId);
    room.log(L(`${seller.name} không phản hồi đề nghị của ${buyer.name}`, `${seller.name} did not respond to ${buyer.name}'s offer`));
    room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'reject', name: seller.name, say: L('Đối phương không phản hồi', 'No response from rival'), tileIdx, price });
  }, ASK_TIMEOUT);
  room.pending.set(reqId, {
    cat: 'trade', seat: sellerId, timer, def: false,
    resolve: (accept) => {
      if (accept) {
        execute(price);
        room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'accept', name: seller.name, say: '', tileIdx, price });
      } else {
        room.log(L(`${seller.name} từ chối đề nghị của ${buyer.name}`, `${seller.name} rejected ${buyer.name}'s offer`));
        room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'reject', name: seller.name, say: '', tileIdx, price });
      }
    },
  });
  room.sendSeat(sellerId, { t: 'ask', reqId, kind: 'trade', fromId: buyerId, fromName: buyer.name, tileIdx, price });
  room.broadcast({ t: 'wait', playerId: sellerId, kind: 'trade' }, sellerId);
}

// ---------- 房间管理 ----------
const rooms = new Map();

function makeCode() {
  for (let tries = 0; tries < 50; tries++) {
    const c = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    if (!rooms.has(c)) return c;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function destroyRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  if (room._roundTimerHandle) clearTimeout(room._roundTimerHandle);
  for (const e of room.pending.values()) clearTimeout(e.timer);
  for (const ws of room.conns.values()) { try { ws.close(); } catch { /* 忽略 */ } }
  rooms.delete(code);
  console.log(`[room ${code}] destroyed`);
}

function freeSeat(room) {
  const cap = room.maxSeats || DEFAULT_MAX_SEATS;
  for (let i = 0; i < cap; i++) if (!room.slots.some(s => s.seat === i)) return i;
  return -1;
}

// ---------- 单端口 HTTP (dist/) + WebSocket (/ws & /) ----------
function serveStatic(req, res) {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  if (pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    res.end('Method Not Allowed');
    return;
  }

  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.resolve(DIST_DIR, relPath);
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const sendFile = (target) => {
    const ext = path.extname(target).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = { 'Content-Type': mime };
    if (target.includes(`${path.sep}assets${path.sep}`)) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(target).pipe(res);
  };

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) {
      sendFile(filePath);
      return;
    }
    // SPA fallback to dist/index.html for routes without a file extension
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (!path.extname(pathname) && fs.existsSync(indexHtml)) {
      sendFile(indexHtml);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });
}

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

function onMessage(ws, msg) {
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

function onClose(ws) {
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
