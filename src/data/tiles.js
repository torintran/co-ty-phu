// Board data: 40-tile modern business layout (bilingual VI / EN via getters)
import { ttc, formatMoney, CURRENCY_SYMBOL, CURRENCY_NAME, MONEY_SCALE, getCurrencyName } from './currency.js';
import { L } from '../i18n/index.js';
export { ttc, formatMoney, CURRENCY_SYMBOL, CURRENCY_NAME, MONEY_SCALE, getCurrencyName };

const bi = (vi, en) => ({ get name() { return L(vi, en); } });

export const INDUSTRIES = {
  agriculture:   { get name() { return L('Nông nghiệp & Thực phẩm', 'Agri & Food'); },       icon: '🌾', hex: 0x9c6b30, css: '#9c6b30' },
  ecommerce:     { get name() { return L('TMĐT & Logistics', 'E-Commerce & Logistics'); },    icon: '📦', hex: 0x4db6e8, css: '#4db6e8' },
  culture:       { get name() { return L('Văn hóa & Giải trí', 'Media & Entertainment'); },   icon: '🎬', hex: 0xd94f8e, css: '#d94f8e' },
  energy:        { get name() { return L('Năng lượng mới', 'Clean Energy'); },                icon: '⚡', hex: 0xf08a24, css: '#f08a24' },
  biotech:       { get name() { return L('Công nghệ Sinh học', 'Biotech & Pharma'); },        icon: '🧬', hex: 0xd42c2c, css: '#d42c2c' },
  semiconductor: { get name() { return L('Bán dẫn & Vi mạch', 'Semiconductors'); },           icon: '💾', hex: 0xe8d21f, css: '#e8d21f' },
  ai:            { get name() { return L('Trí tuệ Nhân tạo', 'Artificial Intelligence'); },   icon: '🤖', hex: 0x2b9e4b, css: '#2b9e4b' },
  fintech:       { get name() { return L('Tài chính Công nghệ', 'FinTech'); },                icon: '💹', hex: 0x2745a8, css: '#2745a8' },
  railroad:      { get name() { return L('Đầu mối Giao thông', 'Transport Hub'); },           icon: '🚄', hex: 0x333333, css: '#333333' },
  utility:       { get name() { return L('Hạ tầng Công nghệ', 'Infrastructure'); },           icon: '🔌', hex: 0x7a7a7a, css: '#7a7a7a' },
};

export const INDUSTRY_STATES = [
  { get name() { return L('Trầm lắng', 'Slump'); },   mult: 0.6,  icon: '📉' },
  { get name() { return L('Ổn định', 'Steady'); },    mult: 1.0,  icon: '➖' },
  { get name() { return L('Tăng trưởng', 'Rising'); }, mult: 1.35, icon: '📈' },
  { get name() { return L('Bùng nổ', 'Booming'); },   mult: 1.8,  icon: '🔥' },
];

