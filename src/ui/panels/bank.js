// UI mixin: bank panel (loans, deposits).
import { gameGroups, gameTiles, ownable } from '../helpers.js';
import { tr } from '../../i18n/index.js';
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
            ${h > 0 ? `<span class="tag">${tr('ui.bank.lv', { h })}</span>` : ''} ${mort ? `<span class="mort-flag">${tr('common.mortgaged')}</span>` : ''}</span>
          ${mort
            ? `<button data-unmort="${i}" ${game.canUnmortgage(player, i) ? '' : 'disabled'}>${tr('ui.bank.redeem')} ${formatMoney(game.unmortgageCost(i))}</button>`
            : `<button data-mort="${i}" ${game.canMortgage(player, i) ? '' : 'disabled'}>${tr('common.mortgage')} +${formatMoney(game.mortgageValue(i))}</button>`}
        </div>`;
      }
      if (!mortgageRows) mortgageRows = `<p class="muted">${tr('ui.bank.youDoNotOwnAny')}</p>`;
      this._openModal(`
        <h2>🏦 ${tr('common.empireBank')}</h2>
        <div class="modal-body">
          <div class="panel-section">
            <h3>💰 ${tr('common.credit')} <small class="muted">${tr('ui.bank.n5CompoundInterestPerTurn')}</small></h3>
            <div class="panel-row"><span class="grow">${tr('common.cash')} <b style="color:var(--gold)">${formatMoney(player.money)}</b>  ${tr('common.debt')} <b class="debt">${formatMoney(player.debt)}</b></span></div>
            <div class="panel-row"><span class="grow">${tr('common.creditLimit')} ${formatMoney(limit)}, ${tr('ui.bank.available')} <b>${formatMoney(avail)}</b></span></div>
            <div class="panel-row">
              <span>${tr('common.borrow')}</span>
              ${[ttc(100), ttc(300), ttc(500)].map(v => `<button data-borrow="${v}" ${game.canBorrow(player, v) ? '' : 'disabled'}>+${formatMoney(v)}</button>`).join('')}
            </div>
            <div class="panel-row">
              <span>${tr('common.repay')}</span>
              ${[ttc(100), ttc(500)].map(v => `<button data-repay="${v}" ${player.debt > 0 && player.money > 0 ? '' : 'disabled'}>-${formatMoney(v)}</button>`).join('')}
              <button data-repay="all" ${player.debt > 0 && player.money > 0 ? '' : 'disabled'}>${tr('common.payAll')}</button>
            </div>
          </div>
          <div class="panel-section">
            <h3>🏢 ${tr('common.propertyMortgage')} <small class="muted">${tr('ui.bank.get50ValueRedeemAt')}</small></h3>
            ${mortgageRows}
          </div>
        </div>
        <div class="btn-row"><button class="primary" data-close>${tr('common.close')}</button></div>`);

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
