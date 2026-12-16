import { tr, getLocaleTag } from '../i18n/index.js';

/**
 * Đồng Tỷ Phú / Tycoon Coin (Ŧ)
 * Internal integer scale: classic value × 10_000
 * Compact formatting adapts to current language:
 *   - VI: Tỷ (10^9), Tr (10^6), K (10^3)
 *   - EN: B  (10^9), M  (10^6), K (10^3)
 */

export const CURRENCY_SYMBOL = 'Ŧ';
export const MONEY_SCALE = 10_000;

const DEFAULT_CURRENCY = {
  symbol: '₫',
  position: 'suffix',
  space: false,
  nameKey: 'map.vietnam.currencyName',
};

let activeCurrency = { ...DEFAULT_CURRENCY };

/**
 * Set the active map currency (e.g. Vietnam ₫, Japan ¥, Europe €, Classic Ŧ).
 * @param {{ symbol?: string, position?: 'prefix'|'suffix', space?: boolean, nameKey?: string } | null} cfg
 */
export function setActiveCurrency(cfg) {
  if (!cfg || typeof cfg !== 'object') {
    activeCurrency = { ...DEFAULT_CURRENCY };
    return activeCurrency;
  }
  activeCurrency = {
    symbol: typeof cfg.symbol === 'string' && cfg.symbol ? cfg.symbol : DEFAULT_CURRENCY.symbol,
    position: cfg.position === 'prefix' ? 'prefix' : 'suffix',
    space: Boolean(cfg.space),
    nameKey: cfg.nameKey || DEFAULT_CURRENCY.nameKey,
  };
  return activeCurrency;
}

export function getActiveCurrency() {
  return { ...activeCurrency };
}

export function getCurrencyName() {
  return tr(activeCurrency.nameKey);
}

export const CURRENCY_NAME = 'Đồng Tỷ Phú';

/** Scale classic Monopoly units to internal integer */
export const ttc = (classic) => Math.round(Number(classic) * MONEY_SCALE);

/**
 * Format money with locale-aware compact units and active map currency
 * @param {number} n internal integer
 * @param {{ compact?: boolean, sign?: boolean }} [opt]
 */
export function formatMoney(n, opt = {}) {
  const { compact = true, sign = false } = opt;
  const v = Math.round(Number(n) || 0);
  const neg = v < 0;
  const abs = Math.abs(v);
  let body;
  if (compact && abs >= 1_000_000_000) {
    body = tr('number.billions', { n: trimNum(abs / 1_000_000_000) });
  } else if (compact && abs >= 1_000_000) {
    body = tr('number.millions', { n: trimNum(abs / 1_000_000) });
  } else if (compact && abs >= 10_000) {
    body = tr('number.thousands', { n: trimNum(abs / 1_000) });
  } else {
    body = abs.toLocaleString(getLocaleTag());
  }
  const prefix = neg ? '-' : (sign && v > 0 ? '+' : '');
  const sym = activeCurrency.symbol;
  const sep = activeCurrency.space ? ' ' : '';
  if (activeCurrency.position === 'suffix') {
    return `${prefix}${body}${sep}${sym}`;
  }
  return `${prefix}${sym}${sep}${body}`;
}

function trimNum(x) {
  if (x >= 100) return String(Math.round(x));
  if (x >= 10) return (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, '');
  return (Math.round(x * 100) / 100).toFixed(2).replace(/\.?0+$/, '') || '0';
}

export function getCurrencyRealMap() {
  return tr('data.currency.startingCapitalPassingStartGrants', { money: formatMoney(ttc(1500)), money2: formatMoney(ttc(200)) });
}

export const CURRENCY_REAL_MAP = 'Khởi điểm Ŧ15 Tr vốn kinh doanh · Qua ô Khởi nghiệp nhận Ŧ2 Tr';