export const ITEMS = {
  remote: {
    get name() { return L('Xúc xắc điều khiển', 'Loaded Dice'); },
    icon: '🎯',
    get desc() { return L('Chọn chính xác số điểm tung xúc xắc (1~6)', 'Choose exact dice roll outcome (1–6)'); },
    rollFlow: true,
  },
  boost: {
    get name() { return L('Thẻ Tăng tốc', 'Turbo Boost'); },
    icon: '🚀',
    get desc() { return L('Lượt tung này đi thêm 3 bước', 'Move 3 extra steps on this roll'); },
    rollFlow: true,
  },
  rentFree: {
    get name() { return L('Thẻ Miễn thuê', 'Rent Shield'); },
    icon: '🛡️',
    get desc() { return L('Miễn tiền thuê 1 lần khi đi vào đất đối thủ', 'Waive rent once when landing on rival property'); },
    passive: true,
  },
  permit: {
    get name() { return L('Giấy phép Xây dựng', 'Build Permit'); },
    icon: '🏗️',
    get desc() { return L('Tiêu hao 1 thẻ khi xây/nâng cấp cao ốc (vẫn trả phí xây)', 'Consumed when building/upgrading a tower (build fee still applies)'); },
    passive: true,
  },
  charter: {
    get name() { return L('Giấy phép Công ty', 'Company Charter'); },
    icon: '📜',
    get desc() { return L('Tiêu hao 1 thẻ khi thành lập hoặc nâng cấp công ty', 'Consumed when founding or upgrading a company'); },
    passive: true,
  },
  demolish: {
    get name() { return L('Thẻ Phá dỡ', 'Demolish'); },
    icon: '💥',
    get desc() { return L('Phá hủy 1 cấp công trình của đối thủ bất kỳ', 'Demolish 1 building level on any rival property'); },
  },
  equalize: {
    get name() { return L('Thẻ Bình quân Tiền', 'Wealth Equalizer'); },
    icon: '💳',
    get desc() { return L('Chia đều tiền mặt của tất cả người chơi còn sống về mức trung bình', 'Set all surviving players\' cash to the average'); },
  },
  rob: {
    get name() { return L('Thẻ Chiếm đoạt', 'Heist Card'); },
    icon: '🥷',
    get desc() { return L(`Lấy 20% tiền mặt của 1 đối thủ (tối đa ${formatMoney(ttc(300))})`, `Steal 20% cash from a rival (up to ${formatMoney(ttc(300))})`); },
  },
  swap: {
    get name() { return L('Thẻ Hoán đổi Đất', 'Land Swap'); },
    icon: '🔀',
    get desc() { return L('Đổi 1 lô đất của bạn lấy 1 lô đất của đối thủ (cả hai chưa xây và chưa thế chấp)', 'Swap one of your unbuilt, unmortgaged properties with a rival'); },
  },
  hibernate: {
    get name() { return L('Thẻ Ngủ đông', 'Hibernate'); },
    icon: '😴',
    get desc() { return L('Chọn 1 đối thủ bỏ qua lượt đi kế tiếp', 'Force a target rival to skip their next turn'); },
  },
  intel: {
    get name() { return L('Thẻ Tin tức', 'Market Intel'); },
    icon: '📰',
    get desc() { return L('Tung tin tốt/xấu tác động giá cổ phiếu ngành và không khí thị trường', 'Publish bullish/bearish news to shift an industry\'s stock price'); },
  },
  bail: {
    get name() { return L('Lệnh Bảo lãnh', 'Bail Order'); },
    icon: '🔓',
    get desc() { return L('Nếu đang bị tạm giữ tại Cục Giám sát, lập tức được thả miễn phí', 'Immediately leave Regulatory Custody for free'); },
  },
  subsidy: {
    get name() { return L('Trợ cấp Ngân sách', 'State Subsidy'); },
    icon: '🎁',
    get desc() { return L(`Nhận ngay ${formatMoney(ttc(200))} tiền mặt`, `Receive ${formatMoney(ttc(200))} cash immediately`); },
  },
  debtCut: {
    get name() { return L('Miễn giảm Nợ', 'Debt Relief'); },
    icon: '✂️',
    get desc() { return L(`Giảm trừ nợ ngân hàng (tối đa ${formatMoney(ttc(400))})`, `Reduce bank debt (up to ${formatMoney(ttc(400))})`); },
  },
  audit: {
    get name() { return L('Bão Kiểm toán', 'Tax Audit'); },
    icon: '🧾',
    get desc() { return L(`Buộc 1 đối thủ nộp bù thuế ${formatMoney(ttc(150))} cho ngân hàng`, `Force a rival to pay ${formatMoney(ttc(150))} back-tax to the bank`); },
  },
  poach: {
    get name() { return L('Chiêu mộ Nhân tài', 'Poach Card'); },
    icon: '🧲',
    get desc() { return L('Cướp ngẫu nhiên 1 thẻ vật phẩm từ đối thủ', 'Steal 1 random item card from a rival'); },
  },
  hedge: {
    get name() { return L('Bảo hiểm Phòng vệ', 'Rent Hedge'); },
    icon: '☂️',
    get desc() { return L('Lần trả tiền thuê kế tiếp chỉ phải trả 50%', 'Pay only 50% on your next rent payment'); },
  },
  rush: {
    get name() { return L('Thẻ Thi công Nhanh', 'Fast-Track Build'); },
    icon: '⚡',
    get desc() { return L('Lần xây dựng kế tiếp miễn Giấy phép Xây dựng (vẫn trả phí xây)', 'Next build costs no Build Permit (construction fee still applies)'); },
  },
  warp: {
    get name() { return L('Thẻ Dịch chuyển', 'Teleport'); },
    icon: '🌀',
    get desc() { return L('Dịch chuyển tức thì đến bất kỳ lô đất nào bạn sở hữu', 'Teleport immediately to any property you own'); },
  },
  doubleGo: {
    get name() { return L('Gọi vốn Nhân đôi', 'Double Funding'); },
    icon: '🏦',
    get desc() { return L('Lần qua ô Khởi nghiệp kế tiếp nhận thưởng ×2', 'Next time you pass Start, collect 2× funding'); },
  },
  freeze: {
    get name() { return L('Lệnh Đình chỉ', 'Build Freeze'); },
    icon: '🛑',
    get desc() { return L('Cấm 1 đối thủ xây dựng trong lượt tiếp theo', 'Prevent a target rival from building on their next turn'); },
  },
  equalizeDebt: {
    get name() { return L('Thẻ Bình quân Nợ', 'Debt Equalizer'); },
    icon: '💸',
    get desc() { return L('Chia đều nợ ngân hàng của tất cả người chơi còn sống về mức trung bình', 'Set all surviving players\' bank debt to the average'); },
  },
  reverse: {
    get name() { return L('Thẻ Đảo chiều', 'Reverse Gear'); },
    icon: '🔄',
    get desc() { return L('Lượt tung xúc xắc tới đi ngược chiều, camera đồng bộ theo dõi', 'Move backwards on your next roll with synced camera'); },
  },
};

