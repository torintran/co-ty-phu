// Core game state and rules (pure logic, no DOM / three.js; runs headless in Node).
// GameState keeps turn flow, movement, payments and save/load here; each rules domain
// (stocks, property, bank, company, items...) is a mixin in src/core/rules/*.js.
// 核心游戏状态与规则（纯逻辑，无 DOM / Three 依赖，可无头测试）
// 现代商业版：行业景气、银行贷款、地产抵押、创办公司、道具
import { TILES, INDUSTRIES, INDUSTRY_STATES, GO_SALARY, JAIL_INDEX, JAIL_FINE, START_MONEY, MAX_HOUSES, LOAN_INTEREST, COMPANY_FOUND_COST, COMPANY_MAX_LEVEL, companyUpgradeCost, STOCK_INDUSTRIES, STOCK_UNIT_BASE, STOCK_SPREAD, HEAT_PER_BUY, SHARE_RENT_PER, RENT_BOOST_CAP, DIVIDEND_PER_SHARE, MAX_SHARES_PER_IND, MAX_MARKET_SHARES, MAX_SHORT_PER_IND, SHORT_MARGIN_RATIO, livingZoneFromDie, LIVING_ZONES, calcLivingRentAmount, LIVING_RENT_FREE_SEC, LIVING_RENT_PER_SEC, LIVING_RENT_MAX, OP_TIME_FREE_SEC, OP_TIME_RATE, OP_TIME_MAX, COMPANY_TOTAL_SHARES, COMPANY_IPO_MIN_LEVEL, SHARE_PLEDGE_LOAN, ITEMS, ITEM_DRAW_WEIGHTS, ITEM_STACK_CAP, HAND_CAP, FREE_DRAWS_PER_TURN, PAID_DRAW_COST, PAID_DRAWS_PER_TURN, BUY_LAND_DRAW_CHANCE, GO_DRAW_N, PARKING_DRAW_N, LOTTERY_COST, LOTTERY_JACKPOT, LOTTERY_WIN_CHANCE, HOSPITAL_FEE, DICE_COST, ITEM_MARKET_BASE, STAMINA_MAX, STAMINA_REGEN, STAMINA_DICE, STAMINA_BUY_LAND, STAMINA_BUILD, ttc, formatMoney, CURRENCY_SYMBOL, CURRENCY_NAME, MONEY_SCALE } from '../data/tiles.js';
import { tr } from '../i18n/index.js';
import { getMap, getGameMode, GAME_MODES } from '../maps/registry.js';
import { applyMixins } from '../util/mixin.js';
import { cryptoRandomFloat, cryptoRandomInt, cryptoShuffle } from './rng.js';
import { emptyMap, PROPERTY_TYPES, normalizeCompany } from './rules/shared.js';
import { IndustryMixin } from './rules/industry.js';
import { PropertyMixin } from './rules/property.js';
import { StocksMixin } from './rules/stocks.js';
import { LivingMixin } from './rules/living.js';
import { BankMixin } from './rules/bank.js';
import { CompanyMixin } from './rules/company.js';
import { ItemsMixin } from './rules/items.js';

export { normalizeCompany };

export {
  TILES, INDUSTRIES, INDUSTRY_STATES, GO_SALARY, JAIL_INDEX, JAIL_FINE, START_MONEY, MAX_HOUSES,
  COMPANY_FOUND_COST, COMPANY_MAX_LEVEL, companyUpgradeCost,
  STOCK_INDUSTRIES, STOCK_UNIT_BASE, STOCK_SPREAD, HEAT_PER_BUY, SHARE_RENT_PER,
  RENT_BOOST_CAP, DIVIDEND_PER_SHARE, MAX_SHARES_PER_IND, MAX_MARKET_SHARES,
  MAX_SHORT_PER_IND, SHORT_MARGIN_RATIO,
  livingZoneFromDie, LIVING_ZONES, calcLivingRentAmount,
  LIVING_RENT_FREE_SEC, LIVING_RENT_PER_SEC, LIVING_RENT_MAX,
  OP_TIME_FREE_SEC, OP_TIME_RATE, OP_TIME_MAX,
  COMPANY_TOTAL_SHARES, COMPANY_IPO_MIN_LEVEL, SHARE_PLEDGE_LOAN,
  ITEMS, ITEM_DRAW_WEIGHTS, ITEM_STACK_CAP, FREE_DRAWS_PER_TURN, PAID_DRAW_COST,
  PAID_DRAWS_PER_TURN, BUY_LAND_DRAW_CHANCE, GO_DRAW_N, PARKING_DRAW_N,
  LOTTERY_COST, LOTTERY_JACKPOT, LOTTERY_WIN_CHANCE, HOSPITAL_FEE, DICE_COST, ITEM_MARKET_BASE, STAMINA_MAX, STAMINA_REGEN, STAMINA_DICE, STAMINA_BUY_LAND, STAMINA_BUILD, HAND_CAP,
  ttc, formatMoney, CURRENCY_SYMBOL, CURRENCY_NAME, MONEY_SCALE,
  getMap, getGameMode, GAME_MODES,
};


