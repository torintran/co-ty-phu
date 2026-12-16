// UI mixin: start screen (map, mode, players, online entry).
import { $ } from './helpers.js';
import { L, getLang } from '../i18n/index.js';
import { DEFAULT_MAP_ID, getMap, listMaps } from '../maps/registry.js';
import { setActiveCurrency } from '../data/currency.js';
import { MAX_PLAYERS, PLAYER_COLORS_CSS, TOKEN_NAMES } from '../three/world.js';

export class StartScreenMixin {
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
}
