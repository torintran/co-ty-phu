// Lightweight FPS & online RTT (ping) HUD overlay controlled by Settings.
import { getSettings, onSettingsChange } from '../settings/store.js';

export class PerfOverlay {
  constructor(el) {
    this.el = el;
    this._frames = 0;
    this._lastSample = performance.now();
    this._fps = 0;
    this._pingMs = null;
    this._inGame = false;
    this._online = false;
    this._unsubFrame = null;
    this._unsubSettings = onSettingsChange(() => this._syncVisibility());
    this._syncVisibility();
  }

  bindWorld(world) {
    this._unsubFrame?.();
    if (!world?.onFrame) return;
    this._unsubFrame = world.onFrame((now) => {
      this._frames++;
      const elapsed = now - this._lastSample;
      if (elapsed >= 500) {
        this._fps = Math.round((this._frames * 1000) / elapsed);
        this._frames = 0;
        this._lastSample = now;
        this._render();
      }
    });
  }

  setContext({ inGame = false, online = false } = {}) {
    this._inGame = inGame;
    this._online = online;
    if (!online) this._pingMs = null;
    this.el?.classList.toggle('in-game', !!inGame);
    this._syncVisibility();
  }

  setPing(ms) {
    this._pingMs = ms == null ? null : Math.max(0, Math.round(ms));
    this._render();
  }

  _syncVisibility() {
    if (!this.el) return;
    const s = getSettings();
    const show = s.showFps || (s.showPing && this._online);
    this.el.classList.toggle('hidden', !show);
    if (show) this._render();
  }

  _render() {
    if (!this.el || this.el.classList.contains('hidden')) return;
    const s = getSettings();
    const parts = [];
    if (s.showFps) {
      const cls = this._fps >= 50 ? 'perf-good' : this._fps >= 30 ? 'perf-warn' : 'perf-bad';
      parts.push(`<span class="perf-item ${cls}">${this._fps} FPS</span>`);
    }
    if (s.showPing && this._online) {
      if (this._pingMs == null) {
        parts.push('<span class="perf-item perf-muted">… ms</span>');
      } else {
        const cls = this._pingMs <= 80 ? 'perf-good' : this._pingMs <= 180 ? 'perf-warn' : 'perf-bad';
        parts.push(`<span class="perf-item ${cls}">${this._pingMs} ms</span>`);
      }
    }
    this.el.innerHTML = parts.join('<span class="perf-sep">·</span>');
  }
}
