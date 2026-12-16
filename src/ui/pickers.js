// UI mixin: pickers for choosing a player or a tile (card targets).
import { L } from '../i18n/index.js';
import { formatMoney } from '../data/tiles.js';
import { PLAYER_COLORS_CSS } from '../three/world.js';
import { gameGroups, gameTiles } from './helpers.js';

export class PickersMixin {
  /**
   * 全屏平铺选择层（与遥控骰子同风格）
   * @param {{
   *   title: string,
   *   sub?: string,
   *   options: Array<{ id: string|number, label: string, icon?: string, meta?: string, html?: string }>,
   *   cancelLabel?: string|null,
   *   cols?: number,
   * }} cfg
   * @returns {Promise<string|number|null>}
   */
  openPickOverlay(cfg) {
    const {
      title,
      sub = L('Nhấn vào lựa chọn bên dưới để xác nhận', 'Click an option below to confirm'),
      options = [],
      cancelLabel = L('Hủy', 'Cancel'),
      cols,
    } = cfg || {};
    let root = document.getElementById('dice-pick-overlay');
    if (!root) {
      root = document.createElement('div');
      root.id = 'dice-pick-overlay';
      document.body.appendChild(root);
    }
    const n = options.length;
    const colN = cols || (n <= 2 ? 2 : n <= 4 ? 2 : n <= 6 ? 3 : 3);
    root.className = 'dice-pick-overlay pick-overlay';
    clearTimeout(root._pickHideT);
    root.innerHTML = `
      <div class="dice-pick-backdrop"></div>
      <div class="dice-pick-stage">
        <header class="dice-pick-head">
          <h2>${title || L('Vui lòng chọn', 'Please select')}</h2>
          ${sub ? `<p>${sub}</p>` : ''}
        </header>
        <div class="dice-pick-grid pick-option-grid" style="--pick-cols:${colN}" role="listbox" aria-label="${title || L('Lựa chọn', 'Options')}">
          ${options.map((o) => `
            <button type="button" class="dice-face-btn pick-option-btn" data-pick="${o.id}" role="option">
              <span class="dice-face-glow"></span>
              ${o.html || `
                <span class="pick-option-icon">${o.icon || '✦'}</span>
                <span class="dice-face-label pick-option-label">${o.label}</span>
                ${o.meta ? `<span class="pick-option-meta">${o.meta}</span>` : ''}
              `}
            </button>`).join('')}
        </div>
        <footer class="dice-pick-foot">
          ${cancelLabel != null
            ? `<button type="button" class="dice-pick-cancel" data-pick="">${cancelLabel}</button>`
            : '<span></span>'}
        </footer>
      </div>`;
    root.classList.remove('hidden');
    void root.offsetWidth;
    root.classList.add('show');

    return new Promise((res) => {
      const finish = (v) => {
        root.classList.remove('show');
        root.classList.add('hiding');
        root._pickHideT = setTimeout(() => {
          root.classList.add('hidden');
          root.classList.remove('hiding');
          root.innerHTML = '';
          root._pickHideT = null;
        }, 280);
        res(v);
      };
      root.querySelectorAll('[data-pick]').forEach((b) => {
        b.onclick = () => {
          if (b.dataset.pick === '') {
            finish(null);
            return;
          }
          b.classList.add('picked');
          const raw = b.dataset.pick;
          const num = Number(raw);
          const val = raw !== '' && !Number.isNaN(num) && String(num) === raw ? num : raw;
          setTimeout(() => finish(val), 200);
        };
      });
    });
  }

  askPlayer(title, players) {
    return this.openPickOverlay({
      title,
      sub: L('Nhấn chọn người chơi mục tiêu', 'Click to choose target player'),
      cols: players.length <= 3 ? players.length : 3,
      options: players.map((p) => ({
        id: p.id,
        label: p.name,
        icon: '👤',
        meta: `${L('Tiền mặt', 'Cash')} ${formatMoney(p.money)}`,
        html: `
          <span class="pick-player-dot" style="background:${PLAYER_COLORS_CSS[p.id]}"></span>
          <span class="dice-face-label pick-option-label">${p.name}</span>
          <span class="pick-option-meta">${L('Tiền mặt', 'Cash')} ${formatMoney(p.money)}</span>
          ${p.isAI ? '<span class="pick-option-tag">AI</span>' : ''}
        `,
      })),
      cancelLabel: L('Hủy', 'Cancel'),
    });
  }

  askChoice(title, options) {
    return this.openPickOverlay({
      title,
      sub: L('Nhấn để chọn một mục', 'Click to confirm one option'),
      options: options.map((o) => ({
        id: o.id,
        label: o.label,
        icon: o.icon || '✦',
        meta: o.meta,
      })),
      cancelLabel: L('Hủy', 'Cancel'),
    });
  }

  askIndustry(keys, game = null) {
    const groups = gameGroups(game);
    return this.askChoice(L('Chọn ngành', 'Choose Industry'), keys.filter(k => groups[k]).map(k => ({
      id: k,
      label: groups[k].name,
      icon: groups[k].icon,
    })));
  }

