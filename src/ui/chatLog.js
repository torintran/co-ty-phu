// UI mixin: game log and chat panel.
export class ChatLogMixin {
  _sendChat() {
    const text = this.el.chatInput.value.trim();
    if (!text) return;
    this.el.chatInput.value = '';
    this.onChatSend?.(text);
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
}
