// GameState mixin: item cards (hand cards) and their effects.
import { FREE_DRAWS_PER_TURN, HAND_CAP, ITEMS, ITEM_DRAW_WEIGHTS, ITEM_MARKET_BASE, ITEM_STACK_CAP, PAID_DRAWS_PER_TURN, PAID_DRAW_COST, ttc } from '../../data/tiles.js';
import { tr } from '../../i18n/index.js';
import { PROPERTY_TYPES } from './shared.js';

export class ItemsMixin {
  // ---------- 道具 / 抽牌系统 ----------
  giveItem(player, item, n = 1) {
    if (!player.items) player.items = {};
    const cur = player.items[item] || 0;
    const typeRoom = Math.max(0, ITEM_STACK_CAP - cur);
    let add = Math.max(0, Math.min(n, typeRoom));
    if (add <= 0) return 0;
    const total = this.countItems(player);
    const handRoom = Math.max(0, HAND_CAP - total);
    const actualAdd = Math.min(add, handRoom);
    if (actualAdd > 0) player.items[item] = cur + actualAdd;
    const overflow = add - actualAdd;
    if (overflow > 0) {
      if (!player.pendingListings) player.pendingListings = [];
      for (let i = 0; i < overflow; i++) player.pendingListings.push(item);
    }
    return actualAdd;
  }

  useItem(player, item) {
    if ((player.items[item] || 0) <= 0) return false;
    player.items[item]--;
    return true;
  }

  /** 手牌总数 */
  countItems(player) {
    if (!player?.items) return 0;
    return Object.values(player.items).reduce((s, n) => s + (n || 0), 0);
  }

  /**
   * 从补给包加权抽 n 张（遵守单种上限）
   * @returns {{ item: string, name: string, icon: string, n: number }[]}
   */
  drawItemPack(player, n = 1) {
    n = Math.max(0, n | 0);
    const got = [];
    for (let i = 0; i < n; i++) {
      const item = this._rollItemKey(player);
      if (!item) break;
      const added = this.giveItem(player, item, 1);
      if (added <= 0) continue;
      const meta = ITEMS[item] || { name: item, icon: '🃏' };
      const last = got[got.length - 1];
      if (last && last.item === item) last.n += added;
      else got.push({ item, name: meta.name, icon: meta.icon, n: added });
    }
    return got;
  }

  /** 加权抽一张键名；若全满则返回 null */
  _rollItemKey(player) {
    const entries = Object.entries(ITEM_DRAW_WEIGHTS).filter(([k]) => {
      const cur = player.items?.[k] || 0;
      return cur < ITEM_STACK_CAP;
    });
    if (!entries.length) return null;
    const sum = entries.reduce((s, [, w]) => s + w, 0);
    let r = this.rng() * sum;
    for (const [k, w] of entries) {
      r -= w;
      if (r <= 0) return k;
    }
    return entries[entries.length - 1][0];
  }

  /** 回合开始重置免费/付费抽牌额度 */
  refreshDrawCharges(player) {
    player.freeDrawsLeft = FREE_DRAWS_PER_TURN;
    player.paidDrawsUsed = 0;
  }

  canFreeDraw(player) {
    return !player.bankrupt
      && (player.freeDrawsLeft || 0) > 0
      && this.countItems(player) < HAND_CAP
      && !!this._rollItemKey(player);
  }

  canPaidDraw(player) {
    return !player.bankrupt
      && (player.paidDrawsUsed || 0) < PAID_DRAWS_PER_TURN
      && player.money >= PAID_DRAW_COST
      && this.countItems(player) < HAND_CAP
      && !!this._rollItemKey(player);
  }

  /**
   * 消耗一次免费抽 / 付费抽
   * @param {'free'|'paid'} mode
   * @returns {{ got: object[], cost: number } | null}
   */
  takeDraw(player, mode = 'free') {
    if (mode === 'paid') {
      if (!this.canPaidDraw(player)) return null;
      const got = this.drawItemPack(player, 1);
      if (!got.length) return null;
      player.money -= PAID_DRAW_COST;
      player.paidDrawsUsed = (player.paidDrawsUsed || 0) + 1;
      return { got, cost: PAID_DRAW_COST, mode: 'paid' };
    }
    if (!this.canFreeDraw(player)) return null;
    const got = this.drawItemPack(player, 1);
    if (!got.length) return null;
    player.freeDrawsLeft = (player.freeDrawsLeft || 0) - 1;
    return { got, cost: 0, mode: 'free' };
  }

