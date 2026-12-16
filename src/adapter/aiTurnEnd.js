// BrowserAdapter mixin (offline game): AI end-of-turn plans (DeepSeek or local heuristics) and AI card/trade actions.
import { PLAYER_COLORS_CSS } from '../three/world.js';
import { INDUSTRIES, TILES, formatMoney, ttc } from '../core/state.js';
import { tr } from '../i18n/index.js';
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
      if (g.borrow?.(p, amt)) this.log(tr('adapter.aiTurnEnd.borrowedFromBank', { pName: p.name, money: formatMoney(amt) }), 'card');
      return;
    }
    if (op === 'repay') {
      const amt = Math.max(0, Number(a.amount) || p.debt);
      const r = g.repay?.(p, amt);
      if (r > 0) this.log(tr('adapter.aiTurnEnd.repaidDebt', { pName: p.name, money: formatMoney(r) }));
      return;
    }
    if (op === 'build') {
      const i = Number(a.tileIdx);
      if (g.canBuild(p, i) && g.buyHouse(p, i)) {
        this.log(tr('adapter.aiTurnEnd.built1LevelOn', { pName: p.name, tilesName: tiles[i].name }), 'good');
      }
      return;
    }
    if (op === 'foundCompany') {
      const ind = a.ind;
      if (g.canFoundCompany(p) && groups[ind] && g.foundCompany(p, ind)) {
        this.log(tr('adapter.aiTurnEnd.foundedACompany', { pName: p.name, groupsIcon: groups[ind].icon, groupsName: groups[ind].name }), 'good');
      }
      return;
    }
    if (op === 'upgradeCompany') {
      if (g.canUpgradeCompany(p) && g.upgradeCompany(p)) {
        this.log(tr('adapter.aiTurnEnd.upgradedCompanyToLv', { pName: p.name, companyLevel: p.company.level }), 'good');
      }
      return;
    }
    if (op === 'ipo') {
      const r = g.doIPO?.(p);
      if (r) this.log(tr('adapter.aiTurnEnd.launchedIpoRaised', { pName: p.name, money: formatMoney(r.raised) }), 'good');
      return;
    }
    if (op === 'buyStock') {
      const r = g.buyStock(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📈', name: a.ind };
        this.log(tr('adapter.aiTurnEnd.boughtLotsOf', { pName: p.name, rN: r.n, grpIcon: grp.icon, grpName: grp.name, money: formatMoney(r.cost) }), 'good');
      }
      return;
    }
    if (op === 'sellStock') {
      const r = g.sellStock(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📈', name: a.ind };
        this.log(tr('adapter.aiTurnEnd.soldLotsOf', { pName: p.name, rN: r.n, grpIcon: grp.icon, grpName: grp.name, money: formatMoney(r.gain) }), 'card');
      }
      return;
    }
    if (op === 'openShort') {
      const r = g.openShort?.(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📉', name: a.ind };
        this.log(tr('adapter.aiTurnEnd.shortedLotsOf', { pName: p.name, rN: r.n, grpIcon: grp.icon, grpName: grp.name, money: formatMoney(r.gain) }), 'bad');
      }
      return;
    }
    if (op === 'coverShort') {
      const r = g.coverShort?.(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📈', name: a.ind };
        this.log(tr('adapter.aiTurnEnd.coveredLotsOf', { pName: p.name, rN: r.n, grpIcon: grp.icon, grpName: grp.name, money: formatMoney(r.cost) }), 'good');
      }
      return;
    }
    if (op === 'invest') {
      const f = g.players[Number(a.founderId)];
      if (!f?.company) return;
      const fromFloat = a.fromFloat !== false;
      const r = g.investCompany?.(p, f, n, fromFloat) || g.investCompany?.(p, f, n, !fromFloat);
      if (r) this.log(tr('adapter.aiTurnEnd.investedInSharesOfS', { pName: p.name, v: r.n || n, fName: f.name, money: formatMoney(r.cost) }), 'good');
      return;
    }
    if (op === 'paidDraw') {
      if (g.canPaidDraw?.(p) && g.countItems(p) < 6) {
        const r = g.takeDraw(p, 'paid');
        if (r) this.log(tr('adapter.aiTurnEnd.paidDraw', { pName: p.name, gFormatDrawLoot: g.formatDrawLoot(r.got) }), 'card');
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
      this.log(tr('adapter.aiTurnEnd.playedWealthEqualizerAllCash', { pName: p.name, money: formatMoney(v) }), 'card');
      return;
    }
    if (item === 'rob') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => y.money - x.money)[0];
      if (!t || !g.useItem(p, 'rob')) return;
      const amt = g.playRob(p, t);
      this.ui.showItemCast?.(p, 'rob');
      this.log(tr('adapter.aiTurnEnd.stoleFrom', { pName: p.name, money: formatMoney(amt), tName: t.name }), 'bad');
      return;
    }
    if (item === 'hibernate') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => g.netWorth(y) - g.netWorth(x))[0];
      if (!t || !g.useItem(p, 'hibernate')) return;
      g.playHibernate(t);
      this.ui.showItemCast?.(p, 'hibernate');
      this.log(tr('adapter.aiTurnEnd.putIntoHibernation', { pName: p.name, tName: t.name }), 'card');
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
      this.log(tr('adapter.aiTurnEnd.usedDemolishOnS', { pName: p.name, tilesName: tiles[tile].name, ownerName: owner?.name }), 'bad');
      return;
    }
    if (item === 'reverse') {
      if (!g.useItem(p, 'reverse')) return;
      g.playReverse(p);
      this.ui.showItemCast?.(p, 'reverse');
      this.log(tr('adapter.aiTurnEnd.activatedReverseCard', { pName: p.name }), 'card');
      return;
    }
    if (item === 'swap') {
      const o = g.players[Number(a.targetId)];
      const my = Number(a.myTile);
      const their = Number(a.theirTile);
      if (!o || !g.useItem(p, 'swap')) return;
      if (g.playSwap(p, o, my, their)) {
        this.ui.showItemCast?.(p, 'swap');
        this.log(tr('adapter.aiTurnEnd.swappedForS', { pName: p.name, tilesName: tiles[my].name, tilesName2: tiles[their].name, oName: o.name }), 'good');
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
        this.log(tr('adapter.aiTurnEnd.publishedNewsOn', { pName: p.name, v: mode === 'up' ? tr('adapter.aiTurnEnd.publishedNewsOn.bullish') : tr('adapter.aiTurnEnd.publishedNewsOn.bearish'), grpIcon: grp.icon, grpName: grp.name }), 'card');
      }
      return;
    }
    if (item === 'bail') {
      if (!p.inJail || !g.useItem(p, 'bail')) return;
      g.playBail(p);
      this.ui.showItemCast?.(p, 'bail');
      this.log(tr('common.usedBailOrderToLeave', { pName: p.name }), 'good');
      return;
    }
    if (item === 'subsidy') {
      if (!g.useItem(p, 'subsidy')) return;
      g.playSubsidy(p);
      this.ui.showItemCast?.(p, 'subsidy');
      this.log(tr('common.claimedStateSubsidy', { pName: p.name, money: formatMoney(ttc(200)) }), 'good');
      return;
    }
    if (item === 'debtCut') {
      if (!g.useItem(p, 'debtCut')) return;
      const cut = g.playDebtCut(p);
      this.ui.showItemCast?.(p, 'debtCut');
      if (cut > 0) this.log(tr('adapter.aiTurnEnd.usedDebtReliefCutting', { pName: p.name, money: formatMoney(cut) }), 'card');
      return;
    }
    if (item === 'audit') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => y.money - x.money)[0];
      if (!t || !g.useItem(p, 'audit')) return;
      g.playAudit(p, t);
      this.ui.showItemCast?.(p, 'audit');
      this.log(tr('adapter.aiTurnEnd.launchedTaxAuditOn', { pName: p.name, tName: t.name }), 'bad');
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
        this.log(tr('adapter.aiTurnEnd.poachedFrom', { pName: p.name, tName: t.name, metaIcon: meta.icon, metaName: meta.name }), 'card');
      }
      return;
    }
    if (item === 'hedge') {
      if (!g.useItem(p, 'hedge')) return;
      g.playHedge(p);
      this.ui.showItemCast?.(p, 'hedge');
      this.log(tr('adapter.aiTurnEnd.activatedRentHedgeNextRent', { pName: p.name }), 'card');
      return;
    }
    if (item === 'rush') {
      if (!g.useItem(p, 'rush')) return;
      g.playRush(p);
      this.ui.showItemCast?.(p, 'rush');
      this.log(tr('adapter.aiTurnEnd.activatedFastTrackBuild', { pName: p.name }), 'card');
      return;
    }
    if (item === 'warp') {
      const ownProps = g.playerProperties(p.id);
      const tile = Number(a.tileIdx);
      const target = ownProps.includes(tile) ? tile : ownProps[Math.floor(g.rng() * ownProps.length)];
      if (target == null || !g.useItem(p, 'warp')) return;
      g.playWarp(p, target);
      this.ui.showItemCast?.(p, 'warp');
      this.log(tr('common.warpedTo', { pName: p.name, tilesName: tiles[target].name }), 'card');
      return;
    }
    if (item === 'doubleGo') {
      if (!g.useItem(p, 'doubleGo')) return;
      g.playDoubleGo(p);
      this.ui.showItemCast?.(p, 'doubleGo');
      this.log(tr('adapter.aiTurnEnd.activatedDoubleGoBonus', { pName: p.name }), 'card');
      return;
    }
    if (item === 'freeze') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => g.netWorth(y) - g.netWorth(x))[0];
      if (!t || !g.useItem(p, 'freeze')) return;
      g.playFreeze(p, t);
      this.ui.showItemCast?.(p, 'freeze');
      this.log(tr('adapter.aiTurnEnd.issuedBuildFreezeOn', { pName: p.name, tName: t.name }), 'bad');
      return;
    }
    if (item === 'equalizeDebt') {
      if (!g.useItem(p, 'equalizeDebt')) return;
      const avg = g.playEqualizeDebt();
      this.ui.showItemCast?.(p, 'equalizeDebt');
      this.log(tr('common.playedDebtEqualizerAllDebt', { pName: p.name, money: formatMoney(avg) }), 'card');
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
        this.log(tr('adapter.aiTurnEnd.wantsToBuyS', { pName: p.name, tName: t.name, humanName: human.name }));
        this._say(p, 'chatGeneric');
        const c = await this.ui.promptIncomingTrade({ buyerName: p.name, sellerName: human.name, tileIdx: i, price: offer, responder: 'seller', game: this.g });
        if (c === 'accept' && this.g.canTrade(p, human, i, offer)) {
          this.g.executeTrade(p, human, i, offer);
          this.log(tr('adapter.aiTurnEnd.agreedBoughtFor', { humanName: human.name, pName: p.name, tName: t.name, money: formatMoney(offer) }), 'good');
        } else {
          this.log(tr('adapter.aiTurnEnd.rejectedSOffer', { humanName: human.name, pName: p.name }));
        }
        this.update();
        return;
      }
    }
  }
}
