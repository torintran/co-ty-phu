// BrowserAdapter mixin (offline game): AI end-of-turn plans (DeepSeek or local heuristics) and AI card/trade actions.
import { PLAYER_COLORS_CSS } from '../three/world.js';
import { INDUSTRIES, TILES, formatMoney, ttc } from '../core/state.js';
import { L } from '../i18n/index.js';
import { ITEMS } from '../data/tiles.js';

export class AiTurnEndMixin {
  /**
   * 执行 DeepSeek / 本地启发式回合末计划
   * @param {object} p
   */
  async _aiExecuteTurnEnd(p) {
    const g = this.g;
    const plan = await this.brain.planTurnEnd(p);
    if (plan.say) {
      this.ui.chatAdd?.({ from: p.name, color: PLAYER_COLORS_CSS[p.id], text: plan.say });
    }
    for (const a of plan.actions || []) {
      try {
        await this._aiApplyAction(p, a);
      } catch (e) {
        console.warn('[ai action]', a, e);
      }
    }
  }

  /** @param {object} p @param {object} a */
  async _aiApplyAction(p, a) {
    if (!a?.op) return;
    const g = this.g;
    const tiles = g.tiles || TILES;
    const groups = g.groups || INDUSTRIES;
    const op = a.op;
    const n = Math.max(1, Math.min(20, Number(a.n) || 1));

    if (op === 'borrow') {
      const amt = Math.max(ttc(50), Number(a.amount) || ttc(300));
      if (g.borrow?.(p, amt)) this.log(L(`${p.name} vay ngân hàng ${formatMoney(amt)}`, `${p.name} borrowed ${formatMoney(amt)} from bank`), 'card');
      return;
    }
    if (op === 'repay') {
      const amt = Math.max(0, Number(a.amount) || p.debt);
      const r = g.repay?.(p, amt);
      if (r > 0) this.log(L(`${p.name} trả nợ ngân hàng ${formatMoney(r)}`, `${p.name} repaid ${formatMoney(r)} debt`));
      return;
    }
    if (op === 'build') {
      const i = Number(a.tileIdx);
      if (g.canBuild(p, i) && g.buyHouse(p, i)) {
        this.log(L(`${p.name} dùng Giấy phép Xây dựng, xây thêm 1 cấp tại ${tiles[i].name}`, `${p.name} built 1 level on ${tiles[i].name}`), 'good');
      }
      return;
    }
    if (op === 'foundCompany') {
      const ind = a.ind;
      if (g.canFoundCompany(p) && groups[ind] && g.foundCompany(p, ind)) {
        this.log(L(`${p.name} dùng Giấy phép Công ty, thành lập công ty ${groups[ind].icon}${groups[ind].name}!`, `${p.name} founded a ${groups[ind].icon}${groups[ind].name} company!`), 'good');
      }
      return;
    }
    if (op === 'upgradeCompany') {
      if (g.canUpgradeCompany(p) && g.upgradeCompany(p)) {
        this.log(L(`${p.name} nâng cấp công ty lên Lv${p.company.level}`, `${p.name} upgraded company to Lv${p.company.level}`), 'good');
      }
      return;
    }
    if (op === 'ipo') {
      const r = g.doIPO?.(p);
      if (r) this.log(L(`${p.name} niêm yết IPO công ty, huy động ${formatMoney(r.raised)}`, `${p.name} launched IPO, raised ${formatMoney(r.raised)}`), 'good');
      return;
    }
    if (op === 'buyStock') {
      const r = g.buyStock(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📈', name: a.ind };
        this.log(L(`${p.name} mua ${r.n} lô cổ phiếu ${grp.icon}${grp.name} (${formatMoney(r.cost)})`, `${p.name} bought ${r.n} lots of ${grp.icon}${grp.name} (${formatMoney(r.cost)})`), 'good');
      }
      return;
    }
    if (op === 'sellStock') {
      const r = g.sellStock(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📈', name: a.ind };
        this.log(L(`${p.name} bán ${r.n} lô cổ phiếu ${grp.icon}${grp.name} (+${formatMoney(r.gain)})`, `${p.name} sold ${r.n} lots of ${grp.icon}${grp.name} (+${formatMoney(r.gain)})`), 'card');
      }
      return;
    }
    if (op === 'openShort') {
      const r = g.openShort?.(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📉', name: a.ind };
        this.log(L(`${p.name} bán khống ${r.n} lô ${grp.icon}${grp.name} (+${formatMoney(r.gain)})`, `${p.name} shorted ${r.n} lots of ${grp.icon}${grp.name} (+${formatMoney(r.gain)})`), 'bad');
      }
      return;
    }
    if (op === 'coverShort') {
      const r = g.coverShort?.(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📈', name: a.ind };
        this.log(L(`${p.name} đóng khống ${r.n} lô ${grp.icon}${grp.name} (-${formatMoney(r.cost)})`, `${p.name} covered ${r.n} lots of ${grp.icon}${grp.name} (-${formatMoney(r.cost)})`), 'good');
      }
      return;
    }
    if (op === 'invest') {
      const f = g.players[Number(a.founderId)];
      if (!f?.company) return;
      const fromFloat = a.fromFloat !== false;
      const r = g.investCompany?.(p, f, n, fromFloat) || g.investCompany?.(p, f, n, !fromFloat);
      if (r) this.log(L(`${p.name} góp vốn ${r.n || n} cổ phần công ty ${f.name} (${formatMoney(r.cost)})`, `${p.name} invested in ${r.n || n} shares of ${f.name}'s company (${formatMoney(r.cost)})`), 'good');
      return;
    }
    if (op === 'paidDraw') {
      if (g.canPaidDraw?.(p) && g.countItems(p) < 6) {
        const r = g.takeDraw(p, 'paid');
        if (r) this.log(L(`🃏 ${p.name} trả phí rút gói thẻ: ${g.formatDrawLoot(r.got)}`, `🃏 ${p.name} paid draw: ${g.formatDrawLoot(r.got)}`), 'card');
      }
      return;
    }
    if (op === 'playCard') {
      await this._aiPlayCardFromPlan(p, a);
    }
  }

