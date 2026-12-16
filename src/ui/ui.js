// DOM UI: Start screen, HUD, industry bar, bank/invest/company/settings panels, chat, items, modals
import {
  TILES, INDUSTRIES, INDUSTRY_STATES, ITEMS, PLAYABLE_ITEMS, JAIL_FINE,
  COMPANY_FOUND_COST, COMPANY_MAX_LEVEL, companyUpgradeCost,
  STOCK_INDUSTRIES, MAX_SHARES_PER_IND, COMPANY_IPO_MIN_LEVEL, SHARE_PLEDGE_LOAN,
  LIVING_RENT_FREE_SEC, LIVING_RENT_MAX, calcLivingRentAmount,
  formatMoney, ttc, CURRENCY_SYMBOL, CURRENCY_NAME, GO_SALARY, RAILROAD_RENTS,
  ITEM_MARKET_BASE, STAMINA_DICE, STAMINA_MAX,
} from '../data/tiles.js';
import { PLAYER_COLORS_CSS, MAX_PLAYERS, TOKEN_NAMES } from '../three/world.js';
import { listMaps, getMap, DEFAULT_MAP_ID, GAME_MODES } from '../maps/registry.js';
import { setActiveCurrency } from '../data/currency.js';
import { L, getLang } from '../i18n/index.js';

const $ = (s) => document.querySelector(s);
const ownable = (t) => ['property', 'railroad', 'utility'].includes(t.type);
const gameTiles = (game) => game?.tiles || TILES;
const gameGroups = (game) => game?.groups || INDUSTRIES;

