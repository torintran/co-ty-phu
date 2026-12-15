// Japan Tour Map Pack (Nhật Bản Du Ký) — 40-tile Japan landmarks board
import { L } from '../../i18n/index.js';
import { formatMoney } from '../../data/currency.js';
import { bi, biDesc, makeCard, taxDesc, P, R } from '../schema.js';

export const JAPAN_GROUPS = {
  hokkaido: {
    get name() { return L('Hokkaido – Sapporo', 'Hokkaido – Sapporo'); },
    icon: '❄️',
    hex: 0x8d5b2d,
    css: '#8d5b2d',
    facadeKey: 'agriculture',
  },
  hakone: {
    get name() { return L('Hakone – Phú Sĩ', 'Hakone – Mt. Fuji'); },
    icon: '🗻',
    hex: 0x4db6e8,
    css: '#4db6e8',
    facadeKey: 'ecommerce',
  },
  kyoto: {
    get name() { return L('Cố Đô Kyoto', 'Historic Kyoto'); },
    icon: '⛩️',
    hex: 0xd94f8e,
    css: '#d94f8e',
    facadeKey: 'culture',
  },
  nara_kobe: {
    get name() { return L('Nara – Kobe', 'Nara – Kobe'); },
    icon: '🦌',
    hex: 0xf08a24,
    css: '#f08a24',
    facadeKey: 'energy',
  },
  osaka: {
    get name() { return L('Osaka', 'Osaka'); },
    icon: '🏯',
    hex: 0xd42c2c,
    css: '#d42c2c',
    facadeKey: 'biotech',
  },
  hiroshima_okinawa: {
    get name() { return L('Hiroshima – Okinawa', 'Hiroshima – Okinawa'); },
    icon: '🌺',
    hex: 0xe8d21f,
    css: '#e8d21f',
    facadeKey: 'semiconductor',
  },
  tokyo_west: {
    get name() { return L('Tokyo – Shibuya', 'Tokyo – Shibuya'); },
    icon: '🗼',
    hex: 0x2b9e4b,
    css: '#2b9e4b',
    facadeKey: 'ai',
  },
  tokyo_east: {
    get name() { return L('Tokyo – Ginza', 'Tokyo – Ginza'); },
    icon: '💎',
    hex: 0x2745a8,
    css: '#2745a8',
    facadeKey: 'fintech',
  },
  railroad: {
    get name() { return L('Shinkansen & Sân bay', 'Shinkansen & Airports'); },
    icon: '🚅',
    hex: 0x333333,
    css: '#333333',
    facadeKey: 'railroad',
  },
  utility: {
    get name() { return L('Hạ tầng Nhật Bản', 'Japan Infrastructure'); },
    icon: '⚡',
    hex: 0x7a7a7a,
    css: '#7a7a7a',
    facadeKey: 'utility',
  },
};

