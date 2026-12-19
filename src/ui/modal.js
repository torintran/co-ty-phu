// UI mixin: generic modal dialog used by panels and prompts.
import { tr } from '../i18n/index.js';
import { formatMoney } from '../data/tiles.js';
import { PLAYER_COLORS_CSS } from '../three/world.js';
import { escHtml, gameGroups, gameTiles } from './helpers.js';

export class ModalMixin {
  // ---------- 弹窗基础（干净面板，无外挂金框以免挡操作） ----------
  /**
   * @param {string} html
   * @param {{ layout?: 'portrait'|'wide'|'card'|'auto', kind?: string }} [opts]
   */
  _openModal(html, opts = {}) {
    this._panelRender = null; // a panel that wants live refreshes sets it again after opening
    const box = this.el.modalBox;
    const layout = opts.layout
      || (box.classList.contains('company-wide') ? 'wide' : 'portrait');
    const kind = opts.kind || 'notice';

    // 保留 company-wide 等外部类
    const keepWide = box.classList.contains('company-wide');
    box.className = '';
    if (keepWide) box.classList.add('company-wide');
    box.classList.add('art-modal', `art-layout-${layout}`, `art-kind-${kind}`);
    if (layout === 'wide' || keepWide) box.classList.add('art-layout-wide');

    // 不再叠加 art-modal-frame 金框层（抠像框易错位挡点击）
    box.innerHTML = `<div class="art-modal-inner">${html}</div>`;

    const inner = box.querySelector('.art-modal-inner');
    this._structureArtModal(inner);

    this.el.modal.classList.remove('hidden');
  }

  /** 将任意弹窗内容整理为 head / body / foot 三行 grid */
  _structureArtModal(inner) {
    if (!inner) return;
    // 公司全屏壳已自带 grid，不再拆 head/body/foot
    if (inner.querySelector(':scope > .company-fs-shell')) {
      inner.classList.add('art-m-company');
      return;
    }
    const children = [...inner.children];
    if (!children.length) return;
    // 已是结构化则跳过
    if (inner.querySelector(':scope > .art-m-head')) return;

    const head = document.createElement('header');
    head.className = 'art-m-head';
    const body = document.createElement('div');
    body.className = 'art-m-body';
    const foot = document.createElement('footer');
    foot.className = 'art-m-foot';

    const isTitle = (el) =>
      /^H[1-3]$/.test(el.tagName)
      || el.classList.contains('dice-pick-title')
      || el.classList.contains('art-title');
    const isFoot = (el) =>
      el.classList.contains('btn-row')
      || el.classList.contains('art-actions')
      || el.classList.contains('dice-face-grid'); // 骰子选择本身是主内容，不进 foot

    // dice-face-grid 进 body；仅 btn-row 进 foot
    const titles = children.filter(isTitle);
    const foots = children.filter((el) => el.classList.contains('btn-row') || el.classList.contains('art-actions'));
    const rests = children.filter((el) => !titles.includes(el) && !foots.includes(el));

    titles.forEach((t) => head.appendChild(t));
    // 副标题（紧跟标题的 p.dice-pick-sub 等）留在 rests 顶部
    rests.forEach((r) => body.appendChild(r));
    foots.forEach((f) => foot.appendChild(f));

    // 若 body 里混有 btn-row（嵌套），提到 foot
    body.querySelectorAll('.btn-row').forEach((b) => foot.appendChild(b));

    inner.innerHTML = '';
    if (titles.length) inner.appendChild(head);
    else {
      head.classList.add('empty');
      inner.appendChild(head);
    }
    inner.appendChild(body);
    if (foots.length || foot.children.length) inner.appendChild(foot);
    else {
      foot.classList.add('empty');
      inner.appendChild(foot);
    }

    // 通用 grid：子区域按钮组
    body.querySelectorAll('.modal-body, .stock-panel, .panel-section').forEach((el) => {
      el.classList.add('art-grid-block');
    });
  }

  closeModal() {
    this._panelRender = null;
    this.el.modal.classList.add('hidden');
    this.el.modal?.classList.remove('company-fs');
    this.el.modalBox?.classList.remove(
      'company-wide', 'art-modal', 'art-layout-portrait', 'art-layout-wide',
      'art-layout-card', 'art-kind-notice', 'dice-pick-modal',
    );
    // 清掉残留 class 前缀
    if (this.el.modalBox) {
      [...this.el.modalBox.classList].forEach((c) => {
        if (c.startsWith('art-')) this.el.modalBox.classList.remove(c);
      });
    }
  }

  get modalOpen() { return !this.el.modal.classList.contains('hidden'); }

  _modalButtons() {
    return new Promise(res => {
      this.el.modalBox.querySelectorAll('[data-choice]').forEach(btn => {
        btn.onclick = () => { this.closeModal(); res(btn.dataset.choice); };
      });
    });
  }

  showThinking(name) {
    this._openModal(`<div class="card-display"><div class="card-icon">🤖</div><h2>${name} ${tr('ui.modal.isThinking')}</h2><div class="modal-body"><span class="muted">${tr('ui.modal.callingLlmForDecision')}</span></div></div>`);
  }

