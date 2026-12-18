// Player preferences (sound, display, graphics, profile) kept in localStorage.
// DOM-free so audio.js and tests can import it; in Node it just keeps the defaults in memory.
const KEY = 'df_settings_v1';
const LEGACY_SOUND_KEY = 'df_sound';

/** Graphics presets: max device pixel ratio and whether shadows are drawn. */
export const GRAPHICS_PRESETS = {
  low: { pixelRatio: 1, shadows: false, shadowMapSize: 1024 },
  medium: { pixelRatio: 1.5, shadows: true, shadowMapSize: 1024 },
  high: { pixelRatio: 2, shadows: true, shadowMapSize: 2048 },
};

export const DEFAULT_SETTINGS = Object.freeze({
  muted: false,
  volume: { master: 100, music: 100, sfx: 100 }, // 0..100
  audio: { music: true, sfx: true, uiClick: true },
  showFps: false,
  showPing: true,
  graphics: 'high',
  profileName: '',
  profileToken: 0, // 0..7, index into TOKEN_LABELS
});

const storage = (() => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
})();

function clone(o) { return JSON.parse(JSON.stringify(o)); }

function load() {
  const s = clone(DEFAULT_SETTINGS);
  if (!storage) return s;
  try {
    const raw = JSON.parse(storage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      Object.assign(s, raw, {
        volume: { ...s.volume, ...(raw.volume || {}) },
        audio: { ...s.audio, ...(raw.audio || {}) },
      });
    } else if (storage.getItem(LEGACY_SOUND_KEY) === '0') {
      s.muted = true; // migrate the old on/off sound flag
    }
  } catch { /* corrupt value: keep defaults */ }
  if (!GRAPHICS_PRESETS[s.graphics]) s.graphics = DEFAULT_SETTINGS.graphics;
  if (!Number.isInteger(s.profileToken) || s.profileToken < 0 || s.profileToken > 7) s.profileToken = 0;
  return s;
}

let current = load();
const listeners = new Set();

/** Current settings (treat as read-only; change them with setSetting). */
export function getSettings() { return current; }

/**
 * Change one setting. `path` is a key or a dotted key such as 'volume.music'.
 * Saves to localStorage and notifies listeners with (settings, path).
 */
export function setSetting(path, value) {
  const parts = path.split('.');
  let obj = current;
  for (let i = 0; i < parts.length - 1; i++) obj = obj[parts[i]];
  const last = parts[parts.length - 1];
  if (obj[last] === value) return;
  obj[last] = value;
  try { storage?.setItem(KEY, JSON.stringify(current)); } catch { /* quota / private mode */ }
  for (const fn of listeners) {
    try { fn(current, path); } catch (e) { console.error('[settings listener]', e); }
  }
}

/** Subscribe to changes; returns an unsubscribe function. */
export function onSettingsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
