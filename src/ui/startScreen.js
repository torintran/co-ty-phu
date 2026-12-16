// UI mixin: start screen (map, mode, players, unique character selection, online entry).
import { $ } from './helpers.js';
import { tr, getLocaleTag } from '../i18n/index.js';
import { DEFAULT_MAP_ID, getMap, listMaps } from '../maps/registry.js';
import { setActiveCurrency } from '../data/currency.js';
import { PLAYER_COLORS_CSS, TOKEN_NAMES } from '../three/world.js';
import { getSettings, onSettingsChange } from '../settings/store.js';
import { TOKEN_ICONS, TOKEN_COUNT, renderTokenGridHtml, bindTokenGrid } from './tokenPicker.js';

const START_MAX_PLAYERS = TOKEN_COUNT; // 8 unique characters

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export class StartScreenMixin {
  // ---------- Start Screen ----------
  showStart({ onOpenSettings = null, skipUrlRoom = false } = {}) {
    return new Promise((resolve) => {
      // Auto-enter online flow when opened via invite link (?room=XXXX)
      if (!skipUrlRoom) {
        try {
          const roomParam = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
          if (roomParam && /^[A-Z0-9]{4}$/.test(roomParam)) {
            this.el.startScreen.classList.add('hidden');
            resolve({ online: true });
            return;
          }
        } catch { /* */ }
      }

      this.el.startScreen.classList.remove('hidden');

      const settingsBtn = $('#btn-start-settings');
      if (settingsBtn) {
        settingsBtn.onclick = () => onOpenSettings?.();
      }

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
        if (!continueWrap) return;
        if (saveInfo) {
          continueWrap.classList.remove('hidden');
          const loc = getLocaleTag();
          const dt = new Date(saveInfo.at).toLocaleString(loc, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
          $('#continue-info').textContent = tr('ui.startScreen.playersAliveTurn', { saveInfoTotal: saveInfo.total, saveInfoAlive: saveInfo.alive, saveInfoTurn: saveInfo.turn, dt });
        } else {
          continueWrap.classList.add('hidden');
        }
      };

      const finish = (result) => {
        this._refreshStart = null;
        unsubSettings?.();
        this.el.startScreen.classList.add('hidden');
        resolve(result);
      };

      if (saveInfo && continueWrap) {
        renderSaveInfo();
        $('#btn-continue').onclick = () => finish({ continue: true });
        $('#btn-delete-save').onclick = async () => {
          const ok = await this.confirmAction(
            tr('ui.startScreen.deleteTheSavedGameThis'),
            tr('ui.modal.confirm'),
            tr('common.cancel'),
          );
          if (!ok) return;
          localStorage.removeItem('df_save_v1');
          saveInfo = null;
          continueWrap.classList.add('hidden');
        };
      } else if (continueWrap) {
        continueWrap.classList.add('hidden');
      }

      // Show 1-click Online Rejoin banner if a recent (< 2h) active online session exists
      document.getElementById('rejoin-online-banner')?.remove();
      const loadOnlineSess = () => {
        try {
          const raw = localStorage.getItem('df_online_session_v1');
          if (!raw) return null;
          const s = JSON.parse(raw);
          if (!s?.code || !s?.savedAt || (Date.now() - s.savedAt) > 2 * 60 * 60 * 1000) {
            localStorage.removeItem('df_online_session_v1');
            return null;
          }
          return s;
        } catch { return null; }
      };
      const onlineSess = loadOnlineSess();
      if (onlineSess && continueWrap?.parentElement) {
        const banner = document.createElement('div');
        banner.id = 'rejoin-online-banner';
        banner.className = 'continue-banner';
        banner.style.marginBottom = '12px';
        banner.innerHTML = `
          <div class="continue-info-wrap">
            <span>🌐 ${esc(tr('online.rejoinHint', { code: onlineSess.code, name: onlineSess.name || '' }))}</span>
            <button type="button" id="btn-dismiss-rejoin" class="link-btn">${tr('common.close')}</button>
          </div>
          <button type="button" id="btn-rejoin-online" class="primary">🔄 ${esc(tr('online.rejoinRoom', { code: onlineSess.code }))}</button>`;
        continueWrap.after(banner);
        banner.querySelector('#btn-rejoin-online').onclick = () => finish({ online: true, autoRejoin: true });
        banner.querySelector('#btn-dismiss-rejoin').onclick = () => {
          try { localStorage.removeItem('df_online_session_v1'); } catch { /* ignore */ }
          banner.remove();
        };
      }

      let count = 4;
      let selectedMapId = DEFAULT_MAP_ID;
      let selectedMode = 'party';
      let openPickerRow = -1;
      setActiveCurrency(getMap(selectedMapId)?.currency);

      const defaultNameFor = (i) => tr('common.player2', { v: i + 1 });
      const isAutoDefault = (v, i) => !v || v === `Người chơi ${i + 1}` || v === `Player ${i + 1}` || v === `玩家${i + 1}`;

      const initSettings = getSettings();
      const defaults = Array.from({ length: START_MAX_PLAYERS }, (_, i) =>
        (i === 0 && initSettings.profileName) ? initSettings.profileName : defaultNameFor(i),
      );
      const aiFlags = Array.from({ length: START_MAX_PLAYERS }, (_, i) => i !== 0);

      // Unique token order starting with profileToken for player 0
      const tokens = [];
      const firstTk = initSettings.profileToken ?? 0;
      tokens.push(firstTk);
      for (let t = 0; t < TOKEN_COUNT; t++) {
        if (t !== firstTk) tokens.push(t);
      }

      const snapshot = () => {
        this.el.playerSetup.querySelectorAll('.setup-player input').forEach((inp, i) => { defaults[i] = inp.value; });
        this.el.playerSetup.querySelectorAll('.setup-player select').forEach((s, i) => { aiFlags[i] = s.value === 'ai'; });
      };

      const assignUniqueToken = (rowIdx, chosenTk) => {
        if (tokens[rowIdx] === chosenTk) return;
        const prev = tokens[rowIdx];
        const other = tokens.indexOf(chosenTk);
        tokens[rowIdx] = chosenTk;
        if (other >= 0) tokens[other] = prev;
      };

      const unsubSettings = onSettingsChange((next, path) => {
        if (this.el.startScreen?.classList.contains('hidden')) return;
        if (path === 'profileName' && next.profileName) {
          snapshot();
          defaults[0] = next.profileName;
          render();
        } else if (path === 'profileToken') {
          snapshot();
          assignUniqueToken(0, next.profileToken);
          render();
        }
      });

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
            title: tr('ui.startScreen.partyModeQuickFun'),
            sub: tr('ui.startScreen.auctionsNoStocksStamina45s'),
          },
          {
            id: 'tycoon',
            icon: '💼',
            title: tr('ui.startScreen.tycoonModeFullEconomy'),
            sub: tr('ui.startScreen.ipoStocksCompaniesStamina60s'),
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

      // Quick player count chips: 2..8
      const PRIMARY_COUNTS = [2, 3, 4, 6, 8];
      const qc = $('#quick-count');
      const renderQuickChips = () => {
        if (!qc) return;
        qc.innerHTML = '';
        for (const n of PRIMARY_COUNTS) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `qc-chip qc-primary${count === n ? ' active' : ''}`;
          b.textContent = tr('ui.startScreen.p', { n });
          if (count === n) {
            b.style.borderColor = 'var(--gold)';
            b.style.color = 'var(--gold)';
          }
          b.onclick = () => {
            snapshot();
            count = n;
            if (openPickerRow >= count) openPickerRow = -1;
            render();
          };
          qc.appendChild(b);
        }
      };

      const render = (syncDefaultNames = false) => {
        renderSaveInfo();
        renderMapPicker();
        renderModePicker();
        renderQuickChips();
        this.el.countLabel.textContent = tr('ui.startScreen.players', { count });
        this.el.countLabel.style.color = '';
        const addBtn = $('#btn-add-player');
        const rmBtn = $('#btn-remove-player');
        if (addBtn) addBtn.disabled = count >= START_MAX_PLAYERS;
        if (rmBtn) rmBtn.disabled = count <= 2;

        this.el.playerSetup.innerHTML = '';
        for (let i = 0; i < count; i++) {
          if (syncDefaultNames && isAutoDefault(defaults[i], i)) {
            defaults[i] = defaultNameFor(i);
          }
          const tk = tokens[i];
          const tName = TOKEN_NAMES[tk] || '';
          const rowWrap = document.createElement('div');
          rowWrap.className = 'setup-player-wrap';

          const row = document.createElement('div');
          row.className = 'setup-player';
          row.innerHTML = `
            <span class="dot" style="background:${PLAYER_COLORS_CSS[i]}"></span>
            <input maxlength="12" value="${esc(defaults[i])}" data-i="${i}" />
            <button type="button" class="setup-token-badge setup-token-btn${openPickerRow === i ? ' open' : ''}" data-pick-row="${i}" title="${esc(tr('token.pickTitle'))}">
              ${TOKEN_ICONS[tk] || '🎲'} ${esc(tName)} ▾
            </button>
            <select data-i="${i}">
              <option value="human" ${aiFlags[i] ? '' : 'selected'}>🧑 ${tr('ui.startScreen.human')}</option>
              <option value="ai" ${aiFlags[i] ? 'selected' : ''}>🤖 AI</option>
            </select>`;
          rowWrap.appendChild(row);

          if (openPickerRow === i) {
            const takenBy = {};
            for (let j = 0; j < count; j++) {
              if (j !== i) takenBy[tokens[j]] = defaults[j]?.trim() || defaultNameFor(j);
            }
            const picker = document.createElement('div');
            picker.className = 'setup-token-popover';
            picker.innerHTML = renderTokenGridHtml({ selected: tk, takenBy, compact: true });
            bindTokenGrid(picker, (chosen) => {
              snapshot();
              assignUniqueToken(i, chosen);
              openPickerRow = -1;
              render();
            });
            rowWrap.appendChild(picker);
          }

          this.el.playerSetup.appendChild(rowWrap);
        }

        this.el.playerSetup.querySelectorAll('[data-pick-row]').forEach((btn) => {
          btn.onclick = () => {
            snapshot();
            const idx = Number(btn.dataset.pickRow);
            openPickerRow = openPickerRow === idx ? -1 : idx;
            render();
          };
        });
      };

      this._refreshStart = () => {
        if (this.el.startScreen?.classList.contains('hidden')) return;
        snapshot();
        render(true);
      };
      render();
      $('#btn-add-player').onclick = () => { if (count < START_MAX_PLAYERS) { snapshot(); count++; render(); } };
      $('#btn-remove-player').onclick = () => {
        if (count > 2) {
          snapshot();
          count--;
          if (openPickerRow >= count) openPickerRow = -1;
          render();
        }
      };
      $('#btn-start').onclick = () => {
        const rows = [...this.el.playerSetup.querySelectorAll('.setup-player')];
        const names = rows.map((row, i) => {
          const inp = row.querySelector('input');
          return (inp?.value || '').trim() || defaultNameFor(i);
        });
        const ais = rows.map((row) => row.querySelector('select')?.value === 'ai');
        if (ais.every((a) => a)) {
          this.toast?.(tr('ui.startScreen.allAiAutoSpectateMatch'), 2000);
        }
        finish({
          configs: names.map((name, i) => ({ name, isAI: !!ais[i], tokenKind: tokens[i] })),
          mapId: selectedMapId,
          mode: selectedMode,
        });
      };
      const onlineBtn = $('#btn-online');
      if (onlineBtn) onlineBtn.onclick = () => finish({ online: true });
    });
  }

  enterGame() {
    for (const k of ['players', 'actions', 'logWrap', 'chatWrap', 'chatDanmaku', 'industries', 'topHudBar', 'gameClock', 'rightPanel']) {
      this.el[k]?.classList.remove('hidden');
    }
  }

  leaveGame() {
    for (const k of ['players', 'actions', 'logWrap', 'chatWrap', 'chatDanmaku', 'industries', 'topHudBar', 'gameClock', 'rightPanel']) {
      this.el[k]?.classList.add('hidden');
    }
    this.stopRentMeter?.();
    this.setRoundTimer?.(null);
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
