// UI mixin: HUD (player cards, money, turn info, buttons).
import { INDUSTRY_STATES, ITEMS, LIVING_RENT_FREE_SEC, LIVING_RENT_MAX, PLAYABLE_ITEMS, STAMINA_DICE, STAMINA_MAX, TILES, calcLivingRentAmount, formatMoney, ttc } from '../data/tiles.js';
import { tr } from '../i18n/index.js';
import { PLAYER_COLORS_CSS } from '../three/world.js';
import { gameGroups, escHtml } from './helpers.js';

export class HudMixin {
  /**
   * 掷骰阶段：实时显示「操作秒数 → 预估房租」
   * @param {{ waived?: boolean, zoneMult?: number }} [opts]
   * @returns {() => number} stop 后返回经过秒数
   */
  startRentMeter(opts = {}) {
    this.stopRentMeter();
    const meter = this.el.rentMeter;
    const text = this.el.rentMeterText;
    if (!meter || !text) return () => 0;
    this._rentT0 = performance.now();
    const waived = !!opts.waived;
    // 预估用城区倍率 1.0；掷出后再按真实区域结算
    const zoneHint = { mult: opts.zoneMult != null ? opts.zoneMult : 1 };
    meter.classList.remove('hidden', 'warn', 'hot');
    const tick = () => {
      const sec = (performance.now() - this._rentT0) / 1000;
      const rent = calcLivingRentAmount(sec, zoneHint);
      const freeLeft = Math.max(0, LIVING_RENT_FREE_SEC - sec);
      if (waived) {
        text.textContent = tr('ui.hud.thinkingSOwnsPropertyRent', { sec: sec.toFixed(1) });
        meter.classList.remove('warn', 'hot');
      } else if (freeLeft > 0) {
        text.textContent = tr('ui.hud.thinkingSFreeSLeft', { sec: sec.toFixed(1), freeLeft: freeLeft.toFixed(1), money: formatMoney(0) });
        meter.classList.remove('warn', 'hot');
      } else {
        const cap = rent >= LIVING_RENT_MAX;
        text.textContent = tr('ui.hud.thinkingSEstRentCap', { sec: sec.toFixed(1), money: formatMoney(rent), v: cap ? tr('ui.hud.thinkingSEstRentCap.max') : '', money2: formatMoney(LIVING_RENT_MAX) });
        meter.classList.toggle('warn', rent > 0 && !cap);
        meter.classList.toggle('hot', cap);
      }
    };
    tick();
    this._rentTimer = setInterval(tick, 200);
    return () => {
      const sec = (performance.now() - this._rentT0) / 1000;
      this.stopRentMeter();
      return sec;
    };
  }

  stopRentMeter() {
    if (this._rentTimer) {
      clearInterval(this._rentTimer);
      this._rentTimer = null;
    }
    this.el.rentMeter?.classList.add('hidden');
    this.el.rentMeter?.classList.remove('warn', 'hot');
  }

  /** Show or hide the live round countdown badge */
  setRoundTimer(sec) {
    const el = this.el.roundTimer || document.getElementById('round-timer-badge');
    if (!el) return;
    if (sec == null || sec < 0) {
      el.classList.add('hidden');
      el.classList.remove('urgent');
      return;
    }
    const s = Math.max(0, Math.ceil(sec));
    el.textContent = `⏱️ ${s}s`;
    el.classList.remove('hidden');
    el.classList.toggle('urgent', s <= 10);
  }