export const PLAYABLE_ITEMS = [
  'demolish', 'equalize', 'rob', 'swap', 'hibernate', 'intel',
  'bail', 'subsidy', 'debtCut', 'audit', 'poach', 'hedge', 'rush', 'warp', 'doubleGo', 'freeze',
  'equalizeDebt', 'reverse',
];
export const PASSIVE_ITEMS = ['rentFree', 'permit', 'charter'];

const P = (n) => ttc(n);
const R = (arr) => arr.map(ttc);

export const ITEM_DRAW_WEIGHTS = {
  permit: 22,
  charter: 16,
  remote: 10,
  boost: 10,
  rentFree: 9,
  subsidy: 9,
  hedge: 8,
  rush: 8,
  bail: 7,
  debtCut: 7,
  demolish: 7,
  rob: 6,
  intel: 7,
  audit: 6,
  poach: 6,
  warp: 5,
  doubleGo: 6,
  freeze: 5,
  swap: 5,
  hibernate: 5,
  equalize: 4,
  equalizeDebt: 4,
  reverse: 6,
};
export const ITEM_STACK_CAP = 1;
export const HAND_CAP = 5;
export const ITEM_MARKET_BASE = {
  remote: P(8), boost: P(8), rentFree: P(10), permit: P(4), charter: P(5),
  demolish: P(15), equalize: P(25), rob: P(15), swap: P(18), hibernate: P(18),
  intel: P(12), bail: P(12), subsidy: P(10), debtCut: P(12), audit: P(15),
  poach: P(18), hedge: P(10), rush: P(10), warp: P(18), doubleGo: P(15),
  freeze: P(18), equalizeDebt: P(25), reverse: P(18),
};
export const FREE_DRAWS_PER_TURN = 1;
export const PAID_DRAW_COST = P(40);
export const PAID_DRAWS_PER_TURN = 3;
export const BUY_LAND_DRAW_CHANCE = 0.4;
export const GO_DRAW_N = 1;
export const PARKING_DRAW_N = 2;
export const LOTTERY_COST = P(10);
export const LOTTERY_JACKPOT = P(50);
export const LOTTERY_WIN_CHANCE = 0.4;
export const HOSPITAL_FEE = P(30);
export const DICE_COST = P(5);
export const STAMINA_MAX = 100;
export const STAMINA_REGEN = 30;
export const STAMINA_DICE = 20;
export const STAMINA_BUY_LAND = 15;
export const STAMINA_BUILD = 15;

