// BrowserAdapter mixin (offline game): human card play with target pickers, and trade proposals.
import { INDUSTRIES, TILES, formatMoney, ttc } from '../core/state.js';
import { tr } from '../i18n/index.js';
import { soundManager } from '../audio.js';
import { ITEMS } from '../data/tiles.js';
import { PLAYER_COLORS_CSS } from '../three/world.js';

export class CardsTradeMixin {
  /** Everyone sees the card: player-list highlight plus the centre-screen "played" animation. */
  async _announceCast(p, item, { silent = true, skipFx = false } = {}) {
    try { await this.ui.showItemCast?.(p, item, { silent, skipFx }); } catch { /* */ }
  }

  /** Translated reason why `p` can't play `item` now, or null (shown on locked hand cards). */
  cardBlockText(p, item) {
    const key = this.g.itemBlockReason(p, item);
    return key ? tr(key) : null;
  }

  /** Lets the human pick a target player for `item`; only players the card can affect are offered. */
  _pickCardPlayer(p, item, titleKey) {
    const targets = this.g.cardTargetPlayers(p, item);
    return this.ui.askPlayer(tr(titleKey), targets);
  }

  /**
   * Human plays an active card from the hand. Every target picker is awaited, the card is spent only
   * after the choice is confirmed and still valid, and the "played" animation runs after the effect.
   * @returns {Promise<boolean>} true when the card was played
   */
  async useCard(p, item) {
    if (this.ui.modalOpen || (p.items[item] || 0) <= 0) return false;
    const g = this.g;
    const tiles = g.tiles || TILES;
    const groups = g.groups || INDUSTRIES;
    const blocked = this.cardBlockText(p, item);
    if (blocked) { this.ui.toast(blocked); return false; }

    const played = async (logText, cls, sound) => {
      await this._announceCast(p, item);
      this.log(logText, cls);
      if (sound) soundManager.play(sound);
      this.update();
      return true;
    };

    switch (item) {
      case 'demolish': {
        const targets = g.cardTargetTiles(p, 'demolish');
        const tileIdx = await this.ui.pickTileOnMap(this.world, {
          title: `💥 ${ITEMS.demolish.name}: ${tr('ui.pickers.clickHighlightedTileOnMap')}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: targets,
          color: 0xff5a5a,
        });
        if (tileIdx == null || !g.isValidCardTarget(p, 'demolish', { tileIdx })) return false;
        const ok = await this.ui.confirmDemolish(g, tileIdx);
        if (!ok || !g.isValidCardTarget(p, 'demolish', { tileIdx })) return false;
        const owner = g.players[g.owner[tileIdx]];
        if (!g.useItem(p, 'demolish')) return false;
        g.playDemolish(p, tileIdx);
        return played(tr('adapter.cardsAndTrade.playedDemolishOnS', { pName: p.name, tilesName: tiles[tileIdx].name, ownerName: owner?.name }), 'bad', 'pay');
      }
      case 'equalize': {
        if (!g.useItem(p, 'equalize')) return false;
        const avg = g.playEqualize();
        return played(tr('adapter.cardsAndTrade.playedWealthEqualizerEveryoneS', { pName: p.name, money: formatMoney(avg) }), 'card', 'coin');
      }
      case 'rob': {
        const id = await this._pickCardPlayer(p, 'rob', 'adapter.cardsAndTrade.heistCardPickTarget');
        if (id == null || !g.isValidCardTarget(p, 'rob', { targetId: id })) return false;
        if (!g.useItem(p, 'rob')) return false;
        const t = g.players[id];
        const amt = g.playRob(p, t);
        return played(tr('adapter.cardsAndTrade.stoleFrom', { pName: p.name, money: formatMoney(amt), tName: t.name }), 'bad', 'rob');
      }
      case 'hibernate': {
        const id = await this._pickCardPlayer(p, 'hibernate', 'adapter.cardsAndTrade.hibernatePickTarget');
        if (id == null || !g.isValidCardTarget(p, 'hibernate', { targetId: id })) return false;
        if (!g.useItem(p, 'hibernate')) return false;
        const t = g.players[id];
        g.playHibernate(t);
        return played(tr('adapter.cardsAndTrade.putToSleepSkippingTheir', { pName: p.name, tName: t.name }), 'card', 'jail');
      }
      case 'swap': {
        const myTiles = g.cardTargetTiles(p, 'swap', p.id);
        const myTile = await this.ui.pickTileOnMap(this.world, {
          title: `🔀 ${tr('ui.pickers.swapStep1Title')}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: myTiles,
          color: 0x4ade80,
        });
        if (myTile == null) return false;
        const rivalTiles = g.cardTargetPlayers(p, 'swap').flatMap(q => g.cardTargetTiles(p, 'swap', q.id));
        const theirTile = await this.ui.pickTileOnMap(this.world, {
          title: `🔀 ${tr('ui.pickers.swapStep2Title', { tileName: tiles[myTile].name })}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: rivalTiles,
          color: 0xfacc15,
        });
        if (theirTile == null) return false;
        const targetId = g.owner[theirTile];
        if (!g.isValidCardTarget(p, 'swap', { myTile, tileIdx: theirTile })) return false;
        const t = g.players[targetId];
        if (!t || g.owner[theirTile] !== t.id || !g.useItem(p, 'swap')) return false;
        g.playSwap(p, t, myTile, theirTile);
        return played(tr('adapter.cardsAndTrade.swappedForS', { pName: p.name, tilesName: tiles[myTile].name, tilesName2: tiles[theirTile].name, tName: t.name }), 'good', 'trade');
      }
      case 'intel': {
        const keys = g.stockIndustries();
        const mode = await this.ui.askChoice(tr('common.newsDirection'), [
          { id: 'up', label: tr('adapter.cardsAndTrade.publishBullishNews') },
          { id: 'down', label: tr('adapter.cardsAndTrade.publishBearishNews') },
        ]);
        if (!mode) return false;
        const ind = await this.ui.askIndustry(keys, g);
        if (!ind) return false;
        if (!keys.includes(ind) || !g.useItem(p, 'intel')) return false;
        const n = g.applyNews(ind, mode);
        const grp = groups[ind] || { icon: '📰', name: ind };
        return played(tr('adapter.cardsAndTrade.publishedNews', { pName: p.name, v: mode === 'up' ? tr('adapter.cardsAndTrade.publishedNews.bullish') : tr('adapter.cardsAndTrade.publishedNews.bearish'), grpIcon: grp.icon, grpName: grp.name, nFrom: n.from.toFixed(2), nTo: n.to.toFixed(2) }), 'card', 'news');
      }
      case 'bail':
        if (!g.useItem(p, 'bail')) return false;
        g.playBail(p);
        return played(tr('common.usedBailOrderToLeave', { pName: p.name }), 'good', 'coin');
      case 'subsidy':
        if (!g.useItem(p, 'subsidy')) return false;
        g.playSubsidy(p);
        return played(tr('common.claimedStateSubsidy', { pName: p.name, money: formatMoney(ttc(200)) }), 'good', 'coin');
      case 'debtCut': {
        if (!g.useItem(p, 'debtCut')) return false;
        const cut = g.playDebtCut(p);
        return played(tr('adapter.cardsAndTrade.usedDebtReliefCuttingDebt', { pName: p.name, money: formatMoney(cut) }), 'card', 'coin');
      }
      case 'audit': {
        const id = await this._pickCardPlayer(p, 'audit', 'adapter.cardsAndTrade.taxAuditPickTarget');
        if (id == null || !g.isValidCardTarget(p, 'audit', { targetId: id })) return false;
        if (!g.useItem(p, 'audit')) return false;
        const t = g.players[id];
        g.playAudit(p, t);
        return played(tr('adapter.cardsAndTrade.launchedTaxAuditOnForcing', { pName: p.name, tName: t.name, money: formatMoney(ttc(150)) }), 'bad', 'pay');
      }
      case 'poach': {
        const id = await this._pickCardPlayer(p, 'poach', 'adapter.cardsAndTrade.poachCardPickTarget');
        if (id == null || !g.isValidCardTarget(p, 'poach', { targetId: id })) return false;
        if (!g.useItem(p, 'poach')) return false;
        const t = g.players[id];
        const stolen = g.playPoach(p, t);
        const meta = ITEMS[stolen] || { icon: '🃏', name: stolen };
        return played(tr('adapter.cardsAndTrade.poached1From', { pName: p.name, tName: t.name, metaIcon: meta.icon, metaName: meta.name }), 'card', 'rob');
      }
      case 'hedge':
        if (!g.useItem(p, 'hedge')) return false;
        g.playHedge(p);
        return played(tr('adapter.cardsAndTrade.activatedRentHedgeNextRent', { pName: p.name }), 'card', 'click');
      case 'rush':
        if (!g.useItem(p, 'rush')) return false;
        g.playRush(p);
        return played(tr('adapter.cardsAndTrade.activatedFastTrackBuildNext', { pName: p.name }), 'card', 'click');
      case 'warp': {
        const warps = g.cardTargetTiles(p, 'warp');
        const tileIdx = await this.ui.pickTileOnMap(this.world, {
          title: `🌀 ${ITEMS.warp.name}: ${tr('ui.pickers.clickHighlightedTileOnMap')}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: warps,
          color: 0x38bdf8,
        });
        if (tileIdx == null || !g.isValidCardTarget(p, 'warp', { tileIdx })) return false;
        if (!g.useItem(p, 'warp')) return false;
        const from = p.position;
        g.playWarp(p, +tileIdx);
        await this._announceCast(p, item);
        await this.animateTeleport(p, from, p.position); // move the 3D token too
        this.log(tr('common.warpedTo', { pName: p.name, tilesName: tiles[+tileIdx].name }), 'card');
        soundManager.play('click');
        this.update();
        return true;
      }
      case 'doubleGo':
        if (!g.useItem(p, 'doubleGo')) return false;
        g.playDoubleGo(p);
        return played(tr('adapter.cardsAndTrade.activatedDoubleGoBonusNext', { pName: p.name }), 'card', 'coin');
      case 'freeze': {
        const id = await this._pickCardPlayer(p, 'freeze', 'adapter.cardsAndTrade.buildFreezePickTarget');
        if (id == null || !g.isValidCardTarget(p, 'freeze', { targetId: id })) return false;
        if (!g.useItem(p, 'freeze')) return false;
        const ft = g.players[id];
        g.playFreeze(p, ft);
        return played(tr('adapter.cardsAndTrade.issuedBuildFreezeOnFor', { pName: p.name, ftName: ft.name }), 'bad', 'jail');
      }
      case 'equalizeDebt': {
        if (!g.useItem(p, 'equalizeDebt')) return false;
        const avgDebt = g.playEqualizeDebt();
        return played(tr('common.playedDebtEqualizerAllDebt', { pName: p.name, money: formatMoney(avgDebt) }), 'card', 'coin');
      }
      case 'reverse':
        if (!g.useItem(p, 'reverse')) return false;
        g.playReverse(p);
        return played(tr('adapter.cardsAndTrade.activatedReverseCardNextRoll', { pName: p.name }), 'card', 'click');
      default:
        return false;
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