  async _aiPlayCardFromPlan(p, a) {
    const g = this.g;
    const tiles = g.tiles || TILES;
    const groups = g.groups || INDUSTRIES;
    const item = a.item;
    if (!item || (p.items[item] || 0) <= 0) return;
    const opponents = g.players.filter((o) => o.id !== p.id && !o.bankrupt);

    if (item === 'equalize') {
      if (!g.useItem(p, 'equalize')) return;
      const v = g.playEqualize();
      this.ui.showItemCast?.(p, 'equalize');
      this.log(L(`💳 ${p.name} dùng Thẻ Bình quân Tiền, tiền mặt cả bàn thành ${formatMoney(v)}`, `💳 ${p.name} played Wealth Equalizer — all cash set to ${formatMoney(v)}`), 'card');
      return;
    }
    if (item === 'rob') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => y.money - x.money)[0];
      if (!t || !g.useItem(p, 'rob')) return;
      const amt = g.playRob(p, t);
      this.ui.showItemCast?.(p, 'rob');
      this.log(L(`🥷 ${p.name} chiếm đoạt ${formatMoney(amt)} từ ${t.name}!`, `🥷 ${p.name} stole ${formatMoney(amt)} from ${t.name}!`), 'bad');
      return;
    }
    if (item === 'hibernate') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => g.netWorth(y) - g.netWorth(x))[0];
      if (!t || !g.useItem(p, 'hibernate')) return;
      g.playHibernate(t);
      this.ui.showItemCast?.(p, 'hibernate');
      this.log(L(`😴 ${p.name} khiến ${t.name} ngủ đông 1 lượt`, `😴 ${p.name} put ${t.name} into hibernation`), 'card');
      return;
    }
    if (item === 'demolish') {
      let tile = Number(a.tileIdx);
      if (!(tile >= 0) || g.houses[tile] <= 0) {
        tile = -1;
        let best = 0;
        for (const o of opponents) {
          for (const i of g.playerProperties(o.id)) {
            if (g.houses[i] > 0 && g.calcRent(i) > best) { best = g.calcRent(i); tile = i; }
          }
        }
      }
      if (tile < 0 || !g.useItem(p, 'demolish')) return;
      g.houses[tile]--;
      this.ui.showItemCast?.(p, 'demolish');
      const owner = g.players[g.owner[tile]];
      this.log(L(`${p.name} dùng 💥 Thẻ Phá dỡ, hạ 1 cấp công trình ${tiles[tile].name} của ${owner?.name}!`, `${p.name} used 💥 Demolish on ${owner?.name}'s ${tiles[tile].name}!`), 'bad');
      return;
    }
    if (item === 'reverse') {
      if (!g.useItem(p, 'reverse')) return;
      g.playReverse(p);
      this.ui.showItemCast?.(p, 'reverse');
      this.log(L(`${p.name} kích hoạt 🔄 Thẻ Đảo chiều`, `${p.name} activated 🔄 Reverse Card`), 'card');
      return;
    }
    if (item === 'swap') {
      const o = g.players[Number(a.targetId)];
      const my = Number(a.myTile);
      const their = Number(a.theirTile);
      if (!o || !g.useItem(p, 'swap')) return;
      if (g.playSwap(p, o, my, their)) {
        this.ui.showItemCast?.(p, 'swap');
        this.log(L(`🔀 ${p.name} hoán đổi ${tiles[my].name} lấy ${tiles[their].name} của ${o.name}`, `🔀 ${p.name} swapped ${tiles[my].name} for ${o.name}'s ${tiles[their].name}`), 'good');
      }
      return;
    }
    if (item === 'intel') {
      const keys = g.stockIndustries();
      const ind = keys.includes(a.ind) ? a.ind : keys[0];
      const mode = a.mode === 'down' ? 'down' : 'up';
      if (!g.useItem(p, 'intel')) return;
      const news = g.applyNews(ind, mode);
      if (news) {
        this.ui.showItemCast?.(p, 'intel');
        const grp = groups[ind] || { icon: '📰', name: ind };
        this.log(L(
          `📰 ${p.name} tung ${mode === 'up' ? 'tin tốt' : 'tin xấu'}: ${grp.icon}${grp.name}`,
          `📰 ${p.name} published ${mode === 'up' ? 'bullish' : 'bearish'} news on ${grp.icon}${grp.name}`,
        ), 'card');
      }
      return;
    }
    if (item === 'bail') {
      if (!p.inJail || !g.useItem(p, 'bail')) return;
      g.playBail(p);
      this.ui.showItemCast?.(p, 'bail');
      this.log(L(`${p.name} dùng 🔓 Lệnh Bảo lãnh, lập tức được thả!`, `${p.name} used 🔓 Bail Order to leave custody!`), 'good');
      return;
    }
    if (item === 'subsidy') {
      if (!g.useItem(p, 'subsidy')) return;
      g.playSubsidy(p);
      this.ui.showItemCast?.(p, 'subsidy');
      this.log(L(`${p.name} nhận 🎁 Trợ cấp Ngân sách +${formatMoney(ttc(200))}`, `${p.name} claimed 🎁 State Subsidy +${formatMoney(ttc(200))}`), 'good');
      return;
    }
    if (item === 'debtCut') {
      if (!g.useItem(p, 'debtCut')) return;
      const cut = g.playDebtCut(p);
      this.ui.showItemCast?.(p, 'debtCut');
      if (cut > 0) this.log(L(`${p.name} dùng ✂️ Miễn giảm Nợ, xóa ${formatMoney(cut)}`, `${p.name} used ✂️ Debt Relief, cutting ${formatMoney(cut)}`), 'card');
      return;
    }
    if (item === 'audit') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => y.money - x.money)[0];
      if (!t || !g.useItem(p, 'audit')) return;
      g.playAudit(p, t);
      this.ui.showItemCast?.(p, 'audit');
      this.log(L(`${p.name} tung 🧾 Bão Kiểm toán vào ${t.name}`, `${p.name} launched 🧾 Tax Audit on ${t.name}`), 'bad');
      return;
    }
    if (item === 'poach') {
      const tWithItems = opponents.filter(o => Object.values(o.items || {}).some(v => v > 0));
      const t = g.players[Number(a.targetId)] || tWithItems.sort((x, y) => g.netWorth(y) - g.netWorth(x))[0];
      if (!t || !g.useItem(p, 'poach')) return;
      const stolen = g.playPoach(p, t);
      if (stolen) {
        this.ui.showItemCast?.(p, 'poach');
        const meta = ITEMS[stolen] || { icon: '🃏', name: stolen };
        this.log(L(`${p.name} 🧲 chiêu mộ từ ${t.name}, lấy được ${meta.icon}${meta.name}`, `${p.name} 🧲 poached ${meta.icon}${meta.name} from ${t.name}`), 'card');
      }
      return;
    }
    if (item === 'hedge') {
      if (!g.useItem(p, 'hedge')) return;
      g.playHedge(p);
      this.ui.showItemCast?.(p, 'hedge');
      this.log(L(`${p.name} kích hoạt ☂️ Bảo hiểm Phòng vệ: lần thuê kế giảm 50%`, `${p.name} activated ☂️ Rent Hedge: next rent halved`), 'card');
      return;
    }
    if (item === 'rush') {
      if (!g.useItem(p, 'rush')) return;
      g.playRush(p);
      this.ui.showItemCast?.(p, 'rush');
      this.log(L(`${p.name} kích hoạt ⚡ Thẻ Thi công Nhanh`, `${p.name} activated ⚡ Fast-Track Build`), 'card');
      return;
    }
    if (item === 'warp') {
      const ownProps = g.playerProperties(p.id);
      const tile = Number(a.tileIdx);
      const target = ownProps.includes(tile) ? tile : ownProps[Math.floor(g.rng() * ownProps.length)];
      if (target == null || !g.useItem(p, 'warp')) return;
      g.playWarp(p, target);
      this.ui.showItemCast?.(p, 'warp');
      this.log(L(`${p.name} 🌀 dịch chuyển đến ${tiles[target].name}`, `${p.name} 🌀 warped to ${tiles[target].name}`), 'card');
      return;
    }
    if (item === 'doubleGo') {
      if (!g.useItem(p, 'doubleGo')) return;
      g.playDoubleGo(p);
      this.ui.showItemCast?.(p, 'doubleGo');
      this.log(L(`${p.name} kích hoạt 🏦 Tài trợ Nhân đôi`, `${p.name} activated 🏦 Double GO Bonus`), 'card');
      return;
    }
    if (item === 'freeze') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => g.netWorth(y) - g.netWorth(x))[0];
      if (!t || !g.useItem(p, 'freeze')) return;
      g.playFreeze(p, t);
      this.ui.showItemCast?.(p, 'freeze');
      this.log(L(`${p.name} ban 🛑 Lệnh Đình chỉ lên ${t.name}`, `${p.name} issued 🛑 Build Freeze on ${t.name}`), 'bad');
      return;
    }
    if (item === 'equalizeDebt') {
      if (!g.useItem(p, 'equalizeDebt')) return;
      const avg = g.playEqualizeDebt();
      this.ui.showItemCast?.(p, 'equalizeDebt');
      this.log(L(`💸 ${p.name} dùng Thẻ Bình quân Nợ, nợ cả bàn thành ${formatMoney(avg)}`, `💸 ${p.name} played Debt Equalizer — all debt set to ${formatMoney(avg)}`), 'card');
      return;
    }
  }

  async _aiTryTrade(p) {
    const tiles = this.g.tiles || TILES;
    for (const human of this.g.players) {
      if (human.isAI || human.bankrupt) continue;
      for (const i of this.g.playerProperties(human.id)) {
        const t = tiles[i];
        if (t.type !== 'property') continue;
        if (this.g.houses[i] > 0 || this.g.isMortgaged(i)) continue;
        const completes = this.g.groupTiles(t.color).every(j => j === i || this.g.owner[j] === p.id);
        if (!completes) continue;
        const key = `${p.id}-${i}`;
        if (this._tradeOffers.has(key)) continue;
        const offer = Math.round(t.price * 1.3);
        if (p.money < offer + ttc(120)) continue;
        this._tradeOffers.add(key);
        this.log(L(`${p.name} muốn mua lại ${t.name} của ${human.name}…`, `${p.name} wants to buy ${human.name}'s ${t.name}…`));
        this._say(p, 'chatGeneric');
        const c = await this.ui.promptIncomingTrade({ buyerName: p.name, sellerName: human.name, tileIdx: i, price: offer, responder: 'seller', game: this.g });
        if (c === 'accept' && this.g.canTrade(p, human, i, offer)) {
          this.g.executeTrade(p, human, i, offer);
          this.log(L(`🤝 ${human.name} đồng ý bán, ${p.name} mua ${t.name} với giá ${formatMoney(offer)}!`, `🤝 ${human.name} agreed — ${p.name} bought ${t.name} for ${formatMoney(offer)}!`), 'good');
        } else {
          this.log(L(`${human.name} từ chối lời đề nghị của ${p.name}`, `${human.name} rejected ${p.name}'s offer`));
        }
        this.update();
        return;
      }
    }
  }
}
