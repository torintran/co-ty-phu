// UI mixin: pickers for choosing a player or a tile (card targets).
import { tr } from '../i18n/index.js';
import { formatMoney } from '../data/tiles.js';
import { PLAYER_COLORS_CSS } from '../three/world.js';
import { gameGroups, gameTiles, escHtml } from './helpers.js';

/**
 * Wires the shared pick overlay: Esc cancels, the first option gets focus, and only one
 * picker is live at a time. Returns finish(value), which hides the overlay and resolves.
 */
function armPickOverlay(root, res, { cancelable = true } = {}) {
  let done = false;
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (cancelable) finish(null);
    }
  };
  function finish(v, { hide = true } = {}) {
    if (done) return;
    done = true;
    removeEventListener('keydown', onKey, true);
    if (root._release === release) root._release = null;
    if (hide) {
      root.classList.remove('show');
      root.classList.add('hiding');
      root._pickHideT = setTimeout(() => {
        root.classList.add('hidden');
        root.classList.remove('hiding');
        root.innerHTML = '';
        root._pickHideT = null;
      }, 280);
    }
    res(v);
  }
  const release = (v) => finish(v, { hide: false });
  root._release = release;
  addEventListener('keydown', onKey, true);
  setTimeout(() => {
    if (!done) root.querySelector('.dice-face-btn, .pick-option-btn')?.focus({ preventScroll: true });
  }, 30);
  return finish;
}

/** True while a picker overlay (target, dice face, number, or 3D map pick) is waiting for a choice. */
export function isPickOverlayOpen() {
  if (typeof document === 'undefined') return false;
  const root = document.getElementById('dice-pick-overlay');
  if (root && root._release) return true;
  const mapBanner = document.getElementById('map-pick-banner');
  return !!mapBanner && !mapBanner.classList.contains('hidden');
}

export class PickersMixin {
  /** A picker overlay is open (keyboard shortcuts such as Space must not act behind it). */
  get pickOpen() { return isPickOverlayOpen(); }

