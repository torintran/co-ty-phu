// UI mixin: company panel (found, IPO, manage).
import { gameGroups, gameTiles } from '../helpers.js';
import { COMPANY_FOUND_COST, COMPANY_IPO_MIN_LEVEL, COMPANY_MAX_LEVEL, INDUSTRY_STATES, SHARE_PLEDGE_LOAN, companyUpgradeCost, formatMoney } from '../../data/tiles.js';
import { tr } from '../../i18n/index.js';

export class CompanyPanelMixin {
  // ---------- 公司 HQ 面板 ----------
  openCompany(game, player, onChange) {
    const render = () => {
      this.el.modalBox.classList.add('company-wide');
      this.el.modal?.classList.add('company-fs');
      if (!player.company) {
        this._renderFoundCompany(game, player, onChange, render);
        return;
      }
      this._renderCompanyHQ(game, player, onChange, render);
    };
    render();
  }

  _renderFoundCompany(game, player, onChange, render) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const canFound = game.canFoundCompany(player);
    const charters = player.items?.charter || 0;
    const cards = Object.entries(groups)
      .filter(([k]) => k !== 'railroad' && k !== 'utility')
      .map(([k, ind]) => {
        const st = INDUSTRY_STATES[game.industry[k] ?? 1] || INDUSTRY_STATES[1];
        const owned = game.playerProperties(player.id)
          .filter(i => tiles[i].type === 'property' && tiles[i].color === k).length;
        return `<button type="button" class="co-found-card" data-ind="${k}" ${canFound ? '' : 'disabled'}
          style="border-color:${ind.css}44;--ind:${ind.css}">
          <div class="fi">${ind.icon}</div>
          <div class="fn">${ind.name}</div>
          <div class="fs">${tr('common.cycle')} ${st.icon}${st.name} · ${tr('ui.company.rev')}×${st.mult}</div>
          <div class="fm">
            <span>${tr('ui.company.youOwnLots', { owned })}</span>
            <span style="color:${ind.css}">${tr('common.selectSector')}</span>
          </div>
        </button>`;
      }).join('');

    this.el.modal?.classList.add('company-fs');
    this._openModal(`
      <div class="company-fs-shell">
        <header class="company-fs-head co-hero" style="background:linear-gradient(135deg,#1a2a44,#0c1524)">
          <div class="co-hero-top">
            <div class="co-hero-icon">🏢</div>
            <div class="co-hero-meta">
              <h2>${tr('common.foundYourCompany')}</h2>
              <div class="co-sub">${tr('common.registration')} <b style="color:var(--gold)">${formatMoney(COMPANY_FOUND_COST)}</b>
                · ${tr('ui.company.requires')} 📜 ${tr('ui.company.charter')} ×1 (${tr('ui.company.owned')} <b style="color:${charters > 0 ? '#7dffa0' : '#ff8a80'}">${charters}</b>)
                · ${tr('common.cash')} ${formatMoney(player.money)}
                · ${tr('common.max')} Lv${COMPANY_MAX_LEVEL}</div>
              <div class="co-sub" style="margin-top:6px">${tr('ui.company.foundingUpgradingRequireACompany')}</div>
              ${charters < 1 ? `<div class="co-sub" style="margin-top:6px;color:#e67e22">${tr('ui.company.noCompanyCharterAvailableTo')}</div>` : ''}
            </div>
          </div>
        </header>
        <div class="company-fs-body co-found-layout">
          <div class="co-panel co-panel-span">
            <h3>${tr('ui.company.chooseIndustrySector')}</h3>
            <div class="co-found-grid">${cards}</div>
          </div>
        </div>
        <footer class="company-fs-foot btn-row">
          <button type="button" data-close>${tr('common.maybeLater')}</button>
        </footer>
      </div>`, { layout: 'wide', kind: 'company' });

