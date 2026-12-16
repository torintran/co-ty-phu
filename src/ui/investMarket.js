// Fullscreen equity investment: company cards grid, instant fair-value execution
import {
  INDUSTRIES, INDUSTRY_STATES, formatMoney, COMPANY_MAX_LEVEL,
} from '../data/tiles.js';
import { tr } from '../i18n/index.js';
import { escHtml } from './helpers.js';

/**
 * @param {import('../core/state.js').GameState} game
 * @param {object} me 当前玩家
 * @param {() => void} onChange
 * @param {{ log?: Function, toast?: Function }} ui
 * @param {{ invest?: (founderId:number, n:number, fromFloat:boolean)=>void }} [hooks]
 * @param {{ tradeable?: boolean }} [opts]
 */
export function openInvestMarket(game, me, onChange, ui = {}, hooks = {}, opts = {}) {
  const tradeable = opts.tradeable !== false;
  const root = document.getElementById('invest-market');
  const grid = document.getElementById('invest-grid');
  const cashEl = document.getElementById('invest-cash');
  const closeBtn = document.getElementById('invest-close');
  const emptyEl = document.getElementById('invest-empty');
  if (!root || !grid) return { close: () => {}, refresh: () => {} };

  let closed = false;

  const destroy = () => {
    if (closed) return;
    closed = true;
    grid.innerHTML = '';
    root.classList.add('hidden');
    if (closeBtn) closeBtn.onclick = null;
  };

  /** 快捷档位：控制数量，避免一排按钮把卡片撑破 */
  const qtyOptions = (maxN) => {
    if (maxN <= 0) return [1];
    const set = new Set([1]);
    for (const n of [2, 5, 10, 20, 50]) {
      if (n < maxN) set.add(n);
    }
    set.add(maxN);
    return [...set].filter(n => n <= maxN).sort((a, b) => a - b).slice(0, 6);
  };

  const maxBuy = (founder, fromFloat) => {
    if (!tradeable || !me) return 0;
    const unit = game.companySharePrice(founder);
    if (unit <= 0) return 0;
    const byCash = Math.floor(me.money / unit);
    let room = 0;
    if (fromFloat) {
      room = founder.company?.ipo ? (founder.company.freeFloat || 0) : 0;
    } else {
      room = game.founderSellableShares?.(founder) || 0;
    }
    // 逐步试探最大可买 n
    let n = Math.min(byCash, room);
    while (n > 0 && !game.canInvestCompany(me, founder, n, fromFloat)) n--;
    return Math.max(0, n);
  };

  const refreshCash = () => {
    if (!cashEl) return;
    cashEl.textContent = tradeable
      ? tr('ui.investMarket.cashInstantFairValueExecution', { money: formatMoney(me.money) })
      : tr('ui.investMarket.spectatingCash', { money: formatMoney(me?.money || 0) });
  };

  const targets = () => game.players.filter(p => p.id !== me.id && !p.bankrupt && p.company);

  const renderGrid = () => {
    if (closed) return;
    grid.innerHTML = '';
    refreshCash();
    const list = targets();
    if (emptyEl) emptyEl.classList.toggle('hidden', list.length > 0);
    if (!list.length) {
      if (emptyEl) {
        emptyEl.innerHTML = `
          <div class="invest-empty-inner">
            <div class="ie-icon">🏢</div>
            <h3>${tr('ui.investMarket.noOtherCompaniesYet')}</h3>
            <p>${tr('ui.investMarket.onceOtherPlayersFoundCompanies')}</p>
          </div>`;
      }
      return;
    }

    const groups = game.groups || INDUSTRIES;
    for (const f of list) {
      const c = f.company;
      const ind = groups[c.industry] || { icon: '🏢', name: tr('common.company'), css: '#888' };
      const st = INDUSTRY_STATES[game.industry?.[c.industry] ?? 1] || INDUSTRY_STATES[1];
      const unit = game.companySharePrice(f);
      const value = game.companyValue?.(f) || 0;
      const pool = game.companyProfitPool?.(f) || 0;
      const sellable = game.founderSellableShares?.(f) || 0;
      const floatN = c.freeFloat || 0;
      const myHold = c.holders?.[me.id] || 0;
      const myDiv = game.companyInvestorDividend?.(me, f) || 0;
      const maxPriv = maxBuy(f, false);
      const maxFloat = maxBuy(f, true);
      const qtyMax = Math.max(maxPriv, maxFloat, 1);
      const optsN = qtyOptions(qtyMax);
      const canPriv = tradeable && maxPriv > 0;
      const canFloat = tradeable && maxFloat > 0;

      const card = document.createElement('div');
      card.className = 'invest-card';
      card.dataset.fid = String(f.id);
      card.dataset.qty = '1';
      card.style.setProperty('--ind', ind.css || '#6eb0ff');
      card.innerHTML = `
        <div class="invest-card-hero">
          <div class="invest-card-icon" style="border-color:${ind.css}88">${ind.icon}</div>
          <div class="invest-card-title">
            <h3>${escHtml(f.name)}<span class="co-badge lv">Lv${c.level}/${COMPANY_MAX_LEVEL}</span>
              ${c.ipo ? '<span class="co-badge ipo">IPO</span>' : `<span class="co-badge private">${tr('common.private')}</span>`}
            </h3>
            <div class="invest-card-sub">${ind.icon} ${ind.name} · ${tr('common.cycle')} ${st.icon}${st.name}</div>
          </div>
          <div class="invest-card-price">${formatMoney(unit)}<small>${tr('ui.investMarket.sh')}</small></div>
        </div>
        <div class="invest-kpi">
          <div><span class="k">${tr('common.valuation')}</span><b>${formatMoney(value)}</b></div>
          <div><span class="k">${tr('ui.investMarket.divPool')}</span><b>${formatMoney(pool)}${tr('common.turn')}</b></div>
          <div><span class="k">${tr('common.owned')}</span><b class="mine">${myHold} ${tr('common.sh')}</b></div>
          <div><span class="k">${tr('ui.investMarket.yourDiv')}</span><b class="gold">${formatMoney(myDiv)}${tr('common.turn')}</b></div>
        </div>
        <div class="invest-card-meta">
          ${tr('ui.investMarket.founderAvail')} <b>${sellable}</b>
          · ${tr('ui.investMarket.publicFloat')} <b>${floatN}</b>
          · ${tr('common.total')} ${c.totalShares || 100}
          ${myHold > 0 ? ` · ${tr('ui.investMarket.estDiv')} <b style="color:var(--gold)">${formatMoney(myDiv)}</b>${tr('common.turn')}` : ''}
        </div>
        ${tradeable ? `
        <div class="invest-card-qty stock-card-qty">
          <span class="qty-label">${tr('common.shares')}</span>
          <div class="qty-stepper">
            <button type="button" class="qty-step" data-qty-step="-1" aria-label="${tr('ui.investMarket.decrease')}">−</button>
            <span class="qty-display" data-qty-display>1</span>
            <button type="button" class="qty-step" data-qty-step="1" aria-label="${tr('ui.investMarket.increase')}">+</button>
          </div>
          <div class="qty-btns" role="group" aria-label="${tr('ui.investMarket.quickShareQuantity')}">
            ${optsN.map(n => {
              const isMax = n === qtyMax && qtyMax > 1;
              return `<button type="button" class="qty-btn${n === 1 ? ' active' : ''}" data-qty-val="${n}" title="${isMax ? tr('ui.investMarket.allShares', { n }) : tr('ui.investMarket.shares', { n })}">${isMax ? tr('common.max') : n}</button>`;
            }).join('')}
          </div>
        </div>
        <div class="invest-card-actions">
          <button type="button" class="buy-priv" data-priv ${canPriv ? '' : 'disabled'}>
            <span class="btn-main">${tr('ui.investMarket.buyFromFounder')}</span>
            <span class="btn-sub" data-priv-sub>1 ${tr('common.sh')}</span>
          </button>
          <button type="button" class="buy-float" data-float ${canFloat ? '' : 'disabled'}>
            <span class="btn-main">${tr('ui.investMarket.buyPublicFloat')}</span>
            <span class="btn-sub" data-float-sub>1 ${tr('common.sh')}</span>
          </button>
        </div>` : `
        <div class="invest-readonly-tip">${tr('ui.investMarket.spectatingTradingDisabled')}</div>
        `}`;
      grid.appendChild(card);

      if (!tradeable) continue;

      const privBtn = card.querySelector('[data-priv]');
      const floatBtn = card.querySelector('[data-float]');
      const privSub = card.querySelector('[data-priv-sub]');
      const floatSub = card.querySelector('[data-float-sub]');
      const qtyDisplay = card.querySelector('[data-qty-display]');
      const qtyBtns = card.querySelectorAll('.qty-btn');
      const stepBtns = card.querySelectorAll('.qty-step');

      const clampQty = (n) => Math.max(1, Math.min(qtyMax, n | 0));
      const sync = () => {
        let n = clampQty(parseInt(card.dataset.qty, 10) || 1);
        card.dataset.qty = String(n);
        if (qtyDisplay) qtyDisplay.textContent = String(n);
        qtyBtns.forEach(b => b.classList.toggle('active', +b.dataset.qtyVal === n));
        stepBtns.forEach(b => {
          const d = +b.dataset.qtyStep;
          b.disabled = (d < 0 && n <= 1) || (d > 0 && n >= qtyMax);
        });
        // 主文案固定，副行显示股数+金额，避免长句撑破卡片
        if (privBtn) {
          const bn = Math.min(n, maxPriv || 1);
          if (privSub) {
            privSub.textContent = maxPriv > 0
              ? `${bn} ${tr('common.sh')} · ${formatMoney(unit * bn)}`
              : tr('ui.investMarket.unavailable');
          }
          privBtn.disabled = maxPriv <= 0 || !game.canInvestCompany(me, f, bn, false);
          privBtn.title = maxPriv > 0
            ? tr('ui.investMarket.buySharesFromFounder', { bn, money: formatMoney(unit * bn) })
            : tr('ui.investMarket.cannotBuyFromFounder');
        }
        if (floatBtn) {
          const bn = Math.min(n, maxFloat || 1);
          if (floatSub) {
            floatSub.textContent = maxFloat > 0
              ? `${bn} ${tr('common.sh')} · ${formatMoney(unit * bn)}`
              : (c.ipo ? tr('ui.investMarket.noFloatLeft') : tr('ui.investMarket.notIpo'));
          }
          floatBtn.disabled = maxFloat <= 0 || !game.canInvestCompany(me, f, bn, true);
          floatBtn.title = maxFloat > 0
            ? tr('ui.investMarket.buyIpoShares', { bn, money: formatMoney(unit * bn) })
            : (c.ipo ? tr('ui.investMarket.insufficientPublicFloat') : tr('ui.investMarket.companyNotIpoYet'));
        }
      };

      qtyBtns.forEach(b => {
        b.onclick = () => { card.dataset.qty = String(clampQty(+b.dataset.qtyVal)); sync(); };
      });
      stepBtns.forEach(b => {
        b.onclick = () => {
          const cur = clampQty(parseInt(card.dataset.qty, 10) || 1);
          card.dataset.qty = String(clampQty(cur + (+b.dataset.qtyStep || 0)));
          sync();
        };
      });

      const doInvest = async (fromFloat) => {
        let n = clampQty(parseInt(card.dataset.qty, 10) || 1);
        n = Math.min(n, fromFloat ? maxFloat : maxPriv);
        if (n <= 0) {
          ui.toast?.(fromFloat ? tr('ui.investMarket.insufficientFloatOrCash') : tr('common.cannotInvest'));
          return;
        }
        if (!fromFloat && !f.isAI && !hooks.invest && typeof ui.confirmAction === 'function') {
          const unit = game.companySharePrice(f);
          const ok = await ui.confirmAction(
            tr('ui.investMarket.wantsToBuySharesOf', { meName: escHtml(me.name), n, money: formatMoney(unit), money2: formatMoney(unit * n) }),
            tr('common.accept'), tr('common.decline'),
          );
          if (!ok) return;
        }
        if (hooks.invest) {
          hooks.invest(f.id, n, fromFloat);
          setTimeout(() => { if (!closed) renderGrid(); }, 80);
          return;
        }
        const r = game.investCompany(me, f, n, fromFloat);
        if (!r) {
          ui.toast?.(fromFloat ? tr('ui.investMarket.insufficientFloatOrCash') : tr('common.cannotInvest'));
          return;
        }
        ui.log?.(
          fromFloat
            ? tr('ui.investMarket.boughtIpoSharesOfS', { meName: me.name, rN: r.n, fName: f.name, money: formatMoney(r.cost) })
            : tr('ui.investMarket.investedInSharesOfS', { meName: me.name, rN: r.n, fName: f.name, money: formatMoney(r.cost) }),
          'good',
        );
        onChange?.();
        renderGrid();
      };

      if (privBtn) privBtn.onclick = () => doInvest(false);
      if (floatBtn) floatBtn.onclick = () => doInvest(true);
      sync();
    }
  };

  root.classList.remove('hidden');
  root.classList.toggle('readonly', !tradeable);
  if (closeBtn) {
    closeBtn.onclick = destroy;
  }
  const onKey = (e) => {
    if (e.key === 'Escape') {
      destroy();
      window.removeEventListener('keydown', onKey);
    }
  };
  window.addEventListener('keydown', onKey);

  renderGrid();

  return {
    close: destroy,
    refresh: () => { if (!closed) renderGrid(); },
  };
}