  /**
   * Direct 3D board tile selection: highlights eligible tiles on the 3D map with glowing beacons
   * and displays a compact non-blocking top banner so the user can orbit/zoom and click any glowing tile.
   * @param {object} world - 3D World instance
   * @param {{ title: string, sub?: string, tileIndices: number[], color?: number }} opts
   * @returns {Promise<number|null>} selected tileIndex, or null if cancelled
   */
  pickTileOnMap(world, { title, sub = '', tileIndices = [], color = 0xffd26a } = {}) {
    if (!world?.startTilePick || !tileIndices?.length) return Promise.resolve(null);
    this._cancelMapPick?.();

    let banner = document.getElementById('map-pick-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'map-pick-banner';
      banner.className = 'map-pick-banner hidden';
      document.body.appendChild(banner);
    }
    banner.innerHTML = `
      <div class="mpb-box">
        <div class="mpb-text">
          <div class="mpb-title">${escHtml(title)}</div>
          ${sub ? `<div class="mpb-sub">${escHtml(sub)}</div>` : ''}
        </div>
        <button type="button" class="mpb-cancel">${tr('common.cancel')} (Esc)</button>
      </div>`;
    banner.classList.remove('hidden');

    return new Promise((resolve) => {
      let settled = false;
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(null);
        }
      };
      const finish = (val) => {
        if (settled) return;
        settled = true;
        window.removeEventListener('keydown', onKey, true);
        world.stopTilePick();
        banner.classList.add('hidden');
        banner.innerHTML = '';
        if (this._cancelMapPick === cancelFn) this._cancelMapPick = null;
        resolve(val);
      };
      const cancelFn = () => finish(null);
      this._cancelMapPick = cancelFn;

      banner.querySelector('.mpb-cancel').onclick = () => finish(null);
      window.addEventListener('keydown', onKey, true);
      world.startTilePick(tileIndices, {
        color,
        onPick: (tileIdx) => finish(tileIdx),
      });
    });
  }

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
      sub = tr('ui.pickers.clickAnOptionBelowTo'),
      options = [],
      cancelLabel = tr('common.cancel'),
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
    root._release?.(null); // a newer picker replaces an open one: the older caller gets "cancelled"
    root.innerHTML = `
      <div class="dice-pick-backdrop"></div>
      <div class="dice-pick-stage">
        <header class="dice-pick-head">
          <h2>${title || tr('ui.pickers.pleaseSelect')}</h2>
          ${sub ? `<p>${sub}</p>` : ''}
        </header>
        <div class="dice-pick-grid pick-option-grid" style="--pick-cols:${colN}" role="listbox" aria-label="${title || tr('ui.pickers.options')}">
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
      const finish = armPickOverlay(root, res, { cancelable: cancelLabel != null });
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
      sub: tr('ui.pickers.clickToChooseTargetPlayer'),
      cols: players.length <= 3 ? players.length : 3,
      options: players.map((p) => ({
        id: p.id,
        label: p.name,
        icon: '👤',
        meta: `${tr('common.cash')} ${formatMoney(p.money)}`,
        html: `
          <span class="pick-player-dot" style="background:${PLAYER_COLORS_CSS[p.id]}"></span>
          <span class="dice-face-label pick-option-label">${escHtml(p.name)}</span>
          <span class="pick-option-meta">${tr('common.cash')} ${formatMoney(p.money)}</span>
          ${p.isAI ? '<span class="pick-option-tag">AI</span>' : ''}
        `,
      })),
      cancelLabel: tr('common.cancel'),
    });
  }

  askChoice(title, options) {
    return this.openPickOverlay({
      title,
      sub: tr('ui.pickers.clickToConfirmOneOption'),
      options: options.map((o) => ({
        id: o.id,
        label: o.label,
        icon: o.icon || '✦',
        meta: o.meta,
      })),
      cancelLabel: tr('common.cancel'),
    });
  }

  askIndustry(keys, game = null) {
    const groups = gameGroups(game);
    return this.askChoice(tr('ui.pickers.chooseIndustry'), keys.filter(k => groups[k]).map(k => ({
      id: k,
      label: groups[k].name,
      icon: groups[k].icon,
    })));
  }

  /**
   * Land swap card: rival, then your tile, then theirs. Resolves to the choice or null when cancelled.
   * @returns {Promise<{targetId:number, myTile:number, theirTile:number}|null>}
   */
  async openSwap(game, me) {
    const tiles = gameTiles(game);
    const others = game.players.filter(p => p.id !== me.id && !p.bankrupt);
    const myTiles = game.playerProperties(me.id).filter(i => game.canSwapTile(me, i));
    if (!myTiles.length) { this.toast(tr('ui.pickers.youHaveNoSwappableProperty')); return null; }
    const othersWithTiles = others.filter(o => game.playerProperties(o.id).some(i => game.canSwapTile(o, i)));
    if (!othersWithTiles.length) { this.toast(tr('ui.pickers.noOpponentHasSwappableProperty')); return null; }

    const targetId = await this.openPickOverlay({
      title: tr('ui.pickers.landSwapPickRival'),
      sub: tr('ui.pickers.chooseTheRivalToSwap'),
      options: othersWithTiles.map((p) => ({
        id: p.id,
        label: p.name,
        icon: '🤝',
        meta: tr('ui.pickers.swappable', { filterLength: game.playerProperties(p.id).filter(i => game.canSwapTile(p, i)).length }),
      })),
    });
    if (targetId == null) return null;

    const myTile = await this.openPickOverlay({
      title: tr('ui.pickers.landSwapYourProperty'),
      sub: tr('ui.pickers.chooseThePropertyYouWant'),
      options: myTiles.map((i) => ({
        id: i,
        label: tiles[i].name,
        icon: '🏢',
        meta: formatMoney(tiles[i].price),
      })),
    });
    if (myTile == null) return null;

    const opp = game.players[targetId];
    const theirList = game.playerProperties(opp.id).filter(i => game.canSwapTile(opp, i));
    const theirTile = await this.openPickOverlay({
      title: tr('ui.pickers.landSwapSProperty', { oppName: opp.name }),
      sub: tr('ui.pickers.chooseThePropertyYouWant2'),
      options: theirList.map((i) => ({
        id: i,
        label: tiles[i].name,
        icon: '🏠',
        meta: formatMoney(tiles[i].price),
      })),
    });
    if (theirTile == null) return null;
    return { targetId: +targetId, myTile: +myTile, theirTile: +theirTile };
  }

  askNumber(title, min, max) {
    if (min === 1 && max === 6 && /遥控|骰子|点数|xúc xắc|điều khiển|dice|loaded/i.test(String(title || ''))) {
      return this.askDiceFace(title);
    }
    const opts = Array.from({ length: max - min + 1 }, (_, i) => {
      const n = min + i;
      return { id: n, label: String(n), icon: '🔢', meta: tr('ui.pickers.pick', { n }) };
    });
    return this.openPickOverlay({
      title,
      sub: tr('ui.pickers.choose', { min, max }),
      options: opts,
      cols: Math.min(6, opts.length),
    });
  }

  askDiceFace(title = tr('common.loadedDicePickRoll')) {
    let root = document.getElementById('dice-pick-overlay');
    if (!root) {
      root = document.createElement('div');
      root.id = 'dice-pick-overlay';
      document.body.appendChild(root);
    }
    root.className = 'dice-pick-overlay';
    clearTimeout(root._pickHideT);
    root._release?.(null); // a newer picker replaces an open one: the older caller gets "cancelled"
    root.innerHTML = `
      <div class="dice-pick-backdrop"></div>
      <div class="dice-pick-stage">
        <header class="dice-pick-head">
          <h2>${title}</h2>
          <p>${tr('ui.pickers.clickADiceFaceBelow')}</p>
        </header>
        <div class="dice-pick-grid" role="listbox" aria-label="${tr('ui.pickers.chooseDiceRoll')}">
          ${[1, 2, 3, 4, 5, 6].map((n) => `
            <button type="button" class="dice-face-btn" data-n="${n}" role="option" title="${tr('ui.pickers.roll', { n })}" aria-label="${tr('ui.pickers.pips', { n })}">
              <span class="dice-face-glow"></span>
              <img class="dice-face-art" src="/textures/dice/d${n}.png" alt="${tr('ui.pickers.text', { n })}" draggable="false"
                onerror="this.onerror=null;this.src='/textures/dice/d${n}.svg'" />
              <span class="dice-face-label"><b>${n}</b> ${tr('ui.pickers.text2')}</span>
            </button>`).join('')}
        </div>
        <footer class="dice-pick-foot">
          <button type="button" class="dice-pick-cancel" data-n="">${tr('common.cancel')}</button>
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
      const finish = armPickOverlay(root, res, { cancelable: true });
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
