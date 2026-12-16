// GameState mixin: stock market prices, buy/sell, industry indices.
import { DIVIDEND_PER_SHARE, MAX_MARKET_SHARES, MAX_SHARES_PER_IND, MAX_SHORT_PER_IND, NEWS_MAX, NEWS_MIN, SHORT_MARGIN_RATIO, STOCK_PRICE_SHARE, STOCK_SPREAD, STOCK_UNIT_BASE } from '../../data/tiles.js';

export class StocksMixin {
  // ---------- 行业股票 / 购产热度 ----------
  stockIndustries() { return this.stockGroups; }

  ensureStocks(player) {
    if (!player.stocks) player.stocks = this._emptyStocks();
    for (const k of this.stockGroups) if (player.stocks[k] == null) player.stocks[k] = 0;
    return player.stocks;
  }

  totalShares(ind) {
    let n = 0;
    for (const p of this.players) {
      if (p.bankrupt) continue;
      n += (p.stocks?.[ind] || 0);
    }
    return n;
  }

  /** 股价：基础 × 景气 × 资讯 × (1 + 0.05×全场持股) */
  stockPrice(ind) {
    const news = this.newsMult?.[ind] ?? 1;
    return Math.max(1, Math.round(
      STOCK_UNIT_BASE * this.industryMult(ind) * news * (1 + STOCK_PRICE_SHARE * this.totalShares(ind))
    ));
  }

  _nextCandleTime() {
    this._candleTime = (this._candleTime || Math.floor(Date.now() / 1000)) + 86400;
    return this._candleTime;
  }

  /** 预热历史 K 线（几何布朗式随机游走，贴近真实涨跌） */
  _seedKline(ind, bars = 40) {
    if (!this.kline) this.kline = {};
    if (!this.kline[ind]) this.kline[ind] = [];
    let price = this.stockPrice(ind);
    const baseT = Math.floor(Date.now() / 1000) - bars * 86400;
    this.kline[ind] = [];
    for (let i = 0; i < bars; i++) {
      const open = price;
      // 自然涨跌：景气偏向 + 噪声
      const bias = ((this.industry[ind] ?? 1) - 1.5) * 0.008;
      const ret = bias + (this.rng() - 0.48) * 0.06;
      const close = Math.max(1, +(open * (1 + ret)).toFixed(2));
      const hi = Math.max(open, close) * (1 + this.rng() * 0.02);
      const lo = Math.min(open, close) * (1 - this.rng() * 0.02);
      this.kline[ind].push({
        time: baseT + i * 86400,
        open: +open.toFixed(2),
        high: +hi.toFixed(2),
        low: +Math.max(0.5, lo).toFixed(2),
        close,
      });
      price = close;
    }
    this._candleTime = baseT + bars * 86400;
  }

  /** 追加一根 K 线；close 缺省取当前 stockPrice */
  pushCandle(ind, closePrice = null) {
    if (!this.stockGroups.includes(ind)) return null;
    if (!this.kline) this.kline = {};
    if (!this.kline[ind]?.length) this._seedKline(ind, 32);
    const series = this.kline[ind];
    const prev = series[series.length - 1];
    const open = prev ? prev.close : this.stockPrice(ind);
    const close = closePrice != null ? closePrice : this.stockPrice(ind);
    const mid = (open + close) / 2;
    const high = Math.max(open, close, mid * (1 + this.rng() * 0.015));
    const low = Math.min(open, close, mid * (1 - this.rng() * 0.015));
    const bar = {
      time: this._nextCandleTime(),
      open: +open.toFixed(2),
      high: +high.toFixed(2),
      low: +Math.max(0.5, low).toFixed(2),
      close: +close.toFixed(2),
    };
    series.push(bar);
    if (series.length > 120) series.splice(0, series.length - 120);
    return bar;
  }

  /**
   * 自然涨跌一轮：所有行业随机游走 + 景气/资讯偏移，并落 K 线
   * 在回合推进时调用
   */
  tickMarket() {
    if (!this.mode.enableStocks) {
      this.pruneNewsBoard();
      return;
    }
    if (!this.kline) this.kline = {};
    for (const ind of this.stockGroups) {
      if (!this.kline[ind]?.length) this._seedKline(ind, 40);
      const last = this.kline[ind][this.kline[ind].length - 1].close;
      const news = this.newsMult?.[ind] ?? 1;
      const indBias = ((this.industry[ind] ?? 1) - 1.5) * 0.01;
      const newsBias = (news - 1) * 0.04;
      const ret = indBias + newsBias + (this.rng() - 0.5) * 0.05;
      // 把游走结果反映到 newsMult 的微调（有界），使 stockPrice 与 K 线同向
      if (!this.newsMult) this.newsMult = this._emptyNews();
      const drift = ret * 0.35;
      this.newsMult[ind] = Math.max(NEWS_MIN, Math.min(NEWS_MAX,
        +((this.newsMult[ind] ?? 1) + drift).toFixed(3)));
      const close = Math.max(1, +(last * (1 + ret)).toFixed(2));
      // 同步：用合成价与公式价的混合，避免完全脱节
      const formula = this.stockPrice(ind);
      const blended = +(close * 0.55 + formula * 0.45).toFixed(2);
      this.pushCandle(ind, blended);
    }
    this.pruneNewsBoard();
  }