export const TILES = [
  { type: 'go',       ...bi('Khởi Nghiệp', 'Start / Go') },
  { type: 'property', ...bi('Nông Trại Thông Minh', 'Smart Farm'),      color: 'agriculture',   price: P(60),  houseCost: P(50),  rents: R([2, 10, 30, 90, 160, 250]) },
  { type: 'lottery',  ...bi('Trạm Xổ Số', 'Lottery Booth') },
  { type: 'property', ...bi('Bếp Trung Tâm', 'Central Kitchen'),        color: 'agriculture',   price: P(60),  houseCost: P(50),  rents: R([4, 20, 60, 180, 320, 450]) },
  { type: 'tax',      ...bi('Thuế Doanh Nghiệp', 'Corporate Tax'),      amount: P(200), get desc() { return L(`Nộp ${formatMoney(P(200))}`, `Pay ${formatMoney(P(200))}`); } },
  { type: 'railroad', ...bi('Ga Cao Tốc', 'High-Speed Rail'),           price: P(200) },
  { type: 'property', ...bi('Điểm Giao Hàng', 'Express Hub'),           color: 'ecommerce',     price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'chance',   ...bi('Cơ Hội', 'Opportunity') },
  { type: 'property', ...bi('Kho Đám Mây', 'Cloud Warehouse'),          color: 'ecommerce',     price: P(100), houseCost: P(50),  rents: R([6, 30, 90, 270, 400, 550]) },
  { type: 'property', ...bi('Sàn Xuyên Biên Giới', 'Global Mall'),      color: 'ecommerce',     price: P(120), houseCost: P(50),  rents: R([8, 40, 100, 300, 450, 600]) },
  { type: 'jail',     ...bi('Cục Giám Sát', 'Regulator') },
  { type: 'property', ...bi('Nền Tảng Livestream', 'Live Stream Hub'),  color: 'culture',       price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'utility',  ...bi('Điện Toán Đám Mây', 'Cloud Computing'),    price: P(150) },
  { type: 'property', ...bi('CLB Thể Thao Điện Tử', 'Esports Arena'),   color: 'culture',       price: P(140), houseCost: P(100), rents: R([10, 50, 150, 450, 625, 750]) },
  { type: 'property', ...bi('Phim Trường Số', 'Digital Studio'),        color: 'culture',       price: P(160), houseCost: P(100), rents: R([12, 60, 180, 500, 700, 900]) },
  { type: 'railroad', ...bi('Sân Bay Quốc Tế', 'Intl Airport'),         price: P(200) },
  { type: 'property', ...bi('Nhà Máy Điện Mặt Trời', 'Solar Plant'),    color: 'energy',        price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'hospital', ...bi('Bệnh Viện Đa Khoa', 'General Hospital') },
  { type: 'property', ...bi('Mạng Lưới Trạm Sạc', 'EV Charging Grid'),  color: 'energy',        price: P(180), houseCost: P(100), rents: R([14, 70, 200, 550, 750, 950]) },
  { type: 'property', ...bi('Nhà Máy Pin', 'Battery Gigafactory'),      color: 'energy',        price: P(200), houseCost: P(100), rents: R([16, 80, 220, 600, 800, 1000]) },
  { type: 'parking',  ...bi('Khu Nghỉ Dưỡng', 'Resort Lounge') },
  { type: 'property', ...bi('Dược Phẩm Đổi Mới', 'BioPharma Lab'),      color: 'biotech',       price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'chance',   ...bi('Cơ Hội', 'Opportunity') },
  { type: 'property', ...bi('Phòng Thí Nghiệm Gen', 'Gene Lab'),        color: 'biotech',       price: P(220), houseCost: P(150), rents: R([18, 90, 250, 700, 875, 1050]) },
  { type: 'property', ...bi('Tập Đoàn Y Tế', 'MedTech Group'),          color: 'biotech',       price: P(240), houseCost: P(150), rents: R([20, 100, 300, 750, 925, 1100]) },
  { type: 'railroad', ...bi('Cảng Biển Quốc Tế', 'Shipping Port'),      price: P(200) },
  { type: 'property', ...bi('Viện Thiết Kế Chip', 'Chip Design Lab'),   color: 'semiconductor', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'property', ...bi('Nhà Máy Wafer', 'Wafer Fab'),              color: 'semiconductor', price: P(260), houseCost: P(150), rents: R([22, 110, 330, 800, 975, 1150]) },
  { type: 'utility',  ...bi('Lưới Điện Thông Minh', 'Smart Grid'),      price: P(150) },
  { type: 'property', ...bi('Trung Tâm Quang Khắc', 'Lithography Hub'), color: 'semiconductor', price: P(280), houseCost: P(150), rents: R([24, 120, 360, 850, 1025, 1200]) },
  { type: 'gotojail', ...bi('Vi Phạm Bị Điều Tra', 'Regulatory Audit') },
  { type: 'property', ...bi('Phòng Lab AI Lớn', 'LLM Research Lab'),    color: 'ai',            price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'property', ...bi('Nền Tảng AI Agent', 'AI Agent Platform'),  color: 'ai',            price: P(300), houseCost: P(200), rents: R([26, 130, 390, 900, 1100, 1275]) },
  { type: 'chest',    ...bi('Rủi Ro', 'Market Risk') },
  { type: 'property', ...bi('Trung Tâm Siêu Tính Toán', 'Compute Center'), color: 'ai',         price: P(320), houseCost: P(200), rents: R([28, 150, 450, 1000, 1200, 1400]) },
  { type: 'railroad', ...bi('Bãi Phóng Vũ Trụ', 'Spaceport'),           price: P(200) },
  { type: 'chance',   ...bi('Cơ Hội', 'Opportunity') },
  { type: 'property', ...bi('Quỹ Đầu Tư Định Lượng', 'Quant Fund'),     color: 'fintech',       price: P(350), houseCost: P(200), rents: R([35, 175, 500, 1100, 1300, 1500]) },
  { type: 'tax',      ...bi('Phạt Chống Độc Quyền', 'Antitrust Fine'),  amount: P(100), get desc() { return L(`Nộp ${formatMoney(P(100))}`, `Pay ${formatMoney(P(100))}`); } },
  { type: 'property', ...bi('Ngân Hàng Số', 'Digital Bank'),            color: 'fintech',       price: P(400), houseCost: P(200), rents: R([50, 200, 600, 1400, 1700, 2000]) },
];

