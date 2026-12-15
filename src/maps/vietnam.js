// Vietnam Landmarks Map Pack (Việt Nam Du Ký) — 40-tile flagship Vietnamese board
import { L } from '../i18n/index.js';
import { formatMoney } from '../data/currency.js';
import { bi, biDesc, makeCard, taxDesc, P, R } from './schema.js';

export const VIETNAM_GROUPS = {
  sapa: {
    get name() { return L('Tây Bắc – Sa Pa', 'Northwest – Sa Pa'); },
    icon: '🏔️',
    hex: 0x8d5b2d,
    css: '#8d5b2d',
    facadeKey: 'agriculture',
  },
  halong: {
    get name() { return L('Vịnh Hạ Long', 'Ha Long Bay'); },
    icon: '⛵',
    hex: 0x4db6e8,
    css: '#4db6e8',
    facadeKey: 'ecommerce',
  },
  hanoi: {
    get name() { return L('Thủ Đô Hà Nội', 'Hanoi Capital'); },
    icon: '🏛️',
    hex: 0xd94f8e,
    css: '#d94f8e',
    facadeKey: 'culture',
  },
  hue_hoian: {
    get name() { return L('Huế – Hội An', 'Hue – Hoi An'); },
    icon: '🏮',
    hex: 0xf08a24,
    css: '#f08a24',
    facadeKey: 'energy',
  },
  danang: {
    get name() { return L('Đà Nẵng', 'Da Nang'); },
    icon: '🐉',
    hex: 0xd42c2c,
    css: '#d42c2c',
    facadeKey: 'biotech',
  },
  nhatrang_dalat: {
    get name() { return L('Nha Trang – Đà Lạt', 'Nha Trang – Da Lat'); },
    icon: '🌸',
    hex: 0xe8d21f,
    css: '#e8d21f',
    facadeKey: 'semiconductor',
  },
  hcm: {
    get name() { return L('TP. Hồ Chí Minh', 'Ho Chi Minh City'); },
    icon: '🏙️',
    hex: 0x2b9e4b,
    css: '#2b9e4b',
    facadeKey: 'ai',
  },
  phuquoc: {
    get name() { return L('Đảo Ngọc Phú Quốc', 'Phu Quoc Island'); },
    icon: '🏝️',
    hex: 0x2745a8,
    css: '#2745a8',
    facadeKey: 'fintech',
  },
  railroad: {
    get name() { return L('Đầu mối Giao thông', 'Transport Hub'); },
    icon: '✈️',
    hex: 0x333333,
    css: '#333333',
    facadeKey: 'railroad',
  },
  utility: {
    get name() { return L('Hạ tầng Quốc gia', 'National Infrastructure'); },
    icon: '⚡',
    hex: 0x7a7a7a,
    css: '#7a7a7a',
    facadeKey: 'utility',
  },
};