    this.el.modalBox.querySelectorAll('[data-ind]').forEach(b => {
      b.onclick = () => {
        if (!game.canFoundCompany(player)) {
          this.toast(charters < 1 ? tr('ui.company.requiresCompanyCharter') : tr('ui.company.insufficientCashOrAlreadyOwn'));
          return;
        }
        if (!game.foundCompany(player, b.dataset.ind)) { this.toast(tr('ui.company.failedToFoundCompany')); return; }
        const ind = groups[player.company.industry] || { icon: '🏢', name: player.company.industry };
        this.log(tr('ui.company.foundedACompany', { playerName: player.name, indIcon: ind.icon, indName: ind.name }), 'good');
        onChange();
        render();
      };
    });
    this.el.modalBox.querySelector('[data-close]').onclick = () => {
      this.el.modalBox.classList.remove('company-wide');
      this.el.modal?.classList.remove('company-fs');
      this.closeModal();
    };
  }

  _renderCompanyHQ(game, player, onChange, render) {
    const groups = gameGroups(game);
    const c = player.company;
    const ind = groups[c.industry] || { icon: '🏢', name: tr('common.company'), css: '#888', hex: 0x888888 };
    const st = INDUSTRY_STATES[game.industry[c.industry] ?? 1] || INDUSTRY_STATES[1];
    const upCost = companyUpgradeCost(c.level);
    const unit = game.companySharePrice(player);
    const value = game.companyValue(player);
    const pool = game.companyProfitPool(player);
    const myRev = game.companyRevenue(player);
    const held = c.holders?.[player.id] ?? 0;
    const pledged = c.pledged || 0;
    const floatN = c.freeFloat || 0;
    const total = c.totalShares || 100;
    const myEff = game.effectiveCompanyShares(player, player.id);
    const myPct = ((myEff / total) * 100).toFixed(1);
    const heldFree = Math.max(0, held - pledged);

    let others = 0;
    const holders = [];
    for (const [pid, n] of Object.entries(c.holders || {})) {
      const id = +pid;
      if (id === player.id) continue;
      others += n;
      const p = game.players[id];
      holders.push({ id, name: p?.name || `${tr('common.player')} ${id}`, n, isYou: false });
    }
    holders.unshift({ id: player.id, name: player.name, n: held, isYou: true, pledged });
    holders.sort((a, b) => b.n - a.n);

    const pct = (n) => Math.max(0, (n / total) * 100);
    const barHeld = pct(heldFree);
    const barPledged = pct(pledged);
    const barFloat = pct(floatN);
    const barOthers = pct(others);

    const investRows = [];
    for (const other of game.players) {
      if (other.id === player.id || !other.company) continue;
      const sh = other.company.holders?.[player.id] || 0;
      if (sh <= 0) continue;
      const oind = groups[other.company.industry];
      const div = game.companyInvestorDividend(player, other);
      investRows.push({ other, sh, oind, div, price: game.companySharePrice(other) });
    }

    const lvPct = Math.round((c.level / COMPANY_MAX_LEVEL) * 100);
    const charters = player.items?.charter || 0;
    const canUp = game.canUpgradeCompany(player);
    const canIpo = game.canIPO(player);
    const canPledge = game.canPledgeShares(player, 5);
    const canUnpledge = (c.pledged || 0) > 0;
    const sellable = game.founderSellableShares?.(player) || 0;
    const hasTargets = game.players.some(o => o.id !== player.id && !o.bankrupt && o.money >= unit);

    this.el.modal?.classList.add('company-fs');
    this._openModal(`
      <div class="company-fs-shell">
        <header class="company-fs-head co-hero" style="background:
          radial-gradient(ellipse 70% 100% at 100% 0%, ${ind.css}33, transparent 55%),
          linear-gradient(135deg, #152238, #0b1320)">
          <div class="co-hero-top">
            <div class="co-hero-icon" style="border-color:${ind.css}88;box-shadow:0 0 24px ${ind.css}44">${ind.icon}</div>
            <div class="co-hero-meta">
              <h2>
                ${player.name} · ${ind.name}
                <span class="co-badge lv">Lv${c.level}/${COMPANY_MAX_LEVEL}</span>
                ${c.ipo
                  ? `<span class="co-badge ipo">${tr('ui.company.ipoListed')}</span>`
                  : `<span class="co-badge private">${tr('common.private')}</span>`}
              </h2>
              <div class="co-sub">${ind.icon} ${ind.name} · ${tr('common.cycle')} ${st.icon}<b>${st.name}</b> (${tr('ui.company.rev')}×${st.mult})
                · ${tr('common.cash')} ${formatMoney(player.money)}
                · 📜 ${tr('common.charter')} <b style="color:${charters > 0 ? '#7dffa0' : '#ff8a80'}">${charters}</b></div>
              <div class="co-lv-bar"><div class="co-lv-fill" style="width:${lvPct}%"></div></div>
            </div>
          </div>
        </header>

        <div class="company-fs-body">
          <div class="co-panel co-panel-kpis">
            <div class="co-kpi-grid">
              <div class="co-kpi">
                <div class="k">${tr('ui.company.valuation')}</div>
                <div class="v">${formatMoney(value)}</div>
                <div class="hint">${tr('ui.company.capitalUpgrades')}</div>
              </div>
              <div class="co-kpi">
                <div class="k">${tr('ui.company.fairPriceSh')}</div>
                <div class="v">${formatMoney(unit)}</div>
                <div class="hint">${tr('ui.company.cycleNews')}</div>
              </div>
              <div class="co-kpi">
                <div class="k">${tr('ui.company.yourTurnRev')}</div>
                <div class="v">${formatMoney(myRev)}</div>
                <div class="hint">${tr('ui.company.pool')} ${formatMoney(pool)} × ${myPct}%</div>
              </div>
              <div class="co-kpi">
                <div class="k">${tr('ui.company.effectiveControl')}</div>
                <div class="v soft">${myEff} ${tr('common.sh')} · ${myPct}%</div>
                <div class="hint">${tr('ui.company.pledgedSharesEarnNoDividend')}</div>
              </div>
            </div>
          </div>

          <div class="co-panel co-panel-eq">
            <h3>${tr('ui.company.equityStructure')}</h3>
            <div class="co-eq-bar">
              <span class="held" style="width:${barHeld}%" title="${tr('common.owned')}"></span>
              <span class="pledged" style="width:${barPledged}%" title="${tr('ui.company.pledged')}"></span>
              <span class="others" style="width:${barOthers}%" title="${tr('ui.company.investors')}"></span>
              <span class="float" style="width:${barFloat}%" title="${tr('ui.company.publicFloat')}"></span>
            </div>
            <div class="co-eq-legend">
              <span><i style="background:#6eb0ff"></i>${tr('common.owned')} ${heldFree}</span>
              <span><i style="background:#f39c12"></i>${tr('ui.company.pledged')} ${pledged}</span>
              <span><i style="background:#9b59b6"></i>${tr('ui.company.external')} ${others}</span>
              <span><i style="background:#2ecc71"></i>${tr('ui.company.float')} ${floatN}</span>
              <span>${tr('common.total')} ${total}</span>
            </div>
            <div class="co-table-wrap">
              <table class="co-table">
                <thead><tr><th>${tr('ui.company.holder')}</th><th class="right">${tr('common.shares')}</th><th class="right">${tr('ui.company.pct')}</th><th class="right">${tr('ui.company.note')}</th></tr></thead>
                <tbody>
                  ${holders.map(h => `
                    <tr class="${h.isYou ? 'you' : ''}">
                      <td class="${h.isYou ? 'you' : ''}">${h.isYou ? '👑 ' : ''}${h.name}</td>
                      <td class="right">${h.n}</td>
                      <td class="right">${((h.n / total) * 100).toFixed(1)}%</td>
                      <td class="right muted">${h.isYou && h.pledged ? `${tr('ui.company.pledged')} ${h.pledged}` : (h.isYou ? tr('ui.company.founder') : tr('ui.company.investor'))}</td>
                    </tr>`).join('')}
                  ${floatN > 0 ? `<tr><td>🌐 ${tr('ui.company.publicFloat2')}</td><td class="right">${floatN}</td><td class="right">${((floatN / total) * 100).toFixed(1)}%</td><td class="right muted">${tr('ui.company.available')}</td></tr>` : ''}
                </tbody>
              </table>
            </div>
          </div>

          <div class="co-panel co-panel-invest">
            <h3>${tr('ui.company.externalHoldings')}</h3>
            ${investRows.length ? `
              <div class="co-invest-list">
                ${investRows.map(r => `
                  <div class="co-invest-row">
                    <span>${r.oind?.icon || '🏢'}</span>
                    <span class="grow"><b>${r.other.name}</b> · ${r.oind?.name || ''}
                      <span class="muted">×${r.sh} ${tr('common.sh')} · ${tr('common.price2')} ${formatMoney(r.price)}</span></span>
                    <span style="color:var(--gold)">${tr('ui.company.div')} ${formatMoney(r.div)}${tr('common.turn')}</span>
                  </div>`).join('')}
              </div>` : `<p class="muted co-empty">${tr('ui.company.noExternalHoldingsUseInvest')}</p>`}
          </div>

          <div class="co-panel co-panel-ops">
            <h3>${tr('common.operations')}</h3>
            <div class="co-actions">
              <button type="button" class="co-act primary-act" data-up ${canUp ? '' : 'disabled'}>
                <div class="t">⬆️ ${tr('ui.company.upgradeHq')} ${c.level < COMPANY_MAX_LEVEL ? `→ Lv${c.level + 1}` : tr('ui.company.max')}</div>
                <div class="d">${c.level < COMPANY_MAX_LEVEL
                  ? tr('ui.company.cost1CharterBoostsValuation', { money: formatMoney(upCost) })
                  : tr('ui.company.maximumLevelReached')}</div>
              </button>
              <button type="button" class="co-act" data-ipo ${canIpo ? '' : 'disabled'}>
                <div class="t">📢 ${c.ipo ? tr('ui.company.ipoCompleted') : tr('common.launchIpo')}</div>
                <div class="d">${c.ipo
                  ? tr('ui.company.publicFloatOpenForInvestors')
                  : tr('ui.company.requiresLvIssue30Sh', { COMPANY_IPO_MIN_LEVEL, money: formatMoney(unit * 30) })}</div>
              </button>
              <button type="button" class="co-act danger-act" data-pledge ${canPledge ? '' : 'disabled'}>
                <div class="t">🏦 ${tr('ui.company.pledge5Shares')}</div>
                <div class="d">${tr('ui.company.receivePledgedSharesEarnNo', { money: formatMoney(5 * (SHARE_PLEDGE_LOAN * Math.max(1, c.level))) })}</div>
              </button>
              <button type="button" class="co-act" data-unpledge ${canUnpledge ? '' : 'disabled'}>
                <div class="t">🔓 ${tr('ui.company.redeemPledged')}</div>
                <div class="d">${canUnpledge ? tr('ui.company.pledgedRedeemWithCashTo', { pledged }) : tr('ui.company.noSharesCurrentlyPledged')}</div>
              </button>
            </div>
            <p class="muted co-ops-tip">
              ${tr('ui.company.otherPlayersCanBuyYour')}
            </p>
            ${sellable > 0 ? `
              <button type="button" class="co-act" data-private ${!hasTargets ? 'disabled' : ''} style="background:linear-gradient(135deg,#2a5a3a,#1a3a2a);border-color:#4a8">
                <div class="t">🤝 ${tr('ui.company.privatePlacement')}</div>
                <div class="d">${tr('ui.company.sellUpToShFair', { sellable, money: formatMoney(unit) })}</div>
              </button>` : ''}
          </div>
        </div>

        <footer class="company-fs-foot btn-row">
          <button type="button" class="primary" data-close>${tr('common.done')}</button>
        </footer>
      </div>`, { layout: 'wide', kind: 'company' });

    const bind = (sel, fn) => {
      const el = this.el.modalBox.querySelector(sel);
      if (el) el.onclick = fn;
    };
    bind('[data-up]', () => {
      if (!game.canUpgradeCompany(player)) {
        this.toast((player.items?.charter || 0) < 1 ? tr('ui.company.requiresCompanyCharter2') : tr('ui.company.cannotUpgradeCashLevel'));
        return;
      }
      if (!game.upgradeCompany(player)) { this.toast(tr('ui.company.upgradeFailed')); return; }
      this.log(tr('ui.company.upgradedTheirCompanyToLv', { playerName: player.name, companyLevel: player.company.level }), 'good');
      onChange(); render();
    });
    bind('[data-ipo]', () => {
      const r = game.doIPO(player);
      if (!r) { this.toast(tr('ui.company.cannotLaunchIpoYet')); return; }
      this.log(tr('ui.company.launchedIpoIssuedShRaised', { playerName: player.name, rN: r.n, money: formatMoney(r.raised) }), 'good');
      onChange(); render();
    });
    bind('[data-pledge]', () => {
      const r = game.pledgeSharesForLoan(player, 5);
      if (!r) { this.toast(tr('ui.company.cannotPledgeShares')); return; }
      this.log(tr('ui.company.pledgedSharesForALoan', { playerName: player.name, rN: r.n, money: formatMoney(r.loan) }), 'card');
      onChange(); render();
    });
    bind('[data-unpledge]', () => {
      const n = Math.min(5, player.company.pledged || 0);
      const r = game.unpledgeShares(player, n);
      if (!r) { this.toast(tr('ui.company.redeemFailedInsufficientCashOr')); return; }
      this.log(tr('ui.company.redeemedPledgedShares', { playerName: player.name, rN: r.n, money: formatMoney(r.cost) }), 'good');
      onChange(); render();
    });
    bind('[data-private]', async () => {
      const targets = game.players.filter(o => o.id !== player.id && !o.bankrupt && o.money >= unit);
      if (!targets.length) { this.toast(tr('ui.company.noPlayerCanAffordA')); return; }
      const tid = await this.askPlayer(tr('ui.company.privatePlacementPickInvestor'), targets);
      if (tid == null) return;
      const t = game.players[tid];
      const maxN = Math.min(sellable, Math.floor(t.money / unit));
      if (maxN <= 0) { this.toast(tr('ui.company.targetLacksSufficientCash')); return; }
      const nOpts = [1, 2, 5, 10].filter(n => n <= maxN);
      if (maxN > 0 && !nOpts.includes(maxN)) nOpts.push(maxN);
      const n = await this.openPickOverlay({
        title: tr('ui.company.privatePlacementSellTo', { tName: t.name }),
        sub: tr('ui.company.priceShTargetCash', { money: formatMoney(unit), money2: formatMoney(t.money) }),
        options: nOpts.map(v => ({ id: v, label: `${v} ${tr('common.sh')}`, meta: `${tr('ui.company.total')} ${formatMoney(unit * v)}` })),
      });
      if (n == null) return;
      if (!t.isAI) {
        const ok = await this.confirmAction(
          tr('ui.company.offersYouPrivateSharesSh', { playerName: player.name, n, money: formatMoney(unit), money2: formatMoney(unit * n) }),
          tr('ui.company.accept'), tr('common.decline'),
        );
        if (!ok) return;
      }
      const r = game.investCompany?.(t, player, +n, false);
      if (!r) { this.toast(tr('ui.company.transactionFailed')); return; }
      this.log(tr('ui.company.soldPrivateSharesTo', { playerName: player.name, rN: r.n, tName: t.name, money: formatMoney(r.cost) }), 'good');
      onChange(); render();
    });
    bind('[data-close]', () => {
      this.el.modalBox.classList.remove('company-wide');
      this.el.modal?.classList.remove('company-fs');
      this.closeModal();
    });
  }
}