export const JAPAN_TILES = [
  // 0..9
  { type: 'go',       ...bi('Khởi Hành', 'Start / Go') },
  { type: 'property', ...bi('Kênh Đào Otaru', 'Otaru Canal'),              color: 'hokkaido',          price: P(60),  houseCost: P(50),  rents: R([2, 10, 30, 90, 160, 250]) },
  { type: 'lottery',  ...bi('Xổ Số Takarakuji', 'Takarakuji Lottery') },
  { type: 'property', ...bi('Tháp Đồng Hồ Sapporo', 'Sapporo Clock Tower'), color: 'hokkaido',         price: P(60),  houseCost: P(50),  rents: R([4, 20, 60, 180, 320, 450]) },
  { type: 'tax',      ...bi('Thuế Tiêu Dùng', 'Consumption Tax'),          amount: P(200), ...taxDesc(P(200)) },
  { type: 'railroad', ...bi('Ga Shinkansen Tokyo', 'Tokyo Shinkansen'),    price: P(200) },
  { type: 'property', ...bi('Suối Nước Nóng Hakone', 'Hakone Onsen'),      color: 'hakone',            price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'chance',   ...bi('Cơ Hội', 'Chance') },
  { type: 'property', ...bi('Hồ Kawaguchi', 'Lake Kawaguchi'),             color: 'hakone',            price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]), landmarkKind: 'bay' },
  { type: 'property', ...bi('Núi Phú Sĩ', 'Mount Fuji'),                   color: 'hakone',            price: P(120), houseCost: P(50),  rents: R([8, 40, 100, 300, 450, 600]), landmarkKind: 'mountain' },

  // 10..19
  { type: 'jail',     ...bi('Trạm Kiểm Soát JR', 'JR Checkpoint') },
  { type: 'property', ...bi('Rừng Tre Arashiyama', 'Arashiyama Bamboo'),   color: 'kyoto',             price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'utility',  ...bi('Điện Lực TEPCO', 'TEPCO Power Grid'),         price: P(150) },
  { type: 'property', ...bi('Đền Fushimi Inari', 'Fushimi Inari Shrine'),  color: 'kyoto',             price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]), landmarkKind: 'pagoda' },
  { type: 'property', ...bi('Chùa Vàng Kinkaku-ji', 'Kinkaku-ji Pavilion'), color: 'kyoto',            price: P(160), houseCost: P(100), rents: R([12, 60, 180, 500, 700, 900]), landmarkKind: 'pagoda' },
  { type: 'railroad', ...bi('Sân Bay Narita', 'Narita Intl Airport'),      price: P(200) },
  { type: 'property', ...bi('Công Viên Nara', 'Nara Deer Park'),           color: 'nara_kobe',         price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'hospital', ...bi('Bệnh Viện Trung Ương', 'Central Clinic') },
  { type: 'property', ...bi('Cảng Kobe', 'Kobe Harborland'),               color: 'nara_kobe',         price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'property', ...bi('Cầu Akashi Kaikyo', 'Akashi Kaikyo Bridge'),  color: 'nara_kobe',         price: P(200), houseCost: P(100), rents: R([16, 80, 220, 600, 800, 1000]), landmarkKind: 'bridge' },

  // 20..29
  { type: 'parking',  ...bi('Suối Khoáng Onsen', 'Onsen Sanctuary') },
  { type: 'property', ...bi('Phố Đêm Dotonbori', 'Dotonbori Street'),      color: 'osaka',             price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]), landmarkKind: 'lantern' },
  { type: 'chance',   ...bi('Cơ Hội', 'Chance') },
  { type: 'property', ...bi('Lâu Đài Osaka', 'Osaka Castle'),              color: 'osaka',             price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]), landmarkKind: 'pagoda' },
  { type: 'property', ...bi('Universal Osaka', 'Universal Studios Japan'), color: 'osaka',             price: P(240), houseCost: P(150), rents: R([20, 100, 300, 750, 925, 1100]) },
  { type: 'railroad', ...bi('Sân Bay Kansai', 'Kansai Intl Airport'),      price: P(200) },
  { type: 'property', ...bi('Đảo Thần Miyajima', 'Miyajima Island'),       color: 'hiroshima_okinawa', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]), landmarkKind: 'pagoda' },
  { type: 'property', ...bi('Công Viên Hòa Bình', 'Hiroshima Peace Park'), color: 'hiroshima_okinawa', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'utility',  ...bi('Viễn Thông NTT 5G', 'NTT 5G Fiber'),          price: P(150) },
  { type: 'property', ...bi('Biển Đảo Okinawa', 'Okinawa Emerald Coast'),  color: 'hiroshima_okinawa', price: P(280), houseCost: P(150), rents: R([24, 120, 360, 850, 1025, 1200]), landmarkKind: 'resort' },

  // 30..39
  { type: 'gotojail', ...bi('Thanh Tra Hải Quan', 'Customs Inspection') },
  { type: 'property', ...bi('Ngã Tư Shibuya', 'Shibuya Crossing'),         color: 'tokyo_west',        price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'property', ...bi('Phố Đèn Neon Shinjuku', 'Shinjuku District'), color: 'tokyo_west',        price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'chest',    ...bi('Khí Vận', 'Omikuji Fortune') },
  { type: 'property', ...bi('Tháp Tokyo Skytree', 'Tokyo Skytree'),        color: 'tokyo_west',        price: P(320), houseCost: P(200), rents: R([28, 150, 450, 1000, 1200, 1400]), landmarkKind: 'spire' },
  { type: 'railroad', ...bi('Sân Bay Haneda', 'Haneda Intl Airport'),      price: P(200) },
  { type: 'chance',   ...bi('Cơ Hội', 'Chance') },
  { type: 'property', ...bi('Phố Công Nghệ Akihabara', 'Akihabara Electric Town'), color: 'tokyo_east', price: P(350), houseCost: P(200), rents: R([35, 175, 500, 1100, 1300, 1500]) },
  { type: 'tax',      ...bi('Thuế Bất Động Sản', 'Luxury Property Tax'),   amount: P(100), ...taxDesc(P(100)) },
  { type: 'property', ...bi('Đại Lộ Ginza', 'Ginza Grand Avenue'),         color: 'tokyo_east',        price: P(400), houseCost: P(200), rents: R([50, 200, 600, 1400, 1700, 2000]), landmarkKind: 'spire' },
];

