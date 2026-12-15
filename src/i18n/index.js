// Bilingual i18n engine (Vietnamese default + English)
// Works in both browser (with localStorage & DOM sync) and Node.js (server / tests)

const LS_LANG = 'ctp_lang';
const SUPPORTED = ['vi', 'en'];

let currentLang = 'vi';
try {
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem(LS_LANG);
    if (SUPPORTED.includes(saved)) currentLang = saved;
  }
} catch { /* Node / restricted storage */ }

const listeners = new Set();

export const STATIC_DICT = {
  vi: {
    'app.title': 'Cờ Tỷ Phú 3D · Đế Chế Kinh Doanh AI',
    'start.titleHtml': '🌆 CỜ TỶ PHÚ <span>3D</span>',
    'start.subtitle': 'Kinh tế Đồng Tỷ Phú Ŧ · 2~34 người chơi · DeepSeek AI · Chiến tranh ngành · Chứng khoán IPO',
    'start.continue': '🕒 Tiếp tục ván trước',
    'start.deleteSave': 'Xóa bản lưu',
    'start.divider': 'hoặc tạo ván mới',
    'start.playLocal': '🎮 Chơi đơn / Tại máy',
    'start.playOnline': '🌐 Đấu trực tuyến (Theo lượt)',
    'start.hintHtml':
      'Mua đất xây cao ốc thu tiền thuê · Chu kỳ ngành tác động lợi nhuận · Vay ngân hàng đòn bẩy · Lập công ty IPO · Thẻ bài xoay chuyển cục diện<br/>' +
      'Kéo chuột xoay · Cuộn thu phóng · <b>WASD</b> di chuyển (Shift tăng tốc) · <b>Nhấp đúp</b> điều khiển góc nhìn (Esc thoát) · F đổi camera · Space tung xúc xắc · M tắt tiếng<br/>' +
      'Chơi trực tuyến cần chạy máy chủ trước: <code>npm run server</code>',
    'bm.title': '🏴 Chợ Đen Thẻ Bài',
    'bm.closeTitle': 'Đóng Chợ Đen',
    'clock.title': 'Mỗi vòng tất cả người chơi đi xong = 1 ngày giao dịch T+\nNhấn để đổi tốc độ đồng hồ',
    'hand.aria': 'Bài trên tay',
    'jail.org': 'CỤC QUẢN LÝ THỊ TRƯỜNG CỜ TỶ PHÚ',
    'jail.title': 'THÔNG BÁO ĐIỀU TRA GIÁM SÁT',
    'jail.subject': 'Đương sự',
    'jail.stamp': 'ĐANG TẠM GIỮ',
    'hud.preparing': 'Đang chuẩn bị…',
    'hud.rentMeterTitle': 'Tiền thuê khu sinh hoạt tính theo giây suy nghĩ; có bất động sản sẽ được miễn',
    'hud.roll': '🎲 Tung xúc xắc',
    'hud.build': '🏠 Xây dựng',
    'hud.bank': '🏦 Ngân hàng',
    'hud.trade': '💼 Góp vốn',
    'hud.company': '🏢 Công ty',
    'hud.stock': '📈 Chứng khoán',
    'hud.market': '🏴 Chợ đen',
    'hud.draw': '🃏 Rút bài',
    'hud.drawTitle': 'Trả phí rút gói thẻ vật phẩm',
    'hud.camera': '📷 Theo dõi',
    'hud.settings': '⚙️ AI',
    'hud.end': 'Kết thúc lượt ➜',
    'log.title': '📋 Nhật ký giao dịch',
    'chat.placeholder': 'Trò chuyện với đối thủ AI…',
    'chat.send': 'Gửi',
    'stock.newsLabel': '📢 Tin ngành',
    'stock.title': '📈 Bảng Điện Chứng Khoán',
    'stock.close': 'Đóng',
    'invest.title': '💼 Đầu Tư Góp Vốn',
    'invest.close': 'Đóng',
    'invest.tip': 'Mua ngay cổ phần công ty của người chơi khác theo giá hợp lý · Mua từ nhà sáng lập hoặc cổ phiếu IPO · Không cần chờ đối phương đồng ý',
    'holo.ok': 'Xác nhận',
    'lang.toggleTitle': 'Chuyển ngôn ngữ (Tiếng Việt / English)',
  },
  en: {
    'app.title': 'Tycoon Empire 3D · AI Monopoly',
    'start.titleHtml': '🌆 TYCOON EMPIRE <span>3D</span>',
    'start.subtitle': 'Tycoon Coin Ŧ Economy · 2–34 Players · DeepSeek AI · Industry Wars · IPO Stocks',
    'start.continue': '🕒 Continue Last Game',
    'start.deleteSave': 'Delete Save',
    'start.divider': 'or start a new game',
    'start.playLocal': '🎮 Single / Local Match',
    'start.playOnline': '🌐 Online Multiplayer (Turn-based)',
    'start.hintHtml':
      'Buy land & build towers for rent · Industry cycles drive profits · Bank loans & leverage · Found IPO companies · Tactical cards shift the game<br/>' +
      'Drag to orbit · Scroll to zoom · <b>WASD</b> pan (Shift boost) · <b>Double-click</b> free-look (Esc exit) · F camera mode · Space roll · M mute<br/>' +
      'Online mode requires starting the server first: <code>npm run server</code>',
    'bm.title': '🏴 Card Black Market',
    'bm.closeTitle': 'Close Black Market',
    'clock.title': '1 full round by all players = 1 trading day (T+)\nClick to cycle clock speed',
    'hand.aria': 'Hand Cards',
    'jail.org': 'TYCOON MARKET REGULATORY AUTHORITY',
    'jail.title': 'REGULATORY INVESTIGATION NOTICE',
    'jail.subject': 'Subject',
    'jail.stamp': 'UNDER REVIEW',
    'hud.preparing': 'Preparing…',
    'hud.rentMeterTitle': 'Living zone rent accrues per second of thinking; owning any property waives it',
    'hud.roll': '🎲 Roll Dice',
    'hud.build': '🏠 Build',
    'hud.bank': '🏦 Bank',
    'hud.trade': '💼 Invest',
    'hud.company': '🏢 Company',
    'hud.stock': '📈 Stocks',
    'hud.market': '🏴 Market',
    'hud.draw': '🃏 Draw',
    'hud.drawTitle': 'Pay to draw an item supply pack',
    'hud.camera': '📷 Follow',
    'hud.settings': '⚙️ AI',
    'hud.end': 'End Turn ➜',
    'log.title': '📋 Activity Log',
    'chat.placeholder': 'Chat with AI opponents…',
    'chat.send': 'Send',
    'stock.newsLabel': '📢 Market News',
    'stock.title': '📈 Stock Market',
    'stock.close': 'Close',
    'invest.title': '💼 Equity Investment',
    'invest.close': 'Close',
    'invest.tip': 'Instantly buy shares in other players\' companies at fair value · Buy from founders or IPO public float · No approval required',
    'holo.ok': 'Confirm',
    'lang.toggleTitle': 'Switch language (Tiếng Việt / English)',
  },
};

export function getLang() {
  return currentLang;
}

export function isEn() {
  return currentLang === 'en';
}

export function isVi() {
  return currentLang === 'vi';
}

/** Inline bilingual selector: defaults to Vietnamese */
export function L(vi, en) {
  return currentLang === 'en' ? en : vi;
}

export function t(key, vars = null) {
  const dict = STATIC_DICT[currentLang] || STATIC_DICT.vi;
  let str = dict[key] ?? STATIC_DICT.vi[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}

export function setLang(lang) {
  if (!SUPPORTED.includes(lang) || lang === currentLang) return currentLang;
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

export function toggleLang() {
  return setLang(currentLang === 'vi' ? 'en' : 'vi');
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Sync all static DOM elements decorated with data-i18n* attributes */
export function applyStaticI18n() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = currentLang;
  document.title = t('app.title');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  document.querySelectorAll('.lang-toggle-btn').forEach((btn) => {
    btn.textContent = currentLang === 'vi' ? '🇻🇳 VI | EN' : '🇬🇧 EN | VI';
    btn.title = t('lang.toggleTitle');
  });
}