export class GameState {
  constructor(playerConfigs, rngOrOpts = null) {
    const opts = typeof rngOrOpts === 'function'
      ? { rng: rngOrOpts }
      : (rngOrOpts && typeof rngOrOpts === 'object' ? rngOrOpts : {});
    const hasCustomRng = typeof opts.rng === 'function';
    Object.defineProperty(this, '_useCryptoRng', {
      value: !hasCustomRng,
      writable: false,
      configurable: false,
      enumerable: false,
    });
    if (hasCustomRng) {
      this.rng = opts.rng;
    } else {
      Object.defineProperty(this, 'rng', {
        value: cryptoRandomFloat,
        writable: false,
        configurable: false,
        enumerable: true,
      });
    }
    this.map = getMap(opts.mapId || 'classic-biz');
    this.mapId = this.map.id;
    this.mode = getGameMode(opts.mode || opts.modeId || 'tycoon');
    this.modeId = this.mode.id;
    this._stockGroups = Object.keys(this.map.groups).filter(k => k !== 'railroad' && k !== 'utility');

    this.players = playerConfigs.map((c, i) => ({
      id: i,
      name: c.name,
      isAI: !!c.isAI,
      persona: c.persona || null,
      tokenKind: Number.isInteger(c.tokenKind) ? ((c.tokenKind % 8) + 8) % 8 : (i % 8),
      money: START_MONEY,
      position: 0,
      inJail: false,
      jailTurns: 0,
      jailCards: 0,
      bankrupt: false,
      debt: 0,
      company: null,
      skipTurns: 0,
      stocks: this._emptyStocks(),
      shorts: this._emptyStocks(),
      stockAvgCost: this._emptyStocks(),
      shortAvgPrice: this._emptyStocks(),
      homeZone: null,
      items: {
        remote: 1, boost: 0, rentFree: 0, permit: 2, charter: 1,
        demolish: 0, equalize: 0, rob: 0, swap: 0, hibernate: 0, intel: 0,
      },
      freeDrawsLeft: FREE_DRAWS_PER_TURN,
      paidDrawsUsed: 0,
      ledger: [],
      stamina: STAMINA_MAX,
    }));
    // 开局再抽 2 张补给（加权），起步就能用卡
    for (const p of this.players) {
      this.drawItemPack(p, 2);
      p.freeDrawsLeft = FREE_DRAWS_PER_TURN;
      p.paidDrawsUsed = 0;
    }
    this.owner = new Array(this.tiles.length).fill(-1);
    this.houses = new Array(this.tiles.length).fill(0);
    this.mortgaged = new Set();
    // 行业景气（0~3，初始平稳=1）
    this.industry = {};
    for (const key of Object.keys(this.groups)) this.industry[key] = 1;
    // 购产热度：买入该行业地产次数累计（释放时回落）
    this.marketHeat = this._emptyHeat();
    // 资讯对股价的倍率（1 为中性）
    this.newsMult = this._emptyNews();
    /** 股市是否开市（周一～五 true；周六日 false；由 GameClock 同步） */
    this.marketOpen = true;
    /** 展示用：周几 / T+ */
    this.calendarMeta = { weekday: tr('common.mon'), tPlus: 0, dayNumber: 0 };
    // K 线历史（lightweight-charts 用）
    this.kline = {};
    for (const k of this.stockGroups) this.kline[k] = [];
    // 公告板：{ id, text, icon, industry, mode, expireTurn }
    this.newsBoard = [];
    this._newsSeq = 1;
    this._candleTime = Math.floor(Date.now() / 1000) - 7 * 86400;
    this.blackMarket = [];
    this._blackMarketSeq = 0;
    this.chanceDeck = this._shuffle(this.chanceCards.map((c, i) => i));
    this.chestDeck = this._shuffle(this.chestCards.map((c, i) => i));
    this.turnOrder = this.players.map(p => p.id);
    this.turn = 0;
    // 预热各行业 K 线
    if (this.mode.enableStocks) {
      for (const k of this.stockGroups) this._seedKline(k, 48);
    }
  }