export const VIETNAM_TILES = [
  // 0..9
  { type: 'go',       ...bi('Khởi Hành', 'Start / Go') },
  { type: 'property', ...bi('Bản Cát Cát', 'Cat Cat Village'),             color: 'sapa',           price: P(60),  houseCost: P(50),  rents: R([2, 10, 30, 90, 160, 250]) },
  { type: 'lottery',  ...bi('Xổ Số Kiến Thiết', 'National Lottery') },
  { type: 'property', ...bi('Đỉnh Fansipan', 'Fansipan Peak'),             color: 'sapa',           price: P(60),  houseCost: P(50),  rents: R([4, 20, 60, 180, 320, 450]), landmarkKind: 'mountain' },
  { type: 'tax',      ...bi('Thuế Du Lịch', 'Tourism Tax'),                amount: P(200), ...taxDesc(P(200)) },
  { type: 'railroad', ...bi('Ga Hà Nội', 'Hanoi Railway Station'),         price: P(200) },
  { type: 'property', ...bi('Đảo Tuần Châu', 'Tuan Chau Island'),          color: 'halong',         price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'chance',   ...bi('Cơ Hội', 'Chance') },
  { type: 'property', ...bi('Hang Sửng Sốt', 'Sung Sot Cave'),             color: 'halong',         price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'property', ...bi('Vịnh Hạ Long', 'Ha Long Bay'),                color: 'halong',         price: P(120), houseCost: P(50),  rents: R([8, 40, 100, 300, 450, 600]), landmarkKind: 'bay' },

  // 10..19
  { type: 'jail',     ...bi('Trạm Kiểm Soát', 'Traffic Checkpoint') },
  { type: 'property', ...bi('Phố Cổ Hà Nội', 'Hanoi Old Quarter'),         color: 'hanoi',          price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'utility',  ...bi('Điện Lực EVN', 'EVN National Grid'),          price: P(150) },
  { type: 'property', ...bi('Hồ Hoàn Kiếm', 'Hoan Kiem Lake'),             color: 'hanoi',          price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]), landmarkKind: 'pagoda' },
  { type: 'property', ...bi('Văn Miếu Quốc Tử Giám', 'Temple of Literature'), color: 'hanoi',       price: P(160), houseCost: P(100), rents: R([12, 60, 180, 500, 700, 900]) },
  { type: 'railroad', ...bi('Sân Bay Nội Bài', 'Noi Bai Intl Airport'),    price: P(200) },
  { type: 'property', ...bi('Đại Nội Huế', 'Hue Imperial City'),           color: 'hue_hoian',      price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'hospital', ...bi('Trạm Y Tế', 'Medical Station') },
  { type: 'property', ...bi('Chùa Cầu Hội An', 'Japanese Covered Bridge'), color: 'hue_hoian',      price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'property', ...bi('Phố Cổ Hội An', 'Hoi An Ancient Town'),       color: 'hue_hoian',      price: P(200), houseCost: P(100), rents: R([16, 80, 220, 600, 800, 1000]), landmarkKind: 'lantern' },

  // 20..29
  { type: 'parking',  ...bi('Đèo Hải Vân', 'Hai Van Pass') },
  { type: 'property', ...bi('Biển Mỹ Khê', 'My Khe Beach'),                color: 'danang',         price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'chance',   ...bi('Cơ Hội', 'Chance') },
  { type: 'property', ...bi('Cầu Rồng', 'Dragon Bridge'),                  color: 'danang',         price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]), landmarkKind: 'bridge' },
  { type: 'property', ...bi('Cầu Vàng Bà Nà', 'Golden Bridge Ba Na'),      color: 'danang',         price: P(240), houseCost: P(150), rents: R([20, 100, 300, 750, 925, 1100]), landmarkKind: 'bridge' },
  { type: 'railroad', ...bi('Cảng Hải Phòng', 'Hai Phong Seaport'),        price: P(200) },
  { type: 'property', ...bi('Tháp Bà Ponagar', 'Po Nagar Cham Towers'),    color: 'nhatrang_dalat', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'property', ...bi('Hồ Xuân Hương', 'Xuan Huong Lake'),           color: 'nhatrang_dalat', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'utility',  ...bi('Hạ Tầng 5G Quốc Gia', 'National 5G Network'), price: P(150) },
  { type: 'property', ...bi('Quảng Trường Lâm Viên', 'Lam Vien Square'),   color: 'nhatrang_dalat', price: P(280), houseCost: P(150), rents: R([24, 120, 360, 850, 1025, 1200]) },

  // 30..39
  { type: 'gotojail', ...bi('Thanh Tra Giao Thông', 'Traffic Inspection') },
  { type: 'property', ...bi('Chợ Bến Thành', 'Ben Thanh Market'),          color: 'hcm',            price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'property', ...bi('Nhà Thờ Đức Bà', 'Notre-Dame Cathedral'),     color: 'hcm',            price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'chest',    ...bi('Khí Vận', 'Destiny') },
  { type: 'property', ...bi('Landmark 81', 'Landmark 81'),                 color: 'hcm',            price: P(320), houseCost: P(200), rents: R([28, 150, 450, 1000, 1200, 1400]), landmarkKind: 'spire' },
  { type: 'railroad', ...bi('Sân Bay Tân Sơn Nhất', 'Tan Son Nhat Airport'), price: P(200) },
  { type: 'chance',   ...bi('Cơ Hội', 'Chance') },
  { type: 'property', ...bi('Cáp Treo Hòn Thơm', 'Hon Thom Cable Car'),    color: 'phuquoc',        price: P(350), houseCost: P(200), rents: R([35, 175, 500, 1100, 1300, 1500]) },
  { type: 'tax',      ...bi('Thuế Sang Trọng', 'Luxury Tax'),              amount: P(100), ...taxDesc(P(100)) },
  { type: 'property', ...bi('Grand World – Bãi Sao', 'Grand World – Sao Beach'), color: 'phuquoc',  price: P(400), houseCost: P(200), rents: R([50, 200, 600, 1400, 1700, 2000]), landmarkKind: 'resort' },
];

