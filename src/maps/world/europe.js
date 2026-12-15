// Grand Europe Map Pack (Châu Âu Cổ Điển) — 40-tile European landmarks board
import { L } from '../../i18n/index.js';
import { formatMoney } from '../../data/currency.js';
import { bi, biDesc, makeCard, taxDesc, P, R } from '../schema.js';

export const EUROPE_GROUPS = {
  prague: {
    get name() { return L('Praha – Séc', 'Prague – Czechia'); },
    icon: '🏰',
    hex: 0x8d5b2d,
    css: '#8d5b2d',
    facadeKey: 'agriculture',
  },
  vienna: {
    get name() { return L('Vienna – Áo', 'Vienna – Austria'); },
    icon: '🎻',
    hex: 0x4db6e8,
    css: '#4db6e8',
    facadeKey: 'ecommerce',
  },
  amsterdam: {
    get name() { return L('Amsterdam – Hà Lan', 'Amsterdam – Netherlands'); },
    icon: '🌷',
    hex: 0xd94f8e,
    css: '#d94f8e',
    facadeKey: 'culture',
  },
  barcelona: {
    get name() { return L('Barcelona – Tây Ban Nha', 'Barcelona – Spain'); },
    icon: '☀️',
    hex: 0xf08a24,
    css: '#f08a24',
    facadeKey: 'energy',
  },
  rome: {
    get name() { return L('Rome – Ý', 'Rome – Italy'); },
    icon: '🏛️',
    hex: 0xd42c2c,
    css: '#d42c2c',
    facadeKey: 'biotech',
  },
  zurich: {
    get name() { return L('Zurich – Thụy Sĩ', 'Zurich – Switzerland'); },
    icon: '⛰️',
    hex: 0xe8d21f,
    css: '#e8d21f',
    facadeKey: 'semiconductor',
  },
  london: {
    get name() { return L('London – Anh', 'London – UK'); },
    icon: '🎡',
    hex: 0x2b9e4b,
    css: '#2b9e4b',
    facadeKey: 'ai',
  },
  paris: {
    get name() { return L('Paris – Pháp', 'Paris – France'); },
    icon: '🗼',
    hex: 0x2745a8,
    css: '#2745a8',
    facadeKey: 'fintech',
  },
  railroad: {
    get name() { return L('Giao thông Châu Âu', 'European Hubs'); },
    icon: '🚄',
    hex: 0x333333,
    css: '#333333',
    facadeKey: 'railroad',
  },
  utility: {
    get name() { return L('Hạ tầng Châu Âu', 'European Utilities'); },
    icon: '⚡',
    hex: 0x7a7a7a,
    css: '#7a7a7a',
    facadeKey: 'utility',
  },
};

