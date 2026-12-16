// UI mixin: in-turn prompts (buy, auction, jail, item use, card shown).
import { gameGroups, gameTiles, ownable } from './helpers.js';
import { L } from '../i18n/index.js';
import { GO_SALARY, INDUSTRY_STATES, ITEMS, JAIL_FINE, RAILROAD_RENTS, formatMoney, ttc } from '../data/tiles.js';
import { PLAYER_COLORS_CSS } from '../three/world.js';

export class PromptsMixin {
  // ---------- Decision Modals ----------
  promptBuy(player, tileIdx, game) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const t = tiles[tileIdx];
    let rentRows = '';
    if (t.type === 'property') {
      const labels = [L('Đất trống', 'Base'), L('Cấp 1', 'Lv 1'), L('Cấp 2', 'Lv 2'), L('Cấp 3', 'Lv 3'), L('Cấp 4', 'Lv 4'), L('Biểu tượng', 'Landmark')];
      const mult = game.industryMult(t.color);
      const st = INDUSTRY_STATES[game.industry[t.color] ?? 1] || INDUSTRY_STATES[1];
      const grp = groups[t.color] || { icon: '🏠', name: t.color };
      rentRows = `<p>${L('Khu vực', 'Region')}: ${grp.icon}${grp.name} ${st.icon}${st.name} (${L('Thuê', 'Rent')}×${mult})</p>
        <table>${t.rents.map((r, i) => `<tr><td>${labels[i]}</td><td>${formatMoney(Math.max(1, Math.round(r * mult)))}</td></tr>`).join('')}</table>`;
    } else if (t.type === 'railroad') {
      rentRows = `<p>${L('Tiền thuê theo số đầu mối sở hữu', 'Rent by hubs owned')}: ${RAILROAD_RENTS.map(formatMoney).join(' / ')}</p>`;
    } else {
      rentRows = `<p>${L('Tiền thuê = Điểm xúc xắc × 4 (sở hữu cả hai ×10)', 'Rent = Dice roll × 4 (both utilities ×10)')}</p>`;
    }
    this._openModal(`
      <h2>${L(`Mua ${t.name}?`, `Buy ${t.name}?`)}</h2>
      <div class="modal-body">
        <p>${L('Giá bán', 'Price')}: <b style="color:var(--gold)">${formatMoney(t.price)}</b>  ${L('Tiền của bạn', 'Your cash')}: ${formatMoney(player.money)}</p>
        ${t.type === 'property' ? `<p>${L('Chi phí xây dựng', 'Build cost')}: ${formatMoney(t.houseCost)}${L('/cấp', '/lv')}</p>` : ''}
        ${rentRows}
      </div>
      <div class="btn-row">
        <button class="primary" data-choice="buy">💰 ${L('Mua ngay', 'Buy')}</button>
        <button data-choice="skip">${L('Bỏ qua', 'Skip')}</button>
      </div>`);
    return this._modalButtons().then(c => c === 'buy');
  }

  /** Party Mode Auction prompt: returns bid amount (number) or 0 to pass */
  promptAuction(player, tileIdx, minBid, game) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const t = tiles[tileIdx];
    const grp = t?.type === 'property' ? groups[t.color] : null;
    const step1 = Math.max(minBid, ttc(10));
    const step2 = Math.round(step1 * 1.15);
    const step3 = Math.round(step1 * 1.35);
    this._openModal(`
      <h2>🔨 ${L('Đấu giá nhanh', 'Quick Auction')}: ${grp ? grp.icon + ' ' : ''}${t?.name || ''}</h2>
      <div class="modal-body">
        <p>${L('Giá niêm yết', 'List Price')}: <b>${formatMoney(t?.price || 0)}</b> · ${L('Giá tối thiểu', 'Min Bid')}: <b style="color:var(--gold)">${formatMoney(step1)}</b></p>
        <p>${player.name} — ${L('Tiền mặt', 'Cash')}: <b style="color:#7dffa0">${formatMoney(player.money)}</b></p>
      </div>
      <div class="btn-row">
        <button class="primary" data-choice="${step1}" ${player.money >= step1 ? '' : 'disabled'}>🔨 ${formatMoney(step1)}</button>
        <button data-choice="${step2}" ${player.money >= step2 ? '' : 'disabled'}>${formatMoney(step2)}</button>
        <button data-choice="${step3}" ${player.money >= step3 ? '' : 'disabled'}>${formatMoney(step3)}</button>
        <button data-choice="0">${L('Bỏ qua', 'Pass')}</button>
      </div>`);
    return this._modalButtons().then(c => Number(c) || 0);
  }

  promptJail(player, { canPay, hasCard }) {
    const options = [];
    if (hasCard) {
      options.push({
        id: 'card',
        label: L('Thẻ Miễn tạm giữ', 'Get Out of Custody'),
        icon: '🃏',
        meta: L('Dùng 1 thẻ miễn tạm giữ', 'Use 1 Bail Card'),
      });
    }
    if (canPay) {
      options.push({
        id: 'pay',
        label: L('Nộp tiền bảo lãnh', 'Pay Bail'),
        icon: '💸',
        meta: formatMoney(JAIL_FINE),
      });
    }
    options.push({
      id: 'roll',
      label: L('Tung xúc xắc đôi', 'Roll Doubles'),
      icon: '🎲',
      meta: L(`Lần ${player.jailTurns + 1}/3`, `Attempt ${player.jailTurns + 1}/3`),
    });
    return this.openPickOverlay({
      title: `⚖️ ${player.name} · ${L('Cục Giám sát', 'Regulatory Custody')}`,
      sub: L('Chọn cách rời khỏi Cục Giám sát', 'Choose how to leave custody'),
      options,
      cols: options.length,
      cancelLabel: null,
    });
  }

  promptItemUse(player, item, ctx) {
    const meta = ITEMS[item] || { icon: '🃏', name: item };
    return this.openPickOverlay({
      title: `${meta.icon} ${L(`Dùng ${meta.name}?`, `Use ${meta.name}?`)}`,
      sub: L(`Sắp trả tiền thuê ${formatMoney(ctx.rent)} · Còn ${player.items.rentFree || 0} thẻ`, `About to pay ${formatMoney(ctx.rent)} rent · ${player.items.rentFree || 0} left`),
      options: [
        {
          id: 'yes',
          label: L('Dùng Thẻ Miễn thuê', 'Use Rent Shield'),
          icon: meta.icon || '🛡️',
          meta: L(`Miễn ${formatMoney(ctx.rent)}`, `Waive ${formatMoney(ctx.rent)}`),
        },
        {
          id: 'no',
          label: L('Không dùng', 'Decline'),
          icon: '💰',
          meta: L('Trả tiền thuê bình thường', 'Pay rent normally'),
        },
      ],
      cols: 2,
      cancelLabel: null,
    }).then((c) => c === 'yes');
  }

  showCard(card, deck, auto = false) {
    const isChance = deck === 'chance';
    return this.showHoloNotice({
      kind: isChance ? 'chance' : 'chest',
      icon: isChance ? '🌪️' : '⚠️',
      title: isChance ? L('CƠ HỘI', 'CHANCE') : L('RỦI RO', 'RISK'),
      text: card?.text || '',
      auto,
      duration: auto ? 4200 : 0,
    });
  }

  showHoloNotice({
    kind = 'notice',
    icon = '📡',
    title = L('THÔNG BÁO', 'NOTICE'),
    text = '',
    auto = false,
    duration = 0,
  } = {}) {
    const hud = this.el.holoHud || document.getElementById('holo-hud');
    if (!hud) {
      this._openModal(`
        <div class="card-display">
          <div class="card-icon">${icon}</div>
          <h2>${title}</h2>
          <div class="modal-body">${text}</div>
          <div class="btn-row"><button class="primary" data-choice="ok">${L('Xác nhận', 'OK')}</button></div>
        </div>`);
      if (auto) return new Promise(res => setTimeout(() => { this.closeModal(); res(); }, duration || 3800));
      return this._modalButtons();
    }

    hud.className = `interactive ${kind}${auto ? ' auto' : ''}`;
    const iconEl = hud.querySelector('.holo-card-icon');
    const titleEl = hud.querySelector('.holo-card-title');
    const textEl = hud.querySelector('.holo-card-text');
    const okBtn = hud.querySelector('.holo-card-ok');
    const frameEl = hud.querySelector('.holo-card-frame') || hud.querySelector('.holo-card-wrap');
    if (iconEl) iconEl.textContent = icon;
    if (titleEl) titleEl.textContent = title;
    if (textEl) textEl.textContent = text;
    // 不再套绿幕金框（易挡内容/按钮）
    if (frameEl) {
      frameEl.style.backgroundImage = '';
      frameEl.classList?.remove?.('keyed-frame');
    }
    hud.classList.remove('hidden');

    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        hud.classList.add('hidden');
        hud.classList.remove('interactive', 'auto', 'chance', 'chest', 'notice');
        if (okBtn) okBtn.onclick = null;
        clearTimeout(this._holoT);
        resolve();
      };
      if (okBtn) okBtn.onclick = finish;
      if (auto) {
        this._holoT = setTimeout(finish, duration || 3800);
      }
      // 点击背景也可关（非 auto）
      if (!auto) {
        const onBg = (e) => {
          if (e.target === hud) {
            hud.removeEventListener('click', onBg);
            finish();
          }
        };
        hud.addEventListener('click', onBg);
      }
    });
  }

  promptBankPledge(player, { shares, loan }) {
    this._openModal(`
      <h2>🏦 ${L('Tư vấn Ngân hàng', 'Bank Advisor')}</h2>
      <div class="modal-body">
        <p>${L('Phát hiện bạn đang thiếu tiền mặt. Bạn có thể thế chấp cổ phần công ty để vay vốn:', 'Low cash detected. You can pledge company shares for an emergency loan:')}</p>
        <p>${L('Thế chấp', 'Pledge')} <b>${shares}</b> ${L('cổ phần', 'shares')} → ${L('Nhận ngay', 'Receive')} <b style="color:var(--gold)">${formatMoney(loan)}</b></p>
        <p class="muted">${L('Cổ phần thế chấp không nhận cổ tức; khoản vay vẫn tính lãi.', 'Pledged shares earn no dividends; loan still accrues interest.')}</p>
      </div>
      <div class="btn-row">
        <button class="primary" data-choice="yes">${L('Đồng ý thế chấp vay', 'Accept Pledge Loan')}</button>
        <button data-choice="no">${L('Từ chối', 'Decline')}</button>
      </div>`);
    return this._modalButtons().then(c => c === 'yes');
  }

  showTradeResponse(sellerName, decision, counterPrice, say) {
    const heads = {
      accept: L('✅ Đồng ý giao dịch', '✅ Deal Accepted'),
      reject: L('❌ Từ chối giao dịch', '❌ Deal Rejected'),
      counter: L('💬 Đề xuất giá mới', '💬 Counter Offer'),
    };
    const body = decision === 'counter'
      ? `<p>${L('Đối phương trả giá', 'Counter offer')}: <b style="color:var(--gold)">${formatMoney(counterPrice)}</b></p>`
      : '';
    this._openModal(`
      <h2>${heads[decision]}</h2>
      <div class="modal-body">
        <p><b>${sellerName}</b>: "${say}"</p>
        ${body}
      </div>
      <div class="btn-row">
        ${decision === 'counter' ? `<button class="primary" data-choice="accept">${L('Chấp nhận giá mới', 'Accept Counter')}</button>` : ''}
        <button data-choice="close">${decision === 'counter' ? L('Bỏ qua', 'Decline') : L('OK', 'OK')}</button>
      </div>`);
    return this._modalButtons();
  }

  promptIncomingTrade({ buyerName, sellerName, tileIdx, price, responder = 'seller', buyerMoney = 0, game = null }) {
    const t = gameTiles(game)[tileIdx];
    const text = responder === 'buyer'
      ? L(
        `<p><b>${sellerName}</b> muốn bán <b>${t.name}</b> cho bạn với giá <b style="color:var(--gold)">${formatMoney(price)}</b> (giá thị trường ${formatMoney(t.price)}, tiền của bạn ${formatMoney(buyerMoney)}).</p><p class="muted">Người mua xác nhận</p>`,
        `<p><b>${sellerName}</b> wants to sell <b>${t.name}</b> to you for <b style="color:var(--gold)">${formatMoney(price)}</b> (market value ${formatMoney(t.price)}, your cash ${formatMoney(buyerMoney)}).</p><p class="muted">Buyer confirmation</p>`,
      )
      : L(
        `<p><b>${buyerName}</b> muốn mua <b>${t.name}</b> của bạn với giá <b style="color:var(--gold)">${formatMoney(price)}</b> (giá thị trường ${formatMoney(t.price)}).</p><p class="muted">Người bán xác nhận</p>`,
        `<p><b>${buyerName}</b> offers <b style="color:var(--gold)">${formatMoney(price)}</b> to buy your <b>${t.name}</b> (market value ${formatMoney(t.price)}).</p><p class="muted">Seller confirmation</p>`,
      );
    this._openModal(`
      <h2>🤝 ${L('Đề nghị giao dịch', 'Trade Offer')}</h2>
      <div class="modal-body">${text}</div>
      <div class="btn-row">
        <button class="primary" data-choice="accept">✅ ${L('Đồng ý', 'Accept')}</button>
        <button class="danger" data-choice="reject">❌ ${L('Từ chối', 'Reject')}</button>
      </div>`);
    return this._modalButtons();
  }

  // ---------- Tile Info ----------
  showTileInfo(tileIdx, game, x, y) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const t = tiles[tileIdx];
    let html = '';
    if (t.type === 'property') {
      const ind = groups[t.color] || { icon: '🏠', name: t.color, css: '#6eb0ff' };
      const mult = game.industryMult(t.color);
      const ownerId = game.owner?.[tileIdx] ?? -1;
      const boost = game.industryRentBoost?.(t.color, ownerId >= 0 ? ownerId : null) ?? 1;
      const totalMult = mult * boost;
      const st = INDUSTRY_STATES[game.industry[t.color] ?? 1] || INDUSTRY_STATES[1];
      const labels = [L('Đất trống', 'Base'), L('Cấp 1', 'Lv 1'), L('Cấp 2', 'Lv 2'), L('Cấp 3', 'Lv 3'), L('Cấp 4', 'Lv 4'), L('Biểu tượng', 'Landmark')];
      const boostTip = boost > 1.001
        ? L(` · Tăng thuê×${boost.toFixed(2)} (độ nóng + cổ phiếu chủ đất)`, ` · Boost×${boost.toFixed(2)} (heat + owner shares)`)
        : '';
      html = `<div class="color-bar" style="background:${ind.css}"></div>
        <h3>${ind.icon} ${t.name}</h3>
        <p>${ind.name} · ${st.icon}${st.name} (${L('Chu kỳ', 'Cycle')}×${mult}${boostTip})</p>
        <p>${L('Giá', 'Price')} ${formatMoney(t.price)} · ${L('Xây', 'Build')} ${formatMoney(t.houseCost)}${L('/cấp', '/lv')}</p>
        <table>${t.rents.map((r, i) => `<tr><td>${labels[i]}</td><td>${formatMoney(Math.max(1, Math.round(r * totalMult)))}</td></tr>`).join('')}</table>`;
    } else if (t.type === 'railroad') {
      html = `<h3>🚄 ${t.name}</h3><p>${L('Giá', 'Price')} ${formatMoney(t.price)}</p><p>${L('Tiền thuê theo số đầu mối', 'Rent by hubs owned')}: ${RAILROAD_RENTS.map(formatMoney).join(' / ')}</p>`;
    } else if (t.type === 'utility') {
      html = `<h3>${t.name}</h3><p>${L('Giá', 'Price')} ${formatMoney(t.price)}</p><p>${L(`Tiền thuê = Điểm xúc xắc × ${formatMoney(ttc(4))} (đủ 2 ô × ${formatMoney(ttc(10))})`, `Rent = Dice × ${formatMoney(ttc(4))} (both owned × ${formatMoney(ttc(10))})`)}</p>`;
    } else {
      const tip = {
        go: L(`Đi qua hoặc dừng lại: nhận tài trợ ${formatMoney(GO_SALARY)}`, `Pass or land: collect ${formatMoney(GO_SALARY)}`),
        tax: L(`Nộp thuế ${formatMoney(t.amount)}`, `Pay tax ${formatMoney(t.amount)}`),
        jail: L('Cục Giám sát / Đang phối hợp điều tra', 'Regulatory Custody / Visiting'),
        parking: L('Nghỉ dưỡng miễn phí, không có sự kiện', 'Free parking, nothing happens'),
        gotojail: L('Vi phạm quy định, lập tức bị tạm giữ!', 'Violation! Sent straight to Custody!'),
        chance: L('Rút 1 thẻ Cơ hội', 'Draw a Chance card'),
        chest: L('Rút 1 thẻ Rủi ro', 'Draw a Risk card'),
      }[t.type] || '';
      html = `<h3>${t.name}</h3><p>${tip}</p>`;
    }
    const owner = game.owner[tileIdx];
    if (owner >= 0) {
      const h = game.houses[tileIdx];
      html += `<p>${L('Chủ sở hữu', 'Owner')}: <b style="color:${PLAYER_COLORS_CSS[owner]}">${game.players[owner].name}</b>${h > 0 ? (h >= 5 ? ` · 🏙️ ${L('Biểu tượng', 'Landmark')}` : ` · 🏬 Lv${h}`) : ''}${game.isMortgaged(tileIdx) ? ` <span class="mort-flag">${L('Đã thế chấp', 'Mortgaged')}</span>` : ''}</p>`;
    } else if (ownable(t)) {
      html += `<p style="color:#080">${L('Đang mở bán', 'For Sale')}</p>`;
    }
    this.el.tileInfo.innerHTML = html;
    this.el.tileInfo.classList.remove('hidden');
    this.el.tileInfo.style.left = Math.min(x + 16, innerWidth - 240) + 'px';
    this.el.tileInfo.style.top = Math.min(y + 16, innerHeight - 260) + 'px';
    clearTimeout(this._tileT);
    this._tileT = setTimeout(() => this.el.tileInfo.classList.add('hidden'), 4500);
  }
}