  get tiles() { return this.map.tiles; }
  get groups() { return this.map.groups; }
  get stockGroups() { return this._stockGroups; }
  get chanceCards() { return this.map.decks.chance; }
  get chestCards() { return this.map.decks.chest; }
  tile(i) { return this.tiles[i]; }

  _emptyStocks() { return emptyMap(this._stockGroups, 0); }
  _emptyHeat() { return emptyMap(this._stockGroups, 0); }
  _emptyNews() { return emptyMap(this._stockGroups, 1); }

  randomInt(min, max) {
    if (this._useCryptoRng) return cryptoRandomInt(min, max);
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (hi <= lo) return lo;
    return lo + Math.floor(this.rng() * (hi - lo + 1));
  }

  _shuffle(arr) {
    return cryptoShuffle(arr, (lo, hi) => this.randomInt(lo, hi));
  }

  alivePlayers() { return this.players.filter(p => !p.bankrupt); }

  setTurnOrder(order) {
    if (!Array.isArray(order) || order.length !== this.players.length) return;
    const seen = new Set();
    for (const id of order) {
      if (!Number.isInteger(id) || id < 0 || id >= this.players.length || seen.has(id)) return;
      seen.add(id);
    }
    this.turnOrder = order.slice();
  }

  nextPlayerIndex(from) {
    const order = Array.isArray(this.turnOrder) && this.turnOrder.length === this.players.length
      ? this.turnOrder
      : this.players.map(p => p.id);
    const n = order.length;
    if (!n) return -1;
    const startPos = from < 0 ? -1 : order.indexOf(from);
    for (let k = 1; k <= n; k++) {
      const id = order[(startPos + k) % n];
      if (!this.players[id]?.bankrupt) return id;
    }
    return -1;
  }

  winner() {
    const alive = this.alivePlayers();
    return alive.length === 1 ? alive[0] : null;
  }

  rollDie() { return this.randomInt(1, 6); }

  // ---------- 移动 ----------
  recordTransaction(player, amount, reason) {
    if (!player.ledger) player.ledger = [];
    player.ledger.push({ turn: this.turn, amount, balance: player.money, reason });
    if (player.ledger.length > 150) player.ledger.splice(0, player.ledger.length - 150);
  }

  /**
   * @param {{ dice?: boolean }} [opts] dice=true 表示掷骰移动：仅此时消耗「反向卡」
   * @returns {{ from, to, passedGo, steps }} steps 为实际带方向的步数（供动画使用）
   */
  moveSteps(player, steps, opts = {}) {
    if (opts.dice && player.reverseWalk) {
      steps = -steps;
      player.reverseWalk = false;
    }
    const from = player.position;
    let to = from + steps;
    let passedGo = false;
    if (steps > 0) {
      passedGo = to >= this.tiles.length;
      to %= this.tiles.length;
    } else {
      to = ((to % this.tiles.length) + this.tiles.length) % this.tiles.length;
    }
    player.position = to;
    if (passedGo) { player.money += GO_SALARY; this.recordTransaction(player, GO_SALARY, tr('state.passedGoFunding')); }
    if (passedGo && player.doubleGo) {
      player.money += GO_SALARY;
      player.doubleGo = false;
      this.recordTransaction(player, GO_SALARY, tr('state.doubleGoFunding'));
    }
    return { from, to, passedGo, steps };
  }