export const EUROPE_TILES = [
  // 0..9
  { type: 'go',       ...bi('Khởi Hành', 'Start / Go') },
  { type: 'property', ...bi('Cầu Charles Praha', 'Charles Bridge'),        color: 'prague',    price: P(60),  houseCost: P(50),  rents: R([2, 10, 30, 90, 160, 250]), landmarkKind: 'bridge' },
  { type: 'lottery',  ...bi('Xổ Số EuroMillions', 'EuroMillions') },
  { type: 'property', ...bi('Lâu Đài Praha', 'Prague Castle'),             color: 'prague',    price: P(60),  houseCost: P(50),  rents: R([4, 20, 60, 180, 320, 450]) },
  { type: 'tax',      ...bi('Thuế Hải Quan EU', 'EU Customs Tax'),         amount: P(200), ...taxDesc(P(200)) },
  { type: 'railroad', ...bi('Tàu Cao Tốc Eurostar', 'Eurostar Terminal'),  price: P(200) },
  { type: 'property', ...bi('Nhà Hát Opera Vienna', 'Vienna State Opera'), color: 'vienna',    price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'chance',   ...bi('Cơ Hội', 'Chance') },
  { type: 'property', ...bi('Cung Điện Schönbrunn', 'Schönbrunn Palace'),  color: 'vienna',    price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'property', ...bi('Dãy Alps Hallstatt', 'Hallstatt Alps'),       color: 'vienna',    price: P(120), houseCost: P(50),  rents: R([8, 40, 100, 300, 450, 600]), landmarkKind: 'mountain' },

  // 10..19
  { type: 'jail',     ...bi('Cửa Khẩu Schengen', 'Schengen Border') },
  { type: 'property', ...bi('Kênh Đào Amsterdam', 'Amsterdam Canals'),     color: 'amsterdam', price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]), landmarkKind: 'bay' },
  { type: 'utility',  ...bi('Lưới Điện Xanh EU', 'EU Green Grid'),         price: P(150) },
  { type: 'property', ...bi('Bảo Tàng Van Gogh', 'Van Gogh Museum'),       color: 'amsterdam', price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'property', ...bi('Quảng Trường Dam', 'Dam Square'),             color: 'amsterdam', price: P(160), houseCost: P(100), rents: R([12, 60, 180, 500, 700, 900]) },
  { type: 'railroad', ...bi('Cảng Rotterdam', 'Port of Rotterdam'),        price: P(200) },
  { type: 'property', ...bi('Đại Lộ La Rambla', 'La Rambla'),              color: 'barcelona', price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'hospital', ...bi('Bệnh Viện Chữ Thập Đỏ', 'Red Cross Hospital') },
  { type: 'property', ...bi('Công Viên Park Güell', 'Park Güell'),         color: 'barcelona', price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'property', ...bi('Nhà Thờ Sagrada Família', 'Sagrada Família'), color: 'barcelona', price: P(200), houseCost: P(100), rents: R([16, 80, 220, 600, 800, 1000]), landmarkKind: 'spire' },

  // 20..29
  { type: 'parking',  ...bi('Bờ Biển Địa Trung Hải', 'Riviera Lounge') },
  { type: 'property', ...bi('Đài Phun Nước Trevi', 'Trevi Fountain'),      color: 'rome',      price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'chance',   ...bi('Cơ Hội', 'Chance') },
  { type: 'property', ...bi('Đấu Trường Colosseum', 'The Colosseum'),      color: 'rome',      price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'property', ...bi('Quảng Trường Venice', 'St. Mark\'s Square'),  color: 'rome',      price: P(240), houseCost: P(150), rents: R([20, 100, 300, 750, 925, 1100]), landmarkKind: 'bay' },
  { type: 'railroad', ...bi('Sân Bay Heathrow', 'London Heathrow'),        price: P(200) },
  { type: 'property', ...bi('Hồ Zurich', 'Lake Zurich'),                   color: 'zurich',    price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'property', ...bi('Phố Tài Chính Bahnhof', 'Bahnhofstrasse'),    color: 'zurich',    price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'utility',  ...bi('Vệ Tinh Galileo', 'Galileo Satcom'),          price: P(150) },
  { type: 'property', ...bi('Đỉnh Matterhorn', 'Matterhorn Peak'),         color: 'zurich',    price: P(280), houseCost: P(150), rents: R([24, 120, 360, 850, 1025, 1200]), landmarkKind: 'mountain' },

  // 30..39
  { type: 'gotojail', ...bi('Kiểm Tra Thị Thực', 'Visa Inspection') },
  { type: 'property', ...bi('Cầu Tháp London', 'Tower Bridge'),            color: 'london',    price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]), landmarkKind: 'bridge' },
  { type: 'property', ...bi('Cung Điện Buckingham', 'Buckingham Palace'),  color: 'london',    price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'chest',    ...bi('Khí Vận', 'Grand Chest') },
  { type: 'property', ...bi('Tháp Đồng Hồ Big Ben', 'Big Ben & Westminster'), color: 'london', price: P(320), houseCost: P(200), rents: R([28, 150, 450, 1000, 1200, 1400]), landmarkKind: 'spire' },
  { type: 'railroad', ...bi('Sân Bay Charles de Gaulle', 'Paris CDG Airport'), price: P(200) },
  { type: 'chance',   ...bi('Cơ Hội', 'Chance') },
  { type: 'property', ...bi('Đại Lộ Champs-Élysées', 'Champs-Élysées'),    color: 'paris',     price: P(350), houseCost: P(200), rents: R([35, 175, 500, 1100, 1300, 1500]) },
  { type: 'tax',      ...bi('Thuế Tài Sản Xa Xỉ', 'Wealth Tax'),           amount: P(100), ...taxDesc(P(100)) },
  { type: 'property', ...bi('Tháp Eiffel Paris', 'Eiffel Tower'),          color: 'paris',     price: P(400), houseCost: P(200), rents: R([50, 200, 600, 1400, 1700, 2000]), landmarkKind: 'spire' },
];

