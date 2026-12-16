// UI mixin: generic modal dialog used by panels and prompts.
import { L } from '../i18n/index.js';
import { formatMoney } from '../data/tiles.js';

export class ModalMixin {
  // ---------- 弹窗基础（干净面板，无外挂金框以免挡操作） ----------
  /**
   * @param {string} html
   * @param {{ layout?: 'portrait'|'wide'|'card'|'auto', kind?: string }} [opts]
   */
  _openModal(html, opts = {}) {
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
    this._openModal(`<div class="card-display"><div class="card-icon">🤖</div><h2>${name} ${L('đang suy nghĩ…', 'is thinking…')}</h2><div class="modal-body"><span class="muted">${L('Đang gọi AI ra quyết định', 'Calling LLM for decision')}</span></div></div>`);
  }

  /** Simple confirmation dialog, returns true/false */
  confirmAction(message, yesLabel = L('Xác nhận', 'Confirm'), noLabel = L('Hủy', 'Cancel')) {
    this._openModal(`
      <h2>🤝 ${L('Xác nhận thao tác', 'Confirm Action')}</h2>
      <div class="modal-body"><p>${message}</p></div>
      <div class="btn-row">
        <button class="primary" data-choice="yes">${yesLabel}</button>
        <button data-choice="no">${noLabel}</button>
      </div>`);
    return this._modalButtons().then(c => c === 'yes');
  }

  /**
   * 系统通知：若未走聊天弹幕，则用全息卡补强展示
   * @param {string} text
   * @param {{ icon?: string, title?: string, forceHolo?: boolean, skipChat?: boolean }} [opts]
   */
  notify(text, opts = {}) {
    const { icon = '📡', title = L('Thông báo hệ thống', 'System Notice'), forceHolo = false, skipChat = true } = opts;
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
      L(
        `<div>${p.bankrupt ? '💀' : '🙂'} ${p.name} — Tiền mặt ${formatMoney(p.money)}, Nợ ${formatMoney(p.debt)}, BĐS ${game.playerProperties(p.id).length} lô, Tổng tài sản <b style="color:var(--gold)">${formatMoney(game.netWorth(p))}</b></div>`,
        `<div>${p.bankrupt ? '💀' : '🙂'} ${p.name} — Cash ${formatMoney(p.money)}, Debt ${formatMoney(p.debt)}, ${game.playerProperties(p.id).length} properties, Net Worth <b style="color:var(--gold)">${formatMoney(game.netWorth(p))}</b></div>`,
      ),
    ).join('');
    this._openModal(`
      <h2>🏆 ${L('Trận đấu kết thúc', 'Game Over')}</h2>
      <div class="modal-body" style="text-align:center;font-size:22px;">
        <b style="color:var(--gold)">${winner.name}</b> ${L('đăng quang Đế Chế Kinh Doanh!', 'wins the Tycoon Empire!')}
      </div>
      <div class="gameover-stats">${rows}</div>
      <div class="btn-row"><button class="primary big" data-choice="again">🔄 ${L('Chơi ván mới', 'Play Again')}</button></div>`);
    return this._modalButtons();
  }
}
