// World mixin: floating chat text ("danmaku") over the board.
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const MAX_WORLD_DANMAKU = 3;
const WORLD_DANMAKU_COOLDOWN_MS = 1600;

export class DanmakuMixin {
  /**
   * 场景内 3D 弹幕（仅展示重要事件，限流防卡顿）
   * @param {string} html
   * @param {string} [cls]
   */
  spawnWorldDanmaku(html, cls = '') {
    // Only show key events on-screen; routine/muted logs stay in the right-hand transaction log
    if (!cls || cls === 'muted') return;
    const now = performance.now();
    if (this._lastDanmakuAt && now - this._lastDanmakuAt < WORLD_DANMAKU_COOLDOWN_MS) return;

    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const text = (tmp.textContent || '').trim();
    if (!text) return;
    this._lastDanmakuAt = now;

    const el = document.createElement('div');
    el.className = `world-danmaku${cls ? ` ${cls}` : ''}`;
    el.textContent = text.length > 72 ? `${text.slice(0, 71)}…` : text;

    const obj = new CSS2DObject(el);
    const y = 3.8 + Math.random() * 3.8;
    const z = -4 + Math.random() * 8;
    const x0 = -14;
    const x1 = 14;
    obj.position.set(x0, y, z);
    this.scene.add(obj);

    const dur = 4.2 + Math.min(1.6, text.length * 0.025);
    const entry = { obj, el, start: now, dur, x0, x1, y, z, lastOp: -1 };
    this.worldDanmaku.push(entry);

    while (this.worldDanmaku.length > MAX_WORLD_DANMAKU) {
      const old = this.worldDanmaku.shift();
      old.obj.parent?.remove(old.obj);
      old.el.remove();
    }
  }

  _tickWorldDanmaku(now) {
    if (!this.worldDanmaku.length) return;
    const remain = [];
    for (const d of this.worldDanmaku) {
      const k = (now - d.start) / (d.dur * 1000);
      if (k >= 1) {
        d.obj.parent?.remove(d.obj);
        d.el.remove();
        continue;
      }
      d.obj.position.x = d.x0 + (d.x1 - d.x0) * k;
      d.obj.position.y = d.y + Math.sin(k * Math.PI) * 0.45;
      const op = k < 0.1 ? +(k / 0.1).toFixed(2) : k > 0.8 ? +((1 - k) / 0.2).toFixed(2) : 1;
      if (op !== d.lastOp) {
        d.lastOp = op;
        d.el.style.opacity = String(Math.max(0, Math.min(1, op)));
      }
      remain.push(d);
    }
    this.worldDanmaku = remain;
  }
}