export class UI {
  constructor() {
    this.el = {
      players: $('#players'), actions: $('#actions'), turnInfo: $('#turn-info'),
      roundTimer: $('#round-timer-badge'),
      rentMeter: $('#rent-meter'), rentMeterText: $('#rent-meter-text'),
      btnRoll: $('#btn-roll'), btnBuild: $('#btn-build'), btnEnd: $('#btn-end'),
      btnBank: $('#btn-bank'), btnTrade: $('#btn-trade'), btnCompany: $('#btn-company'),
      btnStock: $('#btn-stock'), btnDraw: $('#btn-draw'),
      btnMarket: $('#btn-market'),
      btnCamera: $('#btn-camera'), btnSettings: $('#btn-settings'),
      itemBar: $('#item-bar'), industries: $('#industries'),
      log: $('#log'), logWrap: $('#log-wrap'), danmaku: $('#danmaku-layer'),
      chatDanmaku: $('#chat-danmaku-layer'),
      chatWrap: $('#chat-wrap'), chatLog: $('#chat-log'), chatInput: $('#chat-input'), chatSend: $('#chat-send'),
      modal: $('#modal'), modalBox: $('#modal-box'),
      toast: $('#toast'), tileInfo: $('#tile-info'),
      holoHud: $('#holo-hud'),
      startScreen: $('#start-screen'), playerSetup: $('#player-setup'),
      countLabel: $('#player-count-label'),
      gameClock: $('#game-clock'), gameClockText: $('#game-clock-text'),
      gameClockSpeed: $('#game-clock-speed'),
      rightPanel: $('#right-panel'),
    };
    this._rentTimer = null;
    this._rentT0 = 0;
    this.el.chatSend.onclick = () => this._sendChat();
    this.el.chatInput.onkeydown = (e) => { if (e.key === 'Enter') this._sendChat(); };
  }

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
        text.textContent = L(
          `Suy nghĩ ${sec.toFixed(1)}s · Có BĐS · Miễn tiền thuê`,
          `Thinking ${sec.toFixed(1)}s · Owns Property · Rent Waived`,
        );
        meter.classList.remove('warn', 'hot');
      } else if (freeLeft > 0) {
        text.textContent = L(
          `Suy nghĩ ${sec.toFixed(1)}s · Miễn phí còn ${freeLeft.toFixed(1)}s · Dự tính ${formatMoney(0)}`,
          `Thinking ${sec.toFixed(1)}s · Free ${freeLeft.toFixed(1)}s left · Est. ${formatMoney(0)}`,
        );
        meter.classList.remove('warn', 'hot');
      } else {
        const cap = rent >= LIVING_RENT_MAX;
        text.textContent = L(
          `Suy nghĩ ${sec.toFixed(1)}s · Dự tính thuê ${formatMoney(rent)}${cap ? ' (Tối đa)' : ''} · Trần ${formatMoney(LIVING_RENT_MAX)}`,
          `Thinking ${sec.toFixed(1)}s · Est. rent ${formatMoney(rent)}${cap ? ' (Max)' : ''} · Cap ${formatMoney(LIVING_RENT_MAX)}`,
        );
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

  _sendChat() {
    const text = this.el.chatInput.value.trim();
    if (!text) return;
    this.el.chatInput.value = '';
    this.onChatSend?.(text);
  }

  // ---------- Start Screen ----------
  showStart() {
    return new Promise((resolve) => {
      // Auto-enter online flow when opened via invite link (?room=XXXX)
      try {
        const roomParam = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
        if (roomParam && /^[A-Z0-9]{4}$/.test(roomParam)) {
          this.el.startScreen.classList.add('hidden');
          resolve({ online: true });
          return;
        }
      } catch { /* */ }

      // Show "Continue" when save exists
      let saveInfo = null;
      try {
        const raw = localStorage.getItem('df_save_v1');
        if (raw) {
          const s = JSON.parse(raw);
          const alive = s.state.players.filter(p => !p.bankrupt).length;
          saveInfo = { total: s.state.players.length, alive, turn: s.state.turn, at: s.at };
        }
      } catch {}
      const continueWrap = $('#continue-game');
      const renderSaveInfo = () => {
        if (saveInfo && continueWrap) {
          continueWrap.classList.remove('hidden');
          const loc = getLang() === 'en' ? 'en-US' : 'vi-VN';
          const dt = new Date(saveInfo.at).toLocaleString(loc, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
          $('#continue-info').textContent = L(
            `${saveInfo.total} người · Còn sống ${saveInfo.alive} · Lượt ${saveInfo.turn} · ${dt}`,
            `${saveInfo.total} players · ${saveInfo.alive} alive · Turn ${saveInfo.turn} · ${dt}`,
          );
        }
      };
      if (saveInfo && continueWrap) {
        renderSaveInfo();
        $('#btn-continue').onclick = () => {
          this._refreshStart = null;
          this.el.startScreen.classList.add('hidden');
          resolve({ continue: true });
        };
        $('#btn-delete-save').onclick = () => {
          if (!window.confirm(L('Xóa bản lưu ván trước? Không thể khôi phục lại.', 'Delete the saved game? This cannot be undone.'))) return;
          localStorage.removeItem('df_save_v1');
          saveInfo = null;
          continueWrap.classList.add('hidden');
        };
      }

      let count = 4;
      let selectedMapId = DEFAULT_MAP_ID;
      let selectedMode = 'party';
      setActiveCurrency(getMap(selectedMapId)?.currency);
      const defaultNameFor = (i) => L(`Người chơi ${i + 1}`, `Player ${i + 1}`);
      const isAutoDefault = (v, i) => !v || v === `Người chơi ${i + 1}` || v === `Player ${i + 1}` || v === `玩家${i + 1}`;
      const defaults = Array.from({ length: MAX_PLAYERS }, (_, i) => defaultNameFor(i));
      const aiFlags = Array.from({ length: MAX_PLAYERS }, (_, i) => i !== 0);
      const snapshot = () => {
        this.el.playerSetup.querySelectorAll('input').forEach((inp, i) => { defaults[i] = inp.value; });
        this.el.playerSetup.querySelectorAll('select').forEach((s, i) => { aiFlags[i] = s.value === 'ai'; });
      };

      const renderMapPicker = () => {
        const mp = $('#map-picker');
        if (!mp) return;
        const maps = listMaps();
        mp.innerHTML = maps.map((m) => `
          <button type="button" class="map-card${m.id === selectedMapId ? ' active' : ''}" data-map-id="${m.id}">
            <span class="map-card-flag">${m.flag || '🗺️'}</span>
            <span class="map-card-meta">
              <div class="map-card-name">${m.name}</div>
              <div class="map-card-desc">${m.desc || ''}</div>
            </span>
          </button>`).join('');
        mp.querySelectorAll('[data-map-id]').forEach((b) => {
          b.onclick = () => {
            selectedMapId = b.dataset.mapId;
            setActiveCurrency(getMap(selectedMapId)?.currency);
            renderMapPicker();
          };
        });
      };

      const renderModePicker = () => {
        const md = $('#mode-picker');
        if (!md) return;
        const modes = [
          {
            id: 'party',
            icon: '🎉',
            title: L('Party Mode — Chơi nhanh', 'Party Mode — Quick Fun'),
            sub: L('Đấu giá đất · Không chứng khoán/thể lực · 45s/lượt', 'Auctions · No stocks/stamina · 45s/turn'),
          },
          {
            id: 'tycoon',
            icon: '💼',
            title: L('Tycoon Mode — Nâng cao', 'Tycoon Mode — Full Economy'),
            sub: L('Chứng khoán IPO · Công ty · Thể lực · 60s/lượt', 'IPO Stocks · Companies · Stamina · 60s/turn'),
          },
        ];
        md.innerHTML = modes.map((m) => `
          <button type="button" class="mode-card${m.id === selectedMode ? ' active' : ''}" data-mode-id="${m.id}">
            <div class="mode-card-title">${m.icon} ${m.title}</div>
            <div class="mode-card-sub">${m.sub}</div>
          </button>`).join('');
        md.querySelectorAll('[data-mode-id]').forEach((b) => {
          b.onclick = () => {
            selectedMode = b.dataset.modeId;
            renderModePicker();
          };
        });
      };

      // Quick player count chips: 2-8 primary, plus 12/16 optional (+/- supports up to MAX_PLAYERS)
      const PRIMARY_COUNTS = [2, 3, 4, 6, 8];
      const EXTRA_COUNTS = [12, 16];
      const qc = $('#quick-count');
      const renderQuickChips = () => {
        if (!qc) return;
        qc.innerHTML = '';
        for (const n of [...PRIMARY_COUNTS, ...EXTRA_COUNTS]) {
          const b = document.createElement('button');
          b.type = 'button';
          const isPrimary = PRIMARY_COUNTS.includes(n);
          b.className = `qc-chip${isPrimary ? ' qc-primary' : ' qc-extra'}${count === n ? ' active' : ''}`;
          b.textContent = L(`${n} người`, `${n}P`);
          if (!isPrimary) b.style.opacity = count === n ? '1' : '0.72';
          if (count === n) {
            b.style.borderColor = 'var(--gold)';
            b.style.color = 'var(--gold)';
          }
          b.onclick = () => { snapshot(); count = n; render(); };
          qc.appendChild(b);
        }
      };

      const render = (syncDefaultNames = false) => {
        renderSaveInfo();
        renderMapPicker();
        renderModePicker();
        renderQuickChips();
        this.el.countLabel.textContent = L(`${count} người chơi`, `${count} Players`);
        this.el.countLabel.style.color = count > 8 ? 'var(--gold)' : '';
        this.el.playerSetup.innerHTML = '';
        const tokenIcons = ['🛵', '🏎️', '👒', '🐉', '🚄', '✈️', '🤖', '🐕'];
        for (let i = 0; i < count; i++) {
          if (syncDefaultNames && isAutoDefault(defaults[i], i)) {
            defaults[i] = defaultNameFor(i);
          }
          const tName = i < 8 ? (TOKEN_NAMES[i] || '') : '';
          const tBadge = i < 8 && tName
            ? `<span class="setup-token-badge" title="${tName}">${tokenIcons[i] || '🎲'} ${tName}</span>`
            : '';
          const row = document.createElement('div');
          row.className = 'setup-player';
          row.innerHTML = `
            <span class="dot" style="background:${PLAYER_COLORS_CSS[i]}"></span>
            <input maxlength="12" value="${defaults[i]}" data-i="${i}" />
            ${tBadge}
            <select data-i="${i}">
              <option value="human" ${aiFlags[i] ? '' : 'selected'}>🧑 ${L('Người', 'Human')}</option>
              <option value="ai" ${aiFlags[i] ? 'selected' : ''}>🤖 AI</option>
            </select>`;
          this.el.playerSetup.appendChild(row);
        }
      };
      this._refreshStart = () => {
        if (this.el.startScreen?.classList.contains('hidden')) return;
        snapshot();
        render(true);
      };
      render();
      $('#btn-add-player').onclick = () => { if (count < MAX_PLAYERS) { snapshot(); count++; render(); } };
      $('#btn-remove-player').onclick = () => { if (count > 2) { snapshot(); count--; render(); } };
      $('#btn-start').onclick = () => {
        const rows = [...this.el.playerSetup.querySelectorAll('.setup-player')];
        const names = rows.map((row, i) => {
          const inp = row.querySelector('input');
          return (inp?.value || '').trim() || defaultNameFor(i);
        });
        const ais = rows.map((row) => row.querySelector('select')?.value === 'ai');
        if (ais.every((a) => a)) {
          this.toast?.(L('Toàn bộ AI · Chế độ tự động xem trận đấu', 'All AI · Auto-spectate match'), 2000);
        }
        this._refreshStart = null;
        this.el.startScreen.classList.add('hidden');
        resolve({
          configs: names.map((name, i) => ({ name, isAI: !!ais[i] })),
          mapId: selectedMapId,
          mode: selectedMode,
        });
      };
      const onlineBtn = $('#btn-online');
      if (onlineBtn) onlineBtn.onclick = () => {
        this._refreshStart = null;
        this.el.startScreen.classList.add('hidden');
        resolve({ online: true });
      };
    });
  }

  refreshLanguage() {
    this._refreshStart?.();
    if (this._lastPlayersArgs) {
      this.renderPlayers(this._lastPlayersArgs.game, this._lastPlayersArgs.activeIdx);
    }
    if (this._lastIndustriesGame) {
      this.renderIndustries(this._lastIndustriesGame);
    }
    this._paintGameClock?.();
    if (this._cameraMode) {
      this.setCameraLabel(this._cameraMode);
    }
    this._stockUi?.refresh?.();
    this._investUi?.refresh?.();
  }

  enterGame() {
    for (const k of ['players', 'actions', 'logWrap', 'chatWrap', 'chatDanmaku', 'industries', 'gameClock', 'rightPanel']) {
      this.el[k]?.classList.remove('hidden');
    }
  }

  /** Toggle HUD elements based on GameMode (Party Mode hides Tycoon-only systems) */
  applyGameMode(mode) {
    const isParty = mode && mode.enableStocks === false;
    const toggle = (el, hide) => { if (el) el.classList.toggle('hidden', !!hide); };
    toggle(this.el.btnStock, isParty);
    toggle(this.el.btnCompany, isParty);
    toggle(this.el.btnTrade, isParty);
    toggle(this.el.btnMarket, isParty);
    toggle(this.el.industries, isParty);
    toggle(this.el.gameClock, isParty);
    if (isParty) this.stopRentMeter();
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
    wrap.classList.add('rank-board');
    const expanded = new Set(
      [...wrap.querySelectorAll('.player-card.expanded')].map((el) => el.dataset.pid),
    );
    wrap.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'rank-board-head';
    head.innerHTML = `
      <div class="rank-board-title">${L('Bảng Tỷ Phú', 'Tycoon Board')}</div>
      <div class="rank-board-sub">${L('Xếp hạng tài sản · Nhấn xem bài', 'Net worth · Click to expand')}</div>`;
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
          if (staminaLow) parts.push(L(`Thiếu thể lực (${activeP.stamina || 0}/${STAMINA_MAX})`, `Low stamina (${activeP.stamina || 0}/${STAMINA_MAX})`));
          if (moneyLow) parts.push(L(`Thiếu tiền mặt (${formatMoney(activeP.money)})`, `Low cash (${formatMoney(activeP.money)})`));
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
      const props = game.playerProperties(p.id).length;
      const houses = game.playerProperties(p.id).reduce((s, i) => s + game.houses[i], 0);
      const items = p.items || {};
      const itemEntries = Object.entries(items).filter(([, n]) => n > 0);
      const itemCount = itemEntries.reduce((a, [, b]) => a + b, 0);
      const handHtml = itemEntries.length
        ? itemEntries.map(([k, n]) => {
          const meta = ITEMS[k] || { icon: '🃏', name: k };
          return `<span class="phand-chip" data-item="${k}" title="${meta.name}×${n}">${meta.icon}${n > 1 ? `<b>×${n}</b>` : ''}</span>`;
        }).join('')
        : `<span class="phand-empty">${L('Không có bài', 'No cards')}</span>`;
      const rankIcon = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `${rank}`;
      const deltaHtml = delta !== 0
        ? `<span class="money-delta ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : ''}${formatMoney(delta)}</span>`
        : '';
      const shortTotal = Object.values(p.shorts || {}).reduce((s, v) => s + (v || 0), 0);
      div.innerHTML = `
        <div class="rank-badge" aria-label="${L(`Hạng ${rank}`, `Rank ${rank}`)}">${rankIcon}</div>
        <div class="rank-main">
          <div class="pname">
            <span class="dot" style="background:${PLAYER_COLORS_CSS[p.id]}"></span>
            <span>${p.name}</span>
            ${p.isAI ? '<span class="ai-badge">AI</span>' : ''}
            ${shortTotal > 0 ? `<span class="short-badge">📉${L('Khống', 'Short')}${shortTotal}</span>` : ''}
            <button class="ledger-btn" data-ledger="${p.id}" title="${L('Sổ thu chi', 'Ledger')}">📋</button>
          </div>
          <div class="pworth">${formatMoney(worth)}<div class="wealth-bar" style="width:${wealthPercent}%"></div></div>
          <div class="pmoney">${L('Tiền', 'Cash')} ${formatMoney(p.money)}${p.debt > 0 ? ` <small class="debt">${L('Nợ', 'Debt')} ${formatMoney(p.debt)}</small>` : ''}${deltaHtml}</div>
          <div class="pmeta">
            <span>🏢 ${props}</span><span>🏬 ${houses}</span>
            ${p.company ? `<span>${(gameGroups(game)[p.company.industry]?.icon) || '🏢'}Lv${p.company.level}</span>` : ''}
            ${itemCount ? `<span>🎒${itemCount}</span>` : ''}
            ${p.jailCards ? `<span>🃏×${p.jailCards}</span>` : ''}
            ${(p.skipTurns || 0) > 0 ? '<span>😴</span>' : ''}
          </div>
          <div class="phand">${handHtml}</div>
          ${itemCount ? `<div class="pexpand-hint">${L('Di chuột / Nhấn để xem bài', 'Hover / Click to view cards')}</div>` : ''}
        </div>
        ${p.inJail ? '<span class="jail-flag">⚖️</span>' : ''}
        ${p.bankrupt ? '<span class="jail-flag">💀</span>' : ''}`;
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
    const entries = player.ledger || [];
    const recent = entries.slice(-50).reverse();
    const rows = recent.length
      ? recent.map(e => {
        const cls = e.amount >= 0 ? 'good' : 'bad';
        const sign = e.amount >= 0 ? '+' : '';
        return `<div class="panel-row">
          <span class="grow">T${e.turn || '?'} ${e.reason}</span>
          <span class="${cls}" style="min-width:100px;text-align:right">${sign}${formatMoney(e.amount)}</span>
          <span class="muted" style="min-width:110px;text-align:right">${L('Số dư', 'Bal')} ${formatMoney(e.balance)}</span>
        </div>`;
      }).join('')
      : `<p class="muted">${L('Chưa có giao dịch', 'No transactions yet')}</p>`;
    const income = entries.filter(e => e.amount > 0).reduce((s, e) => s + e.amount, 0);
    const expense = entries.filter(e => e.amount < 0).reduce((s, e) => s + e.amount, 0);
    this._openModal(`
      <h2>📋 ${L(`Sổ thu chi của ${player.name}`, `${player.name}'s Ledger`)} <small style="color:#9ab">${L(`${Math.min(50, entries.length)} gần nhất`, `Last ${Math.min(50, entries.length)}`)}</small></h2>
      <div class="modal-body" style="max-height:60vh;overflow-y:auto">
        <div style="display:flex;gap:16px;margin-bottom:8px;font-size:13px">
          <span style="color:#6dff9a">📈 ${L('Thu', 'In')} ${formatMoney(income)}</span>
          <span style="color:#ff8a80">📉 ${L('Chi', 'Out')} ${formatMoney(expense)}</span>
          <span style="color:#f0c75e">💰 ${formatMoney(player.money)}</span>
        </div><hr/>${rows}
      </div>
      <div class="btn-row"><button data-close>${L('Đóng', 'Close')}</button></div>`);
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
      this.toast(`${player.name} ${L('đã dùng', 'played')} ${meta.icon}${meta.name}`, 1800);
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
      el.title = L(
        `${fmt.full}\nMỗi vòng tất cả người chơi đi xong = +1 ngày\nT2–T6 Mở cửa · T7–CN Nghỉ (không giao dịch cổ phiếu)\nT+ chỉ tính ngày giao dịch; nhấn để đổi tốc độ đồng hồ`,
        `${fmt.full}\n1 full round by all players = +1 day\nMon–Fri Open · Sat–Sun Closed (no stock trading)\nT+ counts trading days only; click to cycle speed`,
      );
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
          ? L(`⏸️ Đồng hồ tạm dừng · ${f.tPlus} ${clock.weekdayName} · ${f.market}`, `⏸️ Clock paused · ${f.tPlus} ${clock.weekdayName} · ${f.market}`)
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
    trade = false, company = false, stock = true, draw = false,
  }) {
    this.el.btnRoll.disabled = !roll;
    this.el.btnBuild.disabled = !build;
    this.el.btnEnd.disabled = !end;
    this.el.btnBank.disabled = !bank;
    this.el.btnTrade.disabled = !trade;
    this.el.btnCompany.disabled = !company;
    if (this.el.btnStock) this.el.btnStock.disabled = !stock;
    if (this.el.btnDraw) this.el.btnDraw.disabled = !draw;
  }

  setDrawLabel(text) {
    if (this.el.btnDraw) this.el.btnDraw.textContent = text || `🃏 ${L('Rút bài', 'Draw')}`;
  }

  /**
   * Camera mode button label
   * @param {'follow'|'free'|'orbit'|boolean} mode
   */
  setCameraLabel(mode) {
    const m = mode === true ? 'follow' : mode === false ? 'free' : mode;
    this._cameraMode = m;
    const map = {
      follow: `📷 ${L('Theo dõi', 'Follow')}`,
      free: `📷 ${L('Tự do', 'Free')}`,
      orbit: `🎥 ${L('Quay toàn cảnh', 'Orbit')}`,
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
        const n = await this.askNumber(L('🎯 Xúc xắc điều khiển: Chọn số điểm', '🎯 Loaded Dice: Pick Roll'), 1, 6);
        if (n != null) done({ type: 'remote', total: n });
      });
      const boostBtn = mk('boost', () => {
        boost = !boost;
        boostBtn.classList.toggle('toggled', boost);
        this.toast(boost
          ? L('🚀 Đã kích hoạt Thẻ Tăng tốc: lượt này +3 bước', '🚀 Turbo Boost active: +3 steps this roll')
          : L('Đã hủy Thẻ Tăng tốc', 'Turbo Boost cancelled'));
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
        b.title = L('Thẻ Miễn thuê: tự động hỏi khi đi vào đất đối thủ', 'Rent Shield: prompts automatically when landing on rival property');
        b.innerHTML = `${ITEMS.rentFree.icon}<span class="cnt">${player.items.rentFree}</span>`;
        bar.appendChild(b);
      }
      const skipBtn = document.createElement('button');
      skipBtn.className = 'item-btn skip-btn';
      skipBtn.title = L('Bỏ qua lượt: không tung xúc xắc, không tốn phí, không di chuyển', 'Skip turn: no roll, no cost, no movement');
      skipBtn.innerHTML = `⏭<span class="cnt">${L('Bỏ qua', 'Skip')}</span>`;
      skipBtn.onclick = () => done({ type: 'skip' });
      bar.appendChild(skipBtn);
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

  // ---------- 日志 / 聊天 / 提示 ----------
  /**
   * 绑定 3D 世界（场景弹幕 / 生活区）
   * @param {import('../three/world.js').World} world
   */
  bindWorld(world) {
    this.world = world;
  }

  log(html, cls = '') {
    // 右上角迷你历史（可滚）
    if (this.el.log) {
      const div = document.createElement('div');
      if (cls) div.className = cls;
      div.innerHTML = html;
      this.el.log.appendChild(div);
      this.el.log.scrollTop = this.el.log.scrollHeight;
      while (this.el.log.children.length > 80) this.el.log.firstChild.remove();
    }
    // 场景内 3D 弹幕（不再用左侧 2D 弹幕）
    this._spawnDanmaku(html, cls);
  }

  /** 操作日志 → 棋盘上空 3D 弹幕 */
  _spawnDanmaku(html, cls = '') {
    if (this.world?.spawnWorldDanmaku) {
      this.world.spawnWorldDanmaku(html, cls);
      return;
    }
    // 无 3D 世界时兜底：仍不使用左侧层，只写历史
  }

  chatAdd({ from, color, text, sys = false }) {
    // 右侧历史面板
    if (this.el.chatLog) {
      const div = document.createElement('div');
      if (sys) { div.className = 'sys'; div.textContent = text; }
      else div.innerHTML = `<span class="cname" style="color:${color}">${from}:</span>${this._escapeHtml(text)}`;
      this.el.chatLog.appendChild(div);
      this.el.chatLog.scrollTop = this.el.chatLog.scrollHeight;
      while (this.el.chatLog.children.length > 80) this.el.chatLog.firstChild.remove();
    }
    // 视频式弹幕：从右往左飞过
    this._spawnChatBarrage({ from, color, text, sys });
  }

  _escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * 视频弹幕：轨道占用 + CSS transform 从屏右滚到屏左
   * 速度随字数略变，大号描边字
   */
  _spawnChatBarrage({ from, color, text, sys = false }) {
    const layer = this.el.chatDanmaku || document.getElementById('chat-danmaku-layer');
    if (!layer || layer.classList.contains('hidden')) {
      // 未进局时也允许弹（去掉 hidden 仅当层存在且游戏中）
      if (!layer) return;
    }
    layer.classList.remove('hidden');

    // 轨道：上半屏 8 条，避免挡操作区
    if (!this._chatLanes) this._chatLanes = new Array(8).fill(0);
    const now = performance.now();
    let lane = 0;
    let best = Infinity;
    for (let i = 0; i < this._chatLanes.length; i++) {
      if (this._chatLanes[i] <= now) { lane = i; best = -1; break; }
      if (this._chatLanes[i] < best) { best = this._chatLanes[i]; lane = i; }
    }

    const el = document.createElement('div');
    el.className = sys ? 'chat-barrage sys' : 'chat-barrage';
    if (sys) {
      el.textContent = text;
    } else {
      el.innerHTML = `<span class="cname" style="color:${color || '#f0c75e'}">${this._escapeHtml(from)}</span>${this._escapeHtml(text)}`;
    }

    // 先离屏测量宽度
    el.style.visibility = 'hidden';
    el.style.transform = 'translateX(0)';
    layer.appendChild(el);
    const w = Math.max(el.offsetWidth, 80);
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    // 轨道 Y：顶部 8% ~ 42% 区域
    const topPct = 0.08 + (lane / Math.max(1, this._chatLanes.length - 1)) * 0.34;
    el.style.top = `${Math.round(vh * topPct)}px`;
    el.style.visibility = 'visible';

    // 时长：基础 8s + 字数加成，保证读得完
    const chars = (text || '').length + (from || '').length;
    const duration = Math.min(14, Math.max(7.5, 7 + chars * 0.12 + w / 180));
    // 同轨占用：弹幕尾部离开起点后再放下一条
    const gap = (w / (vw + w)) * duration * 1000 + 380;
    this._chatLanes[lane] = Math.max(this._chatLanes[lane], now) + gap;

    const startX = vw + 24;
    const endX = -w - 48;
    const t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / (duration * 1000));
      // 线性匀速（视频弹幕体感）
      const x = startX + (endX - startX) * k;
      el.style.transform = `translate3d(${x}px, 0, 0)`;
      if (k < 1) {
        el._raf = requestAnimationFrame(tick);
      } else {
        el.remove();
      }
    };
    el._raf = requestAnimationFrame(tick);

    while (layer.children.length > 40) {
      const old = layer.firstChild;
      if (old?._raf) cancelAnimationFrame(old._raf);
      old?.remove();
    }
  }

  toast(msg, ms = 1600) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.remove('hidden');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => this.el.toast.classList.add('hidden'), ms);
  }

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

  // ---------- Bank ----------
  openBank(game, player, onChange) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const render = () => {
      const limit = game.creditLimit(player);
      const avail = limit - player.debt;
      let mortgageRows = '';
      for (const i of game.playerProperties(player.id)) {
        const t = tiles[i];
        const mort = game.isMortgaged(i);
        const h = game.houses[i];
        mortgageRows += `<div class="panel-row">
          <span class="grow">${ownable(t) && t.type === 'property' ? (groups[t.color]?.icon || '') : ''}${t.name}
            ${h > 0 ? `<span class="tag">${L(`Cấp ${h}`, `Lv${h}`)}</span>` : ''} ${mort ? `<span class="mort-flag">${L('Đã thế chấp', 'Mortgaged')}</span>` : ''}</span>
          ${mort
            ? `<button data-unmort="${i}" ${game.canUnmortgage(player, i) ? '' : 'disabled'}>${L('Chuộc lại', 'Redeem')} ${formatMoney(game.unmortgageCost(i))}</button>`
            : `<button data-mort="${i}" ${game.canMortgage(player, i) ? '' : 'disabled'}>${L('Thế chấp', 'Mortgage')} +${formatMoney(game.mortgageValue(i))}</button>`}
        </div>`;
      }
      if (!mortgageRows) mortgageRows = `<p class="muted">${L('Bạn chưa sở hữu bất động sản nào', 'You do not own any property yet')}</p>`;
      this._openModal(`
        <h2>🏦 ${L('Ngân hàng Đế Chế', 'Empire Bank')}</h2>
        <div class="modal-body">
          <div class="panel-section">
            <h3>💰 ${L('Tín dụng', 'Credit')} <small class="muted">${L('Lãi suất nợ 5% mỗi lượt (lãi kép)', '5% compound interest per turn')}</small></h3>
            <div class="panel-row"><span class="grow">${L('Tiền mặt', 'Cash')} <b style="color:var(--gold)">${formatMoney(player.money)}</b>  ${L('Nợ', 'Debt')} <b class="debt">${formatMoney(player.debt)}</b></span></div>
            <div class="panel-row"><span class="grow">${L('Hạn mức tín dụng', 'Credit limit')} ${formatMoney(limit)}, ${L('còn lại', 'available')} <b>${formatMoney(avail)}</b></span></div>
            <div class="panel-row">
              <span>${L('Vay:', 'Borrow:')}</span>
              ${[ttc(100), ttc(300), ttc(500)].map(v => `<button data-borrow="${v}" ${game.canBorrow(player, v) ? '' : 'disabled'}>+${formatMoney(v)}</button>`).join('')}
            </div>
            <div class="panel-row">
              <span>${L('Trả nợ:', 'Repay:')}</span>
              ${[ttc(100), ttc(500)].map(v => `<button data-repay="${v}" ${player.debt > 0 && player.money > 0 ? '' : 'disabled'}>-${formatMoney(v)}</button>`).join('')}
              <button data-repay="all" ${player.debt > 0 && player.money > 0 ? '' : 'disabled'}>${L('Trả hết', 'Pay All')}</button>
            </div>
          </div>
          <div class="panel-section">
            <h3>🏢 ${L('Thế chấp BĐS', 'Property Mortgage')} <small class="muted">${L('Nhận 50% giá trị, chuộc lại +10%; đất thế chấp không thu thuê và không được có nhà', 'Get 50% value, redeem at +10%; mortgaged lots collect no rent and must have no buildings')}</small></h3>
            ${mortgageRows}
          </div>
        </div>
        <div class="btn-row"><button class="primary" data-close>${L('Đóng', 'Close')}</button></div>`);

      this.el.modalBox.querySelectorAll('[data-borrow]').forEach(b => b.onclick = () => {
        game.borrow(player, +b.dataset.borrow); onChange(); render();
      });
      this.el.modalBox.querySelectorAll('[data-repay]').forEach(b => b.onclick = () => {
        const v = b.dataset.repay === 'all' ? player.debt : +b.dataset.repay;
        game.repay(player, v); onChange(); render();
      });
      this.el.modalBox.querySelectorAll('[data-mort]').forEach(b => b.onclick = () => {
        const i = +b.dataset.mort;
        if (game.canMortgage(player, i)) { game.mortgage(player, i); onChange(); render(); }
      });
      this.el.modalBox.querySelectorAll('[data-unmort]').forEach(b => b.onclick = () => {
        const i = +b.dataset.unmort;
        if (game.canUnmortgage(player, i)) { game.unmortgage(player, i); onChange(); render(); }
      });
      this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();
    };
    render();
  }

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

  // ---------- Invest (Fullscreen) ----------
  openInvest(game, me, onChange, opts = {}) {
    if (this.modalOpen) return;
    this._investUi?.close?.();
    import('./investMarket.js').then(({ openInvestMarket }) => {
      this._investUi = openInvestMarket(game, me, onChange, {
        log: (html, cls) => this.log(html, cls),
        toast: (m) => this.toast(m),
        confirmAction: (msg, y, n) => this.confirmAction(msg, y, n),
      }, {}, { tradeable: opts.tradeable !== false && opts.readOnly !== true });
    });
  }

  /** @deprecated */
  openTrade(game, me, onPropose) {
    this.openInvest(game, me, () => onPropose?.({ invested: true }));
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

  // ---------- Stock Market (Fullscreen K-line) ----------
  openStock(game, player, onChange, opts = {}) {
    const tradeable = opts.tradeable !== false && opts.readOnly !== true;
    this._stockUi?.close?.();
    import('./stockMarket.js').then(({ openStockMarket }) => {
      this._stockUi = openStockMarket(game, player, onChange, {
        log: (html, cls) => this.log(html, cls),
        toast: (m) => this.toast(m),
      }, {}, { tradeable, readOnly: !tradeable });
    });
  }

  // ---------- Build ----------
  openBuild(game, player, onChange) {
    const tiles = gameTiles(game);
    const groups = gameGroups(game);
    const render = () => {
      const sets = game.buildableSets(player.id);
      const sellable = game.playerProperties(player.id).filter(i => game.houses[i] > 0);
      const permits = player.items?.permit || 0;
      let html = `<h2>🏠 ${L('Xây dựng Cao ốc', 'Build Towers')}
        <small style="color:#9ab">${L('Tiền mặt', 'Cash')} ${formatMoney(player.money)}
          · 🏗️ ${L('Giấy phép XD', 'Build Permit')} <b style="color:${permits > 0 ? '#7dffa0' : '#ff8a80'}">${permits}</b>
          · ${L('Mỗi cấp tốn 1 giấy phép + phí xây', '1 permit + build fee per level')}</small></h2><div class="modal-body">`;
      if (permits < 1) {
        html += `<p style="color:#e67e22">${L('Chưa có Giấy phép Xây dựng. Nhận thêm từ thẻ Cơ hội / Rủi ro; bán nhà không cần giấy phép.', 'No Build Permits available. Earn permits from Chance/Risk cards; selling requires no permit.')}</p>`;
      }
      if (sets.length === 0 && sellable.length === 0) {
        html += `<p>${L('Bạn chưa sở hữu lô đất nào.<br/><small>Mua đất để xây cao ốc (tối đa cấp 5 — Tòa nhà Biểu tượng), hiển thị trực tiếp trên bản đồ 3D.</small>', 'You do not own any properties yet.<br/><small>Buy land to build towers (up to Lv 5 Landmark), rendered live on the 3D board.</small>')}</p>`;
      }
      for (const set of sets) {
        const g = groups[set.color] || { icon: '🏠', name: set.color };
        const st = INDUSTRY_STATES[game.industry[set.color] ?? 1] || INDUSTRY_STATES[1];
        html += `<div class="build-set"><h3>${g.icon} ${g.name} ${st.icon} (${formatMoney(tiles[set.tiles[0]].houseCost)}${L('/cấp + Giấy phép', '/lv + Permit')})</h3>`;
        for (const i of set.tiles) {
          const h = game.houses[i];
          const stars = h >= 5 ? `🏙️ ${L('Biểu tượng', 'Landmark')}` : '🏬'.repeat(h) + '·'.repeat(4 - h);
          html += `<div class="build-prop">
            <span class="bp-name">${tiles[i].name}</span>
            <span class="bp-houses">${stars}</span>
            <button data-build="${i}" ${game.canBuild(player, i) ? '' : 'disabled'}>＋${L('Xây', 'Build')}</button>
            <button data-sell="${i}" ${game.canSellHouse(player, i) ? '' : 'disabled'}>－${L('Bán', 'Sell')}</button>
          </div>`;
        }
        html += '</div>';
      }
      html += `</div><div class="btn-row"><button class="primary" data-close>${L('Hoàn tất', 'Done')}</button></div>`;
      this._openModal(html);
      this.el.modalBox.querySelectorAll('[data-build]').forEach(btn => btn.onclick = () => {
        const i = +btn.dataset.build;
        if (!game.canBuild(player, i)) {
          this.toast((player.items?.permit || 0) < 1 ? L('Cần 🏗️ Giấy phép Xây dựng', 'Requires 🏗️ Build Permit') : L('Không thể xây dựng', 'Cannot build'));
          return;
        }
        if (game.buyHouse(player, i)) {
          this.log(L(`${player.name} dùng Giấy phép Xây dựng, xây thêm 1 cấp tại ${tiles[i].name}`, `${player.name} built 1 level on ${tiles[i].name}`), 'good');
          onChange();
          render();
        }
      });
      this.el.modalBox.querySelectorAll('[data-sell]').forEach(btn => btn.onclick = () => {
        const i = +btn.dataset.sell;
        if (game.canSellHouse(player, i)) { game.sellHouse(player, i); onChange(); render(); }
      });
      this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();
    };
    render();
  }

  openDemolish(game, player, onPick) {
    const tiles = gameTiles(game);
    const targets = [];
    for (const other of game.players) {
      if (other.id === player.id || other.bankrupt) continue;
      for (const i of game.playerProperties(other.id)) {
        if (game.houses[i] > 0) targets.push({ i, owner: other });
      }
    }
    if (!targets.length) { this.toast(L('Không có công trình nào để phá dỡ', 'No buildings to demolish')); return; }
    targets.sort((a, b) => game.houses[b.i] - game.houses[a.i]);
    this._openModal(`
      <h2>💥 ${L('Thẻ Phá dỡ: Chọn mục tiêu', 'Demolish: Choose Target')}</h2>
      <div class="modal-body">
        ${targets.slice(0, 8).map(({ i, owner }) => `
          <div class="panel-row">
            <span class="grow">${tiles[i].name} (${owner.name}, ${game.houses[i] >= 5 ? L('Biểu tượng', 'Landmark') : L(`Cấp ${game.houses[i]}`, `Lv${game.houses[i]}`)})</span>
            <button class="danger" data-target="${i}">${L('Phá dỡ', 'Demolish')}</button>
          </div>`).join('')}
      </div>
      <div class="btn-row"><button data-close>${L('Hủy', 'Cancel')}</button></div>`);
    this.el.modalBox.querySelectorAll('[data-target]').forEach(b => b.onclick = () => {
      this.closeModal();
      onPick(+b.dataset.target);
    });
    this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();
  }

  // ---------- AI Settings ----------
  openSettings(client, onSave) {
    if (this.modalOpen) return;
    import('../llm/deepseek.js').then(({ DEEPSEEK_MODELS }) => {
      const models = DEEPSEEK_MODELS || [];
      const modelOpts = models.map((m) =>
        `<option value="${m.id}" ${client.model === m.id ? 'selected' : ''}>${m.label}</option>`,
      ).join('');
      this._openModal(`
      <h2>⚙️ ${L('Cài đặt DeepSeek AI', 'DeepSeek AI Settings')}</h2>
      <div class="modal-body">
        <p class="muted" style="margin-bottom:10px;line-height:1.5">
          ${L(
            'Tài liệu: api-docs.deepseek.com · base_url = <code>https://api.deepseek.com</code> · Môi trường dev qua proxy <code>/ds</code>. Khi có API Key, AI sẽ dùng LLM cho mua đất, thương lượng, trò chuyện và quyết định lượt; không có Key sẽ dùng chiến thuật nội bộ.',
            'Docs: api-docs.deepseek.com · base_url = <code>https://api.deepseek.com</code> · Dev uses <code>/ds</code> proxy. With an API Key, AI uses the LLM for buying, trading, chat & turn strategy; otherwise falls back to built-in heuristics.',
          )}
        </p>
        <div class="settings-row">
          <label>${L('API Key (chỉ lưu cục bộ trong localStorage, gửi trực tiếp tới DeepSeek)', 'API Key (stored locally in localStorage, sent directly to DeepSeek)')}</label>
          <input type="password" id="set-key" placeholder="sk-..." value="${client.key || ''}" autocomplete="off" />
        </div>
        <div class="settings-row">
          <label>${L('Mô hình (Model)', 'Model')}</label>
          <select id="set-model">
            ${modelOpts || `
              <option value="deepseek-v4-flash" selected>deepseek-v4-flash</option>
              <option value="deepseek-v4-pro">deepseek-v4-pro</option>`}
          </select>
        </div>
        <div class="settings-row">
          <label>${L('Chế độ suy luận (V4 thinking)', 'Thinking Mode (V4 thinking)')}</label>
          <select id="set-think">
            <option value="auto" ${client.thinking === 'auto' ? 'selected' : ''}>${L('auto (quyết định tắt · chat theo model)', 'auto (off for decisions · model default for chat)')}</option>
            <option value="disabled" ${client.thinking === 'disabled' ? 'selected' : ''}>${L('disabled (nhanh hơn, tiết kiệm hơn)', 'disabled (faster & cheaper)')}</option>
            <option value="enabled" ${client.thinking === 'enabled' ? 'selected' : ''}>${L('enabled (bật suy luận sâu)', 'enabled (deep reasoning)')}</option>
          </select>
        </div>
        <div class="settings-row">
          <label>${L('URL API tùy chỉnh (để trống dùng mặc định: /ds/chat/completions → api.deepseek.com)', 'Custom Endpoint URL (blank = default /ds/chat/completions → api.deepseek.com)')}</label>
          <input type="text" id="set-ep" placeholder="https://api.deepseek.com/chat/completions" value="${client.endpoint || ''}" />
        </div>
        <div id="settings-status" class="muted">
          ${client.enabled
            ? L(`Đã cấu hình · Model ${client.model} · ${client.stats.calls} lượt gọi / ${client.stats.tokens} tokens`, `Configured · ${client.model} · ${client.stats.calls} calls / ${client.stats.tokens} tokens`)
            : L('Chưa có Key → AI đang dùng chiến thuật & thoại có sẵn', 'No Key configured → AI uses built-in strategy & banter')}
        </div>
      </div>
      <div class="btn-row">
        <button class="primary" id="set-save">${L('Lưu', 'Save')}</button>
        <button id="set-test">${L('Kiểm tra kết nối', 'Test Connection')}</button>
        <button data-close>${L('Đóng', 'Close')}</button>
      </div>`, { layout: 'wide', kind: 'settings' });

      const applySave = () => {
        client.save(
          $('#set-key')?.value,
          $('#set-model')?.value,
          $('#set-ep')?.value,
          $('#set-think')?.value,
        );
      };
      $('#set-save').onclick = () => {
        applySave();
        $('#settings-status').textContent = client.enabled
          ? L(`✅ Đã lưu · ${client.model} đã sẵn sàng`, `✅ Saved · ${client.model} is online`)
          : L('Đã lưu (chưa có Key, tiếp tục dùng AI nội bộ)', 'Saved (no Key, using built-in AI)');
        onSave?.();
      };
      $('#set-test').onclick = async () => {
        $('#settings-status').textContent = L('⏳ Đang kiểm tra…', '⏳ Testing…');
        applySave();
        const r = await client.test();
        $('#settings-status').textContent = r.ok
          ? L(`✅ Kết nối thành công (${r.ms}ms): ${r.reply}`, `✅ Connected (${r.ms}ms): ${r.reply}`)
          : L(`❌ Kết nối thất bại: ${r.error || 'Vui lòng kiểm tra Key / mạng / URL'}`, `❌ Connection failed: ${r.error || 'Check Key / network / endpoint'}`);
      };
      this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();
    });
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

  /** Black Market panel: browse / buy / unlist / price pending */
  openBlackMarket(game, player, onChange) {
    const render = () => this.openBlackMarket(game, player, onChange);
    const market = game.blackMarket || [];
    const myListings = market.filter(e => e.sellerId === player.id);
    const otherListings = market.filter(e => e.sellerId !== player.id);
    const pending = player.pendingListings || [];
    const total = game.countItems(player);
    const room = Math.max(0, 10 - total);

    const listingRow = (e, isMine) => {
      const seller = game.players[e.sellerId] || { name: '???' };
      const meta = ITEMS[e.item] || { icon: '🃏', name: e.item };
      return `<div class="panel-row">
        <span class="grow">${meta.icon} ${meta.name} · ${seller.name} · <b style="color:var(--gold)">${formatMoney(e.price)}</b></span>
        ${isMine
          ? `<button data-bm="unlist" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${L('Gỡ bán', 'Unlist')}</button>`
          : `<button data-bm="buy" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${L('Mua', 'Buy')}</button>`}
      </div>`;
    };

    const pendingRows = pending.length
      ? pending.map((item, idx) => {
        const meta = ITEMS[item] || { icon: '🃏', name: item };
        const base = (ITEM_MARKET_BASE || {})[item] || ttc(10);
        return `<div class="panel-row">
          <span class="grow">📦 ${L('Chờ định giá', 'Price')}: ${meta.icon} ${meta.name} · ${L('Tham chiếu', 'Ref')} ${formatMoney(base)}</span>
          <button data-bm="price" data-idx="${idx}" data-val="${Math.round(base*0.5)}">½</button>
          <button data-bm="price" data-idx="${idx}" data-val="${base}">1×</button>
          <button data-bm="price" data-idx="${idx}" data-val="${Math.round(base*2)}">2×</button>
        </div>`;
      }).join('')
      : '';

    const html = `
      <h2>🏴 ${L('Chợ Đen Thẻ Bài', 'Card Black Market')} <small style="color:#9ab">${L('Bài trên tay', 'Hand')} ${total}/10 · ${L(`Còn mua được ${room}`, `Can buy ${room}`)}</small></h2>
      <div class="modal-body" style="max-height:60vh;overflow-y:auto">
        ${pending.length
          ? `<h3 style="margin:8px 0 4px;color:#f0c75e">📦 ${L(`Chờ định giá (${pending.length})`, `Pending Pricing (${pending.length})`)}</h3>${pendingRows}<hr/>`
          : ''}
        ${myListings.length
          ? `<h3 style="margin:8px 0 4px;color:#9fd4ff">${L(`Thẻ tôi đang rao (${myListings.length})`, `My Listings (${myListings.length})`)}</h3>${myListings.map(e => listingRow(e, true)).join('')}`
          : `<p class="muted">${L('Bạn chưa rao bán thẻ bài nào', 'You have no active listings')}</p>`}
        <hr/>
        <h3 style="margin:8px 0 4px;color:#6dff9a">${L(`Đang rao bán (${otherListings.length})`, `For Sale (${otherListings.length})`)}</h3>
        ${otherListings.length
          ? otherListings.map(e => listingRow(e, false)).join('')
          : `<p class="muted">${L('Chưa có người chơi nào khác rao bán', 'No listings from other players')}</p>`}
        ${room <= 0 ? `<p class="muted" style="color:#ff8a80">${L('⚠️ Bài trên tay đã đầy, không thể mua hoặc gỡ bán', '⚠️ Hand is full, cannot buy or unlist')}</p>` : ''}
      </div>
      <div class="btn-row"><button data-close>${L('Đóng', 'Close')}</button></div>`;

    this._openModal(html);

    this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();

    this.el.modalBox.querySelectorAll('[data-bm="buy"]').forEach(b => {
      b.onclick = () => {
        const id = +b.dataset.id;
        const r = game.buyFromMarket?.(player, id);
        if (r) {
          const meta = ITEMS[r.item] || { icon: '🃏', name: r.item };
          this.log(L(`${player.name} mua ${meta.icon}${meta.name} từ Chợ Đen (${formatMoney(r.price)})`, `${player.name} bought ${meta.icon}${meta.name} from Black Market (${formatMoney(r.price)})`), 'good');
          onChange();
          render();
        } else { this.toast(L('Mua thất bại (thiếu tiền hoặc bài đầy)', 'Purchase failed (insufficient cash / hand full)')); }
      };
    });

    this.el.modalBox.querySelectorAll('[data-bm="unlist"]').forEach(b => {
      b.onclick = () => {
        const id = +b.dataset.id;
        const r = game.unlistFromMarket?.(player, id);
        if (r) {
          const meta = ITEMS[r.item] || { icon: '🃏', name: r.item };
          this.log(L(`${player.name} gỡ ${meta.icon}${meta.name} khỏi Chợ Đen`, `${player.name} unlisted ${meta.icon}${meta.name} from Black Market`), 'card');
          onChange();
          render();
        } else { this.toast(L('Gỡ bán thất bại (bài trên tay đã đầy)', 'Unlist failed (hand is full)')); }
      };
    });

    this.el.modalBox.querySelectorAll('[data-bm="price"]').forEach(b => {
      b.onclick = () => {
        const idx = +b.dataset.idx;
        const val = +b.dataset.val;
        const item = pending[idx];
        if (!item) return;
        if (!player._pendingPrices) player._pendingPrices = {};
        player._pendingPrices[item] = val;
        b.parentElement.querySelectorAll('[data-bm="price"]').forEach(bb => bb.style.outline = '');
        b.style.outline = '2px solid var(--gold)';
        const allPriced = pending.every((it, i) => player._pendingPrices[it] !== undefined);
        if (allPriced) {
          const prices = { ...player._pendingPrices };
          player._pendingPrices = null;
          const listed = game.resolvePendingListings?.(player, prices) || [];
          if (listed.length) {
            this.log(L(`${player.name} đã rao bán ${listed.length} thẻ bài lên Chợ Đen`, `${player.name} listed ${listed.length} cards on the Black Market`), 'card');
            onChange();
            render();
          }
        }
      };
    });
  }
}
