// World mixin: floating chat text ("danmaku") over the board.
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

export class DanmakuMixin {
  /**
   * 场景内 3D 弹幕（操作日志 / 战报）
   * @param {string} html
   * @param {string} [cls]
   */
  spawnWorldDanmaku(html, cls = '') {
    // 去标签取纯文本，保留简短样式 class
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const text = (tmp.textContent || '').trim();
    if (!text) return;

    const el = document.createElement('div');
    el.className = `world-danmaku${cls ? ` ${cls}` : ''}`;
    el.textContent = text;

    const obj = new CSS2DObject(el);
    const y = 3.2 + Math.random() * 5.5;
    const z = -6 + Math.random() * 12;
    const x0 = -16 - Math.random() * 4;
    const x1 = 16 + Math.random() * 4;
    obj.position.set(x0, y, z);
    this.scene.add(obj);

    const dur = 8 + Math.min(5, text.length * 0.08);
    const start = performance.now();
    const entry = { obj, el, start, dur, x0, x1, y, z };
    this.worldDanmaku.push(entry);

    // 过多清理
    while (this.worldDanmaku.length > 28) {
      const old = this.worldDanmaku.shift();
      old.obj.parent?.remove(old.obj);
      old.el.remove();
    }
  }

  _tickWorldDanmaku(now) {
    const remain = [];
    for (const d of this.worldDanmaku) {
      const k = (now - d.start) / (d.dur * 1000);
      if (k >= 1) {
        d.obj.parent?.remove(d.obj);
        d.el.remove();
        continue;
      }
      d.obj.position.x = d.x0 + (d.x1 - d.x0) * k;
      d.obj.position.y = d.y + Math.sin(k * Math.PI) * 0.6;
      // 淡入淡出
      const opacity = k < 0.08 ? k / 0.08 : k > 0.82 ? (1 - k) / 0.18 : 1;
      d.el.style.opacity = String(Math.max(0, Math.min(1, opacity)));
      remain.push(d);
    }
    this.worldDanmaku = remain;
  }
}
