// Locale-backed `name` / `desc` fields that stay live when the language changes, even after `...spread`.
import { tr } from './index.js';

export const NAME_KEY = Symbol('nameKey');
export const DESC_KEY = Symbol('descKey');

/** `{ ...bi('map.vietnam.haLongBay') }` → translated `name` (call liveText on the result to keep it live). */
export const bi = (key) => ({ name: tr(key), [NAME_KEY]: key });

/** `{ ...biDesc(localeKey) }` → translated `desc`. */
export const biDesc = (key) => ({ desc: tr(key), [DESC_KEY]: key });

/**
 * Object spread copies a getter's current value, so spread `bi()` fields would freeze in the
 * language active at import time. This turns them back into getters that read the current locale.
 * @template T @param {T} obj @returns {T}
 */
export function liveText(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (obj[NAME_KEY]) {
    const key = obj[NAME_KEY];
    Object.defineProperty(obj, 'name', { get: () => tr(key), enumerable: true, configurable: true });
  }
  if (obj[DESC_KEY]) {
    const key = obj[DESC_KEY];
    Object.defineProperty(obj, 'desc', { get: () => tr(key), enumerable: true, configurable: true });
  }
  return obj;
}
