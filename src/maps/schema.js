// Modular Map Pack schema, bilingual helpers, and Game Modes
import { tr } from '../i18n/index.js';
import { ttc, formatMoney } from '../data/currency.js';

/** Translated `name` getter: `...bi('map.vietnam.haLongBay')` (text lives in src/i18n/locales/*.js). */
export const bi = (key) => ({
  get name() {
    return tr(key);
  },
});

/** Translated `desc` getter for a locale key. */
export const biDesc = (key) => ({
  get desc() {
    return tr(key);
  },
});

/** Chance / Risk card: `textFn` returns the translated text, e.g. a tr() call with a map.<id>.* key. */
export const makeCard = (textFn, action) => ({
  get text() {
    return textFn();
  },
  action,
});

/** Tax tile description helper */
export const taxDesc = (amount) => ({
  get desc() {
    return tr('common.pay', { money: formatMoney(amount) });
  },
});

/** Scale classic Monopoly price/amount to Tycoon Coin internal integer */
export const P = (n) => ttc(n);

/** Scale classic Monopoly rent table array to Tycoon Coin internal integers */
export const R = (arr) => arr.map(ttc);

/** Game Mode definitions (Party vs Tycoon) */
export const GAME_MODES = {
  party: {
    id: 'party',
    get name() {
      return tr('map.schema.partyMode');
    },
    get desc() {
      return tr('map.schema.fastLivelyUnboughtLandAuctions');
    },
    enableStocks: false,
    enableCompany: false,
    enableLivingRent: false,
    enableStamina: false,
    enableAuction: true,
    turnTimerSec: 45,
  },
  tycoon: {
    id: 'tycoon',
    get name() {
      return tr('map.schema.tycoonMode');
    },
    get desc() {
      return tr('map.schema.fullStrategicDepthIpoStocks');
    },
    enableStocks: true,
    enableCompany: true,
    enableLivingRent: true,
    enableStamina: true,
    enableAuction: false,
    turnTimerSec: 60,
  },
};

/**
 * Validate a MapPack object structurally.
 * Throws an Error if invalid; returns true if valid.
 */
export function validateMapPack(pack) {
  if (!pack || typeof pack !== 'object') throw new Error('MapPack must be an object');
  if (!pack.id || typeof pack.id !== 'string') throw new Error('MapPack missing string id');
  if (!Array.isArray(pack.tiles) || pack.tiles.length !== 40) {
    throw new Error(`MapPack "${pack.id}" must have exactly 40 tiles (got ${pack.tiles?.length})`);
  }
  if (!pack.groups || typeof pack.groups !== 'object') {
    throw new Error(`MapPack "${pack.id}" missing groups`);
  }
  for (let i = 0; i < pack.tiles.length; i++) {
    const t = pack.tiles[i];
    if (!t || !t.type) throw new Error(`MapPack "${pack.id}" tile[${i}] missing type`);
    if (t.type === 'property' && !pack.groups[t.color]) {
      throw new Error(`MapPack "${pack.id}" tile[${i}] references unknown group "${t.color}"`);
    }
  }
  if (!pack.decks || !Array.isArray(pack.decks.chance) || !Array.isArray(pack.decks.chest)) {
    throw new Error(`MapPack "${pack.id}" missing decks.chance or decks.chest`);
  }
  return true;
}