  getKline(ind) {
    if (!this.kline?.[ind]?.length) this._seedKline(ind, 40);
    return this.kline[ind];
  }

  sellStockPrice(ind) {
    return Math.max(1, Math.round(this.stockPrice(ind) * STOCK_SPREAD));
  }

  /** 某玩家在某行业的持股 */
  playerShares(player, ind) {
    if (!player) return 0;
    return this.ensureStocks(player)[ind] || 0;
  }

  /** 行业持仓排行（观战/行情用） */
  stockHolders(ind) {
    if (!this.stockGroups.includes(ind)) return [];
    return this.players
      .filter(p => !p.bankrupt && (p.stocks?.[ind] || 0) > 0)
      .map(p => ({ id: p.id, name: p.name, n: p.stocks[ind] || 0 }))
      .sort((a, b) => b.n - a.n);
  }

  /**
   * 是否具备该行业交易资格（持地门槛，不含开休市）
   */
  canTradeStock(player, ind) {
    if (!this.mode.enableStocks) return false;
    if (!this.stockGroups.includes(ind) || player.bankrupt) return false;
    return this.tiles.some((t, i) =>
      t.type === 'property' && t.color === ind
      && this.owner[i] === player.id && !this.isMortgaged(i)
    );
  }

  canBuyStock(player, ind, n = 1) {
    n = Math.max(1, n | 0);
    if (!this.mode.enableStocks) return false;
    if (!this.isMarketOpen()) return false;
    if (!this.canTradeStock(player, ind)) return false;
    const stocks = this.ensureStocks(player);
    if (stocks[ind] + n > MAX_SHARES_PER_IND) return false;
    // 全场流通上限：防止无限增发
    if (this.totalShares(ind) + n > MAX_MARKET_SHARES) return false;
    return player.money >= this.stockPrice(ind) * n;
  }

  canSellStock(player, ind, n = 1) {
    n = Math.max(1, n | 0);
    if (!this.mode.enableStocks) return false;
    if (!this.isMarketOpen()) return false;
    if (player.bankrupt || !this.stockGroups.includes(ind)) return false;
    return (this.ensureStocks(player)[ind] || 0) >= n;
  }

  /** 还能买几手：个人上限、全场上限、现金三者取 min */
  maxBuyableShares(player, ind) {
    if (!this.isMarketOpen() || !this.canTradeStock(player, ind)) return 0;
    const hold = this.ensureStocks(player)[ind] || 0;
    const byCap = Math.max(0, MAX_SHARES_PER_IND - hold);
    const byMkt = Math.max(0, MAX_MARKET_SHARES - this.totalShares(ind));
    const price = this.stockPrice(ind);
    if (price <= 0) return 0;
    const byCash = Math.floor(player.money / price);
    return Math.max(0, Math.min(byCap, byMkt, byCash));
  }

  ensureStockAvgCost(player) {
    if (!player.stockAvgCost) player.stockAvgCost = this._emptyStocks();
    for (const k of this.stockGroups) if (player.stockAvgCost[k] == null) player.stockAvgCost[k] = 0;
    return player.stockAvgCost;
  }

  ensureShortAvgPrice(player) {
    if (!player.shortAvgPrice) player.shortAvgPrice = this._emptyStocks();
    for (const k of this.stockGroups) if (player.shortAvgPrice[k] == null) player.shortAvgPrice[k] = 0;
    return player.shortAvgPrice;
  }

  buyStock(player, ind, n = 1) {
    n = Math.max(1, n | 0);
    if (!this.canBuyStock(player, ind, n)) return null;
    const unit = this.stockPrice(ind);
    const cost = unit * n;
    player.money -= cost;
    const stocks = this.ensureStocks(player);
    const avg = this.ensureStockAvgCost(player);
    const prevQty = stocks[ind] || 0;
    const prevAvg = prevQty > 0 ? (avg[ind] || unit) : 0;
    const nextQty = prevQty + n;
    avg[ind] = Math.round((prevQty * prevAvg + cost) / nextQty);
    stocks[ind] = nextQty;
    this.pushCandle(ind);
    return {
      cost,
      price: this.stockPrice(ind),
      avgCost: avg[ind],
      n,
      // 对自己地产的抬租参考
      boost: this.industryRentBoost(ind, player.id),
    };
  }

