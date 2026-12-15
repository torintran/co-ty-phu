// Classic Business Map Pack — wraps the existing 40-tile business board into the MapPack schema
import { L } from '../i18n/index.js';
import { TILES, INDUSTRIES } from '../data/tiles.js';
import { CHANCE_CARDS, CHEST_CARDS } from '../data/cards.js';
import { bi, biDesc } from './schema.js';

const CLASSIC_GROUPS = Object.fromEntries(
  Object.entries(INDUSTRIES).map(([key, g]) => [
    key,
    {
      get name() { return g.name; },
      icon: g.icon,
      hex: g.hex,
      css: g.css,
      facadeKey: key,
    },
  ]),
);

export const CLASSIC_BIZ_MAP = {
  id: 'classic-biz',
  flag: '💼',
  currency: { symbol: 'Ŧ', position: 'prefix', space: false, nameVi: 'Đồng Tỷ Phú', nameEn: 'Tycoon Coin' },
  ...bi('Đế Chế Kinh Doanh', 'Business Empire'),
  ...biDesc(
    'Bản đồ kinh tế hiện đại: Nông nghiệp, TMĐT, Năng lượng, Sinh học, Bán dẫn, AI & FinTech',
    'Modern business empire board: Agri, E-Commerce, Energy, Biotech, Semiconductors, AI & FinTech',
  ),
  theme: {
    skyHex: 0x0b1020,
    fogHex: 0x0b1020,
    boardTint: 0x131b2e,
    accentHex: 0x4cc9f0,
    get centerTitle() {
      return L('ĐẾ CHẾ KINH DOANH', 'BUSINESS EMPIRE');
    },
    get centerSubtitle() {
      return L('C Ờ   T Ỷ   P H Ú   3 D', 'T Y C O O N   3 D');
    },
  },
  groups: CLASSIC_GROUPS,
  tiles: TILES,
  decks: {
    chance: CHANCE_CARDS,
    chest: CHEST_CARDS,
  },
};

export default CLASSIC_BIZ_MAP;