  moveTo(player, target, collectGo) {
    const from = player.position;
    player.position = target;
    if (collectGo && target <= from) { player.money += GO_SALARY; this.recordTransaction(player, GO_SALARY, tr('state.passedGoFunding')); }
    return { from, to: target };
  }

  sendToJail(player) {
    player.position = JAIL_INDEX;
    player.inJail = true;
    player.jailTurns = 0;
  }

  /** 回合开始结算：公司营收 + 入股股息 + 行业股分红 + 贷款利息 */
  applyTurnStart(player) {
    this.refreshDrawCharges(player);
    player.stamina = Math.min(STAMINA_MAX, (player.stamina ?? STAMINA_MAX) + STAMINA_REGEN);
    const revenue = this.companyRevenue(player);
    if (revenue > 0) player.money += revenue;

    let equityDiv = 0;
    for (const other of this.players) {
      if (other.id === player.id || other.bankrupt || !other.company) continue;
      equityDiv += this.companyInvestorDividend(player, other);
    }
    if (equityDiv > 0) player.money += equityDiv;

    const stockDiv = this.calcStockDividend(player);
    // 多头分红为正；空头付息为负
    if (stockDiv > 0) player.money += stockDiv;
    else if (stockDiv < 0) {
      const due = -stockDiv;
      if (player.money >= due) player.money -= due;
      else this.forcePay(player, due, null);
    }

    let interest = 0;
    if (player.debt > 0) {
      interest = Math.ceil(player.debt * LOAN_INTEREST);
      player.debt += interest;
    }

    // 地产维护费：每块地 Ŧ5万 + 每级建筑 Ŧ3万
    let maint = 0;
    for (const i of this.playerProperties(player.id)) {
      maint += ttc(5);
      if (this.houses[i] > 0) maint += this.houses[i] * ttc(3);
    }
    if (maint > 0 && player.money >= maint) {
      player.money -= maint;
    } else if (maint > 0) {
      const r = this.forcePay(player, maint, null);
      if (r.bankrupt) return { revenue, interest, dividend: stockDiv + equityDiv, stockDiv, equityDiv, maint };
    }

    return { revenue, interest, dividend: stockDiv + equityDiv, stockDiv, equityDiv, maint };
  }

  /**
   * 催收法拍：地产（含建筑）收归银行，所得优先偿还贷款，余额返还现金
   * @returns {{ tileIdx, proceeds, repaid }}
   */
  forecloseProperty(player, tileIdx) {
    const t = this.tiles[tileIdx];
    if (this.owner[tileIdx] !== player.id) return null;
    let proceeds = 0;
    while (this.houses[tileIdx] > 0) {
      this.houses[tileIdx]--;
      proceeds += Math.floor((t.houseCost || 0) / 2);
    }
    if (!this.isMortgaged(tileIdx)) proceeds += this.mortgageValue(tileIdx);
    this.mortgaged.delete(tileIdx);
    this.owner[tileIdx] = -1;
    if (t.type === 'property' && this.stockGroups.includes(t.color)) this.onPropertyReleased(t.color);
    const repaid = Math.min(proceeds, player.debt);
    player.debt -= repaid;
    player.money += proceeds - repaid;
    this.recordTransaction(player, proceeds - repaid, tr('state.foreclosed', { tName: t.name }));
    return { tileIdx, proceeds, repaid };
  }

  // ---------- 支付 / 破产 ----------
  /**
   * 强制支付：自动卖房 → 自动抵押 → 信用贷款 → 破产
   * @returns {{paid, bankrupt, soldHouses, mortgaged, borrowed}}
   */
  forcePay(player, amount, creditor = null) {
    let sold = 0, mort = 0, borrowed = 0;
    while (player.money < amount) {
      const props = this.playerProperties(player.id).filter(i => this.houses[i] > 0);
      if (props.length === 0) break;
      props.sort((a, b) => this.tiles[b].houseCost - this.tiles[a].houseCost);
      this.sellHouse(player, props[0]);
      sold++;
    }
    while (player.money < amount) {
      const props = this.playerProperties(player.id).filter(i => this.canMortgage(player, i));
      if (props.length === 0) break;
      props.sort((a, b) => this.tiles[b].price - this.tiles[a].price);
      this.mortgage(player, props[0]);
      mort++;
    }
    if (player.money < amount) {
      const need = amount - player.money;
      const room = this.creditLimit(player) - player.debt;
      const take = Math.min(need, Math.max(0, room));
      if (take > 0 && this.borrow(player, take)) borrowed = take;
    }
    if (player.money >= amount) {
      player.money -= amount;
      if (creditor) creditor.money += amount;
      return { paid: amount, bankrupt: false, soldHouses: sold, mortgaged: mort, borrowed };
    }
    const rest = player.money;
    player.money = 0;
    if (creditor) creditor.money += rest;
    this._eliminate(player);
    return { paid: rest, bankrupt: true, soldHouses: sold, mortgaged: mort, borrowed };
  }