  /** 格式化抽牌结果文案 */
  formatDrawLoot(got) {
    if (!got?.length) return tr('rules.items.empty');
    return got.map(g => `${g.icon}${g.name}×${g.n}`).join(', ');
  }

  // ---------- 卡牌黑市 ----------
  autoPriceItem(player, item) {
    const base = ITEM_MARKET_BASE[item] || ttc(10);
    const price = Math.round(base * (0.7 + this.rng() * 0.6));
    return this.listOnMarket(player, item, price);
  }

  listOnMarket(seller, item, price) {
    if (!this.blackMarket) this.blackMarket = [];
    if (!this._blackMarketSeq) this._blackMarketSeq = 0;
    const id = ++this._blackMarketSeq;
    this.blackMarket.push({ id, sellerId: seller.id, item, price, listedTurn: this.turn });
    return id;
  }

  /** Actively list 1 card from the player's hand onto the Black Market */
  sellHandCardToMarket(seller, item, price) {
    if (!seller || seller.bankrupt) return null;
    if ((seller.items?.[item] || 0) <= 0) return null;
    if (!Number.isFinite(price) || price <= 0) return null;
    const p = Math.round(price);
    seller.items[item]--;
    const id = this.listOnMarket(seller, item, p);
    return { id, item, price: p };
  }

  canBuyFromMarket(buyer, listingId) {
    const entry = this.blackMarket.find(e => e.id === listingId);
    if (!entry || entry.sellerId === buyer.id) return false;
    const seller = this.players[entry.sellerId];
    if (!seller || seller.bankrupt) return false;
    if (this.countItems(buyer) >= HAND_CAP) return false;
    return buyer.money >= entry.price;
  }

  buyFromMarket(buyer, listingId) {
    if (!this.canBuyFromMarket(buyer, listingId)) return null;
    const idx = this.blackMarket.findIndex(e => e.id === listingId);
    const entry = this.blackMarket[idx];
    const seller = this.players[entry.sellerId];
    buyer.money -= entry.price;
    seller.money += entry.price;
    if (!buyer.items) buyer.items = {};
    buyer.items[entry.item] = (buyer.items[entry.item] || 0) + 1;
    this.blackMarket.splice(idx, 1);
    return entry;
  }

  canUnlist(player, listingId) {
    const entry = this.blackMarket.find(e => e.id === listingId);
    if (!entry || entry.sellerId !== player.id) return false;
    return this.countItems(player) < HAND_CAP;
  }

  unlistFromMarket(player, listingId) {
    if (!this.canUnlist(player, listingId)) return null;
    const idx = this.blackMarket.findIndex(e => e.id === listingId);
    const entry = this.blackMarket[idx];
    if (!player.items) player.items = {};
    player.items[entry.item] = (player.items[entry.item] || 0) + 1;
    this.blackMarket.splice(idx, 1);
    return entry;
  }

  resolvePendingListings(player, prices = {}) {
    if (!player.pendingListings?.length) return [];
    const listed = [];
    for (const item of player.pendingListings) {
      const price = prices[item] || ITEM_MARKET_BASE[item] || ttc(10);
      const id = this.listOnMarket(player, item, price);
      listed.push({ id, item, price });
    }
    player.pendingListings = [];
    return listed;
  }

  // ---------- Card targets and availability (shared by offline UI, online server and AI) ----------
  /** Opponents a card can be aimed at: alive, not the caster, and the card would actually do something. */
  cardTargetPlayers(caster, item) {
    const opp = this.players.filter(o => o.id !== caster.id && !o.bankrupt);
    switch (item) {
      case 'rob': return opp.filter(o => this.robAmount(o) > 0);
      case 'poach': return opp.filter(o => this.countItems(o) > 0);
      case 'swap': return opp.filter(o => this.playerProperties(o.id).some(i => this.canSwapTile(o, i)));
      case 'hibernate': case 'audit': case 'freeze': return opp;
      default: return [];
    }
  }

  /** Tiles a card can be aimed at (demolish: rivals' buildings; warp and swap: the caster's own tiles). */
  cardTargetTiles(caster, item, ownerId = null) {
    const tiles = this.tiles || [];
    if (item === 'demolish') {
      const out = [];
      for (let i = 0; i < tiles.length; i++) {
        const o = this.owner[i];
        if (o >= 0 && o !== caster.id && !this.players[o]?.bankrupt && this.houses[i] > 0) out.push(i);
      }
      return out;
    }
    if (item === 'warp') return this.playerProperties(caster.id);
    if (item === 'swap') {
      const who = ownerId == null ? caster : this.players[ownerId];
      if (!who || who.bankrupt) return [];
      return this.playerProperties(who.id).filter(i => this.canSwapTile(who, i));
    }
    return [];
  }