  /** Simple confirmation dialog, returns true/false */
  confirmAction(message, yesLabel = tr('ui.modal.confirm'), noLabel = tr('common.cancel')) {
    this._openModal(`
      <h2>🤝 ${tr('ui.modal.confirmAction')}</h2>
      <div class="modal-body"><p>${message}</p></div>
      <div class="btn-row">
        <button class="primary" data-choice="yes">${yesLabel}</button>
        <button data-choice="no">${noLabel}</button>
      </div>`);
    return this._modalButtons().then(c => c === 'yes');
  }

  /** Rich tile-inspection confirmation modal for Demolish card */
  confirmDemolish(game, tileIdx) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const t = tiles[tileIdx] || {};
    const grp = t.color ? groups[t.color] : null;
    const ownerId = game.owner?.[tileIdx] ?? -1;
    const owner = ownerId >= 0 ? game.players[ownerId] : null;
    const ownerColor = ownerId >= 0 ? (PLAYER_COLORS_CSS[ownerId % PLAYER_COLORS_CSS.length] || '#ffd26a') : '#9ab';
    const curLv = game.houses?.[tileIdx] || 0;
    const nextLv = Math.max(0, curLv - 1);
    const lvLabel = (lv) => (lv >= 5 ? `🏙️ ${tr('common.landmark')}` : `Lv${lv}`);
    const curRent = typeof game.calcRent === 'function' ? game.calcRent(tileIdx) : (t.rents?.[curLv] || 0);
    // Estimate post-demolish rent using the same multiplier ratio as curRent / baseRent
    const baseCur = t.rents?.[curLv] || 0;
    const baseNext = t.rents?.[nextLv] || 0;
    const mult = baseCur > 0 ? curRent / baseCur : 1;
    const nextRent = Math.round(baseNext * mult);

    this._openModal(`
      <h2>💥 ${tr('ui.pickers.confirmDemolishTitle')}</h2>
      <div class="modal-body">
        <div class="dm-card" style="--dm-accent:${grp?.css || '#ff5a5a'}">
          <div class="dm-head">
            <span class="dm-sector">${grp ? `${grp.icon} ${escHtml(grp.name)}` : ''}</span>
            <div class="dm-name">${escHtml(t.name || `#${tileIdx}`)}</div>
          </div>
          <div class="dm-grid">
            <div class="dm-row">
              <span class="dm-k">${tr('ui.pickers.owner')}</span>
              <span class="dm-v"><i class="dm-dot" style="background:${ownerColor}"></i>${escHtml(owner?.name || '???')}</span>
            </div>
            <div class="dm-row">
              <span class="dm-k">${tr('ui.pickers.landPrice')}</span>
              <span class="dm-v gold">${formatMoney(t.price || 0)}</span>
            </div>
            ${t.houseCost ? `<div class="dm-row">
              <span class="dm-k">${tr('ui.pickers.buildCostPerLv')}</span>
              <span class="dm-v">${formatMoney(t.houseCost)}</span>
            </div>` : ''}
            <div class="dm-row">
              <span class="dm-k">${tr('ui.pickers.buildingLevel')}</span>
              <span class="dm-v"><b>${lvLabel(curLv)}</b> → <b class="dm-drop">${lvLabel(nextLv)}</b></span>
            </div>
            <div class="dm-row">
              <span class="dm-k">${tr('ui.pickers.rentImpact')}</span>
              <span class="dm-v"><b>${formatMoney(curRent)}</b> → <b class="dm-drop">${formatMoney(nextRent)}</b></span>
            </div>
          </div>
          <div class="dm-note">${tr('ui.pickers.consumesDemolishCard')}</div>
        </div>
      </div>
      <div class="btn-row">
        <button class="danger" data-choice="yes">💥 ${tr('ui.pickers.confirmDemolishBtn')}</button>
        <button data-choice="no">${tr('common.cancel')}</button>
      </div>`);
    return this._modalButtons().then(c => c === 'yes');
  }

  /**
   * 系统通知：若未走聊天弹幕，则用全息卡补强展示
   * @param {string} text
   * @param {{ icon?: string, title?: string, forceHolo?: boolean, skipChat?: boolean }} [opts]
   */
  notify(text, opts = {}) {
    const { icon = '📡', title = tr('ui.modal.systemNotice'), forceHolo = false, skipChat = true } = opts;
    if (forceHolo || (text && text.length >= 8)) {
      return this.showHoloNotice({
        kind: 'notice',
        icon,
        title,
        text,
        auto: true,
        duration: Math.min(4200, 1800 + text.length * 40),
      });
    }
    this.toast(text);
    return Promise.resolve();
  }

  showGameOver(winner, game) {
    const rows = game.players.map(p =>
      tr('ui.modal.cashDebtPropertiesNetWorth', { v: p.bankrupt ? '💀' : '🙂', pName: p.name, money: formatMoney(p.money), money2: formatMoney(p.debt), playerPropertiesLength: game.playerProperties(p.id).length, money3: formatMoney(game.netWorth(p)) }),
    ).join('');
    this._openModal(`
      <h2>🏆 ${tr('common.gameOver')}</h2>
      <div class="modal-body" style="text-align:center;font-size:22px;">
        <b style="color:var(--gold)">${winner.name}</b> ${tr('ui.modal.winsTheTycoonEmpire')}
      </div>
      <div class="gameover-stats">${rows}</div>
      <div class="btn-row"><button class="primary big" data-choice="again">🔄 ${tr('ui.modal.playAgain')}</button></div>`);
    return this._modalButtons();
  }
}
