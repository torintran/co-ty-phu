// 程序化音效：纯 WebAudio 合成，零外部资源
// 懒初始化，浏览器 autoplay 策略安全；音量与静音状态由 settings store 持久化
import { getSettings, setSetting, onSettingsChange } from './settings/store.js';

const BASE_MASTER_GAIN = 0.16;
const BASE_BGM_VOLUME = 0.42;
const BGM_TRACKS = {
  menu: '/audio/bgm-menu.mp3',
  game: '/audio/bgm-game.mp3',
};
const SFX_NAMES = [
  'dice', 'step', 'coin', 'pay', 'buy', 'build', 'card',
  'jail', 'bankrupt', 'win', 'trade', 'news', 'click', 'rob',
];

class SoundManager {
  constructor() {
    this._ctx = null;
    this._master = null;
    this._bgmGain = null;
    this._sfxGain = null;
    this._bgmTimer = null;
    this._bgmTrack = 'menu';
    this._bgmEls = Object.create(null); // track -> HTMLAudioElement
    this._bgmFades = new Map();
    this._bgmWanted = false;
    this._bgmRetry = 0;
    this._bgmLifecycleBound = false;
    this._sfxBufs = new Map(); // name -> AudioBuffer | 'loading' | 'failed'
    this._sfxPreloaded = false;
    const s = getSettings();
    this.enabled = !s.muted;
    this._vol = { ...s.volume };
    this._audio = { music: true, sfx: true, uiClick: true, ...(s.audio || {}) };
    onSettingsChange((next, path) => {
      if (path === 'muted') {
        this.enabled = !next.muted;
        if (!this.enabled) this.stopBgm();
        else if (this._bgmWanted && this._audio.music) this.startBgm();
        this._applyGains();
      } else if (path.startsWith('volume.')) {
        this._vol = { ...next.volume };
        this._applyGains();
      } else if (path.startsWith('audio.')) {
        this._audio = { music: true, sfx: true, uiClick: true, ...(next.audio || {}) };
        if (path === 'audio.music') {
          if (!this._audio.music) this.stopBgm();
          else if (this.enabled && this._bgmWanted) this.startBgm();
        }
        this._applyGains();
      }
    });
  }