export const JAPAN_CHANCE_CARDS = [
  makeCard(
    () => `Lên chuyến Shinkansen Nozomi! Tiến thẳng tới ô Khởi Hành, nhận ${formatMoney(P(200))}.`,
    () => `Board the Nozomi Shinkansen! Advance to Start and collect ${formatMoney(P(200))}.`,
    { kind: 'moveTo', to: 0, collectGo: true },
  ),
  makeCard(
    () => `Mùa hoa anh đào Sakura nở rộ! Nhận thưởng du lịch ${formatMoney(P(100))}.`,
    () => `Cherry blossom season peaks! Receive ${formatMoney(P(100))} bonus.`,
    { kind: 'money', amount: P(100) },
  ),
  makeCard(
    () => `Tiệc trà đạo Kyoto được yêu thích: mỗi người chơi ủng hộ bạn ${formatMoney(P(25))}.`,
    () => `Your Kyoto tea ceremony is a hit! Each player pays you ${formatMoney(P(25))}.`,
    { kind: 'moneyEach', amount: P(25) },
  ),
  makeCard(() => 'Rút quẻ Đại Cát (Daikichi): nhận 🎯 Xúc xắc điều khiển ×1.', () => 'Drew Daikichi (Great Luck): received 🎯 Loaded Dice ×1.', { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => 'Bùa hộ mệnh Omamori: nhận 🛡️ Thẻ Miễn thuê ×1.', () => 'Omamori lucky charm: received 🛡️ Rent Shield ×1.', { kind: 'item', item: 'rentFree', n: 1 }),
  makeCard(() => 'Thẻ tàu JR Pass siêu tốc: nhận 🚀 Thẻ Tăng tốc ×1.', () => 'JR Express Pass: received 🚀 Turbo Boost ×1.', { kind: 'item', item: 'boost', n: 1 }),
  makeCard(() => 'Cân bằng ngân sách thành phố: nhận 💳 Thẻ Bình quân Tiền ×1.', () => 'City budget rebalance: received 💳 Wealth Equalizer ×1.', { kind: 'item', item: 'equalize', n: 1 }),
  makeCard(() => 'Điệp vụ Ninja thương trường: nhận 🥷 Thẻ Chiếm đoạt ×1.', () => 'Corporate Ninja raid: received 🥷 Heist Card ×1.', { kind: 'item', item: 'rob', n: 1 }),
  makeCard(() => 'Mời đối thủ ngâm suối nóng Onsen: nhận 😴 Thẻ Ngủ đông ×1.', () => 'Invite a rival to Hakone Onsen: received 😴 Hibernate ×1.', { kind: 'item', item: 'hibernate', n: 1 }),
  makeCard(
    () => 'Lễ hội Matsuri thu hút du khách toàn cầu! Một vùng ngẫu nhiên bước vào 🔥 Bùng nổ.',
    () => 'Matsuri festival draws global crowds! A random region enters 🔥 Booming.',
    { kind: 'industry', mode: 'boom' },
  ),
  makeCard(
    () => 'Di chuyển tới Ga Shinkansen / Sân bay gần nhất.',
    () => 'Travel to the nearest Shinkansen Station or Airport.',
    { kind: 'nearest', target: 'railroad' },
  ),
  makeCard(
    () => `Tham quan Tokyo Skytree (qua ô Khởi Hành nhận ${formatMoney(P(200))}).`,
    () => `Visit Tokyo Skytree (collect ${formatMoney(P(200))} if passing Start).`,
    { kind: 'moveTo', to: 34, collectGo: true },
  ),
  makeCard(() => 'Nhận giấy thông hành đặc biệt: nhận Thẻ Miễn Tạm Giữ ×1.', () => 'Diplomatic clearance: received Get Out of Custody Card ×1.', { kind: 'jailCard' }),
  makeCard(() => 'Tàu cao tốc đúng giờ tuyệt đối! Tiến thêm 3 bước.', () => 'Shinkansen right on schedule! Advance 3 steps.', { kind: 'moveSteps', steps: 3 }),
  makeCard(
    () => `Tổ chức triển lãm Anime Akihabara! Thu mỗi người chơi ${formatMoney(P(50))}.`,
    () => `Hosted Akihabara Anime Expo! Collect ${formatMoney(P(50))} from each player.`,
    { kind: 'moneyEach', amount: P(50) },
  ),
  makeCard(() => 'Tin tức từ sàn Tokyo Nikkei: nhận 📰 Thẻ Tin tức ×1.', () => 'Tokyo Nikkei insider brief: received 📰 Market Intel ×1.', { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => 'Đồng Yên thu hút dòng vốn quốc tế! Một vùng ngẫu nhiên đón tin tích cực.', () => 'Global inflows surge! A random region receives bullish news.', { kind: 'news', mode: 'up' }),
  makeCard(() => 'Cấp phép tái thiết đô thị thông minh: nhận 🏗️ Giấy phép Xây dựng ×2.', () => 'Smart city zoning approved: received 🏗️ Build Permit ×2.', { kind: 'item', item: 'permit', n: 2 }),
  makeCard(() => 'Thành lập tập đoàn Keiretsu: nhận 📜 Giấy phép Công ty ×1.', () => 'Keiretsu charter granted: received 📜 Company Charter ×1.', { kind: 'item', item: 'charter', n: 1 }),
];

export const JAPAN_CHEST_CARDS = [
  makeCard(
    () => `Gia cố chống động đất định kỳ! Chi phí ${formatMoney(P(100))}.`,
    () => `Seismic retrofit inspection! Pay ${formatMoney(P(100))}.`,
    { kind: 'money', amount: -P(100) },
  ),
  makeCard(
    () => 'Bão tuyết Hokkaido kéo dài! Một vùng ngẫu nhiên rơi vào 📉 Trầm lắng.',
    () => 'Hokkaido blizzard lingers! A random region enters 📉 Slump.',
    { kind: 'industry', mode: 'bust' },
  ),
  makeCard(
    () => `Chi phí bảo dưỡng tàu điện tăng cao, trả ${formatMoney(P(80))}.`,
    () => `Rail maintenance surcharge! Pay ${formatMoney(P(80))}.`,
    { kind: 'money', amount: -P(80) },
  ),
  makeCard(
    () => 'Kiểm tra thủ tục hải quan! Vào thẳng Trạm Kiểm Soát, không nhận thưởng qua ô Khởi Hành.',
    () => 'Customs audit! Go directly to Checkpoint; do not collect Start bonus.',
    { kind: 'jail' },
  ),
  makeCard(
    () => `Tu bổ kiến trúc truyền thống: mỗi cao ốc trả ${formatMoney(P(30))}, mỗi biểu tượng trả ${formatMoney(P(120))}.`,
    () => `Architectural restoration: pay ${formatMoney(P(30))} per building and ${formatMoney(P(120))} per landmark.`,
    { kind: 'repair', house: P(30), hotel: P(120) },
  ),
  makeCard(() => 'Phát hiện công trình đối thủ vượt chiều cao: nhận 💥 Thẻ Phá dỡ ×1.', () => 'Zoning height violation spotted: received 💥 Demolish ×1.', { kind: 'item', item: 'demolish', n: 1 }),
  makeCard(() => 'Đàm phán trao đổi bất động sản: nhận 🔀 Thẻ Hoán đổi Đất ×1.', () => 'Property exchange deal: received 🔀 Land Swap ×1.', { kind: 'item', item: 'swap', n: 1 }),
  makeCard(
    () => `Mời cả bàn ăn Omakase Ginza: chiêu đãi mỗi người chơi ${formatMoney(P(15))}.`,
    () => `Hosted a Ginza Omakase dinner! Pay every player ${formatMoney(P(15))}.`,
    { kind: 'moneyEach', amount: -P(15) },
  ),
  makeCard(
    () => `Khám sức khỏe định kỳ, trả ${formatMoney(P(50))}.`,
    () => `Routine clinic checkup! Pay ${formatMoney(P(50))}.`,
    { kind: 'money', amount: -P(50) },
  ),
  makeCard(
    () => 'Lỡ chuyến tàu cuối ở Shinjuku! Lùi lại 3 bước.',
    () => 'Missed the last train at Shinjuku! Move back 3 steps.',
    { kind: 'moveSteps', steps: -3 },
  ),
  makeCard(
    () => `Hoàn thuế miễn thuế Tax-Free, nhận lại ${formatMoney(P(30))}.`,
    () => `Tax-Free shopping refund! Receive ${formatMoney(P(30))}.`,
    { kind: 'money', amount: P(30) },
  ),
  makeCard(() => 'Trong rủi có may: nhận 🎯 Xúc xắc điều khiển ×1.', () => 'Fortune turns: received 🎯 Loaded Dice ×1.', { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => 'Bản tin thị trường Tokyo: nhận 📰 Thẻ Tin tức ×1.', () => 'Tokyo market bulletin: received 📰 Market Intel ×1.', { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => 'Biến động tỷ giá! Một vùng ngẫu nhiên nhận tin bất lợi.', () => 'Currency volatility! A random region receives bearish news.', { kind: 'news', mode: 'down' }),
  makeCard(() => 'Ưu đãi xây dựng xanh: nhận 🏗️ Giấy phép Xây dựng ×1.', () => 'Green building grant: received 🏗️ Build Permit ×1.', { kind: 'item', item: 'permit', n: 1 }),
  makeCard(() => 'Hỗ trợ khởi nghiệp công nghệ: nhận 📜 Giấy phép Công ty ×1.', () => 'Tech startup grant: received 📜 Company Charter ×1.', { kind: 'item', item: 'charter', n: 1 }),
];

export const JAPAN_MAP = {
  id: 'japan',
  flag: '🇯🇵',
  currency: { symbol: '¥', position: 'prefix', space: false, nameVi: 'Yên Nhật', nameEn: 'JPY' },
  ...bi('Nhật Bản Du Ký', 'Japan Tour'),
  ...biDesc(
    'Khám phá xứ sở Mặt Trời Mọc: Hokkaido, Núi Phú Sĩ, Kyoto, Nara, Osaka, Okinawa, Shibuya & Ginza',
    'Explore Japan from Hokkaido, Mt. Fuji, Kyoto, Nara & Osaka to Okinawa, Shibuya & Ginza',
  ),
  theme: {
    skyHex: 0x1b1528,
    fogHex: 0x1b1528,
    boardTint: 0x261d38,
    accentHex: 0xff8fab,
    get centerTitle() {
      return L('NHẬT BẢN DU KÝ', 'JAPAN TOUR');
    },
    get centerSubtitle() {
      return L('C Ờ   T Ỷ   P H Ú   3 D', 'M O N O P O L Y   3 D');
    },
  },
  groups: JAPAN_GROUPS,
  tiles: JAPAN_TILES,
  decks: {
    chance: JAPAN_CHANCE_CARDS,
    chest: JAPAN_CHEST_CARDS,
  },
};

export default JAPAN_MAP;
