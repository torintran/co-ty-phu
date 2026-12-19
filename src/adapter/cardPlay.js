// BrowserPresenter mixin: a person plays a hand card. This file only asks for the target (player, tile,
// industry …); the card's effect runs through the shared action `playCard` (src/core/actions.js), locally
// offline and on the server online.
import { TILES } from '../core/state.js';
import { tr } from '../i18n/index.js';
import { ITEMS } from '../data/tiles.js';

export class CardPlayMixin {
  /** Translated reason why `p` can't play `item` now, or null (shown on locked hand cards). */
  cardBlockText(p, item) {
    const key = this.g.itemBlockReason(p, item);
    return key ? tr(key) : null;
  }

  /** Lets the person pick a target player for `item`; only players the card can affect are offered. */
  _pickCardPlayer(p, item, titleKey) {
    const targets = this.g.cardTargetPlayers(p, item);
    return this.ui.askPlayer(tr(titleKey), targets);
  }

  /**
   * Ask for the card's target, then play it. Cancelling any picker spends nothing.
   * @returns {Promise<boolean>} true when the card was played
   */
  async useCard(p, item) {
    if (this.ui.modalOpen || (p.items[item] || 0) <= 0) return false;
    const blocked = this.cardBlockText(p, item);
    if (blocked) { this.ui.toast(blocked); return false; }
    const action = await this._cardAction(p, item);
    if (!action) return false;
    const r = await this.ui.act({ op: 'playCard', item, ...action });
    return !!r?.ok;
  }

  /** The target part of a playCard action, or null when the person cancelled. */
  async _cardAction(p, item) {
    const g = this.g;
    const tiles = g.tiles || TILES;
    const pickPlayer = async (titleKey) => {
      const id = await this._pickCardPlayer(p, item, titleKey);
      return id == null || !g.isValidCardTarget(p, item, { targetId: id }) ? null : { targetId: id };
    };
    switch (item) {
      case 'demolish': {
        const tileIdx = await this.ui.pickTileOnMap(this.world, {
          title: `💥 ${ITEMS.demolish.name}: ${tr('ui.pickers.clickHighlightedTileOnMap')}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: g.cardTargetTiles(p, 'demolish'),
          color: 0xff5a5a,
        });
        if (tileIdx == null || !g.isValidCardTarget(p, 'demolish', { tileIdx })) return null;
        const ok = await this.ui.confirmDemolish(g, tileIdx);
        return ok ? { tileIdx } : null;
      }
      case 'rob': return pickPlayer('adapter.cardsAndTrade.heistCardPickTarget');
      case 'hibernate': return pickPlayer('adapter.cardsAndTrade.hibernatePickTarget');
      case 'audit': return pickPlayer('adapter.cardsAndTrade.taxAuditPickTarget');
      case 'poach': return pickPlayer('adapter.cardsAndTrade.poachCardPickTarget');
      case 'freeze': return pickPlayer('adapter.cardsAndTrade.buildFreezePickTarget');
      case 'swap': {
        const myTile = await this.ui.pickTileOnMap(this.world, {
          title: `🔀 ${tr('ui.pickers.swapStep1Title')}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: g.cardTargetTiles(p, 'swap', p.id),
          color: 0x4ade80,
        });
        if (myTile == null) return null;
        const rivalTiles = g.cardTargetPlayers(p, 'swap').flatMap(q => g.cardTargetTiles(p, 'swap', q.id));
        const theirTile = await this.ui.pickTileOnMap(this.world, {
          title: `🔀 ${tr('ui.pickers.swapStep2Title', { tileName: tiles[myTile].name })}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: rivalTiles,
          color: 0xfacc15,
        });
        if (theirTile == null || !g.isValidCardTarget(p, 'swap', { myTile, tileIdx: theirTile })) return null;
        return { myTile, tileIdx: theirTile };
      }
      case 'intel': {
        const keys = g.stockIndustries();
        const mode = await this.ui.askChoice(tr('common.newsDirection'), [
          { id: 'up', label: tr('adapter.cardsAndTrade.publishBullishNews') },
          { id: 'down', label: tr('adapter.cardsAndTrade.publishBearishNews') },
        ]);
        if (!mode) return null;
        const ind = await this.ui.askIndustry(keys, g);
        if (!ind || !keys.includes(ind)) return null;
        return { ind, mode };
      }
      case 'warp': {
        const tileIdx = await this.ui.pickTileOnMap(this.world, {
          title: `🌀 ${ITEMS.warp.name}: ${tr('ui.pickers.clickHighlightedTileOnMap')}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: g.cardTargetTiles(p, 'warp'),
          color: 0x38bdf8,
        });
        if (tileIdx == null || !g.isValidCardTarget(p, 'warp', { tileIdx: +tileIdx })) return null;
        return { tileIdx: +tileIdx };
      }
      default:
        return {};
    }
  }
}