export const VIETNAM_CHANCE_CARDS = [
  makeCard(
    () => `Chuyến tàu Thống Nhất Bắc – Nam khởi hành! Tiến tới ô Khởi Hành, nhận ${formatMoney(P(200))}.`,
    () => `Reunification Express departs! Advance to Start and collect ${formatMoney(P(200))}.`,
    { kind: 'moveTo', to: 0, collectGo: true },
  ),
  makeCard(
    () => `Mùa du lịch hè bùng nổ, nhận thưởng xúc tiến du lịch ${formatMoney(P(100))}.`,
    () => `Summer tourism boom! Receive ${formatMoney(P(100))} hospitality bonus.`,
    { kind: 'money', amount: P(100) },
  ),
  makeCard(
    () => `Lì xì đầu xuân Tết Nguyên Đán! Mỗi người chơi mừng tuổi bạn ${formatMoney(P(25))}.`,
    () => `Tet Lunar New Year lucky money! Every player gifts you ${formatMoney(P(25))}.`,
    { kind: 'moneyEach', amount: P(25) },
  ),
  makeCard(
    () => 'Gặp quý nhân tại Chợ Bến Thành: nhận 🎯 Xúc xắc điều khiển ×1.',
    () => 'Lucky encounter at Ben Thanh Market: received 🎯 Loaded Dice ×1.',
    { kind: 'item', item: 'remote', n: 1 },
  ),
  makeCard(
    () => 'Thẻ VIP Du lịch Việt Nam: nhận 🛡️ Thẻ Miễn thuê ×1.',
    () => 'Vietnam Travel VIP Pass: received 🛡️ Rent Shield ×1.',
    { kind: 'item', item: 'rentFree', n: 1 },
  ),
  makeCard(
    () => 'Lên cao tốc Bắc – Nam thông thoáng: nhận 🚀 Thẻ Tăng tốc ×1.',
    () => 'Cruising the North–South Expressway: received 🚀 Turbo Boost ×1.',
    { kind: 'item', item: 'boost', n: 1 },
  ),
  makeCard(
    () => 'Tinh thần lá lành đùm lá rách: nhận 💳 Thẻ Bình quân Tiền ×1.',
    () => 'Community solidarity spirit: received 💳 Wealth Equalizer ×1.',
    { kind: 'item', item: 'equalize', n: 1 },
  ),
  makeCard(
    () => 'Thương vụ thâu tóm bất ngờ: nhận 🥷 Thẻ Chiếm đoạt ×1.',
    () => 'Surprise acquisition deal: received 🥷 Heist Card ×1.',
    { kind: 'item', item: 'rob', n: 1 },
  ),
  makeCard(
    () => 'Mời đối thủ thưởng trà chiều Đà Lạt: nhận 😴 Thẻ Ngủ đông ×1.',
    () => 'Invite a rival to Da Lat afternoon tea: received 😴 Hibernate ×1.',
    { kind: 'item', item: 'hibernate', n: 1 },
  ),
  makeCard(
    () => 'Di sản UNESCO thu hút khách quốc tế! Một khu vực ngẫu nhiên bước vào 🔥 Bùng nổ.',
    () => 'UNESCO heritage spotlight! A random region enters 🔥 Booming state.',
    { kind: 'industry', mode: 'boom' },
  ),
  makeCard(
    () => 'Di chuyển tới Đầu mối Giao thông gần nhất để kết nối hành trình xuyên Việt.',
    () => 'Travel to the nearest Transport Hub to connect your cross-Vietnam route.',
    { kind: 'nearest', target: 'railroad' },
  ),
  makeCard(
    () => `Bay thẳng tới Landmark 81 dự hội nghị thượng đỉnh (qua ô Khởi Hành nhận ${formatMoney(P(200))}).`,
    () => `Fly straight to Landmark 81 for a summit (collect ${formatMoney(P(200))} if passing Start).`,
    { kind: 'moveTo', to: 34, collectGo: true },
  ),
  makeCard(
    () => 'Nhận giấy thông hành đặc biệt: nhận Thẻ Miễn Tạm Giữ ×1.',
    () => 'Special clearance pass granted: received Get Out of Custody Card ×1.',
    { kind: 'jailCard' },
  ),
  makeCard(
    () => 'Gió biển thuận chiều! Tiến thêm 3 bước.',
    () => 'Favorable coastal winds! Advance 3 steps.',
    { kind: 'moveSteps', steps: 3 },
  ),
  makeCard(
    () => `Đăng cai Lễ hội Pháo hoa Quốc tế Đà Nẵng! Thu mỗi người chơi ${formatMoney(P(50))} vé VIP.`,
    () => `Hosted Da Nang International Fireworks Festival! Collect ${formatMoney(P(50))} from each player.`,
    { kind: 'moneyEach', amount: P(50) },
  ),
  makeCard(
    () => 'Nắm tin quy hoạch hạ tầng mới: nhận 📰 Thẻ Tin tức ×1.',
    () => 'Got word of new infrastructure zoning: received 📰 Market Intel ×1.',
    { kind: 'item', item: 'intel', n: 1 },
  ),
  makeCard(
    () => 'Vốn FDI đổ mạnh vào du lịch & đô thị! Một khu vực ngẫu nhiên đón tin tích cực.',
    () => 'Foreign investment pours in! A random region receives bullish news.',
    { kind: 'news', mode: 'up' },
  ),
  makeCard(
    () => 'Cấp phép chỉnh trang đô thị nhanh: nhận 🏗️ Giấy phép Xây dựng ×2.',
    () => 'Fast-tracked urban permits: received 🏗️ Build Permit ×2.',
    { kind: 'item', item: 'permit', n: 2 },
  ),
  makeCard(
    () => 'Ưu đãi thành lập doanh nghiệp du lịch: nhận 📜 Giấy phép Công ty ×1.',
    () => 'Tourism enterprise incentive: received 📜 Company Charter ×1.',
    { kind: 'item', item: 'charter', n: 1 },
  ),
  makeCard(
    () => 'Đấu thầu dự án nghỉ dưỡng thành công: nhận 🏗️ Giấy phép Xây dựng ×1.',
    () => 'Won resort development tender: received 🏗️ Build Permit ×1.',
    { kind: 'item', item: 'permit', n: 1 },
  ),
];

