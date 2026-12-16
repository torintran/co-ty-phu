// UI mixin: build panel (houses/levels).
import { gameGroups, gameTiles } from '../helpers.js';
import { tr } from '../../i18n/index.js';
import { INDUSTRY_STATES, formatMoney } from '../../data/tiles.js';
import { PLAYER_COLORS_CSS } from '../../three/world.js';

export class BuildPanelMixin {
  // ---------- Build ----------
  openBuild(game, player, onChange) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const render = () => {
      const sets = game.buildableSets(player.id);
      const sellable = game.playerProperties(player.id).filter(i => game.houses[i] > 0);
      const permits = player.items?.permit || 0;
      let html = `<h2>🏠 ${tr('common.buildTowers')}
        <small style="color:#9ab">${tr('common.cash')} ${formatMoney(player.money)}
          · 🏗️ ${tr('ui.build.buildPermit')} <b style="color:${permits > 0 ? '#7dffa0' : '#ff8a80'}">${permits}</b>
          · ${tr('ui.build.n1PermitBuildFeePer')}</small></h2><div class="modal-body">`;
      if (permits < 1) {
        html += `<p style="color:#e67e22">${tr('ui.build.noBuildPermitsAvailableEarn')}</p>`;
      }
      if (sets.length === 0 && sellable.length === 0) {
        html += `<p>${tr('ui.build.youDoNotOwnAny')}</p>`;
      }
      for (const set of sets) {
        const g = groups[set.color] || { icon: '🏠', name: set.color };
        const st = INDUSTRY_STATES[game.industry[set.color] ?? 1] || INDUSTRY_STATES[1];
        html += `<div class="build-set"><h3>${g.icon} ${g.name} ${st.icon} (${formatMoney(tiles[set.tiles[0]].houseCost)}${tr('ui.build.lvPermit')})</h3>`;
        for (const i of set.tiles) {
          const h = game.houses[i];
          const stars = h >= 5 ? `🏙️ ${tr('common.landmark')}` : '🏬'.repeat(h) + '·'.repeat(4 - h);
          html += `<div class="build-prop">
            <span class="bp-name">${tiles[i].name}</span>
            <span class="bp-houses">${stars}</span>
            <button data-build="${i}" ${game.canBuild(player, i) ? '' : 'disabled'}>＋${tr('common.build')}</button>
            <button data-sell="${i}" ${game.canSellHouse(player, i) ? '' : 'disabled'}>－${tr('common.sell')}</button>
          </div>`;
        }
        html += '</div>';
      }
      html += `</div><div class="btn-row"><button class="primary" data-close>${tr('common.done')}</button></div>`;
      this._openModal(html);
      this.el.modalBox.querySelectorAll('[data-build]').forEach(btn => btn.onclick = () => {
        const i = +btn.dataset.build;
        if (!game.canBuild(player, i)) {
          this.toast((player.items?.permit || 0) < 1 ? tr('ui.build.requiresBuildPermit') : tr('ui.build.cannotBuild'));
          return;
        }
        if (game.buyHouse(player, i)) {
          this.log(tr('ui.build.built1LevelOn', { playerName: player.name, tilesName: tiles[i].name }), 'good');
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

  /**
   * Demolish card: pick one rival building (all of them, biggest first). Resolves to a tile index or null.
   * @returns {Promise<number|null>}
   */
  async openDemolish(game, player) {
    const tiles = gameTiles(game);
    const targets = game.cardTargetTiles(player, 'demolish');
    if (!targets.length) { this.toast(tr('common.noBuildingsToDemolish')); return null; }
    targets.sort((a, b) => game.houses[b] - game.houses[a]);
    const pick = await this.openPickOverlay({
      title: `💥 ${tr('ui.build.demolishChooseTarget')}`,
      cols: Math.min(3, targets.length),
      options: targets.map((i) => {
        const owner = game.players[game.owner[i]];
        const lv = game.houses[i] >= 5 ? tr('common.landmark') : tr('ui.build.lv', { gameHouses: game.houses[i] });
        return {
          id: i,
          html: `
            <span class="pick-player-dot" style="background:${PLAYER_COLORS_CSS[owner.id]}"></span>
            <span class="dice-face-label pick-option-label">${tiles[i].name}</span>
            <span class="pick-option-meta">${owner.name} · ${lv}</span>`,
        };
      }),
    });
    return pick == null ? null : Number(pick);
  }
}
