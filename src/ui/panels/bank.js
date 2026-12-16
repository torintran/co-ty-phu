// UI mixin: bank panel (loans, deposits).
import { gameGroups, gameTiles, ownable } from '../helpers.js';
import { L } from '../../i18n/index.js';
import { formatMoney, ttc } from '../../data/tiles.js';

export class BankPanelMixin {
  // ---------- Bank ----------
  openBank(game, player, onChange) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const render = () => {
      const limit = game.creditLimit(player);
      const avail = limit - player.debt;
      let mortgageRows = '';
      for (const i of game.playerProperties(player.id)) {
        const t = tiles[i];
        const mort = game.isMortgaged(i);
        const h = game.houses[i];
        mortgageRows += `<div class="panel-row">
          <span class="grow">${ownable(t) && t.type === 'property' ? (groups[t.color]?.icon || '') : ''}${t.name}
            ${h > 0 ? `<span class="tag">${L(`Cấp ${h}`, `Lv${h}`)}</span>` : ''} ${mort ? `<span class="mort-flag">${L('Đã thế chấp', 'Mortgaged')}</span>` : ''}</span>
          ${mort
            ? `<button data-unmort="${i}" ${game.canUnmortgage(player, i) ? '' : 'disabled'}>${L('Chuộc lại', 'Redeem')} ${formatMoney(game.unmortgageCost(i))}</button>`
            : `<button data-mort="${i}" ${game.canMortgage(player, i) ? '' : 'disabled'}>${L('Thế chấp', 'Mortgage')} +${formatMoney(game.mortgageValue(i))}</button>`}
        </div>`;
      }
      if (!mortgageRows) mortgageRows = `<p class="muted">${L('Bạn chưa sở hữu bất động sản nào', 'You do not own any property yet')}</p>`;
      this._openModal(`
        <h2>🏦 ${L('Ngân hàng Đế Chế', 'Empire Bank')}</h2>
        <div class="modal-body">
          <div class="panel-section">
            <h3>💰 ${L('Tín dụng', 'Credit')} <small class="muted">${L('Lãi suất nợ 5% mỗi lượt (lãi kép)', '5% compound interest per turn')}</small></h3>
            <div class="panel-row"><span class="grow">${L('Tiền mặt', 'Cash')} <b style="color:var(--gold)">${formatMoney(player.money)}</b>  ${L('Nợ', 'Debt')} <b class="debt">${formatMoney(player.debt)}</b></span></div>
            <div class="panel-row"><span class="grow">${L('Hạn mức tín dụng', 'Credit limit')} ${formatMoney(limit)}, ${L('còn lại', 'available')} <b>${formatMoney(avail)}</b></span></div>
            <div class="panel-row">
              <span>${L('Vay:', 'Borrow:')}</span>
              ${[ttc(100), ttc(300), ttc(500)].map(v => `<button data-borrow="${v}" ${game.canBorrow(player, v) ? '' : 'disabled'}>+${formatMoney(v)}</button>`).join('')}
            </div>
            <div class="panel-row">
              <span>${L('Trả nợ:', 'Repay:')}</span>
              ${[ttc(100), ttc(500)].map(v => `<button data-repay="${v}" ${player.debt > 0 && player.money > 0 ? '' : 'disabled'}>-${formatMoney(v)}</button>`).join('')}
              <button data-repay="all" ${player.debt > 0 && player.money > 0 ? '' : 'disabled'}>${L('Trả hết', 'Pay All')}</button>
            </div>
          </div>
          <div class="panel-section">
            <h3>🏢 ${L('Thế chấp BĐS', 'Property Mortgage')} <small class="muted">${L('Nhận 50% giá trị, chuộc lại +10%; đất thế chấp không thu thuê và không được có nhà', 'Get 50% value, redeem at +10%; mortgaged lots collect no rent and must have no buildings')}</small></h3>
            ${mortgageRows}
          </div>
        </div>
        <div class="btn-row"><button class="primary" data-close>${L('Đóng', 'Close')}</button></div>`);

      this.el.modalBox.querySelectorAll('[data-borrow]').forEach(b => b.onclick = () => {
        game.borrow(player, +b.dataset.borrow); onChange(); render();
      });
      this.el.modalBox.querySelectorAll('[data-repay]').forEach(b => b.onclick = () => {
        const v = b.dataset.repay === 'all' ? player.debt : +b.dataset.repay;
        game.repay(player, v); onChange(); render();
      });
      this.el.modalBox.querySelectorAll('[data-mort]').forEach(b => b.onclick = () => {
        const i = +b.dataset.mort;
        if (game.canMortgage(player, i)) { game.mortgage(player, i); onChange(); render(); }
      });
      this.el.modalBox.querySelectorAll('[data-unmort]').forEach(b => b.onclick = () => {
        const i = +b.dataset.unmort;
        if (game.canUnmortgage(player, i)) { game.unmortgage(player, i); onChange(); render(); }
      });
      this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();
    };
    render();
  }
}