  async openSwap(game, me, onPick) {
    const tiles = gameTiles(game);
    const others = game.players.filter(p => p.id !== me.id && !p.bankrupt);
    const myTiles = game.playerProperties(me.id).filter(i => game.canSwapTile(me, i));
    if (!myTiles.length) { this.toast(L('Bạn không có lô đất nào để đổi (phải chưa xây và chưa thế chấp)', 'You have no swappable property (must be unbuilt & unmortgaged)')); return; }
    const othersWithTiles = others.filter(o => game.playerProperties(o.id).some(i => game.canSwapTile(o, i)));
    if (!othersWithTiles.length) { this.toast(L('Đối thủ không có lô đất nào để đổi', 'No opponent has swappable property')); return; }

    const targetId = await this.openPickOverlay({
      title: L('🔀 Hoán đổi đất · Chọn đối thủ', '🔀 Land Swap · Pick Rival'),
      sub: L('Chọn đối thủ muốn hoán đổi đất', 'Choose the rival to swap property with'),
      options: othersWithTiles.map((p) => ({
        id: p.id,
        label: p.name,
        icon: '🤝',
        meta: L(
          `${game.playerProperties(p.id).filter(i => game.canSwapTile(p, i)).length} lô có thể đổi`,
          `${game.playerProperties(p.id).filter(i => game.canSwapTile(p, i)).length} swappable`,
        ),
      })),
    });
    if (targetId == null) return;

    const myTile = await this.openPickOverlay({
      title: L('🔀 Hoán đổi đất · Đất của bạn', '🔀 Land Swap · Your Property'),
      sub: L('Chọn lô đất bạn muốn đem đổi', 'Choose the property you want to give'),
      options: myTiles.map((i) => ({
        id: i,
        label: tiles[i].name,
        icon: '🏢',
        meta: formatMoney(tiles[i].price),
      })),
    });
    if (myTile == null) return;

    const opp = game.players[targetId];
    const theirList = game.playerProperties(opp.id).filter(i => game.canSwapTile(opp, i));
    const theirTile = await this.openPickOverlay({
      title: L(`🔀 Hoán đổi đất · Đất của ${opp.name}`, `🔀 Land Swap · ${opp.name}'s Property`),
      sub: L('Chọn lô đất bạn muốn nhận', 'Choose the property you want to receive'),
      options: theirList.map((i) => ({
        id: i,
        label: tiles[i].name,
        icon: '🏠',
        meta: formatMoney(tiles[i].price),
      })),
    });
    if (theirTile == null) return;
    onPick({ targetId: +targetId, myTile: +myTile, theirTile: +theirTile });
  }

  askNumber(title, min, max) {
    if (min === 1 && max === 6 && /遥控|骰子|点数|xúc xắc|điều khiển|dice|loaded/i.test(String(title || ''))) {
      return this.askDiceFace(title);
    }
    const opts = Array.from({ length: max - min + 1 }, (_, i) => {
      const n = min + i;
      return { id: n, label: String(n), icon: '🔢', meta: L(`Chọn ${n}`, `Pick ${n}`) };
    });
    return this.openPickOverlay({
      title,
      sub: L(`Chọn từ ${min} đến ${max}`, `Choose ${min} – ${max}`),
      options: opts,
      cols: Math.min(6, opts.length),
    });
  }

  askDiceFace(title = L('🎯 Xúc xắc điều khiển: Chọn số điểm', '🎯 Loaded Dice: Pick Roll')) {
    let root = document.getElementById('dice-pick-overlay');
    if (!root) {
      root = document.createElement('div');
      root.id = 'dice-pick-overlay';
      document.body.appendChild(root);
    }
    root.className = 'dice-pick-overlay';
    clearTimeout(root._pickHideT);
    root.innerHTML = `
      <div class="dice-pick-backdrop"></div>
      <div class="dice-pick-stage">
        <header class="dice-pick-head">
          <h2>${title}</h2>
          <p>${L('Nhấn mặt xúc xắc bên dưới · Chỉ định số bước tiến · Tiêu hao 1 Xúc xắc điều khiển', 'Click a dice face below · Choose exact steps · Consumes 1 Loaded Dice')}</p>
        </header>
        <div class="dice-pick-grid" role="listbox" aria-label="${L('Chọn số điểm', 'Choose dice roll')}">
          ${[1, 2, 3, 4, 5, 6].map((n) => `
            <button type="button" class="dice-face-btn" data-n="${n}" role="option" title="${L(`Chọn ${n} điểm`, `Roll ${n}`)}" aria-label="${L(`${n} điểm`, `${n} pips`)}">
              <span class="dice-face-glow"></span>
              <img class="dice-face-art" src="/textures/dice/d${n}.png" alt="${L(`${n} điểm`, `${n}`)}" draggable="false"
                onerror="this.onerror=null;this.src='/textures/dice/d${n}.svg'" />
              <span class="dice-face-label"><b>${n}</b> ${L('điểm', '')}</span>
            </button>`).join('')}
        </div>
        <footer class="dice-pick-foot">
          <button type="button" class="dice-pick-cancel" data-n="">${L('Hủy', 'Cancel')}</button>
        </footer>
      </div>`;
    root.classList.remove('hidden');
    void root.offsetWidth;
    root.classList.add('show');

    import('./chromaKey.js').then(async ({ keyGreenUrl }) => {
      const imgs = [...root.querySelectorAll('.dice-face-art')];
      await Promise.all(imgs.map(async (img) => {
        const n = img.closest('[data-n]')?.dataset?.n;
        if (!n) return;
        try {
          const url = await keyGreenUrl(`/textures/dice/d${n}.png`, { cacheKey: `dice-art-${n}` });
          img.src = url;
        } catch { /* 保留原图 / svg 兜底 */ }
      }));
    });

    return new Promise((res) => {
      const finish = (v) => {
        root.classList.remove('show');
        root.classList.add('hiding');
        root._pickHideT = setTimeout(() => {
          root.classList.add('hidden');
          root.classList.remove('hiding');
          root.innerHTML = '';
          root._pickHideT = null;
        }, 280);
        res(v);
      };
      root.querySelectorAll('[data-n]').forEach((b) => {
        b.onclick = () => {
          if (b.dataset.n !== '') {
            b.classList.add('picked');
            setTimeout(() => finish(+b.dataset.n), 220);
          } else {
            finish(null);
          }
        };
      });
    });
  }
}
