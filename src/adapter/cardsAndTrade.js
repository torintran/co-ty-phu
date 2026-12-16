// BrowserAdapter mixin (offline game): human card play with target pickers, and trade proposals.
import { INDUSTRIES, TILES, formatMoney, ttc } from '../core/state.js';
import { tr } from '../i18n/index.js';
import { soundManager } from '../audio.js';
import { ITEMS } from '../data/tiles.js';
import { PLAYER_COLORS_CSS } from '../three/world.js';

export class CardsTradeMixin {
  /** 全场可见出牌（列表高亮；HUD 已在 handUI 播过时可 silent） */
  async _announceCast(p, item, { silent = true, skipFx = true } = {}) {
    // 人类手牌路径已播 cast，这里默认只刷新列表高亮；AI/联机观众 skipFx=false
    try { await this.ui.showItemCast?.(p, item, { silent, skipFx }); } catch { /* */ }
  }

  /** 人类玩家打出主动卡（含目标选择流程），返回 Promise（完成后刷新牌角标） */
  async useCard(p, item) {
    if (this.ui.modalOpen || (p.items[item] || 0) <= 0) return;
    const tiles = this.g.tiles || TILES;
    const groups = this.g.groups || INDUSTRIES;
    const opponents = this.g.players.filter(o => o.id !== p.id && !o.bankrupt);
    switch (item) {
      case 'demolish':
        this.ui.openDemolish(this.g, p, async (tileIdx) => {
          if (!this.g.useItem(p, 'demolish')) return;
          this.g.houses[tileIdx]--;
          const owner = this.g.players[this.g.owner[tileIdx]];
          await this._announceCast(p, item);
          this.log(tr('adapter.cardsAndTrade.playedDemolishOnS', { pName: p.name, tilesName: tiles[tileIdx].name, ownerName: owner?.name }), 'bad');
          soundManager.play('pay');
          this.update();
        });
        break;
      case 'equalize':
        if (!this.g.useItem(p, 'equalize')) return;
        {
          const avg = this.g.playEqualize();
          await this._announceCast(p, item);
          this.log(tr('adapter.cardsAndTrade.playedWealthEqualizerEveryoneS', { pName: p.name, money: formatMoney(avg) }), 'card');
          soundManager.play('coin');
          this.update();
        }
        break;
      case 'rob': {
        if (!opponents.length) { this.ui.toast(tr('adapter.cardsAndTrade.noOpponentsToRob')); return; }
        const id = await this.ui.askPlayer(tr('adapter.cardsAndTrade.heistCardPickTarget'), opponents);
        if (id == null) return;
        if (!this.g.useItem(p, 'rob')) return;
        const t = this.g.players[id];
        const amt = this.g.playRob(p, t);
        await this._announceCast(p, item);
        this.log(tr('adapter.cardsAndTrade.stoleFrom', { pName: p.name, money: formatMoney(amt), tName: t.name }), 'bad');
        soundManager.play('rob');
        this.update();
        break;
      }
      case 'hibernate': {
        if (!opponents.length) { this.ui.toast(tr('adapter.cardsAndTrade.noOpponentsToHibernate')); return; }
        const id = await this.ui.askPlayer(tr('adapter.cardsAndTrade.hibernatePickTarget'), opponents);
        if (id == null) return;
        if (!this.g.useItem(p, 'hibernate')) return;
        const t = this.g.players[id];
        this.g.playHibernate(t);
        await this._announceCast(p, item);
        this.log(tr('adapter.cardsAndTrade.putToSleepSkippingTheir', { pName: p.name, tName: t.name }), 'card');
        soundManager.play('jail');
        this.update();
        break;
      }
      case 'swap':
        this.ui.openSwap(this.g, p, async ({ targetId, myTile, theirTile }) => {
          if (!this.g.useItem(p, 'swap')) return;
          const t = this.g.players[targetId];
          if (this.g.playSwap(p, t, myTile, theirTile)) {
            await this._announceCast(p, item);
            this.log(tr('adapter.cardsAndTrade.swappedForS', { pName: p.name, tilesName: tiles[myTile].name, tilesName2: tiles[theirTile].name, tName: t.name }), 'good');
            soundManager.play('trade');
            this.update();
          }
        });
        break;
      case 'intel': {
        const keys = this.g.stockIndustries();
        const mode = await this.ui.askChoice(tr('common.newsDirection'), [
          { id: 'up', label: tr('adapter.cardsAndTrade.publishBullishNews') },
          { id: 'down', label: tr('adapter.cardsAndTrade.publishBearishNews') },
        ]);
        if (!mode) return;
        const ind = await this.ui.askIndustry(keys, this.g);
        if (!ind) return;
        if (!this.g.useItem(p, 'intel')) return;
        const n = this.g.applyNews(ind, mode);
        if (n) {
          await this._announceCast(p, item);
          const grp = groups[ind] || { icon: '📰', name: ind };
          this.log(tr('adapter.cardsAndTrade.publishedNews', { pName: p.name, v: mode === 'up' ? tr('adapter.cardsAndTrade.publishedNews.bullish') : tr('adapter.cardsAndTrade.publishedNews.bearish'), grpIcon: grp.icon, grpName: grp.name, nFrom: n.from.toFixed(2), nTo: n.to.toFixed(2) }), 'card');
          soundManager.play('news');
          this.update();
        }
        break;
      }
      case 'bail':
        if (!p.inJail) { this.ui.toast(tr('adapter.cardsAndTrade.notInCustodyNoBail')); return; }
        if (!this.g.useItem(p, 'bail')) return;
        this.g.playBail(p);
        await this._announceCast(p, item);
        this.log(tr('common.usedBailOrderToLeave', { pName: p.name }), 'good');
        soundManager.play('coin');
        this.update();
        break;
      case 'subsidy':
        if (!this.g.useItem(p, 'subsidy')) return;
        this.g.playSubsidy(p);
        await this._announceCast(p, item);
        this.log(tr('common.claimedStateSubsidy', { pName: p.name, money: formatMoney(2000000) }), 'good');
        soundManager.play('coin');
        this.update();
        break;
      case 'debtCut':
        if (!this.g.useItem(p, 'debtCut')) return;
        const cut = this.g.playDebtCut(p);
        await this._announceCast(p, item);
        this.log(
          cut > 0
            ? tr('adapter.cardsAndTrade.usedDebtReliefCuttingDebt', { pName: p.name, money: formatMoney(cut) })
            : tr('adapter.cardsAndTrade.hasNoDebtToCut', { pName: p.name }),
          'card',
        );
        soundManager.play('coin');
        this.update();
        break;
      case 'audit': {
        if (!opponents.length) { this.ui.toast(tr('adapter.cardsAndTrade.noOpponentsToAudit')); return; }
        const aid = await this.ui.askPlayer(tr('adapter.cardsAndTrade.taxAuditPickTarget'), opponents);
        if (aid == null) return;
        if (!this.g.useItem(p, 'audit')) return;
        const t = this.g.players[aid];
        this.g.playAudit(p, t);
        await this._announceCast(p, item);
        this.log(tr('adapter.cardsAndTrade.launchedTaxAuditOnForcing', { pName: p.name, tName: t.name, money: formatMoney(ttc(150)) }), 'bad');
        soundManager.play('pay');
        this.update();
        break;
      }
      case 'poach': {
        const hasItems = opponents.filter(o => Object.values(o.items || {}).some(v => v > 0));
        if (!hasItems.length) { this.ui.toast(tr('adapter.cardsAndTrade.noRivalHoldsAnyItem')); return; }
        const pid = await this.ui.askPlayer(tr('adapter.cardsAndTrade.poachCardPickTarget'), hasItems);
        if (pid == null) return;
        if (!this.g.useItem(p, 'poach')) return;
        const t = this.g.players[pid];
        const stolen = this.g.playPoach(p, t);
        await this._announceCast(p, item);
        if (stolen) {
          const meta = ITEMS[stolen] || { icon: '🃏', name: stolen };
          this.log(tr('adapter.cardsAndTrade.poached1From', { pName: p.name, tName: t.name, metaIcon: meta.icon, metaName: meta.name }), 'card');
        }
        soundManager.play('rob');
        this.update();
        break;
      }
      case 'hedge':
        if (!this.g.useItem(p, 'hedge')) return;
        this.g.playHedge(p);
        await this._announceCast(p, item);
        this.log(tr('adapter.cardsAndTrade.activatedRentHedgeNextRent', { pName: p.name }), 'card');
        soundManager.play('click');
        this.update();
        break;
      case 'rush':
        if (!this.g.useItem(p, 'rush')) return;
        this.g.playRush(p);
        await this._announceCast(p, item);
        this.log(tr('adapter.cardsAndTrade.activatedFastTrackBuildNext', { pName: p.name }), 'card');
        soundManager.play('click');
        this.update();
        break;
      case 'warp': {
        const warps = this.g.playerProperties(p.id);
        if (!warps.length) { this.ui.toast(tr('adapter.cardsAndTrade.youOwnNoPropertyTo')); return; }
        const tileIdx = await this.ui.openPickOverlay({
          title: tr('adapter.cardsAndTrade.warpCardPickDestination'),
          sub: tr('adapter.cardsAndTrade.teleportToOneOfYour'),
          options: warps.map(i => ({
            id: i, label: tiles[i].name, icon: '🏢', meta: formatMoney(tiles[i].price),
          })),
        });
        if (tileIdx == null) return;
        if (!this.g.useItem(p, 'warp')) return;
        this.g.playWarp(p, +tileIdx);
        await this._announceCast(p, item);
        this.log(tr('common.warpedTo', { pName: p.name, tilesName: tiles[+tileIdx].name }), 'card');
        soundManager.play('click');
        this.update();
        break;
      }
      case 'doubleGo':
        if (!this.g.useItem(p, 'doubleGo')) return;
        this.g.playDoubleGo(p);
        await this._announceCast(p, item);
        this.log(tr('adapter.cardsAndTrade.activatedDoubleGoBonusNext', { pName: p.name }), 'card');
        soundManager.play('coin');
        this.update();
        break;
      case 'freeze': {
        if (!opponents.length) { this.ui.toast(tr('adapter.cardsAndTrade.noOpponentsToFreeze')); return; }
        const fid = await this.ui.askPlayer(tr('adapter.cardsAndTrade.buildFreezePickTarget'), opponents);
        if (fid == null) return;
        if (!this.g.useItem(p, 'freeze')) return;
        const ft = this.g.players[fid];
        this.g.playFreeze(p, ft);
        await this._announceCast(p, item);
        this.log(tr('adapter.cardsAndTrade.issuedBuildFreezeOnFor', { pName: p.name, ftName: ft.name }), 'bad');
        soundManager.play('jail');
        this.update();
        break;
      }
      case 'equalizeDebt':
        if (!this.g.useItem(p, 'equalizeDebt')) return;
        const avgDebt = this.g.playEqualizeDebt();
        await this._announceCast(p, item);
        this.log(tr('common.playedDebtEqualizerAllDebt', { pName: p.name, money: formatMoney(avgDebt) }), 'card');
        soundManager.play('coin');
        this.update();
        break;
      case 'reverse':
        if (!this.g.useItem(p, 'reverse')) return;
        this.g.playReverse(p);
        await this._announceCast(p, item);
        this.log(tr('adapter.cardsAndTrade.activatedReverseCardNextRoll', { pName: p.name }), 'card');
        soundManager.play('click');
        this.update();
        break;
    }
  }

