// Opportunity (Chance) / Risk (Chest) Cards — bilingual VI / EN via getters
import { ttc, formatMoney } from './currency.js';
import { L } from '../i18n/index.js';

const M = (n) => ttc(n);
const card = (viFn, enFn, action) => ({
  get text() { return L(viFn(), enFn()); },
  action,
});

export const CHANCE_CARDS = [
  card(
    () => `Gọi vốn thành công! Tiến tới ô Khởi Nghiệp, nhận ${formatMoney(M(200))}.`,
    () => `Funding secured! Advance to Start and collect ${formatMoney(M(200))}.`,
    { kind: 'moveTo', to: 0, collectGo: true },
  ),
  card(
    () => `Chuyển đổi số thành công, nhận gói hỗ trợ ${formatMoney(M(100))}.`,
    () => `Digital transformation succeeded! Receive ${formatMoney(M(100))} grant.`,
    { kind: 'money', amount: M(100) },
  ),
  card(
    () => `Video ngắn của bạn bất ngờ viral, mỗi người chơi donate cho bạn ${formatMoney(M(20))}.`,
    () => `Your short video went viral! Every player tips you ${formatMoney(M(20))}.`,
    { kind: 'moneyEach', amount: M(20) },
  ),
  card(() => 'Nhận 🎯 Xúc xắc điều khiển ×1.', () => 'Received 🎯 Loaded Dice ×1.', { kind: 'item', item: 'remote', n: 1 }),
  card(() => 'Nhận 🛡️ Thẻ Miễn thuê ×1.', () => 'Received 🛡️ Rent Shield ×1.', { kind: 'item', item: 'rentFree', n: 1 }),
  card(() => 'Nhận 🚀 Thẻ Tăng tốc ×1.', () => 'Received 🚀 Turbo Boost ×1.', { kind: 'item', item: 'boost', n: 1 }),
  card(() => 'Nhận 💳 Thẻ Bình quân Tiền ×1.', () => 'Received 💳 Wealth Equalizer ×1.', { kind: 'item', item: 'equalize', n: 1 }),
  card(() => 'Nhận 🥷 Thẻ Chiếm đoạt ×1.', () => 'Received 🥷 Heist Card ×1.', { kind: 'item', item: 'rob', n: 1 }),
  card(() => 'Nhận 😴 Thẻ Ngủ đông ×1.', () => 'Received 😴 Hibernate ×1.', { kind: 'item', item: 'hibernate', n: 1 }),
  card(
    () => 'Làn sóng nghìn tỷ bùng nổ! Một ngành ngẫu nhiên chuyển sang trạng thái 🔥 Bùng nổ.',
    () => 'Trillion-dollar boom! A random industry enters 🔥 Booming state.',
    { kind: 'industry', mode: 'boom' },
  ),
  card(
    () => 'Di chuyển tới Đầu mối Giao thông gần nhất để khảo sát logistics.',
    () => 'Travel to the nearest Transport Hub to inspect logistics.',
    { kind: 'nearest', target: 'railroad' },
  ),
  card(
    () => `Đến Trung Tâm Siêu Tính Toán đàm phán hợp tác (qua ô Khởi Nghiệp nhận ${formatMoney(M(200))}).`,
    () => `Advance to Compute Center for a partnership deal (collect ${formatMoney(M(200))} if passing Start).`,
    { kind: 'moveTo', to: 34, collectGo: true },
  ),
  card(
    () => 'Thuê cố vấn pháp lý hàng đầu, nhận Thẻ Miễn Tạm Giữ ×1.',
    () => 'Hired top compliance counsel! Received Get Out of Custody Card ×1.',
    { kind: 'jailCard' },
  ),
  card(
    () => 'Nắm bắt thời cơ! Tiến thêm 3 bước.',
    () => 'Seize the momentum! Advance 3 steps.',
    { kind: 'moveSteps', steps: 3 },
  ),
  card(
    () => `Đắc cử Chủ tịch Hiệp hội Ngành, thu mỗi người chơi ${formatMoney(M(50))} hội phí.`,
    () => `Elected Industry Association Chair! Collect ${formatMoney(M(50))} dues from every player.`,
    { kind: 'moneyEach', amount: M(50) },
  ),
  card(
    () => 'Tài liệu roadshow nội bộ bị rò rỉ: nhận 📰 Thẻ Tin tức ×1 để tác động thị trường.',
    () => 'Internal roadshow deck leaked: received 📰 Market Intel ×1.',
    { kind: 'item', item: 'intel', n: 1 },
  ),
  card(
    () => 'Các quỹ đầu tư gom hàng mạnh! Một ngành ngẫu nhiên đón tin cổ phiếu tích cực.',
    () => 'Institutional funds pile in! A random industry receives bullish stock news.',
    { kind: 'news', mode: 'up' },
  ),
  card(() => 'Nới lỏng cấp phép xây dựng: nhận 🏗️ Giấy phép Xây dựng ×2.', () => 'City fast-tracks permits: received 🏗️ Build Permit ×2.', { kind: 'item', item: 'permit', n: 2 }),
  card(() => 'Luồng xanh đăng ký doanh nghiệp: nhận 📜 Giấy phép Công ty ×1.', () => 'Fast-track business registration: received 📜 Company Charter ×1.', { kind: 'item', item: 'charter', n: 1 }),
  card(() => 'Đấu thầu chuỗi cung ứng thành công: nhận 🏗️ Giấy phép Xây dựng ×1.', () => 'Supply chain tender won: received 🏗️ Build Permit ×1.', { kind: 'item', item: 'permit', n: 1 }),
  card(() => 'Vượt qua vòng gọi vốn khởi nghiệp: nhận 📜 Giấy phép Công ty ×1.', () => 'Startup pitch cleared: received 📜 Company Charter ×1.', { kind: 'item', item: 'charter', n: 1 }),
];