  /**
   * Why `player` cannot play `item` right now, as a locale key (rules.items.blocked.*), or null when it can.
   * Phase limits (remote/boost only before rolling) are the caller's job; this checks cards owned,
   * targets and cards whose effect is already active, so a card is never spent for nothing.
   */
  itemBlockReason(player, item) {
    if (!player || player.bankrupt) return 'rules.items.blocked.none';
    if ((player.items?.[item] || 0) <= 0) return 'rules.items.blocked.none';
    if (['rentFree', 'permit', 'charter'].includes(item)) return 'rules.items.blocked.passive';
    const alive = this.alivePlayers();
    switch (item) {
      case 'rob':
        return this.cardTargetPlayers(player, 'rob').length ? null : 'rules.items.blocked.noCashTarget';
      case 'poach':
        return this.cardTargetPlayers(player, 'poach').length ? null : 'rules.items.blocked.noCardTarget';
      case 'hibernate': case 'audit': case 'freeze':
        return this.cardTargetPlayers(player, item).length ? null : 'rules.items.blocked.noOpponent';
      case 'swap':
        if (!this.cardTargetTiles(player, 'swap').length) return 'rules.items.blocked.noOwnSwappable';
        return this.cardTargetPlayers(player, 'swap').length ? null : 'rules.items.blocked.noRivalSwappable';
      case 'demolish':
        return this.cardTargetTiles(player, 'demolish').length ? null : 'rules.items.blocked.noBuilding';
      case 'warp':
        return this.cardTargetTiles(player, 'warp').length ? null : 'rules.items.blocked.noProperty';
      case 'bail':
        return player.inJail ? null : 'rules.items.blocked.notInJail';
      case 'debtCut':
        return (player.debt || 0) > 0 ? null : 'rules.items.blocked.noDebt';
      case 'hedge':
        return player.hedgeRent ? 'rules.items.blocked.alreadyActive' : null;
      case 'rush':
        return player.rushBuild ? 'rules.items.blocked.alreadyActive' : null;
      case 'doubleGo':
        return player.doubleGo ? 'rules.items.blocked.alreadyActive' : null;
      case 'reverse':
        return player.reverseWalk ? 'rules.items.blocked.alreadyActive' : null;
      case 'intel':
        return (this.stockIndustries?.() || []).length ? null : 'rules.items.blocked.noEffect';
      case 'equalize':
        return alive.length > 1 && alive.some(o => o.money !== alive[0].money) ? null : 'rules.items.blocked.noEffect';
      case 'equalizeDebt':
        return alive.length > 1 && alive.some(o => (o.debt || 0) !== (alive[0].debt || 0)) ? null : 'rules.items.blocked.noEffect';
      default:
        return ITEMS[item] ? null : 'rules.items.blocked.none';
    }
  }

  canPlayItem(player, item) { return !this.itemBlockReason(player, item); }

  /** True when `target` (a player id or a tile index, depending on the card) is a legal target for `item`. */
  isValidCardTarget(caster, item, { targetId = null, tileIdx = null, myTile = null } = {}) {
    if (['rob', 'poach', 'hibernate', 'audit', 'freeze'].includes(item)) {
      return this.cardTargetPlayers(caster, item).some(o => o.id === Number(targetId));
    }
    if (item === 'demolish' || item === 'warp') {
      return this.cardTargetTiles(caster, item).includes(Number(tileIdx));
    }
    if (item === 'swap') {
      const t = Number(tileIdx);
      const theirOwner = this.owner[t];
      if (!(theirOwner >= 0) || theirOwner === caster.id) return false;
      return this.cardTargetTiles(caster, 'swap').includes(Number(myTile))
        && this.cardTargetTiles(caster, 'swap', theirOwner).includes(t);
    }
    return true;
  }

  /** Cash a heist card would take from `target`. */
  robAmount(target) {
    return Math.max(0, Math.min(Math.floor((target?.money || 0) * 0.2), ttc(300)));
  }

  /** 拆迁卡：对手地块降一级（目标须合法） */
  playDemolish(caster, tileIdx) {
    if (!this.cardTargetTiles(caster, 'demolish').includes(Number(tileIdx))) return false;
    this.houses[tileIdx]--;
    return true;
  }