  _eliminate(player) {
    player.bankrupt = true;
    player.inJail = false;
    player.debt = 0;
    player.jailCards = 0;
    player.skipTurns = 0;
    for (const k of Object.keys(player.items)) player.items[k] = 0;
    player.stocks = this._emptyStocks();
    player.shorts = this._emptyStocks();
    // 他人公司中的股权作废（进 freeFloat 若已 IPO，否则销毁到创始人）
    for (const other of this.players) {
      if (!other.company?.holders?.[player.id]) continue;
      const n = other.company.holders[player.id];
      delete other.company.holders[player.id];
      if (other.company.ipo) other.company.freeFloat += n;
      else other.company.holders[other.id] = (other.company.holders[other.id] || 0) + n;
    }
    // 自己的公司解散：股权清零
    player.company = null;
    if (Array.isArray(this.blackMarket)) {
      this.blackMarket = this.blackMarket.filter(e => e.sellerId !== player.id);
    }
    if (player.pendingListings) player.pendingListings = [];
    this.tiles.forEach((t, i) => {
      if (this.owner[i] === player.id) {
        if (t.type === 'property' && this.stockGroups.includes(t.color)) this.onPropertyReleased(t.color);
        this.owner[i] = -1;
        this.houses[i] = 0;
        this.mortgaged.delete(i);
      }
    });
  }

  netWorth(player) {
    let v = player.money - player.debt;
    for (const i of this.playerProperties(player.id)) {
      v += this.tiles[i].price + this.houses[i] * (this.tiles[i].houseCost || 0);
    }
    // 公司净值按有效持股占比
    if (player.company) {
      normalizeCompany(player.company, player.id);
      const eff = this.effectiveCompanyShares(player, player.id);
      v += Math.round(this.companyValue(player) * eff / COMPANY_TOTAL_SHARES);
    }
    // 入股他人公司
    for (const other of this.players) {
      if (other.id === player.id || !other.company) continue;
      const sh = other.company.holders?.[player.id] || 0;
      if (sh > 0) v += sh * this.companySharePrice(other);
    }
    v += this.stockPortfolioValue(player);
    return v;
  }

  // ---------- 交易 ----------
  /** 交易合法性：无建筑、未抵押、双方未破产、买家付得起 */
  canTrade(buyer, seller, tileIdx, price) {
    if (!buyer || !seller || buyer.id === seller.id) return false;
    if (buyer.bankrupt || seller.bankrupt) return false;
    if (!PROPERTY_TYPES.includes(this.tiles[tileIdx]?.type)) return false;
    if (this.owner[tileIdx] !== seller.id) return false;
    if (this.houses[tileIdx] > 0 || this.isMortgaged(tileIdx)) return false;
    if (!Number.isFinite(price) || price <= 0 || buyer.money < price) return false;
    return true;
  }

  executeTrade(buyer, seller, tileIdx, price) {
    if (!this.canTrade(buyer, seller, tileIdx, price)) return false;
    const p = Math.round(price);
    buyer.money -= p;
    seller.money += p;
    // 产权转移不改变全场「已售地产」数量，热度不变
    this.owner[tileIdx] = buyer.id;
    const tName = this.tiles[tileIdx]?.name || '';
    this.recordTransaction(buyer, -p, tr('rules.property.bought', { tName }));
    this.recordTransaction(seller, p, tr('rules.property.soldBuildingOn', { tName }));
    return true;
  }

