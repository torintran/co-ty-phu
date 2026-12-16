// i18n engine: key-based translations loaded from src/i18n/locales/<code>.js (see docs/I18N.md).
// Works in the browser (localStorage + DOM sync) and in Node (server, tests).
//
//   tr('ui.bank.redeem')                 -> 'Chuộc lại' / 'Redeem'
//   tr('common.pay', { money: '200₫' })   -> placeholders {money} are replaced
//   trList('clock.weekdays')             -> a list value (array) in the current language
import { LOCALES } from './locales/index.js';

const LS_LANG = 'ctp_lang';
const DICTS = new Map(LOCALES.map((d) => [d._meta.code, d]));
const DEFAULT_LANG = LOCALES[0]._meta.code;
const FALLBACK_LANG = DICTS.has('en') ? 'en' : DEFAULT_LANG;

let currentLang = DEFAULT_LANG;
try {
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem(LS_LANG);
    if (DICTS.has(saved)) currentLang = saved;
  }
} catch { /* Node / restricted storage */ }

const listeners = new Set();
const warned = new Set();

/** Raw value for a key: current language, then English, then the default language. */
function lookup(key) {
  for (const code of [currentLang, FALLBACK_LANG, DEFAULT_LANG]) {
    const v = DICTS.get(code)?.[key];
    if (v !== undefined) return v;
  }
  if (!warned.has(key)) { warned.add(key); console.warn(`[i18n] missing key: ${key}`); }
  return undefined;
}

function fill(str, vars) {
  if (!vars || typeof str !== 'string') return str;
  return str.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
}

/** Translate a key in the current language, filling {placeholders} from `vars`. */
export function tr(key, vars = null) {
  const v = lookup(key);
  if (v === undefined) return key;
  return fill(Array.isArray(v) ? v.join(', ') : v, vars);
}

/** Same as tr(); kept for the data-i18n attributes and older call sites. */
export const t = tr;

/** A list value (e.g. weekday names, banter lines) in the current language. */
export function trList(key, vars = null) {
  const v = lookup(key);
  if (v === undefined) return [];
  return (Array.isArray(v) ? v : [v]).map((s) => fill(s, vars));
}

export function getLang() {
  return currentLang;
}

/** BCP 47 tag for Intl / toLocaleString, e.g. 'vi-VN'. */
export function getLocaleTag() {
  return DICTS.get(currentLang)._meta.localeTag;
}

/** Registered languages: [{ code, name, flag, localeTag }]. */
export function listLanguages() {
  return LOCALES.map((d) => ({ ...d._meta }));
}

export function setLang(lang) {
  if (!DICTS.has(lang) || lang === currentLang) return currentLang;
  currentLang = lang;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LS_LANG, lang);
  } catch { /* */ }
  applyStaticI18n();
  for (const fn of listeners) {
    try { fn(currentLang); } catch (e) { console.error('[i18n listener]', e); }
  }
  return currentLang;
}

/** Switch to the next registered language (wraps around). */
export function toggleLang() {
  const i = LOCALES.findIndex((d) => d._meta.code === currentLang);
  return setLang(LOCALES[(i + 1) % LOCALES.length]._meta.code);
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Sync all static DOM elements decorated with data-i18n* attributes */
export function applyStaticI18n() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = currentLang;
  document.title = tr('app.title');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = tr(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = tr(el.dataset.i18nHtml);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = tr(el.dataset.i18nTitle);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = tr(el.dataset.i18nPlaceholder);
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', tr(el.dataset.i18nAria));
  });
  const i = LOCALES.findIndex((d) => d._meta.code === currentLang);
  const cur = LOCALES[i]._meta;
  const next = LOCALES[(i + 1) % LOCALES.length]._meta;
  document.querySelectorAll('.lang-toggle-btn').forEach((btn) => {
    btn.textContent = `${cur.flag} ${cur.code.toUpperCase()} | ${next.code.toUpperCase()}`;
    btn.title = tr('lang.toggleTitle');
  });
}
