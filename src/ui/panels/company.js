// UI mixin: company panel (found, IPO, manage).
import { gameGroups, gameTiles } from '../helpers.js';
import { COMPANY_FOUND_COST, COMPANY_IPO_MIN_LEVEL, COMPANY_MAX_LEVEL, INDUSTRY_STATES, SHARE_PLEDGE_LOAN, companyUpgradeCost, formatMoney } from '../../data/tiles.js';
import { L } from '../../i18n/index.js';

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
          <div class="fs">${L('Chu kỳ', 'Cycle')} ${st.icon}${st.name} · ${L('Doanh thu', 'Rev')}×${st.mult}</div>
          <div class="fm">
            <span>${L(`Đang giữ ${owned} lô đất`, `You own ${owned} lots`)}</span>
            <span style="color:${ind.css}">${L('Chọn ngành này', 'Select Sector')}</span>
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
              <h2>${L('Thành lập Công ty', 'Found Your Company')}</h2>
              <div class="co-sub">${L('Phí đăng ký', 'Registration')} <b style="color:var(--gold)">${formatMoney(COMPANY_FOUND_COST)}</b>
                · ${L('Tiêu hao', 'Requires')} 📜 ${L('Giấy phép Công ty', 'Charter')} ×1 (${L('có', 'owned')} <b style="color:${charters > 0 ? '#7dffa0' : '#ff8a80'}">${charters}</b>)
                · ${L('Tiền mặt', 'Cash')} ${formatMoney(player.money)}
                · ${L('Tối đa', 'Max')} Lv${COMPANY_MAX_LEVEL}</div>
              <div class="co-sub" style="margin-top:6px">${L('Thành lập & nâng cấp đều cần Giấy phép Công ty. Doanh thu mỗi lượt = cơ bản × chu kỳ ngành; có thể IPO & thế chấp cổ phần.', 'Founding & upgrading require a Company Charter. Turn revenue = base × sector cycle; supports IPO & share pledge loans.')}</div>
              ${charters < 1 ? `<div class="co-sub" style="margin-top:6px;color:#e67e22">${L('⚠️ Chưa có Giấy phép Công ty, không thể thành lập.', '⚠️ No Company Charter available to found a company.')}</div>` : ''}
            </div>
          </div>
        </header>
        <div class="company-fs-body co-found-layout">
          <div class="co-panel co-panel-span">
            <h3>${L('Chọn lĩnh vực kinh doanh', 'Choose Industry Sector')}</h3>
            <div class="co-found-grid">${cards}</div>
          </div>
        </div>
        <footer class="company-fs-foot btn-row">
          <button type="button" data-close>${L('Để sau', 'Maybe Later')}</button>
        </footer>
      </div>`, { layout: 'wide', kind: 'company' });

    this.el.modalBox.querySelectorAll('[data-ind]').forEach(b => {
      b.onclick = () => {
        if (!game.canFoundCompany(player)) {
          this.toast(charters < 1 ? L('Cần 📜 Giấy phép Công ty để thành lập', 'Requires 📜 Company Charter') : L('Thiếu tiền mặt hoặc đã có công ty', 'Insufficient cash or already own a company'));
          return;
        }
        if (!game.foundCompany(player, b.dataset.ind)) { this.toast(L('Thành lập thất bại', 'Failed to found company')); return; }
        const ind = groups[player.company.industry] || { icon: '🏢', name: player.company.industry };
        this.log(L(`${player.name} dùng Giấy phép Công ty, thành lập công ty ${ind.icon}${ind.name}!`, `${player.name} founded a ${ind.icon}${ind.name} company!`), 'good');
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
    const ind = groups[c.industry] || { icon: '🏢', name: L('Công ty', 'Company'), css: '#888', hex: 0x888888 };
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
      holders.push({ id, name: p?.name || `${L('Người chơi', 'Player')} ${id}`, n, isYou: false });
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
                  ? `<span class="co-badge ipo">${L('Đã IPO', 'IPO Listed')}</span>`
                  : `<span class="co-badge private">${L('Chưa IPO', 'Private')}</span>`}
              </h2>
              <div class="co-sub">${ind.icon} ${ind.name} · ${L('Chu kỳ', 'Cycle')} ${st.icon}<b>${st.name}</b> (${L('Doanh thu', 'Rev')}×${st.mult})
                · ${L('Tiền mặt', 'Cash')} ${formatMoney(player.money)}
                · 📜 ${L('Giấy phép CT', 'Charter')} <b style="color:${charters > 0 ? '#7dffa0' : '#ff8a80'}">${charters}</b></div>
              <div class="co-lv-bar"><div class="co-lv-fill" style="width:${lvPct}%"></div></div>
            </div>
          </div>
        </header>

        <div class="company-fs-body">
          <div class="co-panel co-panel-kpis">
            <div class="co-kpi-grid">
              <div class="co-kpi">
                <div class="k">${L('Định giá công ty', 'Valuation')}</div>
                <div class="v">${formatMoney(value)}</div>
                <div class="hint">${L('Vốn góp + nâng cấp', 'Capital + upgrades')}</div>
              </div>
              <div class="co-kpi">
                <div class="k">${L('Giá hợp lý / CP', 'Fair Price / Sh')}</div>
                <div class="v">${formatMoney(unit)}</div>
                <div class="hint">${L('Chu kỳ × Tin tức', 'Cycle × News')}</div>
              </div>
              <div class="co-kpi">
                <div class="k">${L('Doanh thu lượt này', 'Your Turn Rev')}</div>
                <div class="v">${formatMoney(myRev)}</div>
                <div class="hint">${L('Quỹ', 'Pool')} ${formatMoney(pool)} × ${myPct}%</div>
              </div>
              <div class="co-kpi">
                <div class="k">${L('Quyền kiểm soát', 'Effective Control')}</div>
                <div class="v soft">${myEff} ${L('cp', 'sh')} · ${myPct}%</div>
                <div class="hint">${L('CP thế chấp không nhận cổ tức', 'Pledged shares earn no dividend')}</div>
              </div>
            </div>
          </div>

          <div class="co-panel co-panel-eq">
            <h3>${L('Cơ cấu cổ phần', 'Equity Structure')}</h3>
            <div class="co-eq-bar">
              <span class="held" style="width:${barHeld}%" title="${L('Bạn giữ', 'Owned')}"></span>
              <span class="pledged" style="width:${barPledged}%" title="${L('Thế chấp', 'Pledged')}"></span>
              <span class="others" style="width:${barOthers}%" title="${L('Cổ đông khác', 'Investors')}"></span>
              <span class="float" style="width:${barFloat}%" title="${L('Quỹ IPO', 'Public Float')}"></span>
            </div>
            <div class="co-eq-legend">
              <span><i style="background:#6eb0ff"></i>${L('Bạn giữ', 'Owned')} ${heldFree}</span>
              <span><i style="background:#f39c12"></i>${L('Thế chấp', 'Pledged')} ${pledged}</span>
              <span><i style="background:#9b59b6"></i>${L('Bên ngoài', 'External')} ${others}</span>
              <span><i style="background:#2ecc71"></i>${L('Quỹ IPO', 'Float')} ${floatN}</span>
              <span>${L('Tổng CP', 'Total')} ${total}</span>
            </div>
            <div class="co-table-wrap">
              <table class="co-table">
                <thead><tr><th>${L('Cổ đông', 'Holder')}</th><th class="right">${L('Số CP', 'Shares')}</th><th class="right">${L('Tỷ lệ', 'Pct')}</th><th class="right">${L('Ghi chú', 'Note')}</th></tr></thead>
                <tbody>
                  ${holders.map(h => `
                    <tr class="${h.isYou ? 'you' : ''}">
                      <td class="${h.isYou ? 'you' : ''}">${h.isYou ? '👑 ' : ''}${h.name}</td>
                      <td class="right">${h.n}</td>
                      <td class="right">${((h.n / total) * 100).toFixed(1)}%</td>
                      <td class="right muted">${h.isYou && h.pledged ? `${L('Thế chấp', 'Pledged')} ${h.pledged}` : (h.isYou ? L('Sáng lập', 'Founder') : L('Góp vốn', 'Investor'))}</td>
                    </tr>`).join('')}
                  ${floatN > 0 ? `<tr><td>🌐 ${L('Lưu hành IPO', 'Public Float')}</td><td class="right">${floatN}</td><td class="right">${((floatN / total) * 100).toFixed(1)}%</td><td class="right muted">${L('Có thể mua', 'Available')}</td></tr>` : ''}
                </tbody>
              </table>
            </div>
          </div>

          <div class="co-panel co-panel-invest">
            <h3>${L('Danh mục đầu tư ngoài', 'External Holdings')}</h3>
            ${investRows.length ? `
              <div class="co-invest-list">
                ${investRows.map(r => `
                  <div class="co-invest-row">
                    <span>${r.oind?.icon || '🏢'}</span>
                    <span class="grow"><b>${r.other.name}</b> · ${r.oind?.name || ''}
                      <span class="muted">×${r.sh} ${L('cp', 'sh')} · ${L('Giá', 'Price')} ${formatMoney(r.price)}</span></span>
                    <span style="color:var(--gold)">${L('Cổ tức', 'Div')} ${formatMoney(r.div)}${L('/lượt', '/turn')}</span>
                  </div>`).join('')}
              </div>` : `<p class="muted co-empty">${L('Chưa đầu tư công ty nào · Dùng nút «Góp vốn» để mua cổ phần', 'No external holdings · Use "Invest" to buy shares')}</p>`}
          </div>

          <div class="co-panel co-panel-ops">
            <h3>${L('Điều hành doanh nghiệp', 'Operations')}</h3>
            <div class="co-actions">
              <button type="button" class="co-act primary-act" data-up ${canUp ? '' : 'disabled'}>
                <div class="t">⬆️ ${L('Nâng cấp trụ sở', 'Upgrade HQ')} ${c.level < COMPANY_MAX_LEVEL ? `→ Lv${c.level + 1}` : L('(Tối đa)', '(Max)')}</div>
                <div class="d">${c.level < COMPANY_MAX_LEVEL
                  ? L(`Phí ${formatMoney(upCost)} · Cần 📜 Giấy phép CT ×1 · Tăng định giá & cổ tức`, `Cost ${formatMoney(upCost)} · 1× Charter · Boosts valuation & dividend pool`)
                  : L('Đã đạt cấp cao nhất', 'Maximum level reached')}</div>
              </button>
              <button type="button" class="co-act" data-ipo ${canIpo ? '' : 'disabled'}>
                <div class="t">📢 ${c.ipo ? L('Đã hoàn tất IPO', 'IPO Completed') : L('Niêm yết IPO', 'Launch IPO')}</div>
                <div class="d">${c.ipo
                  ? L('Quỹ công chúng đã mở để người khác mua', 'Public float open for investors')
                  : L(`Cần Lv≥${COMPANY_IPO_MIN_LEVEL} · Bán 30 cp thu về ≈ ${formatMoney(unit * 30)}`, `Requires Lv≥${COMPANY_IPO_MIN_LEVEL} · Issue 30 sh for ≈ ${formatMoney(unit * 30)}`)}</div>
              </button>
              <button type="button" class="co-act danger-act" data-pledge ${canPledge ? '' : 'disabled'}>
                <div class="t">🏦 ${L('Thế chấp 5 CP vay vốn', 'Pledge 5 Shares')}</div>
                <div class="d">${L(`Nhận khoảng ${formatMoney(5 * (SHARE_PLEDGE_LOAN * Math.max(1, c.level)))} · CP thế chấp không chia cổ tức`, `Receive ≈ ${formatMoney(5 * (SHARE_PLEDGE_LOAN * Math.max(1, c.level)))} · Pledged shares earn no dividend`)}</div>
              </button>
              <button type="button" class="co-act" data-unpledge ${canUnpledge ? '' : 'disabled'}>
                <div class="t">🔓 ${L('Chuộc CP thế chấp', 'Redeem Pledged')}</div>
                <div class="d">${canUnpledge ? L(`Đang thế chấp ${pledged} cp · Dùng tiền mặt chuộc lại để nhận cổ tức`, `${pledged} pledged · Redeem with cash to restore dividends`) : L('Không có cổ phần đang thế chấp', 'No shares currently pledged')}</div>
              </button>
            </div>
            <p class="muted co-ops-tip">
              ${L('Người chơi khác có thể mua cổ phần qua «Góp vốn». Cơ quan giám sát có thể kiểm tra đòn bẩy cao và quyền kiểm soát IPO.', 'Other players can buy your shares via "Invest". Regulators may audit high leverage and IPO control.')}
            </p>
            ${sellable > 0 ? `
              <button type="button" class="co-act" data-private ${!hasTargets ? 'disabled' : ''} style="background:linear-gradient(135deg,#2a5a3a,#1a3a2a);border-color:#4a8">
                <div class="t">🤝 ${L('Gọi vốn riêng (Private Placement)', 'Private Placement')}</div>
                <div class="d">${L(`Có thể bán <b>${sellable}</b> cp · Giá hợp lý ${formatMoney(unit)}/cp · Mời nhà đầu tư`, `Sell up to <b>${sellable}</b> sh · Fair value ${formatMoney(unit)}/sh · Pitch to investor`)}</div>
              </button>` : ''}
          </div>
        </div>

        <footer class="company-fs-foot btn-row">
          <button type="button" class="primary" data-close>${L('Hoàn tất', 'Done')}</button>
        </footer>
      </div>`, { layout: 'wide', kind: 'company' });

    const bind = (sel, fn) => {
      const el = this.el.modalBox.querySelector(sel);
      if (el) el.onclick = fn;
    };
    bind('[data-up]', () => {
      if (!game.canUpgradeCompany(player)) {
        this.toast((player.items?.charter || 0) < 1 ? L('Cần 📜 Giấy phép Công ty để nâng cấp', 'Requires 📜 Company Charter') : L('Không thể nâng cấp (tiền / cấp độ)', 'Cannot upgrade (cash / level)'));
        return;
      }
      if (!game.upgradeCompany(player)) { this.toast(L('Nâng cấp thất bại', 'Upgrade failed')); return; }
      this.log(L(`${player.name} dùng Giấy phép Công ty, nâng cấp công ty lên Lv${player.company.level}!`, `${player.name} upgraded their company to Lv${player.company.level}!`), 'good');
      onChange(); render();
    });
    bind('[data-ipo]', () => {
      const r = game.doIPO(player);
      if (!r) { this.toast(L('Chưa thể IPO', 'Cannot launch IPO yet')); return; }
      this.log(L(`${player.name} niêm yết IPO! Phát hành ${r.n} cp, huy động <span class="gold">${formatMoney(r.raised)}</span>`, `${player.name} launched IPO! Issued ${r.n} sh, raised <span class="gold">${formatMoney(r.raised)}</span>`), 'good');
      onChange(); render();
    });
    bind('[data-pledge]', () => {
      const r = game.pledgeSharesForLoan(player, 5);
      if (!r) { this.toast(L('Không thể thế chấp', 'Cannot pledge shares')); return; }
      this.log(L(`${player.name} thế chấp ${r.n} cổ phần công ty, vay được ${formatMoney(r.loan)}`, `${player.name} pledged ${r.n} shares for a ${formatMoney(r.loan)} loan`), 'card');
      onChange(); render();
    });
    bind('[data-unpledge]', () => {
      const n = Math.min(5, player.company.pledged || 0);
      const r = game.unpledgeShares(player, n);
      if (!r) { this.toast(L('Chuộc thất bại (thiếu tiền hoặc không có thế chấp)', 'Redeem failed (insufficient cash or none pledged)')); return; }
      this.log(L(`${player.name} chuộc lại ${r.n} cổ phần thế chấp (${formatMoney(r.cost)})`, `${player.name} redeemed ${r.n} pledged shares (${formatMoney(r.cost)})`), 'good');
      onChange(); render();
    });
    bind('[data-private]', async () => {
      const targets = game.players.filter(o => o.id !== player.id && !o.bankrupt && o.money >= unit);
      if (!targets.length) { this.toast(L('Không có người chơi nào đủ tiền mua', 'No player can afford a share')); return; }
      const tid = await this.askPlayer(L('🤝 Gọi vốn riêng · Chọn nhà đầu tư', '🤝 Private Placement · Pick Investor'), targets);
      if (tid == null) return;
      const t = game.players[tid];
      const maxN = Math.min(sellable, Math.floor(t.money / unit));
      if (maxN <= 0) { this.toast(L('Đối phương không đủ tiền', 'Target lacks sufficient cash')); return; }
      const nOpts = [1, 2, 5, 10].filter(n => n <= maxN);
      if (maxN > 0 && !nOpts.includes(maxN)) nOpts.push(maxN);
      const n = await this.openPickOverlay({
        title: L(`Gọi vốn riêng · Bán cho ${t.name}`, `Private Placement · Sell to ${t.name}`),
        sub: L(`Giá ${formatMoney(unit)}/cp · Tiền mặt đối phương ${formatMoney(t.money)}`, `Price ${formatMoney(unit)}/sh · Target cash ${formatMoney(t.money)}`),
        options: nOpts.map(v => ({ id: v, label: `${v} ${L('cp', 'sh')}`, meta: `${L('Tổng', 'Total')} ${formatMoney(unit * v)}` })),
      });
      if (n == null) return;
      if (!t.isAI) {
        const ok = await this.confirmAction(
          L(
            `🤝 ${player.name} muốn bán riêng cho bạn ${n} cổ phần (${formatMoney(unit)}/cp, tổng ${formatMoney(unit * n)})`,
            `🤝 ${player.name} offers you ${n} private shares (${formatMoney(unit)}/sh, total ${formatMoney(unit * n)})`,
          ),
          L('Chấp nhận', 'Accept'), L('Từ chối', 'Decline'),
        );
        if (!ok) return;
      }
      const r = game.investCompany?.(t, player, +n, false);
      if (!r) { this.toast(L('Giao dịch thất bại', 'Transaction failed')); return; }
      this.log(L(`${player.name} bán riêng ${r.n} cổ phần cho ${t.name} (${formatMoney(r.cost)})`, `${player.name} sold ${r.n} private shares to ${t.name} (${formatMoney(r.cost)})`), 'good');
      onChange(); render();
    });
    bind('[data-close]', () => {
      this.el.modalBox.classList.remove('company-wide');
      this.el.modal?.classList.remove('company-fs');
      this.closeModal();
    });
  }
}