  // ---------- 卡牌效果（主动卡，仅自己回合可用；联机与单机共用此语义） ----------
  /** 均富卡：所有存活玩家现金平均，返回平均值 */
  playEqualize() {
    const alive = this.alivePlayers();
    const avg = Math.floor(alive.reduce((s, p) => s + p.money, 0) / alive.length);
    for (const p of alive) p.money = avg;
    return avg;
  }

  /** 抢夺卡：偷取目标 min(其现金20%, Ŧ300万) */
  playRob(caster, target) {
    const amt = this.robAmount(target);
    target.money -= amt;
    caster.money += amt;
    return amt;
  }

  canSwapTile(player, tileIdx) {
    return PROPERTY_TYPES.includes(this.tiles[tileIdx].type)
      && this.owner[tileIdx] === player.id
      && this.houses[tileIdx] === 0
      && !this.isMortgaged(tileIdx);
  }

  /** 换地卡：互换两块地产归属 */
  playSwap(a, b, tileA, tileB) {
    if (!this.canSwapTile(a, tileA) || !this.canSwapTile(b, tileB)) return false;
    this.owner[tileA] = b.id;
    this.owner[tileB] = a.id;
    return true;
  }

  /** 冬眠卡：目标跳过一个回合 */
  playHibernate(target) {
    target.skipTurns = (target.skipTurns || 0) + 1;
  }

  /** 保释令：若在监管局立即脱身 */
  playBail(player) {
    if (!player.inJail) return false;
    player.inJail = false;
    player.jailTurns = 0;
    return true;
  }

  /** 财政补贴：立即获得 Ŧ200万 */
  playSubsidy(player) {
    player.money += ttc(200);
  }

  /** 债务豁免：减免最高 Ŧ400万 */
  playDebtCut(player) {
    const cut = Math.min(player.debt, ttc(400));
    if (cut <= 0) return 0;
    player.debt -= cut;
    return cut;
  }

  /** 审计风暴：指定对手向银行补缴 Ŧ150万 税款 */
  playAudit(caster, target) {
    if (!target || target.id === caster.id || target.bankrupt) return false;
    const result = this.forcePay(target, ttc(150), null);
    return result;
  }

  /** 挖角：随机偷取对手 1 张道具卡 */
  playPoach(caster, target) {
    if (!target || target.id === caster.id || target.bankrupt) return null;
    const entries = Object.entries(target.items || {}).filter(([, n]) => n > 0);
    if (!entries.length) return null;
    const total = entries.reduce((s, [, n]) => s + n, 0);
    let r = this.rng() * total;
    for (const [k, n] of entries) {
      r -= n;
      if (r <= 0) {
        target.items[k]--;
        this.giveItem(caster, k, 1);
        return k;
      }
    }
    const last = entries[entries.length - 1][0];
    target.items[last]--;
    this.giveItem(caster, last, 1);
    return last;
  }

  /** 对冲保单：下次支付租金只付一半 */
  playHedge(player) {
    player.hedgeRent = true;
  }

  /** 抢工卡：下次建楼免消耗建设卡 */
  playRush(player) {
    player.rushBuild = true;
  }

  /** 跃迁卡：传送到名下任意一块地产 */
  playWarp(player, tileIdx) {
    tileIdx = Number(tileIdx);
    if (!(tileIdx >= 0) || tileIdx >= this.tiles.length) return false;
    if (this.owner[tileIdx] !== player.id) return false;
    player.position = tileIdx;
    return true;
  }

  /** 双倍融资：下次经过起点融资到账 ×2 */
  playDoubleGo(player) {
    player.doubleGo = true;
  }

  /** 反向卡：下次掷骰反向行走 */
  playReverse(player) {
    player.reverseWalk = true;
  }

  /** 停工令：指定对手下一回合内不可建设 */
  playFreeze(caster, target) {
    if (!target || target.id === caster.id || target.bankrupt) return false;
    target.noBuildTurns = (target.noBuildTurns || 0) + 1;
    return true;
  }

  /** 均负卡：所有存活玩家债务变为平均值 */
  playEqualizeDebt() {
    const alive = this.alivePlayers();
    if (!alive.length) return 0;
    const avg = Math.floor(alive.reduce((s, p) => s + p.debt, 0) / alive.length);
    for (const p of alive) p.debt = avg;
    return avg;
  }
}
