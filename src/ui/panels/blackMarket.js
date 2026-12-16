// UI mixin: black market panel.
import { ITEMS, ITEM_MARKET_BASE, formatMoney, ttc } from '../../data/tiles.js';
import { L } from '../../i18n/index.js';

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
          ? `<button data-bm="unlist" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${L('Gỡ bán', 'Unlist')}</button>`
          : `<button data-bm="buy" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${L('Mua', 'Buy')}</button>`}
      </div>`;
    };

    const pendingRows = pending.length
      ? pending.map((item, idx) => {
        const meta = ITEMS[item] || { icon: '🃏', name: item };
        const base = (ITEM_MARKET_BASE || {})[item] || ttc(10);
        return `<div class="panel-row">
          <span class="grow">📦 ${L('Chờ định giá', 'Price')}: ${meta.icon} ${meta.name} · ${L('Tham chiếu', 'Ref')} ${formatMoney(base)}</span>
          <button data-bm="price" data-idx="${idx}" data-val="${Math.round(base*0.5)}">½</button>
          <button data-bm="price" data-idx="${idx}" data-val="${base}">1×</button>
          <button data-bm="price" data-idx="${idx}" data-val="${Math.round(base*2)}">2×</button>
        </div>`;
      }).join('')
      : '';

    const html = `
      <h2>🏴 ${L('Chợ Đen Thẻ Bài', 'Card Black Market')} <small style="color:#9ab">${L('Bài trên tay', 'Hand')} ${total}/10 · ${L(`Còn mua được ${room}`, `Can buy ${room}`)}</small></h2>
      <div class="modal-body" style="max-height:60vh;overflow-y:auto">
        ${pending.length
          ? `<h3 style="margin:8px 0 4px;color:#f0c75e">📦 ${L(`Chờ định giá (${pending.length})`, `Pending Pricing (${pending.length})`)}</h3>${pendingRows}<hr/>`
          : ''}
        ${myListings.length
          ? `<h3 style="margin:8px 0 4px;color:#9fd4ff">${L(`Thẻ tôi đang rao (${myListings.length})`, `My Listings (${myListings.length})`)}</h3>${myListings.map(e => listingRow(e, true)).join('')}`
          : `<p class="muted">${L('Bạn chưa rao bán thẻ bài nào', 'You have no active listings')}</p>`}
        <hr/>
        <h3 style="margin:8px 0 4px;color:#6dff9a">${L(`Đang rao bán (${otherListings.length})`, `For Sale (${otherListings.length})`)}</h3>
        ${otherListings.length
          ? otherListings.map(e => listingRow(e, false)).join('')
          : `<p class="muted">${L('Chưa có người chơi nào khác rao bán', 'No listings from other players')}</p>`}
        ${room <= 0 ? `<p class="muted" style="color:#ff8a80">${L('⚠️ Bài trên tay đã đầy, không thể mua hoặc gỡ bán', '⚠️ Hand is full, cannot buy or unlist')}</p>` : ''}
      </div>
      <div class="btn-row"><button data-close>${L('Đóng', 'Close')}</button></div>`;

    this._openModal(html);

    this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();

    this.el.modalBox.querySelectorAll('[data-bm="buy"]').forEach(b => {
      b.onclick = () => {
        const id = +b.dataset.id;
        const r = game.buyFromMarket?.(player, id);
        if (r) {
          const meta = ITEMS[r.item] || { icon: '🃏', name: r.item };
          this.log(L(`${player.name} mua ${meta.icon}${meta.name} từ Chợ Đen (${formatMoney(r.price)})`, `${player.name} bought ${meta.icon}${meta.name} from Black Market (${formatMoney(r.price)})`), 'good');
          onChange();
          render();
        } else { this.toast(L('Mua thất bại (thiếu tiền hoặc bài đầy)', 'Purchase failed (insufficient cash / hand full)')); }
      };
    });

    this.el.modalBox.querySelectorAll('[data-bm="unlist"]').forEach(b => {
      b.onclick = () => {
        const id = +b.dataset.id;
        const r = game.unlistFromMarket?.(player, id);
        if (r) {
          const meta = ITEMS[r.item] || { icon: '🃏', name: r.item };
          this.log(L(`${player.name} gỡ ${meta.icon}${meta.name} khỏi Chợ Đen`, `${player.name} unlisted ${meta.icon}${meta.name} from Black Market`), 'card');
          onChange();
          render();
        } else { this.toast(L('Gỡ bán thất bại (bài trên tay đã đầy)', 'Unlist failed (hand is full)')); }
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
            this.log(L(`${player.name} đã rao bán ${listed.length} thẻ bài lên Chợ Đen`, `${player.name} listed ${listed.length} cards on the Black Market`), 'card');
            onChange();
            render();
          }
        }
      };
    });
  }
}
