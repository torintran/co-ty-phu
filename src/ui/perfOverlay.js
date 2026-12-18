// Lightweight FPS & online RTT (ping) HUD overlay controlled by Settings.
import { getSettings, onSettingsChange } from '../settings/store.js';

export class PerfOverlay {
  constructor(el) {
    this.el = el;
    this._frames = 0;
    this._lastSample = performance.now();
    this._fps = 0;
    this._pingMs = null;
    this._pingSamples = [];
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
    if (!online) { this._pingMs = null; this._pingSamples = []; }
    this.el?.classList.toggle('in-game', !!inGame);
    this._syncVisibility();
  }

  // One reading can land while the page is busy drawing or applying a game update,
  // which adds that wait to the round trip. Show the median of the last 5 readings
  // so a single slow one doesn't move the number.
  setPing(ms) {
    if (ms == null || !Number.isFinite(ms)) {
      this._pingMs = null;
      this._pingSamples = [];
    } else {
      this._pingSamples.push(Math.max(0, ms));
      if (this._pingSamples.length > 5) this._pingSamples.shift();
      const sorted = [...this._pingSamples].sort((a, b) => a - b);
      this._pingMs = Math.round(sorted[(sorted.length - 1) >> 1]);
    }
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