  // ---------- 卡牌（AI 加权随机 + 牌堆） ----------
  /**
   * AI 随机抽卡：按局势加权，再与牌堆结合
   * - 穷则多偏向得钱/道具；富则多偏向风险/行业波动
   */
  drawCard(deck, player = null) {
    const pool = deck === 'chance' ? this.chanceCards : this.chestCards;
    const d = deck === 'chance' ? this.chanceDeck : this.chestDeck;
    // 按抽卡玩家的现金加权（未传入时退回首个存活玩家）
    const p = player || this.alivePlayers()[0];
    const money = p?.money ?? ttc(1000);
    const weights = pool.map((card) => {
      let w = 1;
      const k = card.action?.kind;
      if (money < ttc(400)) {
        if (k === 'money' && card.action.amount > 0) w += 2;
        if (k === 'item') w += 1.5;
        if (k === 'money' && card.action.amount < 0) w *= 0.5;
        if (k === 'jail') w *= 0.4;
      } else if (money > ttc(2000)) {
        if (k === 'industry' || k === 'news') w += 1.5;
        if (k === 'money' && card.action.amount < 0) w += 0.8;
      }
      if (k === 'news' || k === 'item' && card.action.item === 'intel') w += 0.6;
      return w;
    });
    // 70% AI 加权从全池抽，30% 走牌堆（保留洗牌感）
    let idx;
    if (this.rng() < 0.7 || !d.length) {
      const sum = weights.reduce((a, b) => a + b, 0);
      let r = this.rng() * sum;
      idx = 0;
      for (let i = 0; i < weights.length; i++) {
        r -= weights[i];
        if (r <= 0) { idx = i; break; }
      }
      // 与牌堆同步：若在牌堆中则移到末尾
      const pos = d.indexOf(idx);
      if (pos >= 0) {
        d.splice(pos, 1);
        if (pool[idx].action.kind !== 'jailCard') d.push(idx);
      }
    } else {
      idx = d.shift();
      if (pool[idx].action.kind !== 'jailCard') d.push(idx);
    }
    return { card: pool[idx], deck };
  }

  nearestOfType(position, type) {
    for (let k = 1; k <= this.tiles.length; k++) {
      const i = (position + k) % this.tiles.length;
      if (this.tiles[i].type === type) return i;
    }
    return position;
  }

  // ---------- 存档序列化 ----------
  serialize() {
    return {
      mapId: this.mapId,
      modeId: this.modeId,
      players: this.players,
      owner: this.owner,
      houses: this.houses,
      mortgaged: [...this.mortgaged],
      industry: this.industry,
      marketHeat: this.marketHeat,
      newsMult: this.newsMult,
      marketOpen: this.marketOpen !== false,
      calendarMeta: this.calendarMeta || null,
      kline: this.kline,
      _candleTime: this._candleTime,
      newsBoard: this.newsBoard,
      chanceDeck: this.chanceDeck,
      chestDeck: this.chestDeck,
      turnOrder: this.turnOrder,
      turn: this.turn,
      blackMarket: this.blackMarket,
      _blackMarketSeq: this._blackMarketSeq,
    };
  }

  /** Fill fields an older save or a lean network snapshot may lack. */
  _normalizePlayer(p) {
    for (const key of ['stocks', 'shorts', 'stockAvgCost', 'shortAvgPrice']) {
      if (!p[key]) p[key] = this._emptyStocks();
      else for (const k of this.stockGroups) if (p[key][k] == null) p[key][k] = 0;
    }
    if (!p.items) p.items = {};
    if (p.items.intel == null) p.items.intel = 0;
    if (p.items.permit == null) p.items.permit = 0;
    if (p.items.charter == null) p.items.charter = 0;
    if (p.freeDrawsLeft == null) p.freeDrawsLeft = 0;
    if (p.paidDrawsUsed == null) p.paidDrawsUsed = 0;
    if (!Number.isInteger(p.tokenKind)) p.tokenKind = p.id % 8;
    if (p.company) normalizeCompany(p.company, p.id);
  }