export const CHEST_CARDS = [
  card(
    () => `Bị tin tặc tấn công! Chi phí khôi phục dữ liệu ${formatMoney(M(100))}.`,
    () => `Cyberattack! Pay ${formatMoney(M(100))} for data recovery.`,
    { kind: 'money', amount: -M(100) },
  ),
  card(
    () => 'Mùa đông ngành ập tới! Một ngành ngẫu nhiên rơi vào trạng thái 📉 Trầm lắng.',
    () => 'Industry winter hits! A random industry falls into 📉 Slump.',
    { kind: 'industry', mode: 'bust' },
  ),
  card(
    () => `Thị trường sập mạnh, danh mục của bạn bốc hơi ${formatMoney(M(80))}.`,
    () => `Flash crash! Your portfolio loses ${formatMoney(M(80))}.`,
    { kind: 'money', amount: -M(80) },
  ),
  card(
    () => 'Vi phạm quy định bị mời làm việc! Vào thẳng Cục Giám Sát, không nhận thưởng qua ô Khởi Nghiệp.',
    () => 'Regulatory violation! Go directly to Custody; do not collect Start funding.',
    { kind: 'jail' },
  ),
  card(
    () => `Bảo trì toàn bộ trung tâm dữ liệu: mỗi cao ốc trả ${formatMoney(M(30))}, mỗi biểu tượng trả ${formatMoney(M(120))}.`,
    () => `Data center overhaul: pay ${formatMoney(M(30))} per tower and ${formatMoney(M(120))} per landmark.`,
    { kind: 'repair', house: M(30), hotel: M(120) },
  ),
  card(() => 'Phát hiện điểm yếu đối thủ, nhận 💥 Thẻ Phá dỡ ×1.', () => 'Uncovered rival weakness! Received 💥 Demolish ×1.', { kind: 'item', item: 'demolish', n: 1 }),
  card(() => 'Trong rủi có may: nhận 🔀 Thẻ Hoán đổi Đất ×1.', () => 'Silver lining: received 🔀 Land Swap ×1.', { kind: 'item', item: 'swap', n: 1 }),
  card(
    () => `Thu hồi sản phẩm lỗi: bồi thường mỗi người chơi ${formatMoney(M(15))}.`,
    () => `Product recall! Compensate every player ${formatMoney(M(15))}.`,
    { kind: 'moneyEach', amount: -M(15) },
  ),
  card(
    () => `Làm việc quá sức, chi phí y tế ${formatMoney(M(50))}.`,
    () => `Burnout checkup! Pay ${formatMoney(M(50))} medical bill.`,
    { kind: 'money', amount: -M(50) },
  ),
  card(
    () => `Mở rộng thiếu kiểm soát bị thị trường dạy bài học, lỗ ${formatMoney(M(60))}.`,
    () => `Overexpansion backfires! Lose ${formatMoney(M(60))}.`,
    { kind: 'money', amount: -M(60) },
  ),
  card(
    () => 'Đứt gãy chuỗi cung ứng! Lùi lại 3 bước.',
    () => 'Supply chain disrupted! Move back 3 steps.',
    { kind: 'moveSteps', steps: -3 },
  ),
  card(
    () => `Máy chủ sập 1 giờ, thiệt hại ${formatMoney(M(40))}.`,
    () => `Server outage for 1 hour! Lose ${formatMoney(M(40))}.`,
    { kind: 'money', amount: -M(40) },
  ),
  card(() => 'Trong rủi có may: nhận 🎯 Xúc xắc điều khiển ×1.', () => 'Silver lining: received 🎯 Loaded Dice ×1.', { kind: 'item', item: 'remote', n: 1 }),
  card(
    () => `Hoàn tất kiểm toán cuối năm, được hoàn thuế ${formatMoney(M(30))}.`,
    () => `Year-end audit passed! Receive ${formatMoney(M(30))} tax refund.`,
    { kind: 'money', amount: M(30) },
  ),
  card(
    () => `Đạt giải thưởng ngành xuất sắc, tiền thưởng ${formatMoney(M(10))}.`,
    () => `Won Industry Excellence Award! Receive ${formatMoney(M(10))} prize.`,
    { kind: 'money', amount: M(10) },
  ),
  card(() => 'Biên bản giám sát bị rò rỉ: nhận 📰 Thẻ Tin tức ×1.', () => 'Regulatory memo leaked: received 📰 Market Intel ×1.', { kind: 'item', item: 'intel', n: 1 }),
  card(
    () => 'Phe bán khống xả hàng! Một ngành ngẫu nhiên nhận tin cổ phiếu bất lợi.',
    () => 'Short sellers attack! A random industry receives bearish stock news.',
    { kind: 'news', mode: 'down' },
  ),
  card(() => 'Phê duyệt đẩy nhanh tiến độ: nhận 🏗️ Giấy phép Xây dựng ×1.', () => 'Construction expedited: received 🏗️ Build Permit ×1.', { kind: 'item', item: 'permit', n: 1 }),
  card(() => 'Tốt nghiệp vườn ươm khởi nghiệp: nhận 📜 Giấy phép Công ty ×1.', () => 'Graduated startup accelerator: received 📜 Company Charter ×1.', { kind: 'item', item: 'charter', n: 1 }),
  card(() => 'Gói ưu đãi khu công nghệ: nhận 🏗️ Giấy phép Xây dựng ×2.', () => 'Tech park incentive pack: received 🏗️ Build Permit ×2.', { kind: 'item', item: 'permit', n: 2 }),
  card(() => 'Chính sách hỗ trợ ngành: nhận 📜 Giấy phép Công ty ×1.', () => 'Industry policy tailwind: received 📜 Company Charter ×1.', { kind: 'item', item: 'charter', n: 1 }),
];
