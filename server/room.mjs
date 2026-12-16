// Room: one online match. Owns GameState + Engine, the net adapter that broadcasts events, and seat I/O.
import { DEFAULT_MAP_ID } from '../src/maps/registry.js';
import { ASK_TIMEOUT, DEFAULT_MAX_SEATS, FAST, SPEED, delay } from './config.mjs';
import { serializeState } from './serialize.mjs';
import { AIBrain, PERSONAS } from '../src/llm/ai.js';
import { BUY_LAND_DRAW_CHANCE, GO_SALARY, GameState, HOSPITAL_FEE, INDUSTRY_STATES, JAIL_FINE, JAIL_INDEX, LOTTERY_COST, LOTTERY_JACKPOT, LOTTERY_WIN_CHANCE, PARKING_DRAW_N, STAMINA_BUY_LAND, STAMINA_DICE, formatMoney } from '../src/core/state.js';
import { Engine } from '../src/core/engine.js';
import { L } from '../src/i18n/index.js';
import { aiEndTurnOps } from './aiOps.mjs';
import { destroyRoom } from './rooms.mjs';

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
export function makeNetAdapter(room) {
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
