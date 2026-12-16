// UI mixin: in-turn prompts (buy, auction, jail, item use, card shown).
import { gameGroups, gameTiles, ownable } from './helpers.js';
import { tr } from '../i18n/index.js';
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
      const labels = [tr('ui.prompts.base'), tr('ui.prompts.lv1'), tr('ui.prompts.lv2'), tr('ui.prompts.lv3'), tr('ui.prompts.lv4'), tr('common.landmark')];
      const mult = game.industryMult(t.color);
      const st = INDUSTRY_STATES[game.industry[t.color] ?? 1] || INDUSTRY_STATES[1];
      const grp = groups[t.color] || { icon: '🏠', name: t.color };
      rentRows = `<p>${tr('ui.prompts.region')}: ${grp.icon}${grp.name} ${st.icon}${st.name} (${tr('common.rent')}×${mult})</p>
        <table>${t.rents.map((r, i) => `<tr><td>${labels[i]}</td><td>${formatMoney(Math.max(1, Math.round(r * mult)))}</td></tr>`).join('')}</table>`;
    } else if (t.type === 'railroad') {
      rentRows = `<p>${tr('ui.prompts.rentByHubsOwned')}: ${RAILROAD_RENTS.map(formatMoney).join(' / ')}</p>`;
    } else {
      rentRows = `<p>${tr('ui.prompts.rentDiceRoll4Both')}</p>`;
    }
    this._openModal(`
      <h2>${tr('ui.prompts.buy', { tName: t.name })}</h2>
      <div class="modal-body">
        <p>${tr('ui.prompts.price')}: <b style="color:var(--gold)">${formatMoney(t.price)}</b>  ${tr('ui.prompts.yourCash')}: ${formatMoney(player.money)}</p>
        ${t.type === 'property' ? `<p>${tr('ui.prompts.buildCost')}: ${formatMoney(t.houseCost)}${tr('ui.prompts.lv')}</p>` : ''}
        ${rentRows}
      </div>
      <div class="btn-row">
        <button class="primary" data-choice="buy">💰 ${tr('ui.prompts.buy2')}</button>
        <button data-choice="skip">${tr('common.skip')}</button>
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
      <h2>🔨 ${tr('ui.prompts.quickAuction')}: ${grp ? grp.icon + ' ' : ''}${t?.name || ''}</h2>
      <div class="modal-body">
        <p>${tr('ui.prompts.listPrice')}: <b>${formatMoney(t?.price || 0)}</b> · ${tr('ui.prompts.minBid')}: <b style="color:var(--gold)">${formatMoney(step1)}</b></p>
        <p>${player.name} — ${tr('common.cash')}: <b style="color:#7dffa0">${formatMoney(player.money)}</b></p>
      </div>
      <div class="btn-row">
        <button class="primary" data-choice="${step1}" ${player.money >= step1 ? '' : 'disabled'}>🔨 ${formatMoney(step1)}</button>
        <button data-choice="${step2}" ${player.money >= step2 ? '' : 'disabled'}>${formatMoney(step2)}</button>
        <button data-choice="${step3}" ${player.money >= step3 ? '' : 'disabled'}>${formatMoney(step3)}</button>
        <button data-choice="0">${tr('ui.prompts.pass')}</button>
      </div>`);
    return this._modalButtons().then(c => Number(c) || 0);
  }

  promptJail(player, { canPay, hasCard }) {
    const options = [];
    if (hasCard) {
      options.push({
        id: 'card',
        label: tr('ui.prompts.getOutOfCustody'),
        icon: '🃏',
        meta: tr('ui.prompts.use1BailCard'),
      });
    }
    if (canPay) {
      options.push({
        id: 'pay',
        label: tr('ui.prompts.payBail'),
        icon: '💸',
        meta: formatMoney(JAIL_FINE),
      });
    }
    options.push({
      id: 'roll',
      label: tr('ui.prompts.rollDoubles'),
      icon: '🎲',
      meta: tr('ui.prompts.attempt3', { v: player.jailTurns + 1 }),
    });
    return this.openPickOverlay({
      title: `⚖️ ${player.name} · ${tr('ui.prompts.regulatoryCustody')}`,
      sub: tr('ui.prompts.chooseHowToLeaveCustody'),
      options,
      cols: options.length,
      cancelLabel: null,
    });
  }

  promptItemUse(player, item, ctx) {
    const meta = ITEMS[item] || { icon: '🃏', name: item };
    return this.openPickOverlay({
      title: `${meta.icon} ${tr('ui.prompts.use', { metaName: meta.name })}`,
      sub: tr('ui.prompts.aboutToPayRentLeft', { money: formatMoney(ctx.rent), v: player.items.rentFree || 0 }),
      options: [
        {
          id: 'yes',
          label: tr('ui.prompts.useRentShield'),
          icon: meta.icon || '🛡️',
          meta: tr('ui.prompts.waive', { money: formatMoney(ctx.rent) }),
        },
        {
          id: 'no',
          label: tr('ui.prompts.decline'),
          icon: '💰',
          meta: tr('ui.prompts.payRentNormally'),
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
      title: isChance ? tr('ui.prompts.chance') : tr('ui.prompts.risk'),
      text: card?.text || '',
      auto,
      duration: auto ? 4200 : 0,
    });
  }

  showHoloNotice({
    kind = 'notice',
    icon = '📡',
    title = tr('ui.prompts.notice'),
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
          <div class="btn-row"><button class="primary" data-choice="ok">${tr('ui.prompts.ok')}</button></div>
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
      <h2>🏦 ${tr('ui.prompts.bankAdvisor')}</h2>
      <div class="modal-body">
        <p>${tr('ui.prompts.lowCashDetectedYouCan')}</p>
        <p>${tr('ui.prompts.pledge')} <b>${shares}</b> ${tr('ui.prompts.shares')} → ${tr('ui.prompts.receive')} <b style="color:var(--gold)">${formatMoney(loan)}</b></p>
        <p class="muted">${tr('ui.prompts.pledgedSharesEarnNoDividends')}</p>
      </div>
      <div class="btn-row">
        <button class="primary" data-choice="yes">${tr('ui.prompts.acceptPledgeLoan')}</button>
        <button data-choice="no">${tr('common.decline')}</button>
      </div>`);
    return this._modalButtons().then(c => c === 'yes');
  }

  showTradeResponse(sellerName, decision, counterPrice, say) {
    const heads = {
      accept: tr('ui.prompts.dealAccepted'),
      reject: tr('ui.prompts.dealRejected'),
      counter: tr('ui.prompts.counterOffer'),
    };
    const body = decision === 'counter'
      ? `<p>${tr('ui.prompts.counterOffer2')}: <b style="color:var(--gold)">${formatMoney(counterPrice)}</b></p>`
      : '';
    this._openModal(`
      <h2>${heads[decision]}</h2>
      <div class="modal-body">
        <p><b>${sellerName}</b>: "${say}"</p>
        ${body}
      </div>
      <div class="btn-row">
        ${decision === 'counter' ? `<button class="primary" data-choice="accept">${tr('ui.prompts.acceptCounter')}</button>` : ''}
        <button data-choice="close">${decision === 'counter' ? tr('ui.prompts.decline2') : tr('ui.prompts.ok2')}</button>
      </div>`);
    return this._modalButtons();
  }

  promptIncomingTrade({ buyerName, sellerName, tileIdx, price, responder = 'seller', buyerMoney = 0, game = null }) {
    const t = gameTiles(game)[tileIdx];
    const text = responder === 'buyer'
      ? tr('ui.prompts.wantsToSellToYou', { sellerName, tName: t.name, money: formatMoney(price), money2: formatMoney(t.price), money3: formatMoney(buyerMoney) })
      : tr('ui.prompts.offersToBuyYourMarket', { buyerName, tName: t.name, money: formatMoney(price), money2: formatMoney(t.price) });
    this._openModal(`
      <h2>🤝 ${tr('ui.prompts.tradeOffer')}</h2>
      <div class="modal-body">${text}</div>
      <div class="btn-row">
        <button class="primary" data-choice="accept">✅ ${tr('common.accept')}</button>
        <button class="danger" data-choice="reject">❌ ${tr('common.reject')}</button>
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
      const labels = [tr('ui.prompts.base'), tr('ui.prompts.lv1'), tr('ui.prompts.lv2'), tr('ui.prompts.lv3'), tr('ui.prompts.lv4'), tr('common.landmark')];
      const boostTip = boost > 1.001
        ? tr('ui.prompts.boostHeatOwnerShares', { boost: boost.toFixed(2) })
        : '';
      html = `<div class="color-bar" style="background:${ind.css}"></div>
        <h3>${ind.icon} ${t.name}</h3>
        <p>${ind.name} · ${st.icon}${st.name} (${tr('common.cycle')}×${mult}${boostTip})</p>
        <p>${tr('common.price2')} ${formatMoney(t.price)} · ${tr('common.build')} ${formatMoney(t.houseCost)}${tr('ui.prompts.lv')}</p>
        <table>${t.rents.map((r, i) => `<tr><td>${labels[i]}</td><td>${formatMoney(Math.max(1, Math.round(r * totalMult)))}</td></tr>`).join('')}</table>`;
    } else if (t.type === 'railroad') {
      html = `<h3>🚄 ${t.name}</h3><p>${tr('common.price2')} ${formatMoney(t.price)}</p><p>${tr('ui.prompts.rentByHubsOwned2')}: ${RAILROAD_RENTS.map(formatMoney).join(' / ')}</p>`;
    } else if (t.type === 'utility') {
      html = `<h3>${t.name}</h3><p>${tr('common.price2')} ${formatMoney(t.price)}</p><p>${tr('ui.prompts.rentDiceBothOwned', { money: formatMoney(ttc(4)), money2: formatMoney(ttc(10)) })}</p>`;
    } else {
      const tip = {
        go: tr('ui.prompts.passOrLandCollect', { money: formatMoney(GO_SALARY) }),
        tax: tr('ui.prompts.payTax', { money: formatMoney(t.amount) }),
        jail: tr('ui.prompts.regulatoryCustodyVisiting'),
        parking: tr('ui.prompts.freeParkingNothingHappens'),
        gotojail: tr('ui.prompts.violationSentStraightToCustody'),
        chance: tr('ui.prompts.drawAChanceCard'),
        chest: tr('ui.prompts.drawARiskCard'),
      }[t.type] || '';
      html = `<h3>${t.name}</h3><p>${tip}</p>`;
    }
    const owner = game.owner[tileIdx];
    if (owner >= 0) {
      const h = game.houses[tileIdx];
      html += `<p>${tr('ui.prompts.owner')}: <b style="color:${PLAYER_COLORS_CSS[owner]}">${game.players[owner].name}</b>${h > 0 ? (h >= 5 ? ` · 🏙️ ${tr('common.landmark')}` : ` · 🏬 Lv${h}`) : ''}${game.isMortgaged(tileIdx) ? ` <span class="mort-flag">${tr('common.mortgaged')}</span>` : ''}</p>`;
    } else if (ownable(t)) {
      html += `<p style="color:#080">${tr('ui.prompts.forSale')}</p>`;
    }
    this.el.tileInfo.innerHTML = html;
    this.el.tileInfo.classList.remove('hidden');
    this.el.tileInfo.style.left = Math.min(x + 16, innerWidth - 240) + 'px';
    this.el.tileInfo.style.top = Math.min(y + 16, innerHeight - 260) + 'px';
    clearTimeout(this._tileT);
    this._tileT = setTimeout(() => this.el.tileInfo.classList.add('hidden'), 4500);
  }
}
