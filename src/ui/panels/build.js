// UI mixin: build panel (houses/levels).
import { gameGroups, gameTiles } from '../helpers.js';
import { L } from '../../i18n/index.js';
import { INDUSTRY_STATES, formatMoney } from '../../data/tiles.js';

export class BuildPanelMixin {
  // ---------- Build ----------
  openBuild(game, player, onChange) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const render = () => {
      const sets = game.buildableSets(player.id);
      const sellable = game.playerProperties(player.id).filter(i => game.houses[i] > 0);
      const permits = player.items?.permit || 0;
      let html = `<h2>🏠 ${L('Xây dựng Cao ốc', 'Build Towers')}
        <small style="color:#9ab">${L('Tiền mặt', 'Cash')} ${formatMoney(player.money)}
          · 🏗️ ${L('Giấy phép XD', 'Build Permit')} <b style="color:${permits > 0 ? '#7dffa0' : '#ff8a80'}">${permits}</b>
          · ${L('Mỗi cấp tốn 1 giấy phép + phí xây', '1 permit + build fee per level')}</small></h2><div class="modal-body">`;
      if (permits < 1) {
        html += `<p style="color:#e67e22">${L('Chưa có Giấy phép Xây dựng. Nhận thêm từ thẻ Cơ hội / Rủi ro; bán nhà không cần giấy phép.', 'No Build Permits available. Earn permits from Chance/Risk cards; selling requires no permit.')}</p>`;
      }
      if (sets.length === 0 && sellable.length === 0) {
        html += `<p>${L('Bạn chưa sở hữu lô đất nào.<br/><small>Mua đất để xây cao ốc (tối đa cấp 5 — Tòa nhà Biểu tượng), hiển thị trực tiếp trên bản đồ 3D.</small>', 'You do not own any properties yet.<br/><small>Buy land to build towers (up to Lv 5 Landmark), rendered live on the 3D board.</small>')}</p>`;
      }
      for (const set of sets) {
        const g = groups[set.color] || { icon: '🏠', name: set.color };
        const st = INDUSTRY_STATES[game.industry[set.color] ?? 1] || INDUSTRY_STATES[1];
        html += `<div class="build-set"><h3>${g.icon} ${g.name} ${st.icon} (${formatMoney(tiles[set.tiles[0]].houseCost)}${L('/cấp + Giấy phép', '/lv + Permit')})</h3>`;
        for (const i of set.tiles) {
          const h = game.houses[i];
          const stars = h >= 5 ? `🏙️ ${L('Biểu tượng', 'Landmark')}` : '🏬'.repeat(h) + '·'.repeat(4 - h);
          html += `<div class="build-prop">
            <span class="bp-name">${tiles[i].name}</span>
            <span class="bp-houses">${stars}</span>
            <button data-build="${i}" ${game.canBuild(player, i) ? '' : 'disabled'}>＋${L('Xây', 'Build')}</button>
            <button data-sell="${i}" ${game.canSellHouse(player, i) ? '' : 'disabled'}>－${L('Bán', 'Sell')}</button>
          </div>`;
        }
        html += '</div>';
      }
      html += `</div><div class="btn-row"><button class="primary" data-close>${L('Hoàn tất', 'Done')}</button></div>`;
      this._openModal(html);
      this.el.modalBox.querySelectorAll('[data-build]').forEach(btn => btn.onclick = () => {
        const i = +btn.dataset.build;
        if (!game.canBuild(player, i)) {
          this.toast((player.items?.permit || 0) < 1 ? L('Cần 🏗️ Giấy phép Xây dựng', 'Requires 🏗️ Build Permit') : L('Không thể xây dựng', 'Cannot build'));
          return;
        }
        if (game.buyHouse(player, i)) {
          this.log(L(`${player.name} dùng Giấy phép Xây dựng, xây thêm 1 cấp tại ${tiles[i].name}`, `${player.name} built 1 level on ${tiles[i].name}`), 'good');
          onChange();
          render();
        }
      });
      this.el.modalBox.querySelectorAll('[data-sell]').forEach(btn => btn.onclick = () => {
        const i = +btn.dataset.sell;
        if (game.canSellHouse(player, i)) { game.sellHouse(player, i); onChange(); render(); }
      });
      this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();
    };
    render();
  }

  openDemolish(game, player, onPick) {
    const tiles = gameTiles(game);
    const targets = [];
    for (const other of game.players) {
      if (other.id === player.id || other.bankrupt) continue;
      for (const i of game.playerProperties(other.id)) {
        if (game.houses[i] > 0) targets.push({ i, owner: other });
      }
    }
    if (!targets.length) { this.toast(L('Không có công trình nào để phá dỡ', 'No buildings to demolish')); return; }
    targets.sort((a, b) => game.houses[b.i] - game.houses[a.i]);
    this._openModal(`
      <h2>💥 ${L('Thẻ Phá dỡ: Chọn mục tiêu', 'Demolish: Choose Target')}</h2>
      <div class="modal-body">
        ${targets.slice(0, 8).map(({ i, owner }) => `
          <div class="panel-row">
            <span class="grow">${tiles[i].name} (${owner.name}, ${game.houses[i] >= 5 ? L('Biểu tượng', 'Landmark') : L(`Cấp ${game.houses[i]}`, `Lv${game.houses[i]}`)})</span>
            <button class="danger" data-target="${i}">${L('Phá dỡ', 'Demolish')}</button>
          </div>`).join('')}
      </div>
      <div class="btn-row"><button data-close>${L('Hủy', 'Cancel')}</button></div>`);
    this.el.modalBox.querySelectorAll('[data-target]').forEach(b => b.onclick = () => {
      this.closeModal();
      onPick(+b.dataset.target);
    });
    this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();
  }
}
