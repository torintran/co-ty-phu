// UI mixin: settings panel (DeepSeek key, sound, options).
import { tr } from '../../i18n/index.js';
import { $ } from '../helpers.js';

export class SettingsPanelMixin {
  // ---------- AI Settings ----------
  openSettings(client, onSave) {
    if (this.modalOpen) return;
    import('../../llm/deepseek.js').then(({ DEEPSEEK_MODELS }) => {
      const models = DEEPSEEK_MODELS || [];
      const modelOpts = models.map((m) =>
        `<option value="${m.id}" ${client.model === m.id ? 'selected' : ''}>${m.label}</option>`,
      ).join('');
      this._openModal(`
      <h2>⚙️ ${tr('ui.settings.deepseekAiSettings')}</h2>
      <div class="modal-body">
        <p class="muted" style="margin-bottom:10px;line-height:1.5">
          ${tr('ui.settings.docsApiDocsDeepseekCom')}
        </p>
        <div class="settings-row">
          <label>${tr('ui.settings.apiKeyStoredLocallyIn')}</label>
          <input type="password" id="set-key" placeholder="sk-..." value="${client.key || ''}" autocomplete="off" />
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
          <input type="text" id="set-ep" placeholder="https://api.deepseek.com/chat/completions" value="${client.endpoint || ''}" />
        </div>
        <div id="settings-status" class="muted">
          ${client.enabled
            ? tr('ui.settings.configuredCallsTokens', { clientModel: client.model, statsCalls: client.stats.calls, statsTokens: client.stats.tokens })
            : tr('ui.settings.noKeyConfiguredAiUses')}
        </div>
      </div>
      <div class="btn-row">
        <button class="primary" id="set-save">${tr('ui.settings.save')}</button>
        <button id="set-test">${tr('ui.settings.testConnection')}</button>
        <button data-close>${tr('common.close')}</button>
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
          ? tr('ui.settings.savedIsOnline', { clientModel: client.model })
          : tr('ui.settings.savedNoKeyUsingBuilt');
        onSave?.();
      };
      $('#set-test').onclick = async () => {
        $('#settings-status').textContent = tr('ui.settings.testing');
        applySave();
        const r = await client.test();
        $('#settings-status').textContent = r.ok
          ? tr('ui.settings.connectedMs', { rMs: r.ms, rReply: r.reply })
          : tr('ui.settings.connectionFailed', { v: r.error || tr('ui.settings.connectionFailed.checkKeyNetworkEndpoint') });
      };
      this.el.modalBox.querySelector('[data-close]').onclick = () => this.closeModal();
    });
  }
}
