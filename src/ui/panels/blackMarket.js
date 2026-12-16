// UI mixin: black market panel.
import { HAND_CAP, ITEMS, ITEM_MARKET_BASE, formatMoney, ttc } from '../../data/tiles.js';
import { tr } from '../../i18n/index.js';
import { escHtml } from '../helpers.js';

export class BlackMarketPanelMixin {
  /** Black Market panel: browse / buy / unlist / sell from hand / price pending */
  openBlackMarket(game, player, onChange) {
    const render = () => this.openBlackMarket(game, player, onChange);
    const market = game.blackMarket || [];
    const myListings = market.filter(e => e.sellerId === player.id);
    const otherListings = market.filter(e => e.sellerId !== player.id);
    const pending = player.pendingListings || [];
    const total = game.countItems(player);
    const room = Math.max(0, HAND_CAP - total);

    const handEntries = Object.entries(player.items || {}).filter(([, n]) => n > 0);
    const sellRows = handEntries.length
      ? handEntries.map(([item, n]) => {
        const meta = ITEMS[item] || { icon: '🃏', name: item };
        const base = (ITEM_MARKET_BASE || {})[item] || ttc(10);
        return `<div class="panel-row bm-card">
          <span class="grow bm-item-text">${meta.icon} <b>${escHtml(meta.name)}</b>${n > 1 ? ` <span class="tag">×${n}</span>` : ''} · <span class="bm-ref">${tr('common.ref')} ${formatMoney(base)}</span></span>
          <div class="bm-btn-group">
            <button type="button" class="bm-price-btn" data-bm="sell" data-item="${item}" data-val="${Math.round(base * 0.5)}">½</button>
            <button type="button" class="bm-price-btn" data-bm="sell" data-item="${item}" data-val="${base}">1×</button>
            <button type="button" class="bm-price-btn" data-bm="sell" data-item="${item}" data-val="${Math.round(base * 2)}">2×</button>
          </div>
        </div>`;
      }).join('')
      : `<p class="muted">${tr('ui.blackMarket.noHandCardsToSell')}</p>`;

    const listingRow = (e, isMine) => {
      const seller = game.players[e.sellerId] || { name: '???' };
      const meta = ITEMS[e.item] || { icon: '🃏', name: e.item };
      const canBuy = !isMine && room > 0 && player.money >= e.price;
      return `<div class="panel-row bm-card">
        <span class="grow bm-item-text">${meta.icon} <b>${escHtml(meta.name)}</b> · ${escHtml(seller.name)} · <b class="bm-price">${formatMoney(e.price)}</b></span>
        ${isMine
          ? `<button type="button" class="bm-unlist-btn" data-bm="unlist" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${tr('common.unlist')}</button>`
          : `<button type="button" class="bm-buy-btn" data-bm="buy" data-id="${e.id}" ${canBuy ? '' : 'disabled'}>${tr('common.buy')}</button>`}
      </div>`;
    };

    const pendingRows = pending.length
      ? pending.map((item, idx) => {
        const meta = ITEMS[item] || { icon: '🃏', name: item };
        const base = (ITEM_MARKET_BASE || {})[item] || ttc(10);
        return `<div class="panel-row bm-card">
          <span class="grow bm-item-text">📦 ${tr('common.price')}: ${meta.icon} <b>${escHtml(meta.name)}</b> · <span class="bm-ref">${tr('common.ref')} ${formatMoney(base)}</span></span>
          <div class="bm-btn-group">
            <button type="button" class="bm-price-btn" data-bm="price" data-idx="${idx}" data-val="${Math.round(base * 0.5)}">½</button>
            <button type="button" class="bm-price-btn" data-bm="price" data-idx="${idx}" data-val="${base}">1×</button>
            <button type="button" class="bm-price-btn" data-bm="price" data-idx="${idx}" data-val="${Math.round(base * 2)}">2×</button>
          </div>
        </div>`;
      }).join('')
      : '';

    const html = `
      <h2>🏴 ${tr('ui.blackMarket.cardBlackMarket')} <small class="bm-head-sub">${tr('common.hand')} ${total}/${HAND_CAP} · ${tr('ui.blackMarket.canBuy', { room })}</small></h2>
      <div class="modal-body bm-modal-body">
        ${room <= 0 ? `<div class="bm-warn">${tr('common.handIsFullCannotBuy')}</div>` : ''}
        ${pending.length
          ? `<div class="bm-section"><h3 class="bm-sec-title gold">📦 ${tr('common.pendingPricing', { pendingLength: pending.length })}</h3>${pendingRows}</div>`
          : ''}
        <div class="bm-section">
          <h3 class="bm-sec-title green">🛒 ${tr('common.forSale', { otherListingsLength: otherListings.length })}</h3>
          ${otherListings.length
            ? otherListings.map(e => listingRow(e, false)).join('')
            : `<p class="muted">${tr('common.noListingsFromOtherPlayers')}</p>`}
        </div>
        <div class="bm-section">
          <h3 class="bm-sec-title blue">🏷️ ${tr('common.myListings', { myListingsLength: myListings.length })}</h3>
          ${myListings.length
            ? myListings.map(e => listingRow(e, true)).join('')
            : `<p class="muted">${tr('common.youHaveNoActiveListings')}</p>`}
        </div>
        <div class="bm-section">
          <h3 class="bm-sec-title gold">💼 ${tr('ui.blackMarket.sellFromHand')}</h3>
          ${sellRows}
        </div>
      </div>
      <div class="btn-row"><button type="button" data-close>${tr('common.close')}</button></div>`;

    this._openModal(html, { layout: 'wide', kind: 'blackMarket' });

    this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();

    this.el.modalBox.querySelectorAll('[data-bm="sell"]').forEach(b => {
      b.onclick = () => {
        const item = b.dataset.item;
        const val = +b.dataset.val;
        const r = game.sellHandCardToMarket?.(player, item, val);
        if (r) {
          const meta = ITEMS[r.item] || { icon: '🃏', name: r.item };
          this.log(tr('ui.blackMarket.listedFromHand', { playerName: player.name, metaIcon: meta.icon, metaName: meta.name, money: formatMoney(r.price) }), 'card');
          onChange();
          render();
        }
      };
    });

    this.el.modalBox.querySelectorAll('[data-bm="buy"]').forEach(b => {
      b.onclick = () => {
        const id = +b.dataset.id;
        const r = game.buyFromMarket?.(player, id);
        if (r) {
          const meta = ITEMS[r.item] || { icon: '🃏', name: r.item };
          this.log(tr('ui.blackMarket.boughtFromBlackMarket', { playerName: player.name, metaIcon: meta.icon, metaName: meta.name, money: formatMoney(r.price) }), 'good');
          onChange();
          render();
        } else { this.toast(tr('ui.blackMarket.purchaseFailedInsufficientCashHand')); }
      };
    });

    this.el.modalBox.querySelectorAll('[data-bm="unlist"]').forEach(b => {
      b.onclick = () => {
        const id = +b.dataset.id;
        const r = game.unlistFromMarket?.(player, id);
        if (r) {
          const meta = ITEMS[r.item] || { icon: '🃏', name: r.item };
          this.log(tr('ui.blackMarket.unlistedFromBlackMarket', { playerName: player.name, metaIcon: meta.icon, metaName: meta.name }), 'card');
          onChange();
          render();
        } else { this.toast(tr('ui.blackMarket.unlistFailedHandIsFull')); }
      };
    });

    this.el.modalBox.querySelectorAll('[data-bm="price"]').forEach(b => {
      b.onclick = () => {
        const idx = +b.dataset.idx;
        const val = +b.dataset.val;
        const item = pending[idx];
        if (!item) return;
        if (!player._pendingPrices) player._pendingPrices = {};
        player._pendingPrices[item] = val;
        b.parentElement.querySelectorAll('[data-bm="price"]').forEach(bb => bb.style.outline = '');
        b.style.outline = '2px solid var(--gold)';
        const allPriced = pending.every((it) => player._pendingPrices[it] !== undefined);
        if (allPriced) {
          const prices = { ...player._pendingPrices };
          player._pendingPrices = null;
          const listed = game.resolvePendingListings?.(player, prices) || [];
          if (listed.length) {
            this.log(tr('ui.blackMarket.listedCardsOnTheBlack', { playerName: player.name, listedLength: listed.length }), 'card');
            onChange();
            render();
          }
        }
      };
    });
  }
}