export const GO_SALARY = P(200);
export const JAIL_INDEX = 10;
export const JAIL_FINE = P(50);
export const START_MONEY = P(1500);
export const MAX_HOUSES = 5;
export const RAILROAD_RENTS = R([25, 50, 100, 200]);

export const BANK_BASE_CREDIT = P(600);
export const LOAN_INTEREST = 0.06;

export const COMPANY_FOUND_COST = P(300);
export const COMPANY_MAX_LEVEL = 5;
export const companyUpgradeCost = (level) => P(250) * level;
export const companyBaseRevenue = (level) => P(6) + P(13) * level;

export const STOCK_INDUSTRIES = Object.keys(INDUSTRIES).filter(k => k !== 'railroad' && k !== 'utility');
export const STOCK_UNIT_BASE = P(50);
export const STOCK_PRICE_SHARE = 0.03;
export const STOCK_SPREAD = 0.90;
export const HEAT_PER_BUY = 0.06;
export const SHARE_RENT_PER = 0.035;
export const RENT_BOOST_CAP = 1.75;
export const DIVIDEND_PER_SHARE = P(3);
export const MAX_SHARES_PER_IND = 20;
export const MAX_MARKET_SHARES = 48;
export const MAX_SHORT_PER_IND = 10;
export const SHORT_MARGIN_RATIO = 0.35;

export const LIVING_RENT_FREE_SEC = 8;
export const LIVING_RENT_PER_SEC = P(3);
export const LIVING_RENT_MAX = P(120);
export const LIVING_ZONES = [
  { id: 'suburb', get name() { return L('Khu Ngoại Ô', 'Suburban Zone'); }, dice: [1, 2], mult: 0.85, icon: '🏡' },
  { id: 'urban',  get name() { return L('Khu Đô Thị', 'Urban Zone'); },     dice: [3, 4], mult: 1.00, icon: '🏢' },
  { id: 'core',   get name() { return L('Khu Trung Tâm', 'Downtown Core'); }, dice: [5, 6], mult: 1.25, icon: '🌆' },
];
export function livingZoneFromDie(d1) {
  const d = Math.max(1, Math.min(6, d1 | 0));
  return LIVING_ZONES.find(z => z.dice.includes(d)) || LIVING_ZONES[0];
}

export function calcLivingRentAmount(seconds, zone = null) {
  const sec = Math.max(0, Number(seconds) || 0);
  const over = Math.max(0, sec - LIVING_RENT_FREE_SEC);
  const billable = Math.ceil(over - 1e-9);
  if (billable <= 0) return 0;
  const raw = billable * LIVING_RENT_PER_SEC;
  const mult = zone?.mult != null ? zone.mult : 1;
  const scaled = Math.round(raw * mult);
  return Math.min(LIVING_RENT_MAX, Math.max(0, scaled));
}

export const OP_TIME_FREE_SEC = LIVING_RENT_FREE_SEC;
export const OP_TIME_RATE = LIVING_RENT_PER_SEC;
export const OP_TIME_MAX = LIVING_RENT_MAX;

export const COMPANY_TOTAL_SHARES = 100;
export const COMPANY_IPO_MIN_LEVEL = 2;
export const COMPANY_IPO_FLOAT = 30;
export const COMPANY_MAX_SELL_PCT = 0.45;
export const SHARE_PLEDGE_LOAN = P(8);

export const NEWS_MIN = 0.65;
export const NEWS_MAX = 1.45;
export const NEWS_STEP = 0.12;