export const VIETNAM_CHEST_CARDS = [
  makeCard(
    () => `Bão biển đổ bộ miền Trung! Chi phí gia cố công trình ${formatMoney(P(100))}.`,
    () => `Coastal typhoon hits! Pay ${formatMoney(P(100))} for storm reinforcement.`,
    { kind: 'money', amount: -P(100) },
  ),
  makeCard(
    () => 'Mùa thấp điểm du lịch! Một khu vực ngẫu nhiên rơi vào trạng thái 📉 Trầm lắng.',
    () => 'Off-peak tourism season! A random region falls into 📉 Slump.',
    { kind: 'industry', mode: 'bust' },
  ),
  makeCard(
    () => `Chậm tiến độ thi công mùa mưa, phát sinh chi phí ${formatMoney(P(80))}.`,
    () => `Monsoon construction delay! Pay ${formatMoney(P(80))} overrun fee.`,
    { kind: 'money', amount: -P(80) },
  ),
  makeCard(
    () => 'Vi phạm luật giao thông! Vào thẳng Trạm Kiểm Soát, không nhận thưởng qua ô Khởi Hành.',
    () => 'Traffic violation! Go directly to Checkpoint; do not collect Start bonus.',
    { kind: 'jail' },
  ),
  makeCard(
    () => `Trùng tu di sản & bảo dưỡng khu nghỉ dưỡng: mỗi cao ốc trả ${formatMoney(P(30))}, mỗi biểu tượng trả ${formatMoney(P(120))}.`,
    () => `Heritage & resort maintenance: pay ${formatMoney(P(30))} per building and ${formatMoney(P(120))} per landmark.`,
    { kind: 'repair', house: P(30), hotel: P(120) },
  ),
  makeCard(
    () => 'Thanh tra phát hiện công trình đối thủ sai phép: nhận 💥 Thẻ Phá dỡ ×1.',
    () => 'Inspector flags rival zoning issue: received 💥 Demolish ×1.',
    { kind: 'item', item: 'demolish', n: 1 },
  ),
  makeCard(
    () => 'Cơ hội tái cơ cấu quỹ đất: nhận 🔀 Thẻ Hoán đổi Đất ×1.',
    () => 'Land portfolio swap opportunity: received 🔀 Land Swap ×1.',
    { kind: 'item', item: 'swap', n: 1 },
  ),
  makeCard(
    () => `Mời cả đoàn tiệc hải sản Phú Quốc: chiêu đãi mỗi người chơi ${formatMoney(P(15))}.`,
    () => `Hosted a Phu Quoc seafood feast! Treat every player to ${formatMoney(P(15))}.`,
    { kind: 'moneyEach', amount: -P(15) },
  ),
  makeCard(
    () => `Khám sức khỏe định kỳ sau chuyến đi dài, phí y tế ${formatMoney(P(50))}.`,
    () => `Post-trip health checkup! Pay ${formatMoney(P(50))} medical fee.`,
    { kind: 'money', amount: -P(50) },
  ),
  makeCard(
    () => `Kẹt xe giờ cao điểm trễ chuyến bay, đổi vé tốn ${formatMoney(P(60))}.`,
    () => `Rush-hour traffic missed your flight! Rebooking costs ${formatMoney(P(60))}.`,
    { kind: 'money', amount: -P(60) },
  ),
  makeCard(
    () => 'Quên hộ chiếu tại khách sạn! Quay lại 3 bước.',
    () => 'Left your passport at the hotel! Move back 3 steps.',
    { kind: 'moveSteps', steps: -3 },
  ),
  makeCard(
    () => `Sửa chữa xe du lịch trên đèo, tốn ${formatMoney(P(40))}.`,
    () => `Tour bus repair on the mountain pass! Pay ${formatMoney(P(40))}.`,
    { kind: 'money', amount: -P(40) },
  ),
  makeCard(
    () => 'Bắt được vé giờ vàng: nhận 🎯 Xúc xắc điều khiển ×1.',
    () => 'Snagged a golden-hour ticket: received 🎯 Loaded Dice ×1.',
    { kind: 'item', item: 'remote', n: 1 },
  ),
  makeCard(
    () => `Hoàn thuế VAT mua sắm du lịch, nhận lại ${formatMoney(P(30))}.`,
    () => `Tourist VAT refund approved! Receive ${formatMoney(P(30))}.`,
    { kind: 'money', amount: P(30) },
  ),
  makeCard(
    () => `Ảnh check-in Vịnh Hạ Long đạt giải thưởng, nhận ${formatMoney(P(20))}.`,
    () => `Your Ha Long Bay photo won a contest! Receive ${formatMoney(P(20))}.`,
    { kind: 'money', amount: P(20) },
  ),
  makeCard(
    () => 'Tin nội bộ từ hội chợ du lịch: nhận 📰 Thẻ Tin tức ×1.',
    () => 'Travel expo insider tip: received 📰 Market Intel ×1.',
    { kind: 'item', item: 'intel', n: 1 },
  ),
  makeCard(
    () => 'Tin đồn tăng giá vé máy bay! Một khu vực ngẫu nhiên nhận tin bất lợi.',
    () => 'Airfare hike rumors! A random region receives bearish news.',
    { kind: 'news', mode: 'down' },
  ),
  makeCard(
    () => 'Quỹ phát triển hạ tầng hỗ trợ: nhận 🏗️ Giấy phép Xây dựng ×1.',
    () => 'Infrastructure fund grant: received 🏗️ Build Permit ×1.',
    { kind: 'item', item: 'permit', n: 1 },
  ),
  makeCard(
    () => 'Hỗ trợ khởi nghiệp du lịch xanh: nhận 📜 Giấy phép Công ty ×1.',
    () => 'Eco-tourism startup support: received 📜 Company Charter ×1.',
    { kind: 'item', item: 'charter', n: 1 },
  ),
];

