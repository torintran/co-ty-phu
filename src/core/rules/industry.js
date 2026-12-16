// GameState mixin: industry cycles and their effect on rents and prices.
import { HEAT_PER_BUY, INDUSTRY_STATES, NEWS_MAX, NEWS_MIN, NEWS_STEP, RENT_BOOST_CAP, SHARE_RENT_PER } from '../../data/tiles.js';
import { L } from '../../i18n/index.js';

export class IndustryMixin {
  // ---------- 行业景气 ----------
  industryMult(key) { return INDUSTRY_STATES[this.industry[key] ?? 1].mult; }

  shiftIndustry(key, to) {
    const from = this.industry[key];
    const clamped = Math.max(0, Math.min(INDUSTRY_STATES.length - 1, to));
    this.industry[key] = clamped;
    return { key, from, to: clamped };
  }

  /** 随机一个行业景气 ±1（新闻事件用） */
  randomIndustryShift(rng = this.rng) {
    const keys = this.stockGroups;
    for (let tries = 0; tries < 10; tries++) {
      const key = keys[Math.floor(rng() * keys.length)];
      const dir = rng() < 0.5 ? -1 : 1;
      const cur = this.industry[key];
      const to = cur + dir;
      if (to >= 0 && to < INDUSTRY_STATES.length) return this.shiftIndustry(key, to);
      const inv = cur - dir;
      if (inv >= 0 && inv < INDUSTRY_STATES.length) return this.shiftIndustry(key, inv);
    }
    return null;
  }

  setIndustryExtreme(rng, extreme) { // 'boom' | 'bust'
    const keys = this.stockGroups;
    const key = keys[Math.floor(rng() * keys.length)];
    return this.shiftIndustry(key, extreme === 'boom' ? INDUSTRY_STATES.length - 1 : 0);
  }

  /** 发布资讯：mode up/down，写入公告板（有失效回合） */
  applyNews(ind, mode, extraText = '') {
    if (!this.stockGroups.includes(ind)) return null;
    if (!this.newsMult) this.newsMult = this._emptyNews();
    const from = this.newsMult[ind] ?? 1;
    const delta = mode === 'up' ? NEWS_STEP : -NEWS_STEP;
    const to = Math.max(NEWS_MIN, Math.min(NEWS_MAX, +(from + delta).toFixed(2)));
    this.newsMult[ind] = to;
    const indMeta = this.groups[ind];
    const text = extraText || (
      mode === 'up'
        ? L(`${indMeta.icon}${indMeta.name} đón dòng vốn mạnh, xu hướng tăng`, `${indMeta.icon}${indMeta.name} draws strong capital inflows, bullish trend`)
        : L(`${indMeta.icon}${indMeta.name} chịu áp lực bán tháo, xu hướng giảm`, `${indMeta.icon}${indMeta.name} faces selling pressure, bearish trend`)
    );
    const item = this.pushNewsBoard({
      text,
      icon: mode === 'up' ? '📈' : '📉',
      industry: ind,
      mode,
      ttlTurns: 3,
    });
    // 资讯冲击立刻落一根 K 线
    if (this.mode.enableStocks) this.pushCandle(ind);
    return { key: ind, from, to, mode, news: item };
  }

  applyRandomNews(mode, rng = this.rng) {
    const key = this.stockGroups[Math.floor(rng() * this.stockGroups.length)];
    return this.applyNews(key, mode);
  }

  pushNewsBoard({ text, icon = '📢', industry = null, mode = null, ttlTurns = 3 }) {
    if (!this.newsBoard) this.newsBoard = [];
    const item = {
      id: this._newsSeq++,
      text,
      icon,
      industry,
      mode,
      expireTurn: (this.turn || 0) + Math.max(1, ttlTurns),
      at: Date.now(),
    };
    this.newsBoard.unshift(item);
    if (this.newsBoard.length > 24) this.newsBoard.length = 24;
    return item;
  }

  /** 清除已过期公告（expireTurn <= 当前 turn） */
  pruneNewsBoard() {
    if (!this.newsBoard?.length) return [];
    const t = this.turn || 0;
    const kept = [];
    const expired = [];
    for (const n of this.newsBoard) {
      if (n.expireTurn != null && n.expireTurn <= t) expired.push(n);
      else kept.push(n);
    }
    this.newsBoard = kept;
    return expired;
  }

  activeNewsBoard() {
    this.pruneNewsBoard();
    return this.newsBoard || [];
  }

  /**
   * 过路费抬升倍率：1 + heat×购产热度 + 业主持股×SHARE_RENT_PER，上限 RENT_BOOST_CAP
   * @param {string} ind 行业
   * @param {number|null} [ownerId] 地产业主 id；缺省时仅用热度（行情总览参考）
   * 说明：持股加成只计业主本人，避免「买对手行业股却抬高对方地租」的反向激励；
   * 全场持股仍通过 stockPrice 影响股价。
   */
  industryRentBoost(ind, ownerId = null) {
    if (!this.stockGroups.includes(ind)) return 1;
    const heat = this.marketHeat?.[ind] || 0;
    let ownerShares = 0;
    if (ownerId != null && ownerId >= 0) {
      const owner = this.players[ownerId];
      ownerShares = owner?.stocks?.[ind] || 0;
    }
    return Math.min(
      RENT_BOOST_CAP,
      1 + HEAT_PER_BUY * heat + SHARE_RENT_PER * ownerShares,
    );
  }

  onPropertyAcquired(ind) {
    if (!this.stockGroups.includes(ind)) return;
    if (!this.marketHeat) this.marketHeat = this._emptyHeat();
    this.marketHeat[ind] = (this.marketHeat[ind] || 0) + 1;
  }

  onPropertyReleased(ind) {
    if (!this.stockGroups.includes(ind)) return;
    if (!this.marketHeat) this.marketHeat = this._emptyHeat();
    this.marketHeat[ind] = Math.max(0, (this.marketHeat[ind] || 0) - 1);
  }

  /** 同步日历开休市（主线程 GameClock → 逻辑层） */
  syncCalendar(clockOrMeta) {
    if (!clockOrMeta) return;
    if (typeof clockOrMeta.isMarketOpen === 'boolean') {
      this.marketOpen = clockOrMeta.isMarketOpen;
      this.calendarMeta = {
        weekday: clockOrMeta.weekdayName || clockOrMeta.parts?.weekday || L('T2', 'Mon'),
        tPlus: clockOrMeta.tPlus ?? 0,
        dayNumber: clockOrMeta.dayNumber ?? 0,
        marketOpen: this.marketOpen,
      };
    } else {
      this.marketOpen = clockOrMeta.marketOpen !== false;
      this.calendarMeta = { ...clockOrMeta, marketOpen: this.marketOpen };
    }
  }

  isMarketOpen() {
    return this.marketOpen !== false;
  }
}
