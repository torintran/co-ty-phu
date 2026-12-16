// UI mixin: centralized tabbed Settings panel (General, Audio, Graphics, Profile, AI, Return to Menu).
import { tr, getLang, setLang, listLanguages } from '../../i18n/index.js';
import { getSettings, setSetting } from '../../settings/store.js';
import { soundManager } from '../../audio.js';
import { renderTokenGridHtml, bindTokenGrid } from '../tokenPicker.js';
import { $ } from '../helpers.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export class SettingsPanelMixin {
  /**
   * Open the tabbed Settings modal.
   * Supports both the legacy signature `openSettings(client, onSave)` and an options object:
   * `openSettings({ client, onSave, inGame, isOnline, onReturnToMenu, initialTab })`.
   */
  openSettings(clientOrOpts, onSaveArg) {
    if (this.modalOpen) return;
    const opts = (clientOrOpts && typeof clientOrOpts === 'object' && ('client' in clientOrOpts || 'inGame' in clientOrOpts || 'isOnline' in clientOrOpts || 'initialTab' in clientOrOpts))
      ? clientOrOpts
      : { client: clientOrOpts || null, onSave: onSaveArg };

    const {
      client = null,
      onSave = null,
      inGame = false,
      isOnline = false,
      onReturnToMenu = null,
    } = opts;

    let activeTab = opts.initialTab || 'general';
    let guideTopic = 'basics';
    let dsModels = null;

    const loadModels = client && !isOnline
      ? import('../../llm/deepseek.js').then((m) => { dsModels = m.DEEPSEEK_MODELS || []; }).catch(() => { dsModels = []; })
      : Promise.resolve();

    const renderTabBody = () => {
      const s = getSettings();
      if (activeTab === 'general') {
        const curLang = getLang();
        const langs = listLanguages();
        const langBtns = langs.map((l) => `
          <button type="button" class="set-chip${l.code === curLang ? ' active' : ''}" data-lang="${l.code}">
            ${l.flag} ${esc(l.name)}
          </button>`).join('');
        return `
          <div class="settings-row">
            <label>${tr('ui.settings.language')}</label>
            <div class="set-chip-row">${langBtns}</div>
          </div>
          <label class="set-toggle">
            <input type="checkbox" id="set-fps" ${s.showFps ? 'checked' : ''} />
            <span>${tr('ui.settings.showFps')}</span>
          </label>
          <label class="set-toggle">
            <input type="checkbox" id="set-ping" ${s.showPing ? 'checked' : ''} />
            <span>${tr('ui.settings.showPing')}</span>
          </label>`;
      }

      if (activeTab === 'audio') {
        const vol = s.volume || { master: 100, music: 100, sfx: 100 };
        const aud = { music: true, sfx: true, uiClick: true, ...(s.audio || {}) };
        const disAll = s.muted ? 'disabled' : '';
        const disMusic = (s.muted || !aud.music) ? 'disabled' : '';
        const disSfx = (s.muted || !aud.sfx) ? 'disabled' : '';
        return `
          <label class="set-toggle">
            <input type="checkbox" id="set-muted" ${s.muted ? 'checked' : ''} />
            <span>🔇 ${tr('ui.settings.muteAll')}</span>
          </label>
          <div class="set-slider-row">
            <label for="set-vol-master">${tr('ui.settings.volMaster')}</label>
            <input type="range" id="set-vol-master" min="0" max="100" value="${vol.master}" ${disAll} />
            <span class="set-val" id="set-vol-master-v">${vol.master}%</span>
          </div>
          <div class="set-slider-row set-slider-toggle">
            <label class="set-ch-label">
              <input type="checkbox" id="set-en-music" ${aud.music ? 'checked' : ''} ${disAll} />
              <span>${tr('ui.settings.volMusic')}</span>
            </label>
            <input type="range" id="set-vol-music" min="0" max="100" value="${vol.music}" ${disMusic} />
            <span class="set-val" id="set-vol-music-v">${vol.music}%</span>
          </div>
          <div class="set-slider-row set-slider-toggle">
            <label class="set-ch-label">
              <input type="checkbox" id="set-en-sfx" ${aud.sfx ? 'checked' : ''} ${disAll} />
              <span>${tr('ui.settings.volSfx')}</span>
            </label>
            <input type="range" id="set-vol-sfx" min="0" max="100" value="${vol.sfx}" ${disSfx} />
            <span class="set-val" id="set-vol-sfx-v">${vol.sfx}%</span>
          </div>
          <label class="set-toggle" style="margin-top:6px">
            <input type="checkbox" id="set-en-click" ${aud.uiClick ? 'checked' : ''} ${disAll} />
            <span>👆 ${tr('ui.settings.uiClick')}</span>
          </label>`;
      }

      if (activeTab === 'graphics') {
        const presets = [
          { id: 'low', title: tr('ui.settings.gfxLow'), desc: tr('ui.settings.gfxLowDesc') },
          { id: 'medium', title: tr('ui.settings.gfxMedium'), desc: tr('ui.settings.gfxMediumDesc') },
          { id: 'high', title: tr('ui.settings.gfxHigh'), desc: tr('ui.settings.gfxHighDesc') },
        ];
        return `
          <div class="settings-row">
            <label>${tr('ui.settings.graphicsQuality')}</label>
            <div class="set-gfx-grid">
              ${presets.map((p) => `
                <button type="button" class="set-gfx-card${s.graphics === p.id ? ' active' : ''}" data-gfx="${p.id}">
                  <div class="set-gfx-title">${p.title}</div>
                  <div class="set-gfx-desc">${p.desc}</div>
                </button>`).join('')}
            </div>
          </div>`;
      }

      if (activeTab === 'profile') {
        return `
          <div class="settings-row">
            <label for="set-profile-name">${tr('ui.settings.profileName')}</label>
            <input type="text" id="set-profile-name" maxlength="12" placeholder="${esc(tr('ui.settings.profileNamePlaceholder'))}" value="${esc(s.profileName || '')}" />
          </div>
          <div class="settings-row">
            <label>${tr('ui.settings.profileToken')}</label>
            <div id="set-profile-token-grid">${renderTokenGridHtml({ selected: s.profileToken, compact: true })}</div>
          </div>
          <p class="muted" style="font-size:12px;line-height:1.5">${tr('ui.settings.profileHint')}</p>`;
      }

      if (activeTab === 'guide') {
        const topics = [
          { id: 'basics', label: `🎲 ${tr('ui.guide.topicBasics')}` },
          { id: 'property', label: `🏠 ${tr('ui.guide.topicProperty')}` },
          { id: 'stocks', label: `📈 ${tr('ui.guide.topicStocks')}` },
          { id: 'bank', label: `🏦 ${tr('ui.guide.topicBank')}` },
          { id: 'items', label: `🃏 ${tr('ui.guide.topicItems')}` },
          { id: 'controls', label: `⌨️ ${tr('ui.guide.topicControls')}` },
        ];
        const card = (icon, titleKey, bodyKey) => `
          <div class="guide-card">
            <div class="guide-card-head"><span class="guide-icon">${icon}</span><strong>${tr(titleKey)}</strong></div>
            <p class="guide-card-body">${tr(bodyKey)}</p>
          </div>`;

        const sections = {
          basics: [
            card('🎯', 'ui.guide.basics.goalTitle', 'ui.guide.basics.goalBody'),
            card('🎲', 'ui.guide.basics.firstTurnTitle', 'ui.guide.basics.firstTurnBody'),
            card('⚡', 'ui.guide.basics.turnFlowTitle', 'ui.guide.basics.turnFlowBody'),
            card('🎭', 'ui.guide.basics.modesTitle', 'ui.guide.basics.modesBody'),
          ],
          property: [
            card('🏷️', 'ui.guide.property.buyTitle', 'ui.guide.property.buyBody'),
            card('🏗️', 'ui.guide.property.buildTitle', 'ui.guide.property.buildBody'),
            card('💸', 'ui.guide.property.sellHouseTitle', 'ui.guide.property.sellHouseBody'),
            card('🔒', 'ui.guide.property.mortgageTitle', 'ui.guide.property.mortgageBody'),
            card('🤝', 'ui.guide.property.tradeTitle', 'ui.guide.property.tradeBody'),
          ],
          stocks: [
            card('📅', 'ui.guide.stocks.hoursTitle', 'ui.guide.stocks.hoursBody'),
            card('📈', 'ui.guide.stocks.buySellTitle', 'ui.guide.stocks.buySellBody'),
            card('📉', 'ui.guide.stocks.shortTitle', 'ui.guide.stocks.shortBody'),
            card('📰', 'ui.guide.stocks.priceTitle', 'ui.guide.stocks.priceBody'),
          ],
          bank: [
            card('💳', 'ui.guide.bank.loanTitle', 'ui.guide.bank.loanBody'),
            card('🏢', 'ui.guide.bank.companyTitle', 'ui.guide.bank.companyBody'),
            card('🚀', 'ui.guide.bank.ipoTitle', 'ui.guide.bank.ipoBody'),
          ],
          items: [
            card('🃏', 'ui.guide.items.handTitle', 'ui.guide.items.handBody'),
            card('🏴', 'ui.guide.items.blackMarketTitle', 'ui.guide.items.blackMarketBody'),
            card('⏱️', 'ui.guide.items.livingTitle', 'ui.guide.items.livingBody'),
            card('🚔', 'ui.guide.items.jailTitle', 'ui.guide.items.jailBody'),
          ],
          controls: [
            card('⌨️', 'ui.guide.controls.keysTitle', 'ui.guide.controls.keysBody'),
            card('🖱️', 'ui.guide.controls.boardTitle', 'ui.guide.controls.boardBody'),
            card('💡', 'ui.guide.controls.tipsTitle', 'ui.guide.controls.tipsBody'),
          ],
        };

        const pillsHtml = topics.map((t) =>
          `<button type="button" class="guide-pill${t.id === guideTopic ? ' active' : ''}" data-guide-topic="${t.id}">${t.label}</button>`,
        ).join('');

        return `
          <div class="guide-wrap">
            <p class="guide-intro">${tr('ui.guide.intro')}</p>
            <div class="guide-pills">${pillsHtml}</div>
            <div class="guide-list">${(sections[guideTopic] || sections.basics).join('')}</div>
          </div>`;
      }

      // 'ai' tab
      if (isOnline || !client) {
        return `<p class="muted" style="line-height:1.6">${tr('online.onlineModeAiIsHosted')}</p>`;
      }
      const models = dsModels || [];
      const modelOpts = models.map((m) =>
        `<option value="${m.id}" ${client.model === m.id ? 'selected' : ''}>${m.label}</option>`,
      ).join('');
      return `
        <p class="muted" style="margin-bottom:10px;line-height:1.5">
          ${tr('ui.settings.docsApiDocsDeepseekCom')}
        </p>
        <div class="settings-row">
          <label>${tr('ui.settings.apiKeyStoredLocallyIn')}</label>
          <input type="password" id="set-key" placeholder="sk-..." value="${esc(client.key || '')}" autocomplete="off" />
        </div>
        <div class="settings-row">
          <label>${tr('ui.settings.model')}</label>
          <select id="set-model">
            ${modelOpts || `
              <option value="deepseek-v4-flash" selected>deepseek-v4-flash</option>
              <option value="deepseek-v4-pro">deepseek-v4-pro</option>`}
          </select>
        </div>
        <div class="settings-row">
          <label>${tr('ui.settings.thinkingModeV4Thinking')}</label>
          <select id="set-think">
            <option value="auto" ${client.thinking === 'auto' ? 'selected' : ''}>${tr('ui.settings.autoOffForDecisionsModel')}</option>
            <option value="disabled" ${client.thinking === 'disabled' ? 'selected' : ''}>${tr('ui.settings.disabledFasterCheaper')}</option>
            <option value="enabled" ${client.thinking === 'enabled' ? 'selected' : ''}>${tr('ui.settings.enabledDeepReasoning')}</option>
          </select>
        </div>
        <div class="settings-row">
          <label>${tr('ui.settings.customEndpointUrlBlankDefault')}</label>
          <input type="text" id="set-ep" placeholder="https://api.deepseek.com/chat/completions" value="${esc(client.endpoint || '')}" />
        </div>
        <div id="settings-status" class="muted" style="margin-bottom:10px">
          ${client.enabled
            ? tr('ui.settings.configuredCallsTokens', { clientModel: client.model, statsCalls: client.stats.calls, statsTokens: client.stats.tokens })
            : tr('ui.settings.noKeyConfiguredAiUses')}
        </div>
        <div class="set-inline-actions">
          <button type="button" class="primary" id="set-save">${tr('ui.settings.save')}</button>
          <button type="button" id="set-test">${tr('ui.settings.testConnection')}</button>
        </div>`;
    };

    const render = () => {
      const tabs = [
        { id: 'general', label: `🌐 ${tr('ui.settings.tabGeneral')}` },
        { id: 'audio', label: `🔊 ${tr('ui.settings.tabAudio')}` },
        { id: 'graphics', label: `🖥️ ${tr('ui.settings.tabGraphics')}` },
        { id: 'profile', label: `👤 ${tr('ui.settings.tabProfile')}` },
        { id: 'ai', label: `🤖 ${tr('ui.settings.tabAi')}` },
        { id: 'guide', label: `📖 ${tr('ui.settings.tabGuide')}` },
      ];
      const tabsHtml = tabs.map((t) =>
        `<button type="button" class="set-tab${t.id === activeTab ? ' active' : ''}" data-tab="${t.id}">${t.label}</button>`,
      ).join('');

      const returnBtnHtml = (inGame && onReturnToMenu)
        ? `<button type="button" class="danger" id="set-return-menu">🏠 ${tr('ui.settings.returnToMenu')}</button>`
        : '';

      this._openModal(`
        <h2>⚙️ ${tr('ui.settings.title')}</h2>
        <div class="set-tabs">${tabsHtml}</div>
        <div class="modal-body set-body">${renderTabBody()}</div>
        <div class="btn-row">
          ${returnBtnHtml}
          <button type="button" data-close>${tr('common.close')}</button>
        </div>`, { layout: 'wide', kind: 'settings' });

      const box = this.el.modalBox;
      box.querySelectorAll('.set-tab').forEach((b) => {
        b.onclick = () => {
          activeTab = b.dataset.tab;
          render();
        };
      });

      // Bind General tab
      box.querySelectorAll('[data-lang]').forEach((b) => {
        b.onclick = () => {
          setLang(b.dataset.lang);
          render();
        };
      });
      const fpsCb = $('#set-fps');
      if (fpsCb) fpsCb.onchange = () => setSetting('showFps', fpsCb.checked);
      const pingCb = $('#set-ping');
      if (pingCb) pingCb.onchange = () => setSetting('showPing', pingCb.checked);

      // Bind Audio tab
      const muteCb = $('#set-muted');
      if (muteCb) {
        muteCb.onchange = () => {
          soundManager.setMuted(muteCb.checked);
          render();
        };
      }
      const enMusic = $('#set-en-music');
      if (enMusic) {
        enMusic.onchange = () => {
          setSetting('audio.music', enMusic.checked);
          render();
        };
      }
      const enSfx = $('#set-en-sfx');
      if (enSfx) {
        enSfx.onchange = () => {
          setSetting('audio.sfx', enSfx.checked);
          if (enSfx.checked) soundManager.play('coin');
          render();
        };
      }
      const enClick = $('#set-en-click');
      if (enClick) {
        enClick.onchange = () => {
          setSetting('audio.uiClick', enClick.checked);
          if (enClick.checked) soundManager.play('click');
        };
      }
      for (const kind of ['master', 'music', 'sfx']) {
        const sl = $(`#set-vol-${kind}`);
        const vl = $(`#set-vol-${kind}-v`);
        if (sl) {
          sl.oninput = () => {
            const v = Number(sl.value);
            if (vl) vl.textContent = `${v}%`;
            soundManager.setVolume(kind, v);
          };
          sl.onchange = () => {
            if (kind === 'sfx') soundManager.play('coin');
            else if (kind === 'master') soundManager.play('click');
          };
        }
      }

      // Bind Graphics tab
      box.querySelectorAll('[data-gfx]').forEach((b) => {
        b.onclick = () => {
          setSetting('graphics', b.dataset.gfx);
          render();
        };
      });

      // Bind Profile tab
      const nameInp = $('#set-profile-name');
      if (nameInp) {
        nameInp.oninput = () => {
          setSetting('profileName', nameInp.value.trim().slice(0, 12));
        };
      }
      const tkRoot = $('#set-profile-token-grid');
      if (tkRoot) {
        bindTokenGrid(tkRoot, (idx) => {
          setSetting('profileToken', idx);
          render();
        });
      }

      // Bind Guide topic pills
      box.querySelectorAll('[data-guide-topic]').forEach((b) => {
        b.onclick = () => {
          guideTopic = b.dataset.guideTopic;
          render();
        };
      });

      // Bind AI tab
      if (activeTab === 'ai' && client && !isOnline) {
        const applySave = () => {
          client.save(
            $('#set-key')?.value,
            $('#set-model')?.value,
            $('#set-ep')?.value,
            $('#set-think')?.value,
          );
        };
        const saveBtn = $('#set-save');
        if (saveBtn) {
          saveBtn.onclick = () => {
            applySave();
            const st = $('#settings-status');
            if (st) {
              st.textContent = client.enabled
                ? tr('ui.settings.savedIsOnline', { clientModel: client.model })
                : tr('ui.settings.savedNoKeyUsingBuilt');
            }
            onSave?.();
          };
        }
        const testBtn = $('#set-test');
        if (testBtn) {
          testBtn.onclick = async () => {
            const st = $('#settings-status');
            if (st) st.textContent = tr('ui.settings.testing');
            applySave();
            const r = await client.test();
            if (st) {
              st.textContent = r.ok
                ? tr('ui.settings.connectedMs', { rMs: r.ms, rReply: r.reply })
                : tr('ui.settings.connectionFailed', { v: r.error || tr('ui.settings.connectionFailed.checkKeyNetworkEndpoint') });
            }
          };
        }
      }

      // Bind Return to Menu
      const retBtn = $('#set-return-menu');
      if (retBtn && onReturnToMenu) {
        retBtn.onclick = async () => {
          this.closeModal();
          const msg = isOnline
            ? tr('ui.settings.confirmReturnOnline')
            : tr('ui.settings.confirmReturnOffline');
          const ok = await this.confirmAction(msg, tr('ui.settings.returnToMenu'), tr('common.cancel'));
          if (ok) onReturnToMenu();
        };
      }

      box.querySelector('[data-close]').onclick = () => this.closeModal();
    };

    loadModels.then(render);
  }
}