  // ---------- Trade ----------
  async proposeTrade({ buyerId, sellerId, tileIdx, price }) {
    const g = this.g;
    const buyer = g.players[buyerId], seller = g.players[sellerId];
    if (!g.canTrade(buyer, seller, tileIdx, price)) { this.ui.toast(tr('adapter.cardsAndTrade.invalidTradeInsufficientCashOr')); return; }

    const execute = (finalPrice) => {
      const tiles = g.tiles || TILES;
      g.executeTrade(buyer, seller, tileIdx, finalPrice);
      this.log(tr('adapter.cardsAndTrade.dealBoughtFromFor', { buyerName: buyer.name, tilesName: tiles[tileIdx].name, sellerName: seller.name, money: formatMoney(finalPrice) }), 'good');
      this.update();
    };

    if (seller.isAI) {
      this.ui.showThinking(seller.name);
      const r = await this.brain.evaluateTrade(buyer, seller, tileIdx, price);
      this.ui.closeModal();
      if (r.say) this.ui.chatAdd({ from: seller.name, color: PLAYER_COLORS_CSS[seller.id], text: r.say });
      const choice = await this.ui.showTradeResponse(seller.name, r.decision, r.counterPrice, r.say);
      if (r.decision === 'accept') execute(price);
      else if (r.decision === 'counter' && choice === 'accept') {
        if (g.canTrade(buyer, seller, tileIdx, r.counterPrice)) execute(r.counterPrice);
        else this.ui.toast(tr('adapter.cardsAndTrade.insufficientCashForCounterOffer'));
      } else this.log(tr('adapter.cardsAndTrade.rejectedSOffer', { sellerName: seller.name, buyerName: buyer.name }));
    } else if (buyer.isAI) {
      this.ui.showThinking(buyer.name);
      const r = await this.brain.evaluatePurchase(buyer, seller, tileIdx, price);
      this.ui.closeModal();
      if (r.say) this.ui.chatAdd({ from: buyer.name, color: PLAYER_COLORS_CSS[buyer.id], text: r.say });
      const choice = await this.ui.showTradeResponse(buyer.name, r.decision, r.counterPrice, r.say);
      if (r.decision === 'accept') execute(price);
      else if (r.decision === 'counter' && choice === 'accept') {
        if (g.canTrade(buyer, seller, tileIdx, r.counterPrice)) execute(r.counterPrice);
        else this.ui.toast(tr('adapter.cardsAndTrade.buyerCannotAffordCounterOffer'));
      } else this.log(tr('adapter.cardsAndTrade.declinedTheTrade', { buyerName: buyer.name }));
    } else {
      const initiator = this._panelTarget;
      const responder = initiator && initiator.id === buyer.id ? 'seller' : 'buyer';
      const c = await this.ui.promptIncomingTrade({
        buyerName: buyer.name, sellerName: seller.name, tileIdx, price,
        responder, buyerMoney: buyer.money, game: g,
      });
      if (c === 'accept') execute(price);
      else this.log(tr('adapter.cardsAndTrade.rejectedTheTrade', { v: responder === 'seller' ? seller.name : buyer.name }));
    }
  }
}
