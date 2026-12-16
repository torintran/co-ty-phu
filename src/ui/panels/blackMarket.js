// UI mixin: black market panel.
import { ITEMS, ITEM_MARKET_BASE, formatMoney, ttc } from '../../data/tiles.js';
import { tr } from '../../i18n/index.js';

export class BlackMarketPanelMixin {
  /** Black Market panel: browse / buy / unlist / price pending */
  openBlackMarket(game, player, onChange) {
    const render = () => this.openBlackMarket(game, player, onChange);
    const market = game.blackMarket || [];
    const myListings = market.filter(e => e.sellerId === player.id);
    const otherListings = market.filter(e => e.sellerId !== player.id);
    const pending = player.pendingListings || [];
    const total = game.countItems(player);
    const room = Math.max(0, 10 - total);

    const listingRow = (e, isMine) => {
      const seller = game.players[e.sellerId] || { name: '???' };
      const meta = ITEMS[e.item] || { icon: '🃏', name: e.item };
      return `<div class="panel-row">
        <span class="grow">${meta.icon} ${meta.name} · ${seller.name} · <b style="color:var(--gold)">${formatMoney(e.price)}</b></span>
        ${isMine
          ? `<button data-bm="unlist" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${tr('common.unlist')}</button>`
          : `<button data-bm="buy" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${tr('common.buy')}</button>`}
      </div>`;
    };

    const pendingRows = pending.length
      ? pending.map((item, idx) => {
        const meta = ITEMS[item] || { icon: '🃏', name: item };
        const base = (ITEM_MARKET_BASE || {})[item] || ttc(10);
        return `<div class="panel-row">
          <span class="grow">📦 ${tr('common.price')}: ${meta.icon} ${meta.name} · ${tr('common.ref')} ${formatMoney(base)}</span>
          <button data-bm="price" data-idx="${idx}" data-val="${Math.round(base*0.5)}">½</button>
          <button data-bm="price" data-idx="${idx}" data-val="${base}">1×</button>
          <button data-bm="price" data-idx="${idx}" data-val="${Math.round(base*2)}">2×</button>
        </div>`;
      }).join('')
      : '';

    const html = `
      <h2>🏴 ${tr('ui.blackMarket.cardBlackMarket')} <small style="color:#9ab">${tr('common.hand')} ${total}/10 · ${tr('ui.blackMarket.canBuy', { room })}</small></h2>
      <div class="modal-body" style="max-height:60vh;overflow-y:auto">
        ${pending.length
          ? `<h3 style="margin:8px 0 4px;color:#f0c75e">📦 ${tr('common.pendingPricing', { pendingLength: pending.length })}</h3>${pendingRows}<hr/>`
          : ''}
        ${myListings.length
          ? `<h3 style="margin:8px 0 4px;color:#9fd4ff">${tr('common.myListings', { myListingsLength: myListings.length })}</h3>${myListings.map(e => listingRow(e, true)).join('')}`
          : `<p class="muted">${tr('common.youHaveNoActiveListings')}</p>`}
        <hr/>
        <h3 style="margin:8px 0 4px;color:#6dff9a">${tr('common.forSale', { otherListingsLength: otherListings.length })}</h3>
        ${otherListings.length
          ? otherListings.map(e => listingRow(e, false)).join('')
          : `<p class="muted">${tr('common.noListingsFromOtherPlayers')}</p>`}
        ${room <= 0 ? `<p class="muted" style="color:#ff8a80">${tr('common.handIsFullCannotBuy')}</p>` : ''}
      </div>
      <div class="btn-row"><button data-close>${tr('common.close')}</button></div>`;

    this._openModal(html);

    this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();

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
        const allPriced = pending.every((it, i) => player._pendingPrices[it] !== undefined);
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