  sellStock(player, ind, n = 1) {
    n = Math.max(1, n | 0);
    if (!this.canSellStock(player, ind, n)) return null;
    const unit = this.sellStockPrice(ind);
    const gain = unit * n;
    const stocks = this.ensureStocks(player);
    const avg = this.ensureStockAvgCost(player);
    const avgCost = avg[ind] || unit;
    const pnl = (unit - avgCost) * n;
    player.money += gain;
    stocks[ind] -= n;
    if (stocks[ind] <= 0) {
      stocks[ind] = 0;
      avg[ind] = 0;
    }
    this.pushCandle(ind);
    return { gain, price: unit, avgCost, pnl, n, boost: this.industryRentBoost(ind, player.id) };
  }

  // ---------- 做空（裸空：先卖后买平；需持有该行业地产门槛，与做多一致） ----------
  ensureShorts(player) {
    if (!player.shorts) player.shorts = this._emptyStocks();
    for (const k of this.stockGroups) if (player.shorts[k] == null) player.shorts[k] = 0;
    return player.shorts;
  }

  playerShorts(player, ind) {
    return this.ensureShorts(player)[ind] || 0;
  }

  /** 开空：立即按卖价入账，记空头仓 */
  canOpenShort(player, ind, n = 1) {
    n = Math.max(1, n | 0);
    if (!this.isMarketOpen()) return false;
    if (!this.canTradeStock(player, ind)) return false;
    // 不可同时持有多头与空头
    if ((this.ensureStocks(player)[ind] || 0) > 0) return false;
    const shorts = this.ensureShorts(player);
    if (shorts[ind] + n > MAX_SHORT_PER_IND) return false;
    // 保证金：开空所得后现金仍须 ≥ 所得×SHORT_MARGIN_RATIO
    // 等价：始终可开（所得先进账），但 maxOpenShort 会限制 n
    return true;
  }

  maxOpenShort(player, ind) {
    if (!this.isMarketOpen() || !this.canTradeStock(player, ind)) return 0;
    if ((this.ensureStocks(player)[ind] || 0) > 0) return 0;
    const held = this.ensureShorts(player)[ind] || 0;
    const byCap = Math.max(0, MAX_SHORT_PER_IND - held);
    if (byCap <= 0) return 0;
    // 保证金约束：开空 n 手得 sellP*n，要求 money+gain >= gain*MARGIN
    // => money >= gain*(MARGIN-1) 当 MARGIN<1 时恒成立于 money>=0
    // 改为：开空后保留金 money+gain - gain = money 不变用作缓冲；
    // 额外限制：潜在回补成本（现价）不超过 money+gain 的 80%
    const sellP = this.sellStockPrice(ind);
    const buyP = this.stockPrice(ind);
    let n = byCap;
    while (n > 0) {
      const gain = sellP * n;
      const coverEst = buyP * n;
      const after = player.money + gain;
      const marginNeed = Math.round(gain * SHORT_MARGIN_RATIO);
      if (after >= marginNeed && after >= coverEst * 0.5) break;
      n--;
    }
    return n;
  }

  openShort(player, ind, n = 1) {
    n = Math.max(1, n | 0);
    const maxN = this.maxOpenShort(player, ind);
    if (n > maxN || n <= 0) return null;
    if (!this.canOpenShort(player, ind, n)) return null;
    const unit = this.sellStockPrice(ind);
    const gain = unit * n;
    player.money += gain;
    const shorts = this.ensureShorts(player);
    const avg = this.ensureShortAvgPrice(player);
    const prevQty = shorts[ind] || 0;
    const prevAvg = prevQty > 0 ? (avg[ind] || unit) : 0;
    const nextQty = prevQty + n;
    avg[ind] = Math.round((prevQty * prevAvg + gain) / nextQty);
    shorts[ind] = nextQty;
    // 做空压低热度（与卖出类似）
    if (!this.marketHeat) this.marketHeat = this._emptyHeat();
    this.marketHeat[ind] = Math.max(0, (this.marketHeat[ind] || 0) - 1);
    this.pushCandle(ind);
    return { gain, price: unit, avgEntry: avg[ind], n, short: shorts[ind] };
  }

  canCoverShort(player, ind, n = 1) {
    n = Math.max(1, n | 0);
    if (!this.mode.enableStocks) return false;
    if (!this.isMarketOpen()) return false;
    if (player.bankrupt || !this.stockGroups.includes(ind)) return false;
    if ((this.ensureShorts(player)[ind] || 0) < n) return false;
    return player.money >= this.stockPrice(ind) * n;
  }