export const EUROPE_CHANCE_CARDS = [
  makeCard(
    () => `Chuyến tàu Orient Express khởi hành! Tiến tới ô Khởi Hành, nhận ${formatMoney(P(200))}.`,
    () => `Orient Express departs! Advance to Start and collect ${formatMoney(P(200))}.`,
    { kind: 'moveTo', to: 0, collectGo: true },
  ),
  makeCard(
    () => `Trợ cấp bảo tồn văn hóa Châu Âu, nhận ${formatMoney(P(100))}.`,
    () => `European Heritage Grant awarded! Receive ${formatMoney(P(100))}.`,
    { kind: 'money', amount: P(100) },
  ),
  makeCard(
    () => `Buổi hòa nhạc Vienna cháy vé! Mỗi người chơi trả bạn ${formatMoney(P(25))}.`,
    () => `Your Vienna concert sold out! Every player pays you ${formatMoney(P(25))}.`,
    { kind: 'moneyEach', amount: P(25) },
  ),
  makeCard(() => 'Vé VIP Eurail Pass: nhận 🎯 Xúc xắc điều khiển ×1.', () => 'Eurail VIP Pass: received 🎯 Loaded Dice ×1.', { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => 'Bảo hiểm du lịch Schengen: nhận 🛡️ Thẻ Miễn thuê ×1.', () => 'Schengen Travel Shield: received 🛡️ Rent Shield ×1.', { kind: 'item', item: 'rentFree', n: 1 }),
  makeCard(() => 'Chạy trên cao tốc Autobahn: nhận 🚀 Thẻ Tăng tốc ×1.', () => 'Cruising the Autobahn: received 🚀 Turbo Boost ×1.', { kind: 'item', item: 'boost', n: 1 }),
  makeCard(() => 'Quỹ bình ổn Eurozone: nhận 💳 Thẻ Bình quân Tiền ×1.', () => 'Eurozone Stability Fund: received 💳 Wealth Equalizer ×1.', { kind: 'item', item: 'equalize', n: 1 }),
  makeCard(() => 'Thương vụ thâu tóm xuyên biên giới: nhận 🥷 Thẻ Chiếm đoạt ×1.', () => 'Cross-border takeover: received 🥷 Heist Card ×1.', { kind: 'item', item: 'rob', n: 1 }),
  makeCard(() => 'Mời đối thủ nghỉ dưỡng dãy Alps: nhận 😴 Thẻ Ngủ đông ×1.', () => 'Send a rival on an Alpine ski break: received 😴 Hibernate ×1.', { kind: 'item', item: 'hibernate', n: 1 }),
  makeCard(
    () => 'Tuần lễ thời trang Paris bùng nổ! Một thành phố ngẫu nhiên bước vào 🔥 Bùng nổ.',
    () => 'Paris Fashion Week shines! A random city enters 🔥 Booming.',
    { kind: 'industry', mode: 'boom' },
  ),
  makeCard(
    () => 'Di chuyển tới Đầu mối Giao thông Châu Âu gần nhất.',
    () => 'Travel to the nearest European Transport Hub.',
    { kind: 'nearest', target: 'railroad' },
  ),
  makeCard(
    () => `Đến thăm Big Ben London (qua ô Khởi Hành nhận ${formatMoney(P(200))}).`,
    () => `Visit Big Ben in London (collect ${formatMoney(P(200))} if passing Start).`,
    { kind: 'moveTo', to: 34, collectGo: true },
  ),
  makeCard(() => 'Hộ chiếu ngoại giao EU: nhận Thẻ Miễn Tạm Giữ ×1.', () => 'EU Diplomatic Passport: received Get Out of Custody Card ×1.', { kind: 'jailCard' }),
  makeCard(() => 'Gió thuận Địa Trung Hải! Tiến thêm 3 bước.', () => 'Mediterranean tailwind! Advance 3 steps.', { kind: 'moveSteps', steps: 3 }),
  makeCard(
    () => `Đăng cai Chung kết Cúp Châu Âu! Thu mỗi người chơi ${formatMoney(P(50))}.`,
    () => `Hosted the European Cup Final! Collect ${formatMoney(P(50))} from each player.`,
    { kind: 'moneyEach', amount: P(50) },
  ),
  makeCard(() => 'Báo cáo từ Ngân hàng Trung ương Châu Âu: nhận 📰 Thẻ Tin tức ×1.', () => 'ECB market briefing: received 📰 Market Intel ×1.', { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => 'Thị trường Châu Âu khởi sắc! Một thành phố ngẫu nhiên đón tin tích cực.', () => 'European rally! A random city receives bullish news.', { kind: 'news', mode: 'up' }),
  makeCard(() => 'Quỹ tái thiết đô thị cổ: nhận 🏗️ Giấy phép Xây dựng ×2.', () => 'Historic urban renewal permits: received 🏗️ Build Permit ×2.', { kind: 'item', item: 'permit', n: 2 }),
  makeCard(() => 'Giấy phép tập đoàn đa quốc gia: nhận 📜 Giấy phép Công ty ×1.', () => 'Multinational charter: received 📜 Company Charter ×1.', { kind: 'item', item: 'charter', n: 1 }),
];

export const EUROPE_CHEST_CARDS = [
  makeCard(
    () => `Phí bảo tồn di tích lịch sử! Thanh toán ${formatMoney(P(100))}.`,
    () => `Historic monument preservation levy! Pay ${formatMoney(P(100))}.`,
    { kind: 'money', amount: -P(100) },
  ),
  makeCard(
    () => 'Mùa đông giá rét Châu Âu! Một thành phố ngẫu nhiên rơi vào 📉 Trầm lắng.',
    () => 'Harsh European winter! A random city enters 📉 Slump.',
    { kind: 'industry', mode: 'bust' },
  ),
  makeCard(
    () => `Đình công hàng không gây thiệt hại ${formatMoney(P(80))}.`,
    () => `Airline strike disruption! Pay ${formatMoney(P(80))}.`,
    { kind: 'money', amount: -P(80) },
  ),
  makeCard(
    () => 'Hồ sơ thị thực cần xác minh! Vào thẳng Cửa Khẩu Schengen, không nhận thưởng qua ô Khởi Hành.',
    () => 'Visa check required! Go directly to Schengen Border; do not collect Start bonus.',
    { kind: 'jail' },
  ),
  makeCard(
    () => `Trùng tu lâu đài & biệt thự: mỗi cao ốc trả ${formatMoney(P(30))}, mỗi biểu tượng trả ${formatMoney(P(120))}.`,
    () => `Chateau & estate upkeep: pay ${formatMoney(P(30))} per building and ${formatMoney(P(120))} per landmark.`,
    { kind: 'repair', house: P(30), hotel: P(120) },
  ),
  makeCard(() => 'Hội đồng kiến trúc bác công trình đối thủ: nhận 💥 Thẻ Phá dỡ ×1.', () => 'Heritage board rejects rival tower: received 💥 Demolish ×1.', { kind: 'item', item: 'demolish', n: 1 }),
  makeCard(() => 'Hiệp định trao đổi thương mại: nhận 🔀 Thẻ Hoán đổi Đất ×1.', () => 'Trade exchange pact: received 🔀 Land Swap ×1.', { kind: 'item', item: 'swap', n: 1 }),
  makeCard(
    () => `Mời tiệc rượu vang Bordeaux: chiêu đãi mỗi người chơi ${formatMoney(P(15))}.`,
    () => `Hosted a Bordeaux wine gala! Treat every player to ${formatMoney(P(15))}.`,
    { kind: 'moneyEach', amount: -P(15) },
  ),
  makeCard(
    () => `Chi phí bảo hiểm y tế du lịch ${formatMoney(P(50))}.`,
    () => `Travel clinic visit! Pay ${formatMoney(P(50))}.`,
    { kind: 'money', amount: -P(50) },
  ),
  makeCard(
    () => 'Lạc đường trong khu phố cổ Rome! Lùi lại 3 bước.',
    () => 'Lost in Rome\'s cobbled alleys! Move back 3 steps.',
    { kind: 'moveSteps', steps: -3 },
  ),
  makeCard(
    () => `Hoàn thuế VAT sân bay Paris, nhận lại ${formatMoney(P(30))}.`,
    () => `Paris airport VAT refund! Receive ${formatMoney(P(30))}.`,
    { kind: 'money', amount: P(30) },
  ),
  makeCard(() => 'Gặp may tại sòng bài Monte Carlo: nhận 🎯 Xúc xắc điều khiển ×1.', () => 'Lucky streak in Monte Carlo: received 🎯 Loaded Dice ×1.', { kind: 'item', item: 'remote', n: 1 }),
  makeCard(() => 'Tin nội bộ từ London City: nhận 📰 Thẻ Tin tức ×1.', () => 'City of London insider note: received 📰 Market Intel ×1.', { kind: 'item', item: 'intel', n: 1 }),
  makeCard(() => 'Lãi suất tăng đột ngột! Một thành phố ngẫu nhiên nhận tin bất lợi.', () => 'Rate hike jitters! A random city receives bearish news.', { kind: 'news', mode: 'down' }),
  makeCard(() => 'Giấy phép cải tạo di sản: nhận 🏗️ Giấy phép Xây dựng ×1.', () => 'Heritage renovation permit: received 🏗️ Build Permit ×1.', { kind: 'item', item: 'permit', n: 1 }),
  makeCard(() => 'Quỹ đổi mới sáng tạo EU: nhận 📜 Giấy phép Công ty ×1.', () => 'EU Innovation Charter: received 📜 Company Charter ×1.', { kind: 'item', item: 'charter', n: 1 }),
];

export const EUROPE_MAP = {
  id: 'europe',
  flag: '🇪🇺',
  currency: { symbol: '€', position: 'prefix', space: false, nameVi: 'Euro', nameEn: 'EUR' },
  ...bi('Châu Âu Cổ Điển', 'Grand Europe'),
  ...biDesc(
    'Hành trình qua các kinh đô Châu Âu: Praha, Vienna, Amsterdam, Barcelona, Rome, Zurich, London & Paris',
    'Grand tour of Europe\'s iconic cities: Prague, Vienna, Amsterdam, Barcelona, Rome, Zurich, London & Paris',
  ),
  theme: {
    skyHex: 0x101c30,
    fogHex: 0x101c30,
    boardTint: 0x182844,
    accentHex: 0xe6c068,
    get centerTitle() {
      return L('CHÂU ÂU CỔ ĐIỂN', 'GRAND EUROPE');
    },
    get centerSubtitle() {
      return L('C Ờ   T Ỷ   P H Ú   3 D', 'M O N O P O L Y   3 D');
    },
  },
  groups: EUROPE_GROUPS,
  tiles: EUROPE_TILES,
  decks: {
    chance: EUROPE_CHANCE_CARDS,
    chest: EUROPE_CHEST_CARDS,
  },
};

export default EUROPE_MAP;