export const VIETNAM_MAP = {
  id: 'vietnam',
  flag: '🇻🇳',
  currency: { symbol: '₫', position: 'suffix', space: false, nameVi: 'VNĐ', nameEn: 'VND' },
  ...bi('Việt Nam Du Ký', 'Vietnam Landmarks'),
  ...biDesc(
    'Hành trình xuyên Việt từ Sa Pa, Hạ Long, Hà Nội, Huế – Hội An, Đà Nẵng, Đà Lạt đến TP.HCM & Phú Quốc',
    'Journey across Vietnam from Sa Pa, Ha Long, Hanoi, Hue – Hoi An, Da Nang & Da Lat to HCMC & Phu Quoc',
  ),
  theme: {
    skyHex: 0x0f2537,
    fogHex: 0x0f2537,
    boardTint: 0x16324a,
    accentHex: 0xf0c75e,
    get centerTitle() {
      return L('VIỆT NAM DU KÝ', 'VIETNAM LANDMARKS');
    },
    get centerSubtitle() {
      return L('C Ờ   T Ỷ   P H Ú   3 D', 'M O N O P O L Y   3 D');
    },
  },
  groups: VIETNAM_GROUPS,
  tiles: VIETNAM_TILES,
  decks: {
    chance: VIETNAM_CHANCE_CARDS,
    chest: VIETNAM_CHEST_CARDS,
  },
};

export default VIETNAM_MAP;