  maxCoverShort(player, ind) {
    if (!this.isMarketOpen()) return 0;
    const sh = this.ensureShorts(player)[ind] || 0;
    if (sh <= 0) return 0;
    const price = this.stockPrice(ind);
    if (price <= 0) return 0;
    const byCash = Math.floor(player.money / price);
    return Math.max(0, Math.min(sh, byCash));
  }

  /** 平空：按买价回补 */
  coverShort(player, ind, n = 1) {
    n = Math.max(1, n | 0);
    if (!this.canCoverShort(player, ind, n)) return null;
    const unit = this.stockPrice(ind);
    const cost = unit * n;
    const shorts = this.ensureShorts(player);
    const avg = this.ensureShortAvgPrice(player);
    const avgEntry = avg[ind] || unit;
    const pnl = (avgEntry - unit) * n;
    player.money -= cost;
    shorts[ind] -= n;
    if (shorts[ind] <= 0) {
      shorts[ind] = 0;
      avg[ind] = 0;
    }
    this.pushCandle(ind);
    return { cost, price: unit, avgEntry, pnl, n, short: shorts[ind] };
  }

  /** Position cost-basis & unrealized P&L for one sector */
  stockPositionSummary(player, ind) {
    if (!player) return null;
    const hold = this.ensureStocks(player)[ind] || 0;
    const shortN = this.ensureShorts(player)[ind] || 0;
    const buyPx = this.stockPrice(ind);
    const sellPx = this.sellStockPrice(ind);
    if (hold > 0) {
      const avgCost = (player.stockAvgCost?.[ind] || 0) > 0 ? player.stockAvgCost[ind] : buyPx;
      const costBasis = avgCost * hold;
      const marketValue = sellPx * hold;
      const pnl = marketValue - costBasis;
      const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
      return { side: 'long', qty: hold, avgPrice: avgCost, curPrice: sellPx, markPrice: buyPx, costBasis, marketValue, pnl, pnlPct };
    }
    if (shortN > 0) {
      const avgEntry = (player.shortAvgPrice?.[ind] || 0) > 0 ? player.shortAvgPrice[ind] : sellPx;
      const entryValue = avgEntry * shortN;
      const coverValue = buyPx * shortN;
      const pnl = entryValue - coverValue;
      const pnlPct = entryValue > 0 ? (pnl / entryValue) * 100 : 0;
      return { side: 'short', qty: shortN, avgPrice: avgEntry, curPrice: buyPx, markPrice: buyPx, costBasis: entryValue, marketValue: -coverValue, pnl, pnlPct };
    }
    return null;
  }

  /** Aggregate portfolio summary across all stock sectors */
  stockPortfolioSummary(player) {
    if (!player || !this.mode.enableStocks) {
      return { costBasis: 0, marketValue: 0, pnl: 0, pnlPct: 0, dividend: 0, positions: 0 };
    }
    let costBasis = 0;
    let marketValue = 0;
    let pnl = 0;
    let positions = 0;
    for (const k of this.stockGroups) {
      const pos = this.stockPositionSummary(player, k);
      if (!pos) continue;
      positions++;
      costBasis += pos.costBasis;
      marketValue += pos.marketValue;
      pnl += pos.pnl;
    }
    const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
    const dividend = this.calcStockDividend(player);
    return { costBasis, marketValue, pnl, pnlPct, dividend, positions };
  }

  stockPortfolioValue(player) {
    if (!this.mode.enableStocks) return 0;
    let v = 0;
    const stocks = this.ensureStocks(player);
    const shorts = this.ensureShorts(player);
    for (const k of this.stockGroups) {
      const px = this.stockPrice(k);
      v += (stocks[k] || 0) * px;
      // 空头：负债市值
      v -= (shorts[k] || 0) * px;
    }
    return v;
  }

  /** 持股分红：多头收息；空头付息（不直接改钱；由 applyTurnStart 结算） */
  calcStockDividend(player) {
    if (!this.mode.enableStocks) return 0;
    let d = 0;
    const stocks = this.ensureStocks(player);
    const shorts = this.ensureShorts(player);
    for (const k of this.stockGroups) {
      const mult = this.industryMult(k);
      const sh = stocks[k] || 0;
      if (sh > 0) d += Math.round(DIVIDEND_PER_SHARE * sh * mult);
      const sk = Math.max(0, shorts[k] || 0);
      if (sk > 0) d -= Math.round(DIVIDEND_PER_SHARE * sk * mult);
    }
    return d;
  }
}
