// UI mixin: settings panel (DeepSeek key, sound, options).
import { L } from '../../i18n/index.js';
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
}