  /**
   * Network snapshot sent to online players: the save format without the card decks (their order is
   * secret) and, unless asked, without the K-line history (large; sent at start and on market changes).
   */
  netSnapshot({ includeKline = false, maxLedger = 20 } = {}) {
    const s = this.serialize();
    delete s.chanceDeck;
    delete s.chestDeck;
    if (!includeKline) delete s.kline;
    s.players = this.players.map(p => (Array.isArray(p.ledger) && p.ledger.length > maxLedger
      ? { ...p, ledger: p.ledger.slice(-maxLedger) }
      : p));
    return s;
  }

  /**
   * Online mirror: copy a server snapshot into this object IN PLACE, keeping the identity of the game and of
   * every player object, so open panels and prompts that hold `game` / `player` always see current values.
   */
  applySnapshot(data) {
    if (!data) return this;
    const incoming = Array.isArray(data.players) ? data.players : [];
    incoming.forEach((src, i) => {
      const cur = this.players[i];
      if (cur && cur.id === src.id) Object.assign(cur, src);
      else this.players[i] = src;
      this._normalizePlayer(this.players[i]);
    });
    this.players.length = incoming.length;
    for (const key of ['owner', 'houses', 'industry', 'newsBoard', 'blackMarket', 'turnOrder']) {
      if (data[key] !== undefined) this[key] = data[key];
    }
    if (data.mortgaged) this.mortgaged = new Set(data.mortgaged);
    if (data.marketHeat) this.marketHeat = { ...this._emptyHeat(), ...data.marketHeat };
    if (data.newsMult) this.newsMult = { ...this._emptyNews(), ...data.newsMult };
    if (data.marketOpen !== undefined) this.marketOpen = data.marketOpen !== false;
    if (data.calendarMeta) this.calendarMeta = data.calendarMeta;
    if (data.kline) this.kline = data.kline;
    if (Number.isFinite(data._candleTime)) this._candleTime = data._candleTime;
    if (Number.isFinite(data.turn)) this.turn = data.turn;
    if (Number.isFinite(data._blackMarketSeq)) this._blackMarketSeq = data._blackMarketSeq;
    return this;
  }

  static deserialize(data) {
    const g = new GameState([], { mapId: data.mapId || 'classic-biz', mode: data.modeId || 'tycoon' });
    g.players = data.players;
    for (const p of g.players) g._normalizePlayer(p);
    g.owner = data.owner;
    g.houses = data.houses;
    g.mortgaged = new Set(data.mortgaged);
    g.industry = data.industry;
    g.marketHeat = data.marketHeat ? { ...g._emptyHeat(), ...data.marketHeat } : g._emptyHeat();
    g.newsMult = data.newsMult ? { ...g._emptyNews(), ...data.newsMult } : g._emptyNews();
    g.marketOpen = data.marketOpen !== false;
    g.calendarMeta = data.calendarMeta || { weekday: tr('common.mon'), tPlus: 0, dayNumber: 0, marketOpen: g.marketOpen };
    g.kline = data.kline || {};
    if (Number.isFinite(data._candleTime)) {
      g._candleTime = data._candleTime;
    } else {
      let maxT = g._candleTime;
      for (const bars of Object.values(g.kline)) {
        if (Array.isArray(bars) && bars.length) {
          const t = bars[bars.length - 1]?.time;
          if (Number.isFinite(t) && t > maxT) maxT = t;
        }
      }
      g._candleTime = maxT;
    }
    if (g.mode.enableStocks) {
      for (const k of g.stockGroups) {
        if (!g.kline[k]?.length) g._seedKline(k, 40);
      }
    }
    g.newsBoard = data.newsBoard || [];
    g.chanceDeck = data.chanceDeck;
    g.chestDeck = data.chestDeck;
    g.turnOrder = Array.isArray(data.turnOrder) && data.turnOrder.length === g.players.length
      ? data.turnOrder.slice()
      : g.players.map(p => p.id);
    g.turn = data.turn || 0;
    g.blackMarket = data.blackMarket || [];
    g._blackMarketSeq = data._blackMarketSeq || 0;
    g._newsSeq = (data._newsSeq || 0) || Math.max(g.turn, 0);
    return g;
  }
}

applyMixins(GameState, IndustryMixin, PropertyMixin, StocksMixin, LivingMixin, BankMixin, CompanyMixin, ItemsMixin);
