// Modular Map Pack schema, bilingual helpers, and Game Modes
import { L } from '../i18n/index.js';
import { ttc, formatMoney } from '../data/currency.js';

/** Bilingual name property descriptor via getter */
export const bi = (vi, en) => ({
  get name() {
    return L(vi, en);
  },
});

/** Bilingual text property descriptor (accepts string or lazy function) */
export const biText = (vi, en) => ({
  get text() {
    const v = typeof vi === 'function' ? vi() : vi;
    const e = typeof en === 'function' ? en() : en;
    return L(v, e);
  },
});

/** Bilingual description property descriptor (accepts string or lazy function) */
export const biDesc = (vi, en) => ({
  get desc() {
    const v = typeof vi === 'function' ? vi() : vi;
    const e = typeof en === 'function' ? en() : en;
    return L(v, e);
  },
});

/** Bilingual Chance / Chest card helper matching existing card schema */
export const makeCard = (viFn, enFn, action) => ({
  ...biText(viFn, enFn),
  action,
});

/** Tax tile description helper */
export const taxDesc = (amount) => ({
  get desc() {
    return L(`Nộp ${formatMoney(amount)}`, `Pay ${formatMoney(amount)}`);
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
      return L('Tiệc Vui (Party)', 'Party Mode');
    },
    get desc() {
      return L(
        'Nhanh gọn & sôi động · Đấu giá đất trống · Không chứng khoán, công ty hay thể lực · 45 giây/lượt',
        'Fast & lively · Unbought land auctions · No stocks, companies, or stamina · 45s/turn',
      );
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
      return L('Tỷ Phú (Tycoon)', 'Tycoon Mode');
    },
    get desc() {
      return L(
        'Đầy đủ chiều sâu chiến thuật · Chứng khoán IPO · Thành lập công ty · Thể lực & Phí sinh hoạt · 60 giây/lượt',
        'Full strategic depth · IPO stocks · Companies · Stamina & living rent · 60s/turn',
      );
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
