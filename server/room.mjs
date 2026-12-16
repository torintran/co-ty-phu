// Room: one online match. Owns GameState + Engine, the net adapter that broadcasts events, and seat I/O.
import { DEFAULT_MAP_ID } from '../src/maps/registry.js';
import { ASK_TIMEOUT, DEFAULT_MAX_SEATS, FAST, SPEED, delay } from './config.mjs';
import { serializeState } from './serialize.mjs';
import { AIBrain, PERSONAS } from '../src/llm/ai.js';
import { BUY_LAND_DRAW_CHANCE, GO_SALARY, GameState, HOSPITAL_FEE, INDUSTRY_STATES, JAIL_FINE, JAIL_INDEX, LOTTERY_COST, LOTTERY_JACKPOT, LOTTERY_WIN_CHANCE, PARKING_DRAW_N, STAMINA_BUY_LAND, STAMINA_DICE, formatMoney } from '../src/core/state.js';
import { Engine } from '../src/core/engine.js';
import { cryptoShuffle } from '../src/core/rng.js';
import { tr } from '../src/i18n/index.js';
import { aiEndTurnOps } from './aiOps.mjs';
import { destroyRoom, rooms } from './rooms.mjs';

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
    this.destroyed = false;
    this._destroyTimer = null;
    this.lastActivity = Date.now();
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
    if (this.destroyed) return Promise.resolve();
    const prev = this._opQueue.get(seat) || Promise.resolve();
    const next = prev
      .then(() => { if (!this.destroyed) return fn(); })
      .catch(err => console.error(`[op queue seat ${seat}]`, err));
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

  resolvePrompt(seat, reqId, value) {
    const e = this.pending.get(reqId);
    if (!e || e.cat !== 'prompt' || e.seat !== seat) return;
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
    this.log(tr('server.room.gameStartedPlayersJoinedSimultaneous', { rosterLength: roster.length }), 'turn');

    try {
      await this.runRoundLoop();
    } catch (err) {
      console.error(`[room ${this.code}] engine error:`, err);
      this.log(tr('server.room.internalServerErrorMatchTerminated'), 'bad');
    }
    if (!this.destroyed) {
      this._destroyTimer = setTimeout(() => {
        if (rooms.get(this.code) === this) destroyRoom(this.code);
      }, 30_000);
    }
  }

  // ---------- 同步回合循环 ----------
  async runRoundLoop() {
    const g = this.game;
    const engine = this.engine;
    const brain = this.brain;
    const adapter = makeNetAdapter(this);

    while (!this.destroyed && !g.winner()) {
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
      this.log(tr('server.room.roundBeginsPlayersActingSimultaneously', { v: this.round + 1, aliveLength: alive.length, timerSec }), 'turn');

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
              this.log(tr('server.room.timedOutTurnAutoEnded', { pName: p.name }), 'muted');
            }
          }
          this._checkRoundEnd();
        }, timerSec * 1000);
        this._checkRoundEnd();
      });

      if (this.destroyed) return;
      if (!g.winner()) {
        await this.advanceRound(g);
      }
    }

    if (this.destroyed) return;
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
        this.log(tr('server.room.isHibernatingAndSkipsThis', { pName: p.name }), 'bad');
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
    if (this.destroyed) return;
    const useStamina = this.game.mode?.enableStamina !== false;
    await delay(300 / SPEED);
    if (this.destroyed) return;
    if (!useStamina || (p.stamina || 0) >= STAMINA_DICE) {
      await this._executePlayerRoll(p, engine, brain);
    }
    await delay(200 / SPEED);
    if (this.destroyed) return;
    if (!p.bankrupt) {
      aiEndTurnOps(this, p);
      await this._autoFreeDraw(p);
    }
  }

  async _executePlayerRoll(p, engine, brain) {
    if (this.destroyed) return;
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
    this.log(tr('server.room.rolled', { pName: p.name, d1, d2, v: doubles ? tr('server.room.rolled.doubles') : '' }));
    await delay(2600 / SPEED);

    if (doubles && this._doublesCount && this._doublesCount.get(p.id) >= 2) {
      this.log(tr('server.room.rolledDoubles3TimesIn', { pName: p.name }), 'bad');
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
      this.log(tr('server.room.passedGoAndCollected', { pName: p.name, money: formatMoney(GO_SALARY) }), 'good');
      const loot = g.drawItemPack(p, 1);
      if (loot.length) this.log(tr('server.room.goSupply', { gFormatDrawLoot: g.formatDrawLoot(loot) }), 'card');
    }

    await this._resolveLanding(p, total, brain);
    this.update();

    if (!p.bankrupt && doubles && !p.inJail && (!useStamina || (p.stamina || 0) >= STAMINA_DICE)) {
      this.log(tr('server.room.earnedAnExtraRoll', { pName: p.name }), 'good');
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
      this.log(tr('server.room.usedABailPassAnd', { pName: p.name }), 'good');
      return true;
    }
    if ((p.items?.bail || 0) > 0 && g.useItem(p, 'bail')) {
      g.playBail(p);
      this.broadcast({ t: 'itemCast', playerId: p.id, item: 'bail', name: p.name });
      this.log(tr('common.usedBailOrderToLeave', { pName: p.name }), 'good');
      return true;
    }
    if (p.money >= JAIL_FINE) {
      p.money -= JAIL_FINE;
      p.inJail = false;
      p.jailTurns = 0;
      this.log(tr('server.room.paidBailToLeaveRegulatory', { pName: p.name }), 'good');
      return true;
    }
    const d1 = g.rollDie();
    const d2 = g.rollDie();
    this.broadcast({ t: 'dice', d1, d2, playerId: p.id });
    await delay(2600 / SPEED);
    this.log(tr('server.room.rolledInCustody', { pName: p.name, d1, d2 }));
    if (d1 === d2) {
      p.inJail = false;
      p.jailTurns = 0;
      this.log(tr('server.room.rolledDoublesAndWalkedFree', { pName: p.name }), 'good');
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
      this.log(tr('server.room.failed3TimesForcedTo', { pName: p.name }), 'bad');
      const r = g.forcePay(p, JAIL_FINE, null);
      if (r.bankrupt) {
        this.log(tr('server.room.couldnTPayBailAnd', { pName: p.name }), 'bad');
        return false;
      }
      return true;
    }
    this.log(tr('server.room.failedToRollDoubles3', { pName: p.name, pJailTurns: p.jailTurns }), 'bad');
    return false;
  }

  async _resolveLanding(p, diceSum, brain) {
    if (p.bankrupt) return;
    const g = this.game;
    const i = p.position;
    const t = g.tiles[i];
    this.log(tr('server.room.landedOn', { pName: p.name, tName: t.name }));
    switch (t.type) {
      case 'go': break;
      case 'parking': {
        this.log(tr('server.room.rechargingAtTheResortOpening'));
        const loot = g.drawItemPack(p, PARKING_DRAW_N);
        if (loot.length) this.log(tr('common.resortSupply', { gFormatDrawLoot: g.formatDrawLoot(loot) }), 'card');
        await delay(400 / SPEED);
        break;
      }
      case 'jail':
        this.log(tr('common.justVisitingRegulatoryCustody'));
        await delay(400 / SPEED);
        break;
      case 'lottery': {
        this.log(tr('server.room.boughtALotteryTicket', { pName: p.name, money: formatMoney(LOTTERY_COST) }));
        const r = g.forcePay(p, LOTTERY_COST, null);
        if (r.bankrupt) { this.log(tr('server.room.couldnTAffordTheLottery', { pName: p.name }), 'bad'); break; }
        if (g.rng() < LOTTERY_WIN_CHANCE) {
          p.money += LOTTERY_JACKPOT;
          this.log(tr('server.room.hitTheJackpot', { pName: p.name, money: formatMoney(LOTTERY_JACKPOT) }), 'good');
        } else {
          this.log(tr('common.betterLuckNextTime'));
        }
        break;
      }
      case 'hospital': {
        const worth = g.netWorth(p);
        const fee = Math.max(HOSPITAL_FEE, HOSPITAL_FEE + Math.floor(worth * 0.03));
        this.log(tr('server.room.visitedGeneralHospitalInclWealth', { pName: p.name, money: formatMoney(fee) }));
        const r = g.forcePay(p, fee, null);
        if (r.bankrupt) this.log(tr('server.room.couldnTPayHospitalFees', { pName: p.name }), 'bad');
        break;
      }
      case 'tax': {
        this.log(tr('server.room.paid', { pName: p.name, tName: t.name, money: formatMoney(t.amount) }));
        const r = g.forcePay(p, t.amount, null);
        if (r.bankrupt) this.log(tr('server.room.wentBankruptFromTaxes', { pName: p.name }), 'bad');
        break;
      }
      case 'gotojail': {
        this.log(tr('server.room.violatedRulesAndWasSent', { pName: p.name }), 'bad');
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
      this.log(tr('common.ownPropertyStoppingByFor'));
      await delay(300 / SPEED);
      return;
    }
    if (ownerId < 0) {
      if (p.money < t.price) {
        this.log(tr('server.room.lacksFundsToBuy', { pName: p.name, tName: t.name, money: formatMoney(t.price) }), 'bad');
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
        this.log(tr('server.room.boughtFor', { pName: p.name, tName: t.name, money: formatMoney(t.price) }), 'good');
        if (g.rng() < BUY_LAND_DRAW_CHANCE) {
          const loot = g.drawItemPack(p, 1);
          if (loot.length) this.log(tr('common.openingGift', { gFormatDrawLoot: g.formatDrawLoot(loot) }), 'card');
        }
      } else if (!p.isAI && !this.aiManaged.has(p.id)) {
        this.log(tr('server.room.landedOnUnownedRequiresStamina', { pName: p.name, tName: t.name, STAMINA_BUY_LAND }), 'muted');
      }
      return;
    }
    const owner = g.players[ownerId];
    if (g.isMortgaged(i)) {
      this.log(tr('common.isMortgagedToTheBank', { tName: t.name }));
      await delay(300 / SPEED);
      return;
    }
    let rent = g.calcRent(i, diceSum);
    this.log(tr('server.room.belongsToRentDue', { tName: t.name, ownerName: owner.name, money: formatMoney(rent) }));
    if (rent > 0 && p.hedgeRent) {
      rent = Math.ceil(rent / 2);
      p.hedgeRent = false;
      this.log(tr('server.room.triggeredRentHedgeRentHalved', { pName: p.name, money: formatMoney(rent) }), 'good');
    }
    const r = g.forcePay(p, rent, owner);
    if (r.bankrupt) {
      this.log(tr('server.room.paidAllRemainingToAnd', { pName: p.name, money: formatMoney(r.paid), ownerName: owner.name }), 'bad');
    } else {
      this.log(tr('server.room.paidTo', { pName: p.name, money: formatMoney(r.paid), ownerName: owner.name }));
    }
    if (r.soldHouses > 0) this.log(tr('server.room.hadToSellBuildingS', { pName: p.name, rSoldHouses: r.soldHouses }), 'bad');
    if (r.mortgaged > 0) this.log(tr('server.room.mortgagedPropertyIes', { pName: p.name, rMortgaged: r.mortgaged }), 'bad');
    if (r.borrowed > 0) this.log(tr('server.room.tookAnEmergencyBankLoan', { pName: p.name, money: formatMoney(r.borrowed) }), 'bad');
  }

  async _applyCard(p, card, diceSum) {
    const g = this.game;
    const a = card.action;
    this.log(tr('common.card', { cardText: card.text }), 'card');
    switch (a.kind) {
      case 'money':
        if (a.amount >= 0) p.money += a.amount;
        else {
          const r = g.forcePay(p, -a.amount, null);
          if (r.bankrupt) this.log(tr('server.room.wentBankruptTryingToPay', { pName: p.name }), 'bad');
        }
        break;
      case 'moneyEach':
        for (const other of g.players) {
          if (other.id === p.id || other.bankrupt) continue;
          if (a.amount >= 0) {
            const r = g.forcePay(other, a.amount, p);
            if (r.bankrupt) this.log(tr('server.room.wasBankruptedByThisCard', { otherName: other.name }), 'bad');
          } else {
            const r = g.forcePay(p, -a.amount, other);
            if (r.bankrupt) { this.log(tr('server.room.wentBankruptPayingOthers', { pName: p.name }), 'bad'); break; }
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
          if (a.collectGo && r.passedGo) this.log(tr('common.passedGoAndCollected', { money: formatMoney(GO_SALARY) }), 'good');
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
          if (r.passedGo) this.log(tr('common.passedGoAndCollected', { money: formatMoney(GO_SALARY) }), 'good');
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
          this.log(tr('common.shiftedTo', { indIcon: ind.icon, indName: ind.name, stIcon: st.icon, stName: st.name }), 'card');
        }
        break;
      }
      case 'news': {
        const n = g.applyRandomNews(a.mode);
        const ind = n && g.groups[n.key];
        if (ind) {
          this.log(tr('server.room.marketNewsNewsMultiplier', { indIcon: ind.icon, indName: ind.name, v: a.mode === 'up' ? tr('server.room.marketNewsNewsMultiplier.bullish') : tr('server.room.marketNewsNewsMultiplier.bearish'), nFrom: n.from.toFixed(2), nTo: n.to.toFixed(2) }), 'card');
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
        this.log(tr('common.upkeepForBuildingSLandmark', { houses, hotels, money: formatMoney(cost) }));
        if (cost > 0) {
          const r = g.forcePay(p, cost, null);
          if (r.bankrupt) this.log(tr('server.room.wentBankruptFromRepairCosts', { pName: p.name }), 'bad');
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
      this.log(tr('common.turnSupply', { gFormatDrawLoot: g.formatDrawLoot(r.got) }), 'card');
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
        this.log(tr('server.room.industryNewsCycleShift', { indIcon: ind.icon, indName: ind.name, st }), 'card');
      }
    }
    this.round++;
    for (const p of g.alivePlayers()) {
      const audit = g.regulatorAudit(p);
      if (audit && audit.fine > 0) {
        this.log(tr('server.room.regulatorFine', { auditReason: audit.reason, money: formatMoney(audit.fine) }), 'bad');
        g.forcePay(p, audit.fine, null);
      } else if (audit && audit.fine === 0) {
        this.log(tr('server.room.regulator', { auditReason: audit.reason }), 'good');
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