  _ac() {
    if (typeof window === 'undefined') return null;
    if (!this._ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this._ctx = new AC();
      this._master = this._ctx.createGain();
      this._bgmGain = this._ctx.createGain();
      this._sfxGain = this._ctx.createGain();
      this._bgmGain.connect(this._master);
      this._sfxGain.connect(this._master);
      this._master.connect(this._ctx.destination);
      this._applyGains();
      this._preloadSfx();
    }
    if (this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
    return this._ctx;
  }

  _preloadSfx() {
    if (this._sfxPreloaded || typeof fetch === 'undefined') return;
    this._sfxPreloaded = true;
    for (const name of SFX_NAMES) this._loadSfx(name);
  }

  _loadSfx(name) {
    if (this._sfxBufs.has(name) || typeof fetch === 'undefined') return;
    const ctx = this._ctx;
    if (!ctx) return;
    this._sfxBufs.set(name, 'loading');
    fetch(`/audio/sfx/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((ab) => ctx.decodeAudioData(ab))
      .then((buf) => { this._sfxBufs.set(name, buf); })
      .catch(() => { this._sfxBufs.set(name, 'failed'); });
  }

  _playSample(name) {
    const ctx = this._ac();
    if (!ctx) return false;
    const buf = this._sfxBufs.get(name);
    if (!buf || typeof buf === 'string') {
      if (!buf && SFX_NAMES.includes(name)) this._loadSfx(name);
      return false;
    }
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = name === 'click' ? 1.4 : 2.6;
      src.connect(g);
      g.connect(this._sfxGain || this._master);
      src.start();
      return true;
    } catch {
      return false;
    }
  }

  _targetBgmVol() {
    if (!this.enabled || !this._audio.music) return 0;
    const master = (this._vol.master ?? 100) / 100;
    const music = (this._vol.music ?? 100) / 100;
    return Math.max(0, Math.min(1, BASE_BGM_VOLUME * master * music));
  }

  _applyGains() {
    if (this._master) {
      const master = this.enabled ? (this._vol.master ?? 100) / 100 : 0;
      const music = (this._vol.music ?? 100) / 100;
      const sfx = (this._vol.sfx ?? 100) / 100;
      this._master.gain.value = BASE_MASTER_GAIN * master;
      if (this._bgmGain) this._bgmGain.gain.value = music;
      if (this._sfxGain) this._sfxGain.gain.value = sfx;
    }
    const activeEl = this._bgmEls[this._bgmTrack];
    if (activeEl && !activeEl.paused && !this._bgmFades.has(activeEl)) {
      activeEl.volume = this._targetBgmVol();
    }
  }

  /** Set volume (0..100) for 'master' | 'music' | 'sfx'. */
  setVolume(kind, value) {
    const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
    setSetting(`volume.${kind}`, v);
  }

  setMuted(muted) {
    setSetting('muted', !!muted);
    if (!muted) this.startBgm();
    return this.enabled;
  }

  toggle() {
    const nextMuted = this.enabled;
    setSetting('muted', nextMuted);
    if (!nextMuted) this.startBgm();
    return this.enabled;
  }

  /** 基础音符：freq 起 → freqEnd（可选滑音），dur 秒 */
  _tone({ freq = 440, freqEnd = null, dur = 0.15, type = 'sine', vol = 1, delay = 0, filterFreq = null, bus = 'sfx' }) {
    const ctx = this._ac();
    if (!ctx || !this.enabled) return;
    const out = bus === 'bgm' ? this._bgmGain : this._sfxGain;
    try {
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      let node = osc;
      if (filterFreq) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = filterFreq;
        osc.connect(f);
        node = f;
      }
      node.connect(g);
      g.connect(out || this._master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch {}
  }

  /** 噪声（嗖/骰子） */
  _noise({ dur = 0.2, vol = 0.6, delay = 0, filterFrom = 4000, filterTo = 400 }) {
    const ctx = this._ac();
    if (!ctx || !this.enabled) return;
    try {
      const t0 = ctx.currentTime + delay;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(filterFrom, t0);
      f.frequency.exponentialRampToValueAtTime(Math.max(40, filterTo), t0 + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(f);
      f.connect(g);
      g.connect(this._sfxGain || this._master);
      src.start(t0);
    } catch {}
  }

  play(name) {
    if (!this.enabled) return;
    if (name === 'click') {
      if (!this._audio.uiClick) return;
    } else if (!this._audio.sfx) {
      return;
    }
    if (this._playSample(name)) return;
    try {
      switch (name) {
        case 'dice':
          this._noise({ dur: 0.08, vol: 0.5, filterFrom: 2500, filterTo: 1200 });
          this._noise({ dur: 0.08, vol: 0.5, delay: 0.12, filterFrom: 2200, filterTo: 1000 });
          this._tone({ freq: 180, freqEnd: 90, dur: 0.12, type: 'square', vol: 0.4, delay: 0.26 });
          break;
        case 'step': this._tone({ freq: 520, dur: 0.06, type: 'triangle', vol: 0.5 }); break;
        case 'coin':
          this._tone({ freq: 880, dur: 0.09, type: 'sine', vol: 0.7 });
          this._tone({ freq: 1320, dur: 0.14, type: 'sine', vol: 0.7, delay: 0.09 });
          break;
        case 'pay':
          this._tone({ freq: 660, dur: 0.1, type: 'sine', vol: 0.6 });
          this._tone({ freq: 440, dur: 0.16, type: 'sine', vol: 0.6, delay: 0.1 });
          break;
        case 'buy':
          [523, 659, 784].forEach((f, i) => this._tone({ freq: f, dur: 0.16, type: 'triangle', vol: 0.6, delay: i * 0.07 }));
          break;
        case 'build':
          this._tone({ freq: 300, freqEnd: 700, dur: 0.22, type: 'sawtooth', vol: 0.4, filterFreq: 1500 });
          this._noise({ dur: 0.06, vol: 0.4, delay: 0.2, filterFrom: 3000, filterTo: 2000 });
          break;
        case 'card': this._noise({ dur: 0.28, vol: 0.5, filterFrom: 900, filterTo: 5200 }); break;
        case 'jail':
          this._tone({ freq: 220, dur: 0.2, type: 'square', vol: 0.5 });
          this._tone({ freq: 165, dur: 0.3, type: 'square', vol: 0.5, delay: 0.2 });
          break;
        case 'bankrupt': this._tone({ freq: 500, freqEnd: 80, dur: 0.9, type: 'sawtooth', vol: 0.5, filterFreq: 1200 }); break;
        case 'win':
          [523, 659, 784, 1047, 1319].forEach((f, i) => this._tone({ freq: f, dur: 0.28, type: 'triangle', vol: 0.7, delay: i * 0.12 }));
          break;
        case 'trade':
          this._tone({ freq: 587, dur: 0.12, type: 'triangle', vol: 0.6 });
          this._tone({ freq: 880, dur: 0.18, type: 'triangle', vol: 0.6, delay: 0.1 });
          break;
        case 'news':
          this._tone({ freq: 988, dur: 0.09, type: 'sine', vol: 0.55 });
          this._tone({ freq: 988, dur: 0.12, type: 'sine', vol: 0.55, delay: 0.14 });
          break;
        case 'click': this._tone({ freq: 900, dur: 0.03, type: 'sine', vol: 0.35 }); break;
        case 'rob': this._noise({ dur: 0.2, vol: 0.55, filterFrom: 3500, filterTo: 500 }); this._tone({ freq: 700, freqEnd: 1100, dur: 0.15, type: 'sine', vol: 0.5, delay: 0.12 }); break;
      }
    } catch {}
  }

  _getBgmEl(track) {
    if (typeof Audio === 'undefined' || !BGM_TRACKS[track]) return null;
    if (!this._bgmEls[track]) {
      const el = new Audio(BGM_TRACKS[track]);
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
      // `loop` needs a seekable file. If the server ignored Range (or the decoder gave up),
      // the element ends instead of looping: restart it ourselves.
      el.addEventListener('ended', () => this._restartBgmEl(track));
      el.addEventListener('error', () => {
        if (this._bgmRetry >= 3) return;
        this._bgmRetry++;
        setTimeout(() => this._restartBgmEl(track, true), 1500 * this._bgmRetry);
      });
      el.addEventListener('playing', () => { this._bgmRetry = 0; });
      this._bgmEls[track] = el;
    }
    return this._bgmEls[track];
  }

  _bgmShouldPlay(track) {
    return this._bgmWanted && this.enabled && this._audio.music && this._bgmTrack === track;
  }

  _restartBgmEl(track, reload = false) {
    const el = this._bgmEls[track];
    if (!el || !this._bgmShouldPlay(track)) return;
    const seekable = el.seekable && el.seekable.length > 0 && el.seekable.start(0) <= 0.01;
    try {
      if (reload || !seekable) el.load(); // fetch again from byte 0
      else el.currentTime = 0;
    } catch { /* */ }
    const p = el.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
    if (!this._bgmFades.has(el)) el.volume = this._targetBgmVol();
  }

  /** Resume BGM after the tab comes back (mobile browsers pause media in the background). */
  _bindBgmLifecycle() {
    if (this._bgmLifecycleBound || typeof document === 'undefined') return;
    this._bgmLifecycleBound = true;
    const resume = () => {
      if (document.hidden) return;
      if (this._ctx && this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
      const el = this._bgmEls[this._bgmTrack];
      if (this._bgmShouldPlay(this._bgmTrack) && (!el || el.paused || el.ended)) this.startBgm();
    };
    document.addEventListener('visibilitychange', resume);
    addEventListener('pageshow', resume);
    addEventListener('focus', resume);
  }

  _fadeEl(el, toVol, durMs = 700, pauseAtZero = false) {
    if (!el) return;
    const prev = this._bgmFades.get(el);
    if (prev) clearInterval(prev);
    const fromVol = el.volume;
    const steps = Math.max(1, Math.round(durMs / 35));
    let step = 0;
    const timer = setInterval(() => {
      step++;
      const k = Math.min(1, step / steps);
      el.volume = Math.max(0, Math.min(1, fromVol + (toVol - fromVol) * k));
      if (k >= 1) {
        clearInterval(timer);
        this._bgmFades.delete(el);
        if (pauseAtZero && toVol <= 0.001) {
          el.pause();
        }
      }
    }, 35);
    this._bgmFades.set(el, timer);
  }

  /** Switch BGM track ('menu' | 'game') with a smooth crossfade. */
  setBgmTrack(track) {
    if (!BGM_TRACKS[track]) return;
    const prevTrack = this._bgmTrack;
    this._bgmTrack = track;
    if (!this.enabled || !this._bgmWanted) return;
    if (prevTrack !== track && this._bgmEls[prevTrack] && !this._bgmEls[prevTrack].paused) {
      this._fadeEl(this._bgmEls[prevTrack], 0, 700, true);
    }
    this.startBgm(track);
  }

  startBgm(track = null) {
    if (track && BGM_TRACKS[track]) this._bgmTrack = track;
    this._bgmWanted = true;
    this._bindBgmLifecycle();
    if (!this.enabled || !this._audio.music || typeof window === 'undefined') return;
    const el = this._getBgmEl(this._bgmTrack);
    if (!el) return this._startSynthBgm();

    // Stop any other track that might still be playing
    for (const [k, other] of Object.entries(this._bgmEls)) {
      if (k !== this._bgmTrack && other && !other.paused) {
        this._fadeEl(other, 0, 700, true);
      }
    }
    if (this._bgmTimer) { clearInterval(this._bgmTimer); this._bgmTimer = null; }

    const target = this._targetBgmVol();
    if (el.ended) el.currentTime = 0;
    if (!el.paused) {
      this._fadeEl(el, target, 400, false);
      return;
    }
    el.volume = 0;
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (this.enabled && this._bgmTrack && this._bgmEls[this._bgmTrack] === el) {
          this._fadeEl(el, this._targetBgmVol(), 650, false);
        } else {
          el.pause();
        }
      }).catch(() => {
        // Autoplay blocked until next user gesture; keep _bgmWanted = true
      });
    } else {
      this._fadeEl(el, target, 650, false);
    }
  }

  _startSynthBgm() {
    const ctx = this._ac();
    if (!ctx || this._bgmTimer || !this.enabled) return;
    const chords = [
      [523.2, 659.2, 784.0],
      [440.0, 523.2, 659.2],
      [349.2, 440.0, 523.2],
      [392.0, 493.9, 587.3],
    ];
    let step = 0;
    const playChord = () => {
      if (!this.enabled) return;
      const chord = chords[step++ % chords.length];
      for (const f of chord) this._tone({ freq: f, dur: 1.5, type: 'sine', vol: 0.15, filterFreq: 1200, bus: 'bgm' });
      this._tone({ freq: chord[0] / 4, dur: 1.5, type: 'triangle', vol: 0.12, filterFreq: 600, bus: 'bgm' });
    };
    playChord();
    this._bgmTimer = setInterval(playChord, 1200);
  }

  stopBgm() {
    if (this._bgmTimer) { clearInterval(this._bgmTimer); this._bgmTimer = null; }
    for (const el of Object.values(this._bgmEls)) {
      const t = this._bgmFades.get(el);
      if (t) { clearInterval(t); this._bgmFades.delete(el); }
      try { el.pause(); } catch { /* */ }
    }
  }
}

export const soundManager = new SoundManager();