  // ---------- HUD ----------
  /**
   * 通天榜：按身价排序的玩家排行
   * @param {import('../core/state.js').GameState} game
   * @param {number} [activeIdx=-1]
   */
  renderPlayers(game, activeIdx = -1, deltas = {}) {
    this._lastPlayersArgs = { game, activeIdx };
    const wrap = this.el.players;
    wrap.classList.toggle('compact', game.players.length > 8);
    wrap.classList.toggle('has-active', activeIdx >= 0);
    wrap.classList.add('rank-board');
    const expanded = new Set(
      [...wrap.querySelectorAll('.player-card.expanded')].map((el) => el.dataset.pid),
    );
    wrap.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'rank-board-head';
    head.innerHTML = `
      <div class="rank-board-title">${tr('ui.hud.tycoonBoard')}</div>
      <div class="rank-board-sub">${tr('ui.hud.netWorthClickToExpand')}</div>`;
    wrap.appendChild(head);

    const ranked = [...game.players].sort((a, b) => {
      if (a.bankrupt !== b.bankrupt) return a.bankrupt ? 1 : -1;
      return game.netWorth(b) - game.netWorth(a);
    });

    const totalWorth = ranked.reduce((s, pl) => s + game.netWorth(pl), 0);

    const alertStrip = document.getElementById('alert-strip');
    if (alertStrip) {
      const activeP = activeIdx >= 0 ? game.players[activeIdx] : null;
      if (activeP && !activeP.bankrupt) {
        const staminaLow = (activeP.stamina || 0) < STAMINA_DICE;
        const moneyLow = activeP.money < ttc(100);
        if (staminaLow || moneyLow) {
          alertStrip.classList.remove('hidden');
          const parts = [];
          if (staminaLow) parts.push(tr('ui.hud.lowStamina', { v: activeP.stamina || 0, STAMINA_MAX }));
          if (moneyLow) parts.push(tr('ui.hud.lowCash', { money: formatMoney(activeP.money) }));
          alertStrip.textContent = `⚠️ ${activeP.name}: ${parts.join(' · ')}`;
        } else {
          alertStrip.classList.add('hidden');
        }
      } else {
        alertStrip.classList.add('hidden');
      }
    }

    ranked.forEach((p, idx) => {
      const rank = idx + 1;
      const worth = game.netWorth(p);
      const delta = deltas[p.id] || 0;
      const wealthPercent = totalWorth > 0 ? Math.min(100, Math.round((worth / totalWorth) * 100)) : 0;
      const isCritical = !p.bankrupt && (p.money < ttc(100) || (p.stamina || 0) < STAMINA_DICE);
      const isDanger = !p.bankrupt && p.debt > 0 && p.money < p.debt;
      const div = document.createElement('div');
      div.dataset.pid = String(p.id);
      div.className = 'player-card rank-row'
        + (p.id === activeIdx ? ' active' : '')
        + (p.bankrupt ? ' bankrupt' : '')
        + (isCritical ? ' critical' : '')
        + (isDanger ? ' danger' : '')
        + (expanded.has(String(p.id)) ? ' expanded' : '')
        + (rank <= 3 && !p.bankrupt ? ` top-${rank}` : '');
      const owned = game.playerProperties(p.id);
      const props = owned.length;
      const houses = owned.reduce((s, i) => s + game.houses[i], 0);
      const mortCount = owned.filter((i) => game.mortgaged?.has?.(i)).length;
      const tiles = game.tiles || TILES;
      const groups = gameGroups(game);
      const propsHtml = owned.length
        ? owned.map((i) => {
          const t = tiles[i] || {};
          const grp = t.type === 'property' ? groups[t.color] : null;
          const mort = game.mortgaged?.has?.(i);
          const h = game.houses[i] || 0;
          const icon = t.type === 'railroad' ? '🚄' : t.type === 'utility' ? '⚡' : '';
          return `<span class="pprop-chip${mort ? ' is-mortgaged' : ''}" title="${t.name || ''}${mort ? ` · ${tr('common.mortgaged')}` : ''}">`
            + `<i style="background:${grp?.css || '#8090a8'}"></i>${icon}${t.name || ''}${h > 0 ? `<b>${h >= 5 ? '🏙️' : `Lv${h}`}</b>` : ''}${mort ? '<b class="pprop-mort">🔒</b>' : ''}</span>`;
        }).join('')
        : `<span class="phand-empty">${tr('ui.hud.noPropertiesYet')}</span>`;
      const items = p.items || {};
      const itemEntries = Object.entries(items).filter(([, n]) => n > 0);
      const itemCount = itemEntries.reduce((a, [, b]) => a + b, 0);
      const handHtml = itemEntries.length
        ? itemEntries.map(([k, n]) => {
          const meta = ITEMS[k] || { icon: '🃏', name: k };
          return `<span class="phand-chip" data-item="${k}" title="${meta.name}×${n}">${meta.icon}${n > 1 ? `<b>×${n}</b>` : ''}</span>`;
        }).join('')
        : `<span class="phand-empty">${tr('ui.hud.noCards')}</span>`;
      const deltaHtml = delta !== 0
        ? `<span class="money-delta ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : ''}${formatMoney(delta)}</span>`
        : '';
      const shortTotal = Object.values(p.shorts || {}).reduce((s, v) => s + (v || 0), 0);
      const companyCount = p.company ? 1 : 0;
      const companyTitle = p.company
        ? `${(gameGroups(game)[p.company.industry]?.name) || tr('common.company')} Lv${p.company.level}`
        : tr('common.company');
      div.style.setProperty('--player-color', PLAYER_COLORS_CSS[p.id]);
      const statusPills = [];
      if (!p.bankrupt) {
        if ((p.items?.rentFree || 0) > 0) {
          statusPills.push(`<span class="pstatus-pill is-shield" title="${escHtml(tr('ui.hud.status.rentFreeTip'))}">🛡️ ${tr('ui.hud.status.rentFree')}${p.items.rentFree > 1 ? `×${p.items.rentFree}` : ''}</span>`);
        }
        if (p.hedgeRent) {
          statusPills.push(`<span class="pstatus-pill is-buff" title="${escHtml(tr('ui.hud.status.hedgeTip'))}">☂️ ${tr('ui.hud.status.hedge')}</span>`);
        }
        if (p.rushBuild) {
          statusPills.push(`<span class="pstatus-pill is-buff" title="${escHtml(tr('ui.hud.status.rushTip'))}">⚡ ${tr('ui.hud.status.rush')}</span>`);
        }
        if (p.doubleGo) {
          statusPills.push(`<span class="pstatus-pill is-buff" title="${escHtml(tr('ui.hud.status.doubleGoTip'))}">🏦 ${tr('ui.hud.status.doubleGo')}</span>`);
        }
        if (p.reverseWalk) {
          statusPills.push(`<span class="pstatus-pill is-warn" title="${escHtml(tr('ui.hud.status.reverseTip'))}">🔄 ${tr('ui.hud.status.reverse')}</span>`);
        }
        if ((p.noBuildTurns || 0) > 0) {
          statusPills.push(`<span class="pstatus-pill is-debuff" title="${escHtml(tr('ui.hud.status.freezeTip', { n: p.noBuildTurns }))}">🛑 ${tr('ui.hud.status.freeze')}${p.noBuildTurns > 1 ? `×${p.noBuildTurns}` : ''}</span>`);
        }
        if ((p.skipTurns || 0) > 0) {
          statusPills.push(`<span class="pstatus-pill is-debuff" title="${escHtml(tr('ui.hud.status.skipTip', { n: p.skipTurns }))}">😴 ${tr('ui.hud.status.skip')}${p.skipTurns > 1 ? `×${p.skipTurns}` : ''}</span>`);
        }
      }
      const statusRowHtml = statusPills.length ? `<div class="pstatus-row">${statusPills.join('')}</div>` : '';

      div.innerHTML = `
        <div class="rank-main">
          <div class="pname">
            <span class="dot" style="background:${PLAYER_COLORS_CSS[p.id]}"></span>
            <span class="pname-text">${escHtml(p.name)}</span>
            ${p.isAI ? '<span class="ai-badge">AI</span>' : ''}
            ${shortTotal > 0 ? `<span class="short-badge">📉${shortTotal}</span>` : ''}
            ${p.inJail ? `<span class="status-flag" title="${escHtml(tr('ui.hud.jail'))}">⚖️</span>` : ''}
            ${p.bankrupt ? `<span class="status-flag" title="${escHtml(tr('ui.hud.bankrupt'))}">💀</span>` : ''}
            <button class="ledger-btn" data-ledger="${p.id}" title="${tr('ui.hud.ledger')}">📋</button>
          </div>
          <div class="pworth">
            <span class="pworth-val">${formatMoney(worth)}</span>${deltaHtml}${p.debt > 0 ? `<small class="debt">${tr('common.debt')} ${formatMoney(p.debt)}</small>` : ''}
            <div class="wealth-bar" style="width:${wealthPercent}%"></div>
          </div>
          <div class="pmeta">
            <span class="pmeta-item" title="${tr('ui.hud.cash')}">💵 ${formatMoney(p.money)}</span>
            <span class="pmeta-sep">·</span>
            <span class="pmeta-item" title="${tr('ui.hud.propertiesOwned')}">🏠 ${props}${mortCount ? ` <small class="mort-count" title="${tr('common.mortgaged')}">🔒${mortCount}</small>` : ''}</span>
            <span class="pmeta-sep">·</span>
            <span class="pmeta-item" title="${companyTitle}">🏢 ${companyCount}</span>
            <span class="pmeta-sep">·</span>
            <span class="pmeta-item" title="${tr('hand.aria')}">🃏 ${itemCount}</span>
            ${p.jailCards ? `<span class="pmeta-sep">·</span><span class="pmeta-item" title="${escHtml(tr('ui.hud.bail'))}">🔑${p.jailCards}</span>` : ''}
          </div>
          ${statusRowHtml}
          <div class="phand">${handHtml}</div>
          <div class="pprops" aria-label="${tr('ui.hud.propertiesOwned')}"><span class="pprops-title" style="color:${PLAYER_COLORS_CSS[p.id]}">🚩 ${tr('ui.hud.propertiesOwned')}</span>${propsHtml}</div>
        </div>`;
      div.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        div.classList.toggle('expanded');
      });
      div.querySelector('.ledger-btn').onclick = (e) => {
        e.stopPropagation();
        this.openLedger(p, game);
      };
      wrap.appendChild(div);
    });
  }

  openLedger(player, game) {
    if (this.modalOpen || this.pickOpen) return;
    const entries = player.ledger || [];
    const recent = entries.slice(-50).reverse();
    const rows = recent.length
      ? recent.map(e => {
        const cls = e.amount >= 0 ? 'good' : 'bad';
        const sign = e.amount >= 0 ? '+' : '';
        return `<div class="panel-row">
          <span class="grow">T${e.turn || '?'} ${e.reason}</span>
          <span class="${cls}" style="min-width:100px;text-align:right">${sign}${formatMoney(e.amount)}</span>
          <span class="muted" style="min-width:110px;text-align:right">${tr('ui.hud.bal')} ${formatMoney(e.balance)}</span>
        </div>`;
      }).join('')
      : `<p class="muted">${tr('ui.hud.noTransactionsYet')}</p>`;
    const income = entries.filter(e => e.amount > 0).reduce((s, e) => s + e.amount, 0);
    const expense = entries.filter(e => e.amount < 0).reduce((s, e) => s + e.amount, 0);
    this._openModal(`
      <h2>📋 ${tr('ui.hud.sLedger', { playerName: escHtml(player.name) })} <small style="color:#9ab">${tr('ui.hud.last', { v: Math.min(50, entries.length) })}</small></h2>
      <div class="modal-body" style="max-height:60vh;overflow-y:auto">
        <div style="display:flex;gap:16px;margin-bottom:8px;font-size:13px">
          <span style="color:#6dff9a">📈 ${tr('ui.hud.in')} ${formatMoney(income)}</span>
          <span style="color:#ff8a80">📉 ${tr('ui.hud.out')} ${formatMoney(expense)}</span>
          <span style="color:#f0c75e">💰 ${formatMoney(player.money)}</span>
        </div><hr/>${rows}
      </div>
      <div class="btn-row"><button data-close>${tr('common.close')}</button></div>`);
    this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();
  }

  /**
   * 全场可见：某人打出道具卡（HUD 出牌特效 + 玩家列表高亮）
   * @param {object} player
   * @param {string} item
   * @param {{ silent?: boolean }} [opts]
   */
  showItemCast(player, item, opts = {}) {
    if (!player || !item) return Promise.resolve();
    const meta = ITEMS[item] || { icon: '🃏', name: item };
    // 玩家列表闪一下 + 对应手牌芯片高亮（全员可见）
    const card = this.el.players?.querySelector(`.player-card[data-pid="${player.id}"]`);
    if (card) {
      card.classList.add('cast-flash', 'expanded');
      const chip = card.querySelector(`.phand-chip[data-item="${item}"]`);
      if (chip) chip.classList.add('just-cast');
      setTimeout(() => {
        card.classList.remove('cast-flash');
        chip?.classList.remove('just-cast');
      }, 2400);
    }
    if (!opts.silent) {
      this.toast(`${player.name} ${tr('common.played')} ${meta.icon}${meta.name}`, 1800);
    }
    // skipFx：本地手牌已播过出牌动画时只高亮列表，避免叠两次
    if (opts.skipFx) return Promise.resolve();
    return import('./handUI.js').then(({ handUI }) =>
      handUI.playCastFx(item, null, {
        playerName: player.name,
        playerColor: PLAYER_COLORS_CSS[player.id],
      }),
    ).catch(() => {});
  }

  renderIndustries(game) {
    this._lastIndustriesGame = game;
    const groups = gameGroups(game);
    this.el.industries.innerHTML = Object.entries(game.industry || {})
      .filter(([k]) => k !== 'railroad' && k !== 'utility' && groups[k])
      .map(([k, v]) => {
        const ind = groups[k], st = INDUSTRY_STATES[v] || INDUSTRY_STATES[1];
        return `<span class="ind-chip" style="border-color:${ind.css}66">${ind.icon}${ind.name} ${st.icon}</span>`;
      }).join('');
  }

  setTurnInfo(text) { this.el.turnInfo.textContent = text; }

  /**
   * 绑定游戏日历显示
   * @param {import('../core/gameClock.js').GameClock} clock
   */
  /** Thin stamina bar under each player card (modes that use stamina). */
  renderStaminaBars(game) {
    const cards = this.el.players?.querySelectorAll('.player-card') || [];
    cards.forEach(el => {
      const p = game.players[parseInt(el.dataset.pid, 10)];
      if (!p || p.bankrupt) return;
      let bar = el.querySelector('.stamina-bar');
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'stamina-bar';
        bar.style.cssText = 'height:3px;background:rgba(255,255,255,.1);border-radius:2px;margin-top:3px;overflow:hidden';
        bar.innerHTML = '<div class="stamina-fill" style="height:100%;border-radius:2px;transition:width .3s"></div>';
        el.querySelector('.pmeta')?.after(bar);
      }
      const fill = bar.querySelector('.stamina-fill');
      const ratio = (p.stamina || 0) / STAMINA_MAX;
      fill.style.width = `${ratio * 100}%`;
      fill.style.background = ratio > 0.5 ? '#6dff9a' : ratio > 0.2 ? '#f0c75e' : '#e74c3c';
      bar.title = `${tr('online.stamina')} ${p.stamina || 0}/${STAMINA_MAX}`;
    });
  }

  bindGameClock(clock) {
    this._gameClock = clock;
    const el = this.el.gameClock || document.getElementById('game-clock');
    if (!el || !clock) return;
    this.el.gameClock = el;
    if (!this.el.gameClockText) this.el.gameClockText = document.getElementById('game-clock-text');
    if (!this.el.gameClockSpeed) this.el.gameClockSpeed = document.getElementById('game-clock-speed');
    el.classList.remove('hidden');
    const paint = (fmt) => {
      if (this.el.gameClockText) this.el.gameClockText.textContent = fmt.short || fmt.full;
      if (this.el.gameClockSpeed) {
        this.el.gameClockSpeed.textContent = fmt.speedLabel;
        this.el.gameClockSpeed.classList.toggle('paused', clock.speed === 0);
      }
      el.title = tr('ui.hud.n1FullRoundByAll', { fmtFull: fmt.full });
      el.classList.toggle('market-closed', !fmt.marketOpen);
    };
    this._paintGameClock = () => paint(clock.format());
    paint(clock.format());
    clock.onChange(paint);
    el.onclick = () => {
      const s = clock.cycleSpeed();
      const f = clock.format();
      this.toast(
        s === 0
          ? tr('ui.hud.clockPaused', { fTPlus: f.tPlus, clockWeekdayName: clock.weekdayName, fMarket: f.market })
          : `⏩ ${s}× · ${f.tPlus} ${clock.weekdayName} · ${f.market}`,
        1600,
      );
    };
  }

  setGameClockVisible(on) {
    this.el.gameClock?.classList.toggle('hidden', !on);
  }

  /**
   * @param {object} flags
   * stock 默认 true：任意时刻可看行情；draw 付费抽牌仅自己回合末
   */
  setButtons({
    roll = false, build = false, end = false, bank = false,
    trade = false, company = false, stock = true, draw = false, market = false,
  }) {
    this.el.btnRoll.disabled = !roll;
    this.el.btnBuild.disabled = !build;
    this.el.btnEnd.disabled = !end;
    this.el.btnBank.disabled = !bank;
    this.el.btnTrade.disabled = !trade;
    this.el.btnCompany.disabled = !company;
    if (this.el.btnStock) this.el.btnStock.disabled = !stock;
    if (this.el.btnDraw) this.el.btnDraw.disabled = !draw;
    if (this.el.btnMarket) this.el.btnMarket.disabled = !market;
  }

  setDrawLabel(text) {
    if (this.el.btnDraw) this.el.btnDraw.textContent = text || `🃏 ${tr('common.draw')}`;
  }

  /**
   * Camera mode button label
   * @param {'follow'|'free'|'orbit'|boolean} mode
   */
  setCameraLabel(mode) {
    const m = mode === true ? 'follow' : mode === false ? 'free' : mode;
    this._cameraMode = m;
    const map = {
      follow: `📷 ${tr('ui.hud.follow')}`,
      free: `📷 ${tr('ui.hud.free')}`,
      orbit: `🎥 ${tr('ui.hud.orbit')}`,
    };
    this.el.btnCamera.textContent = map[m] || map.follow;
  }

  waitButton(which) {
    const btn = { roll: this.el.btnRoll, end: this.el.btnEnd }[which];
    return new Promise(res => {
      const h = () => { btn.removeEventListener('click', h); res(); };
      btn.addEventListener('click', h);
    });
  }

  // ---------- 道具栏 & 掷骰动作 ----------
  /** 渲染主动卡牌按钮到道具栏；onUse(item) 由外部执行效果 */
  renderCardBar(player, onUse) {
    const bar = this.el.itemBar;
    if (!player) { bar.innerHTML = ''; return; }
    for (const item of PLAYABLE_ITEMS) {
      const n = player.items[item] || 0;
      if (n <= 0) continue;
      const b = document.createElement('button');
      b.className = 'item-btn';
      b.innerHTML = `${ITEMS[item].icon}<span class="cnt">${n}</span>`;
      b.title = `${ITEMS[item].name}：${ITEMS[item].desc}`;
      b.onclick = async () => {
        await onUse(item);
        const left = player.items[item] || 0;
        if (left <= 0) b.remove();
        else b.querySelector('.cnt').textContent = left;
      };
      bar.appendChild(b);
    }
  }

  /**
   * 渲染道具栏并等待玩家的掷骰动作
   * @returns {Promise<{type:'roll', boost:boolean} | {type:'remote', total:number}>}
   */
  waitRollAction(player, { onUseCard } = {}) {
    return new Promise(resolve => {
      let boost = false;
      const bar = this.el.itemBar;
      bar.innerHTML = '';
      const done = (action) => { bar.innerHTML = ''; this.el.btnRoll.onclick = null; resolve(action); };

      this.el.btnRoll.onclick = () => done({ type: 'roll', boost });

      const mk = (item, onclick) => {
        const n = player.items[item] || 0;
        if (n <= 0) return;
        const b = document.createElement('button');
        b.className = 'item-btn';
        b.innerHTML = `${ITEMS[item].icon}<span class="cnt">${n}</span>`;
        b.title = `${ITEMS[item].name}：${ITEMS[item].desc}`;
        b.onclick = onclick;
        bar.appendChild(b);
        return b;
      };

      mk('remote', async () => {
        const n = await this.askNumber(tr('common.loadedDicePickRoll'), 1, 6);
        if (n != null) done({ type: 'remote', total: n });
      });
      const boostBtn = mk('boost', () => {
        boost = !boost;
        boostBtn.classList.toggle('toggled', boost);
        this.toast(boost
          ? tr('common.turboBoostActive3Steps')
          : tr('common.turboBoostCancelled'));
      });
      for (const item of PLAYABLE_ITEMS) {
        const b = mk(item, async () => {
          await onUseCard?.(item);
          const left = player.items[item] || 0;
          if (left <= 0) b?.remove();
          else b?.querySelector('.cnt') && (b.querySelector('.cnt').textContent = left);
        });
      }
      if ((player.items.rentFree || 0) > 0) {
        const b = document.createElement('button');
        b.className = 'item-btn';
        b.disabled = true;
        b.title = tr('ui.hud.rentShieldPromptsAutomaticallyWhen');
        b.innerHTML = `${ITEMS.rentFree.icon}<span class="cnt">${player.items.rentFree}</span>`;
        bar.appendChild(b);
      }
      const skipBtn = document.createElement('button');
      skipBtn.className = 'item-btn skip-btn';
      skipBtn.title = tr('ui.hud.skipTurnNoRollNo');
      skipBtn.innerHTML = `⏭<span class="cnt">${tr('common.skip')}</span>`;
      skipBtn.onclick = () => done({ type: 'skip' });
      bar.appendChild(skipBtn);
    });
  }

  /**
   * Bảng hiển thị quá trình đổ xúc xắc giành lượt đi trước
   * @param {{
   *   title: string,
   *   subtitle?: string,
   *   players: Array<{ id: number, name: string, isAI?: boolean }>,
   *   contenderIds?: Set<number>,
   *   activeId?: number,
   *   rolls?: Map<number, { d1: number, d2: number, total: number }>,
   *   winnerId?: number,
   *   order?: number[],
   * }} state
   */
  renderFirstTurnOverlay(state) {
    const el = this.el.firstTurnOverlay;
    if (!el) return;
    const {
      title,
      subtitle = '',
      players = [],
      contenderIds = null,
      activeId = -1,
      rolls = new Map(),
      winnerId = -1,
      order = null,
    } = state;

    let topScore = -1;
    for (const p of players) {
      if (contenderIds && !contenderIds.has(p.id)) continue;
      const r = rolls.get(p.id);
      if (r && r.total > topScore) topScore = r.total;
    }

    const displayList = Array.isArray(order) && order.length === players.length
      ? order.map(id => players.find(p => p.id === id)).filter(Boolean)
      : players;

    const cards = displayList.map((p, idx) => {
      const r = rolls.get(p.id);
      const isWinner = winnerId === p.id;
      const isActive = activeId === p.id;
      const isContender = !contenderIds || contenderIds.has(p.id);
      const isLeader = !isWinner && r && topScore > 0 && r.total === topScore && isContender;
      const color = PLAYER_COLORS_CSS[p.id % PLAYER_COLORS_CSS.length] || '#ffd26a';
      const rankBadge = order ? `<span class="ft-rank">#${idx + 1}</span>` : '';
      let scoreHtml;
      if (r) {
        scoreHtml = `<span class="ft-dice">${r.d1} + ${r.d2}</span><strong class="ft-total">${r.total}</strong>`;
      } else if (isActive) {
        scoreHtml = `<span class="ft-rolling">🎲</span>`;
      } else {
        scoreHtml = `<span class="ft-wait">…</span>`;
      }
      const cls = [
        'ft-card',
        isActive ? 'is-active' : '',
        isWinner ? 'is-winner' : '',
        isLeader ? 'is-leader' : '',
        !isContender && !order ? 'is-out' : '',
      ].filter(Boolean).join(' ');
      return `<div class="${cls}">
        <div class="ft-head">
          ${rankBadge}
          <i class="ft-dot" style="background:${color}"></i>
          <span class="ft-name">${escHtml(p.name)}</span>
          ${isWinner ? '<span class="ft-crown">👑</span>' : ''}
        </div>
        <div class="ft-score">${scoreHtml}</div>
      </div>`;
    }).join('');

    el.innerHTML = `
      <div class="ft-box">
        <div class="ft-title">${title}</div>
        ${subtitle ? `<div class="ft-sub">${subtitle}</div>` : ''}
        <div class="ft-grid">${cards}</div>
      </div>`;
    el.classList.remove('hidden');
  }

  hideFirstTurnOverlay() {
    const el = this.el.firstTurnOverlay;
    if (!el) return;
    el.classList.add('hidden');
    el.innerHTML = '';
  }
}
