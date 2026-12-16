// Fullscreen Stock Market: 100% custom zero-dependency HTML5 Canvas 2D Candlestick Chart + News Ticker
import {
  INDUSTRIES, INDUSTRY_STATES, STOCK_INDUSTRIES, DIVIDEND_PER_SHARE,
  MAX_SHARES_PER_IND, MAX_MARKET_SHARES, MAX_SHORT_PER_IND, formatMoney,
} from '../data/tiles.js';
import { tr } from '../i18n/index.js';

const CHART_FONT = "'Be Vietnam Pro', 'Segoe UI', system-ui, sans-serif";

/**
 * Custom zero-dependency HTML5 Canvas 2D Candlestick Chart (no TradingView logo/license).
 * @param {HTMLElement} container
 * @param {Array<{time:number,open:number,high:number,low:number,close:number}>} initialData
 * @param {{ accentColor?: string }} [opts]
 */
function createCustomCandleChart(container, initialData = [], opts = {}) {
  const accentColor = opts.accentColor || '#6eb0ff';
  const avgEntry = Number(opts.avgEntry) > 0 ? Number(opts.avgEntry) : 0;
  const entrySide = opts.entrySide || null;
  container.innerHTML = '';
  container.style.position = 'relative';

  const canvas = document.createElement('canvas');
  canvas.className = 'stock-custom-canvas';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.cursor = 'crosshair';
  container.appendChild(canvas);

  let candles = Array.isArray(initialData) ? initialData : [];
  let hoverIdx = -1;
  let hoverY = -1;
  let destroyed = false;

  const pad = { top: 14, right: 62, bottom: 18, left: 8 };

  const getSize = () => ({
    w: Math.max(container.clientWidth || 0, 180),
    h: Math.max(container.clientHeight || 0, 130),
  });

  const draw = () => {
    if (destroyed || !canvas.isConnected) return;
    const { w, h } = getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#0b1222';
    ctx.fillRect(0, 0, w, h);

    // Subtle game watermark (bottom-left, zero third-party branding)
    ctx.fillStyle = 'rgba(143, 163, 192, 0.22)';
    ctx.font = `700 9px ${CHART_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(tr('ui.stockMarket.tycoon3d'), pad.left + 2, h - 4);

    if (!candles.length) {
      ctx.fillStyle = '#8fa3c0';
      ctx.font = `500 12px ${CHART_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tr('ui.stockMarket.noChartData'), (w - pad.right) / 2, h / 2);
      ctx.restore();
      return;
    }

    const plotW = Math.max(20, w - pad.left - pad.right);
    const plotH = Math.max(20, h - pad.top - pad.bottom);

    let minP = Infinity;
    let maxP = -Infinity;
    for (const c of candles) {
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
    }
    if (avgEntry > 0) {
      if (avgEntry < minP) minP = avgEntry;
      if (avgEntry > maxP) maxP = avgEntry;
    }
    if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
      ctx.restore();
      return;
    }
    const rawSpan = Math.max(maxP - minP, maxP * 0.04, 1);
    const lo = Math.max(0, minP - rawSpan * 0.12);
    const hi = maxP + rawSpan * 0.12;
    const span = Math.max(1e-6, hi - lo);
    const yOf = (price) => pad.top + (1 - (price - lo) / span) * plotH;

    // Compute highlighted current-price pill position first so Y-axis ticks avoid overlapping it
    const last = candles[candles.length - 1];
    const lastY = yOf(last.close);
    const pillH = 15;
    const pillY = Math.max(pad.top, Math.min(pad.top + plotH - pillH, lastY - pillH / 2));
    const pillCenterY = pillY + pillH / 2;

    // Horizontal dashed grid + right-side price axis
    const gridSteps = 4;
    ctx.font = `500 9.5px ${CHART_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= gridSteps; i++) {
      const frac = i / gridSteps;
      const y = Math.round(pad.top + frac * plotH) + 0.5;
      const val = hi - frac * span;

      ctx.strokeStyle = 'rgba(100, 140, 200, 0.14)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();

      ctx.setLineDash([]);
      if (Math.abs(y - pillCenterY) >= 13) {
        ctx.fillStyle = '#7e93b3';
        ctx.fillText(formatMoney(Math.round(val)), pad.left + plotW + 5, y);
      }
    }

    // Axis divider line
    ctx.strokeStyle = 'rgba(100, 140, 200, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left + plotW + 0.5, pad.top);
    ctx.lineTo(pad.left + plotW + 0.5, pad.top + plotH);
    ctx.stroke();

    // Candles
    const n = candles.length;
    const slotW = plotW / Math.max(n, 1);
    const bodyW = Math.max(2.5, Math.min(14, slotW * 0.64));

    for (let i = 0; i < n; i++) {
      const c = candles[i];
      const cx = pad.left + (i + 0.5) * slotW;
      const isUp = c.close >= c.open;
      const col = isUp ? '#22c55e' : '#ef4444';

      const yH = yOf(c.high);
      const yL = yOf(c.low);
      const yO = yOf(c.open);
      const yC = yOf(c.close);

      // Wick
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1, Math.min(1.6, bodyW * 0.22));
      ctx.beginPath();
      ctx.moveTo(Math.round(cx) + 0.5, yH);
      ctx.lineTo(Math.round(cx) + 0.5, yL);
      ctx.stroke();

      // Body
      const top = Math.min(yO, yC);
      const bh = Math.max(1.5, Math.abs(yC - yO));
      ctx.fillStyle = col;
      ctx.fillRect(cx - bodyW / 2, top, bodyW, bh);
    }

    // Current price dashed line + highlighted tag on right axis
    const lastUp = last.close >= last.open;
    const lastCol = lastUp ? '#22c55e' : '#ef4444';

    ctx.strokeStyle = lastCol;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(pad.left, lastY);
    ctx.lineTo(pad.left + plotW, lastY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Average entry cost-basis dashed line when holding Long or Short position
    if (avgEntry > 0) {
      const entryY = yOf(avgEntry);
      const entryCol = entrySide === 'short' ? '#fb923c' : '#f0c75e';
      ctx.strokeStyle = entryCol;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(pad.left, entryY);
      ctx.lineTo(pad.left + plotW, entryY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      const tagTxt = `${entrySide === 'short' ? 'SHORT' : 'AVG'} ${formatMoney(Math.round(avgEntry))}`;
      ctx.font = `700 8.5px ${CHART_FONT}`;
      const tw = ctx.measureText(tagTxt).width;
      const tagH = 14;
      const tagY = Math.max(pad.top + 1, Math.min(pad.top + plotH - tagH - 1, entryY - tagH / 2));
      ctx.fillStyle = 'rgba(11, 18, 34, 0.92)';
      ctx.strokeStyle = entryCol;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pad.left + 3, tagY, tw + 8, tagH, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = entryCol;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagTxt, pad.left + 7, tagY + tagH / 2 + 0.5);
    }

    // Highlighted right-axis price pill
    ctx.fillStyle = lastCol;
    ctx.beginPath();
    ctx.roundRect(pad.left + plotW + 2, pillY, pad.right - 4, pillH, 3);
    ctx.fill();
    ctx.fillStyle = '#06101c';
    ctx.font = `700 9px ${CHART_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatMoney(Math.round(last.close)), pad.left + plotW + 5, pillY + pillH / 2 + 0.5);

    // Interactive hover crosshair + compact OHLC tooltip
    if (hoverIdx >= 0 && hoverIdx < n) {
      const c = candles[hoverIdx];
      const cx = pad.left + (hoverIdx + 0.5) * slotW;
      const cy = hoverY >= pad.top && hoverY <= pad.top + plotH ? hoverY : yOf(c.close);

      ctx.strokeStyle = 'rgba(240, 199, 94, 0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(Math.round(cx) + 0.5, pad.top);
      ctx.lineTo(Math.round(cx) + 0.5, pad.top + plotH);
      ctx.moveTo(pad.left, Math.round(cy) + 0.5);
      ctx.lineTo(pad.left + plotW, Math.round(cy) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);

      // OHLC compact bar at top-left
      const ohlc = `O ${formatMoney(Math.round(c.open))}  H ${formatMoney(Math.round(c.high))}  L ${formatMoney(Math.round(c.low))}  C ${formatMoney(Math.round(c.close))}`;
      ctx.font = `600 9.5px ${CHART_FONT}`;
      const tw = ctx.measureText(ohlc).width;
      const bx = pad.left + 2;
      const by = 2;
      ctx.fillStyle = 'rgba(11, 18, 34, 0.9)';
      ctx.strokeStyle = `${accentColor}66`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, Math.min(plotW - 4, tw + 10), 15, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.close >= c.open ? '#7dffa0' : '#ff8a80';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(ohlc, bx + 5, by + 8, plotW - 12);
    }

    ctx.restore();
  };

  const onMove = (e) => {
    if (!candles.length) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const plotW = Math.max(20, rect.width - pad.left - pad.right);
    if (x < pad.left || x > pad.left + plotW) {
      hoverIdx = -1;
      hoverY = -1;
    } else {
      const idx = Math.floor(((x - pad.left) / plotW) * candles.length);
      hoverIdx = Math.max(0, Math.min(candles.length - 1, idx));
      hoverY = y;
    }
    draw();
  };
  const onLeave = () => {
    hoverIdx = -1;
    hoverY = -1;
    draw();
  };

  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);

  const ro = new ResizeObserver(() => draw());
  ro.observe(container);
  requestAnimationFrame(() => {
    draw();
    requestAnimationFrame(draw);
  });

  return {
    setData(next) {
      candles = Array.isArray(next) ? next : [];
      draw();
    },
    remove() {
      if (destroyed) return;
      destroyed = true;
      ro.disconnect();
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.remove();
    },
  };
}

/**
 * @param {import('../core/state.js').GameState} game
 * @param {object} player 当前视角玩家（观战也用于「我的持仓」高亮）
 * @param {() => void} onChange
 * @param {{ log?: Function, toast?: Function }} ui
 * @param {{ buy?: Function, sell?: Function, openShort?: Function, coverShort?: Function }} [hooks]
 * @param {{ tradeable?: boolean, readOnly?: boolean }} [opts]
 */
export function openStockMarket(game, player, onChange, ui = {}, hooks = {}, opts = {}) {
  const groups = game.groups || INDUSTRIES;
  const stockKeys = game.stockGroups || STOCK_INDUSTRIES;
  const isOpen = () => game.isMarketOpen?.() !== false && game.marketOpen !== false;
  const canTrade = () => opts.tradeable !== false && opts.readOnly !== true && isOpen();

  const maxBuyable = (key) => {
    if (!canTrade() || !player) return 0;
    if (typeof game.maxBuyableShares === 'function') return game.maxBuyableShares(player, key);
    if (!game.canTradeStock?.(player, key)) return 0;
    const hold = game.ensureStocks(player)[key] || 0;
    const room = Math.max(0, MAX_SHARES_PER_IND - hold);
    const mkt = Math.max(0, MAX_MARKET_SHARES - (game.totalShares?.(key) || 0));
    const price = game.stockPrice(key);
    if (price <= 0) return 0;
    return Math.max(0, Math.min(room, mkt, Math.floor(player.money / price)));
  };
  const maxSellable = (key) => {
    if (!canTrade() || !player) return 0;
    return game.ensureStocks(player)[key] || 0;
  };
  const maxShortOpen = (key) => {
    if (!canTrade() || !player) return 0;
    if (typeof game.maxOpenShort === 'function') return game.maxOpenShort(player, key);
    return 0;
  };
  const maxShortCover = (key) => {
    if (!canTrade() || !player) return 0;
    if (typeof game.maxCoverShort === 'function') return game.maxCoverShort(player, key);
    return game.ensureShorts?.(player)?.[key] || player.shorts?.[key] || 0;
  };

  const qtyOptions = (maxN) => {
    if (maxN <= 0) return [1];
    const set = new Set([1]);
    for (const n of [2, 5, 10, 20]) if (maxN >= n) set.add(n);
    set.add(maxN);
    return [...set].filter(n => n <= maxN).sort((a, b) => a - b);
  };

  const root = document.getElementById('stock-market');
  const grid = document.getElementById('stock-grid');
  const cashEl = document.getElementById('stock-cash');
  const closeBtn = document.getElementById('stock-close');
  const track = document.getElementById('stock-news-track');
  if (!root || !grid) return;

  for (const k of stockKeys) {
    try { game.getKline?.(k); } catch { /* */ }
  }
  try { game.pruneNewsBoard?.(); } catch { /* */ }

  root.classList.remove('hidden');
  root.classList.toggle('readonly', !canTrade());
  const charts = [];
  let newsTimer = null;
  let newsIdx = 0;
  let closed = false;
  let mountGen = 0; // 取消过期的异步挂载（频繁 refresh 时）

  const destroy = () => {
    if (closed) return;
    closed = true;
    if (newsTimer) clearInterval(newsTimer);
    for (const c of charts) {
      try { c.chart.remove(); } catch { /* */ }
      if (c.ro) c.ro.disconnect();
    }
    charts.length = 0;
    grid.innerHTML = '';
    if (track) track.innerHTML = '';
    root.classList.add('hidden');
    root.classList.remove('readonly', 'market-closed');
    if (closeBtn) closeBtn.onclick = null;
  };

  const refreshCash = () => {
    if (!cashEl) return;
    const meta = game.calendarMeta || {};
    const wd = meta.weekday || '';
    if (!isOpen()) {
      cashEl.textContent = tr('ui.stockMarket.closedCashNoWeekendTrading', { wd, money: formatMoney(player?.money || 0) });
      return;
    }
    if (canTrade()) {
      const gated = stockKeys.filter(k => !game.canTradeStock?.(player, k));
      const allGated = gated.length === stockKeys.length;
      const hasStocks = stockKeys.some(k => (game.ensureStocks?.(player)?.[k] || player.stocks?.[k] || 0) > 0);
      if (allGated && !hasStocks) {
        cashEl.textContent = tr('ui.stockMarket.buyAtLeast1Industry', { money: formatMoney(player?.money || 0), wd });
      } else {
        cashEl.textContent = tr('ui.stockMarket.cashOpenTradeable', { money: formatMoney(player?.money || 0), wd });
      }
    } else {
      const name = player?.name ? `${player.name} · ` : '';
      cashEl.textContent = tr('ui.stockMarket.spectatingCashReadOnly', { name, money: formatMoney(player?.money || 0) });
    }
  };

  let filterMode = 'all'; // 'all' | 'held' | 'tradeable'
  let portfolioBar = root.querySelector('.stock-portfolio-bar');
  if (!portfolioBar) {
    portfolioBar = document.createElement('div');
    portfolioBar.className = 'stock-portfolio-bar';
    const head = root.querySelector('.stock-market-head');
    if (head) head.insertAdjacentElement('afterend', portfolioBar);
    else root.prepend(portfolioBar);
  }

  const renderPortfolioBar = () => {
    const sum = player && typeof game.stockPortfolioSummary === 'function'
      ? game.stockPortfolioSummary(player)
      : { costBasis: 0, marketValue: 0, pnl: 0, pnlPct: 0, dividend: 0, positions: 0 };
    const pnlCls = sum.pnl > 0 ? 'up' : sum.pnl < 0 ? 'down' : 'flat';
    const pnlSign = sum.pnl > 0 ? '+' : '';
    const divCls = sum.dividend > 0 ? 'up' : sum.dividend < 0 ? 'down' : 'flat';
    const divSign = sum.dividend > 0 ? '+' : '';
    const tradeableCount = player ? stockKeys.filter(k => game.canTradeStock?.(player, k)).length : 0;

    portfolioBar.innerHTML = `
      <div class="spb-kpis">
        <div class="spb-kpi">
          <span class="spb-k">${tr('ui.stockMarket.costBasis')}</span>
          <b class="spb-v">${formatMoney(sum.costBasis)}</b>
        </div>
        <div class="spb-kpi">
          <span class="spb-k">${tr('ui.stockMarket.marketValue')}</span>
          <b class="spb-v gold">${formatMoney(sum.marketValue)}</b>
        </div>
        <div class="spb-kpi">
          <span class="spb-k">${tr('ui.stockMarket.unrealizedPnl')}</span>
          <b class="spb-v ${pnlCls}">${pnlSign}${formatMoney(sum.pnl)} <small>(${pnlSign}${sum.pnlPct.toFixed(1)}%)</small></b>
        </div>
        <div class="spb-kpi">
          <span class="spb-k">${tr('ui.stockMarket.estDividend')}</span>
          <b class="spb-v ${divCls}">${divSign}${formatMoney(sum.dividend)}</b>
        </div>
      </div>
      <div class="spb-filters">
        <button type="button" class="spb-filter${filterMode === 'all' ? ' active' : ''}" data-sf="all">${tr('ui.stockMarket.filterAll')} (${stockKeys.length})</button>
        <button type="button" class="spb-filter${filterMode === 'held' ? ' active' : ''}" data-sf="held">${tr('ui.stockMarket.filterHeld')} (${sum.positions})</button>
        ${player ? `<button type="button" class="spb-filter${filterMode === 'tradeable' ? ' active' : ''}" data-sf="tradeable">${tr('ui.stockMarket.filterTradeable')} (${tradeableCount})</button>` : ''}
      </div>`;
    portfolioBar.querySelectorAll('[data-sf]').forEach((b) => {
      b.onclick = () => {
        filterMode = b.dataset.sf;
        renderGrid();
      };
    });
  };

  let banner = root.querySelector('.stock-closed-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.className = 'stock-closed-banner hidden';
    portfolioBar.insertAdjacentElement('afterend', banner);
  }
  const refreshBanner = () => {
    if (!isOpen()) {
      const wd = game.calendarMeta?.weekday || tr('ui.stockMarket.weekend');
      banner.textContent = tr('ui.stockMarket.marketClosed1FullRound', { wd });
      banner.classList.remove('hidden');
      root.classList.add('market-closed');
    } else if (canTrade()) {
      const gated = stockKeys.filter(k => !game.canTradeStock?.(player, k));
      const hasStocks = stockKeys.some(k => (game.ensureStocks?.(player)?.[k] || player.stocks?.[k] || 0) > 0);
      if (gated.length === stockKeys.length && !hasStocks) {
        banner.textContent = tr('ui.stockMarket.youDoNotOwnAny');
        banner.classList.remove('hidden');
      } else {
        banner.classList.add('hidden');
      }
      root.classList.remove('market-closed');
    } else {
      banner.classList.add('hidden');
      root.classList.remove('market-closed');
    }
  };
  refreshBanner();

  const renderNews = () => {
    if (!track) return;
    let list = [];
    try {
      list = game.activeNewsBoard?.() || game.newsBoard || [];
    } catch {
      list = game.newsBoard || [];
    }
    track.innerHTML = '';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'stock-news-item active stock-news-empty';
      empty.textContent = tr('ui.stockMarket.noActiveNewsMarketIntel');
      track.appendChild(empty);
      return;
    }
    list.forEach((n, i) => {
      const el = document.createElement('div');
      el.className = `stock-news-item${n.mode === 'up' ? ' up' : n.mode === 'down' ? ' down' : ''}${i === 0 ? ' active' : ''}`;
      const left = n.expireTurn != null ? Math.max(0, n.expireTurn - (game.turn || 0)) : '?';
      el.textContent = `${n.icon || '📢'} ${n.text}  ·  ${tr('ui.stockMarket.turnsLeft', { left })}`;
      el.dataset.id = String(n.id);
      track.appendChild(el);
    });
    newsIdx = 0;
  };

  const rotateNews = () => {
    try { game.pruneNewsBoard?.(); } catch { /* */ }
    let list = [];
    try { list = game.activeNewsBoard?.() || []; } catch { list = game.newsBoard || []; }
    const nodes = [...track.querySelectorAll('.stock-news-item:not(.stock-news-empty)')];
    if (nodes.length !== list.length || list.some((n, i) => nodes[i]?.dataset.id !== String(n.id))) {
      renderNews();
      return;
    }
    if (nodes.length <= 1) return;
    nodes[newsIdx]?.classList.remove('active');
    newsIdx = (newsIdx + 1) % nodes.length;
    nodes[newsIdx]?.classList.add('active');
  };

  /** 清洗 K 线：唯一递增时间 + 合法 OHLC（库对脏数据会静默失败） */
  const sanitizeBars = (data) => {
    const raw = Array.isArray(data) ? data : [];
    const byTime = new Map();
    for (const b of raw) {
      if (!b) continue;
      let t = Number(b.time);
      if (!Number.isFinite(t)) continue;
      // 毫秒误存 → 秒
      if (t > 1e12) t = Math.floor(t / 1000);
      t = Math.floor(t);
      let open = Number(b.open);
      let high = Number(b.high);
      let low = Number(b.low);
      let close = Number(b.close);
      if (![open, high, low, close].every(Number.isFinite)) continue;
      open = Math.max(0.01, open);
      close = Math.max(0.01, close);
      high = Math.max(high, open, close);
      low = Math.min(low, open, close);
      low = Math.max(0.01, low);
      // 通天币整数过大时库仍可画；保留 2 位避免科学计数
      byTime.set(t, {
        time: t,
        open: +open.toFixed(2),
        high: +high.toFixed(2),
        low: +low.toFixed(2),
        close: +close.toFixed(2),
      });
    }
    return [...byTime.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v);
  };

  const mountChart = (el, data, accentColor, chartOpts = {}) => {
    if (!el || closed) return null;
    const bars = sanitizeBars(data);
    if (!el.style.minHeight) el.style.minHeight = '140px';
    const chart = createCustomCandleChart(el, bars, { accentColor, ...chartOpts });
    charts.push({ chart, key: el.dataset.key });
    return chart;
  };

  const holdersHtml = (key) => {
    let list = [];
    try {
      list = game.stockHolders?.(key) || [];
    } catch {
      list = (game.players || [])
        .filter(p => !p.bankrupt && (p.stocks?.[key] || 0) > 0)
        .map(p => ({ id: p.id, name: p.name, n: p.stocks[key] }))
        .sort((a, b) => b.n - a.n);
    }
    if (!list.length) return `<span class="stock-holders empty">${tr('ui.stockMarket.noHolders')}</span>`;
    return `<span class="stock-holders">${list.map(h => {
      const me = player && h.id === player.id ? ' me' : '';
      return `<span class="sh${me}">${h.name} <b>${h.n}</b></span>`;
    }).join('')}</span>`;
  };

  const renderGrid = () => {
    const scrollLeft = grid.scrollLeft;
    const scrollTop = grid.scrollTop;
    const gen = ++mountGen;
    for (const c of charts) {
      try { c.chart.remove(); } catch { /* */ }
      if (c.ro) c.ro.disconnect();
    }
    charts.length = 0;
    grid.innerHTML = '';
    refreshCash();
    renderPortfolioBar();

    const visibleKeys = stockKeys.filter((key) => {
      if (!groups[key]) return false;
      if (filterMode === 'held') {
        const h = player ? (game.ensureStocks?.(player)?.[key] || player.stocks?.[key] || 0) : 0;
        const s = player ? (game.ensureShorts?.(player)?.[key] || player.shorts?.[key] || 0) : 0;
        return h > 0 || s > 0;
      }
      if (filterMode === 'tradeable') {
        return player ? !!game.canTradeStock?.(player, key) : false;
      }
      return true;
    });

    if (!visibleKeys.length) {
      grid.innerHTML = `<div class="stock-empty-filter">${tr('ui.stockMarket.noMatchingStocks')}</div>`;
      return;
    }

    for (const key of visibleKeys) {
      const ind = groups[key];
      if (!ind) continue;
      const st = INDUSTRY_STATES[game.industry?.[key] ?? 1] || INDUSTRY_STATES[1];
      const hold = player ? (game.ensureStocks?.(player)?.[key] || player.stocks?.[key] || 0) : 0;
      const shortN = player
        ? (game.ensureShorts?.(player)?.[key] || player.shorts?.[key] || 0)
        : 0;
      const pos = player && typeof game.stockPositionSummary === 'function'
        ? game.stockPositionSummary(player, key)
        : null;
      const posHtml = pos ? (() => {
        const cls = pos.pnl > 0 ? 'up' : pos.pnl < 0 ? 'down' : 'flat';
        const sign = pos.pnl > 0 ? '+' : '';
        const diffUnit = pos.side === 'short' ? (pos.avgPrice - pos.curPrice) : (pos.curPrice - pos.avgPrice);
        const diffSign = diffUnit > 0 ? '+' : '';
        return `<div class="stock-pos-strip ${cls}">
          <span class="sps-badge ${pos.side}">${pos.side === 'short' ? 'SHORT' : 'LONG'} ×${pos.qty}</span>
          <span class="sps-item">${tr('ui.stockMarket.avgPrice')} <b>${formatMoney(pos.avgPrice)}</b></span>
          <span class="sps-arrow">→</span>
          <span class="sps-item">${tr('ui.stockMarket.exitPrice')} <b>${formatMoney(pos.curPrice)}</b> <small>(${diffSign}${formatMoney(diffUnit)})</small></span>
          <span class="sps-pnl ${cls}">${sign}${formatMoney(pos.pnl)} (${sign}${pos.pnlPct.toFixed(1)}%)</span>
        </div>`;
      })() : '';
      const total = game.totalShares?.(key) ?? 0;
      const heat = game.marketHeat?.[key] || 0;
      const price = game.stockPrice?.(key) ?? 0;
      const sellP = game.sellStockPrice?.(key) ?? price;
      // 观战：用地主视角展示抬租参考；交易：用自己 id
      const boost = player
        ? (game.industryRentBoost?.(key, player.id) ?? 1)
        : (game.industryRentBoost?.(key) ?? 1);
      const news = game.newsMult?.[key] ?? 1;
      const maxB = maxBuyable(key);
      const maxS = maxSellable(key);
      const maxSO = maxShortOpen(key);
      const maxSC = maxShortCover(key);
      const canBuy = canTrade() && maxB > 0 && game.canBuyStock?.(player, key, 1);
      const canSell = canTrade() && maxS > 0;
      const canShort = canTrade() && maxSO > 0;
      const canCover = canTrade() && maxSC > 0;
      const gate = player ? !!game.canTradeStock?.(player, key) : false;
      let kdata = [];
      try { kdata = game.getKline?.(key) || []; } catch { kdata = game.kline?.[key] || []; }
      const prev = kdata.length > 1 ? kdata[kdata.length - 2].close : price;
      const last = kdata.length ? kdata[kdata.length - 1].close : price;
      const up = last >= prev;
      const pct = prev > 0 ? ((last - prev) / prev) * 100 : 0;
      const qtyMax = Math.max(maxB, maxS, maxSO, maxSC, 1);
      const opts = qtyOptions(qtyMax);
      const roomMkt = Math.max(0, MAX_MARKET_SHARES - total);

      const card = document.createElement('div');
      card.className = 'stock-card';
      card.dataset.key = key;
      card.dataset.qty = '1';
      card.innerHTML = `
        <div class="stock-card-head">
          <b>${ind.icon} ${ind.name}</b>
          <span class="tag">${st.icon}${st.name}</span>
          <span class="stock-card-price ${up ? 'up' : 'down'}">${formatMoney(price)} ${up ? '▲' : '▼'}</span>
          <span class="change-pct ${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%</span>
        </div>
        <div class="stock-card-chart" data-key="${key}"></div>
        ${posHtml}
        <div class="stock-card-meta">
          ${tr('common.sell')} ${formatMoney(sellP)}
          · ${tr('ui.stockMarket.totalLong')} <b>${total}</b>/${MAX_MARKET_SHARES}
          · ${tr('ui.stockMarket.heat')} ${heat}
          · ${tr('ui.stockMarket.news')}×${Number(news).toFixed(2)}
          · ${tr('ui.stockMarket.rent')} ×${Number(boost).toFixed(2)}
          <br/>
          ${tr('ui.stockMarket.long')} <b style="color:#9fd4ff">${hold}</b>/${MAX_SHARES_PER_IND}
          · ${tr('ui.stockMarket.short')} <b style="color:#ff8a80">${shortN}</b>/${MAX_SHORT_PER_IND}
          ${canTrade()
            ? (gate
              ? ` · ${tr('ui.stockMarket.maxBuy')} <b style="color:#7dffa0">${maxB}</b> · ${tr('ui.stockMarket.maxShort')} <b style="color:#ffb060">${maxSO}</b>`
              : ` · <span style="color:#e67e22">${tr('ui.stockMarket.ownUnmortgagedPropertyInThis')}</span>`)
            : ` · ${tr('ui.stockMarket.avail')} <b>${roomMkt}</b>`}
        </div>
        <div class="stock-card-holders">
          <span class="hl">${tr('ui.stockMarket.longs')}</span>
          ${holdersHtml(key)}
        </div>
        ${canTrade() ? `
        <div class="stock-card-qty">
          <span class="qty-label">${tr('ui.stockMarket.lots')}</span>
          <div class="qty-stepper">
            <button type="button" class="qty-step" data-qty-step="-1" aria-label="${tr('ui.stockMarket.decrease')}">−</button>
            <span class="qty-display" data-qty-display="${key}">1</span>
            <button type="button" class="qty-step" data-qty-step="1" aria-label="${tr('ui.stockMarket.increase')}">+</button>
          </div>
          <div class="qty-btns" data-qty-group="${key}">
            ${opts.map(n => {
              const isMax = n === qtyMax && qtyMax > 1;
              return `<button type="button" class="qty-btn${n === 1 ? ' active' : ''}" data-qty-val="${n}">${isMax ? tr('ui.stockMarket.max', { n }) : n}</button>`;
            }).join('')}
          </div>
        </div>
        <div class="stock-card-actions stock-card-actions-4">
          <button type="button" class="buy" data-buy="${key}" ${canBuy ? '' : 'disabled'}>${tr('common.buy')}</button>
          <button type="button" class="sell" data-sell="${key}" ${canSell ? '' : 'disabled'}>${tr('common.sell')}</button>
          <button type="button" class="short" data-short="${key}" ${canShort ? '' : 'disabled'}>${tr('ui.stockMarket.short')}</button>
          <button type="button" class="cover" data-cover="${key}" ${canCover ? '' : 'disabled'}>${tr('ui.stockMarket.cover')}</button>
        </div>` : `
        <div class="stock-card-meta stock-readonly-tip">${tr('ui.stockMarket.spectatingViewQuotesHoldingsTrading')}</div>
        `}`;
      grid.appendChild(card);
      const chartEl = card.querySelector('.stock-card-chart');
      // 双 rAF：等 grid 布局完成后再挂图；gen 防止 refresh 冲掉旧回调
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (closed || gen !== mountGen || !chartEl?.isConnected) return;
          mountChart(chartEl, kdata, ind.css, pos ? { avgEntry: pos.avgPrice, entrySide: pos.side } : {});
        });
      });

      if (!canTrade()) continue;

      const buyBtn = card.querySelector(`[data-buy="${key}"]`);
      const sellBtn = card.querySelector(`[data-sell="${key}"]`);
      const shortBtn = card.querySelector(`[data-short="${key}"]`);
      const coverBtn = card.querySelector(`[data-cover="${key}"]`);
      const qtyGroup = card.querySelector(`[data-qty-group="${key}"]`);
      const qtyDisplay = card.querySelector(`[data-qty-display="${key}"]`);
      const stepBtns = card.querySelectorAll('.qty-step');

      const clampQty = (n) => {
        const hi = Math.max(qtyMax, 1);
        return Math.max(1, Math.min(hi, n | 0));
      };

      const syncLabels = () => {
        let n = clampQty(parseInt(card.dataset.qty, 10) || 1);
        card.dataset.qty = String(n);
        if (qtyDisplay) qtyDisplay.textContent = String(n);
        qtyGroup?.querySelectorAll('.qty-btn').forEach(b => {
          b.classList.toggle('active', +b.dataset.qtyVal === n);
        });
        stepBtns.forEach(b => {
          const d = +b.dataset.qtyStep;
          b.disabled = (d < 0 && n <= 1) || (d > 0 && n >= qtyMax);
        });
        if (buyBtn) {
          const bn = Math.min(n, maxB || 1);
          buyBtn.textContent = maxB > 0 ? `${tr('common.buy')} ${bn} · ${formatMoney(price * bn)}` : tr('common.buy');
          buyBtn.disabled = maxB <= 0 || !game.canBuyStock(player, key, bn);
        }
        if (sellBtn) {
          const sn = Math.min(n, maxS || 1);
          sellBtn.textContent = maxS > 0 ? `${tr('common.sell')} ${sn} · ${formatMoney(sellP * sn)}` : tr('common.sell');
          sellBtn.disabled = maxS <= 0;
        }
        if (shortBtn) {
          const sn = Math.min(n, maxSO || 1);
          shortBtn.textContent = maxSO > 0 ? `${tr('common.short')} ${sn} · ${formatMoney(sellP * sn)}` : tr('ui.stockMarket.short');
          shortBtn.disabled = maxSO <= 0;
        }
        if (coverBtn) {
          const cn = Math.min(n, maxSC || 1);
          coverBtn.textContent = maxSC > 0 ? `${tr('ui.stockMarket.cover2')} ${cn} · ${formatMoney(price * cn)}` : tr('ui.stockMarket.cover');
          coverBtn.disabled = maxSC <= 0;
        }
      };

      qtyGroup?.querySelectorAll('.qty-btn').forEach(b => {
        b.onclick = () => {
          card.dataset.qty = String(clampQty(+b.dataset.qtyVal));
          syncLabels();
        };
      });
      stepBtns.forEach(b => {
        b.onclick = () => {
          const cur = clampQty(parseInt(card.dataset.qty, 10) || 1);
          card.dataset.qty = String(clampQty(cur + (+b.dataset.qtyStep || 0)));
          syncLabels();
        };
      });
      syncLabels();
    }

    if (!canTrade()) return;

    const readQty = (key) => {
      const card = grid.querySelector(`.stock-card[data-key="${key}"]`);
      return Math.max(1, parseInt(card?.dataset.qty, 10) || 1);
    };

    grid.querySelectorAll('[data-buy]').forEach(btn => {
      btn.onclick = () => {
        const key = btn.dataset.buy;
        let n = readQty(key);
        n = Math.min(n, maxBuyable(key));
        if (n <= 0) { ui.toast?.(tr('ui.stockMarket.cannotBuyGateCashLimit')); return; }
        if (hooks.buy) {
          hooks.buy(key, n);
          setTimeout(() => { if (!closed) renderGrid(); }, 80);
          return;
        }
        const r = game.buyStock(player, key, n);
        if (!r) { ui.toast?.(tr('ui.stockMarket.cannotBuyGateCashLimit')); return; }
        const grp = groups[key] || { icon: '📈', name: key };
        ui.log?.(tr('ui.stockMarket.boughtLotsOf', { playerName: player.name, rN: r.n, grpIcon: grp.icon, grpName: grp.name, money: formatMoney(r.cost) }), 'good');
        onChange?.();
        renderGrid();
      };
    });
    grid.querySelectorAll('[data-sell]').forEach(btn => {
      btn.onclick = () => {
        const key = btn.dataset.sell;
        let n = readQty(key);
        n = Math.min(n, maxSellable(key));
        if (n <= 0) { ui.toast?.(tr('ui.stockMarket.cannotSell')); return; }
        if (hooks.sell) {
          hooks.sell(key, n);
          setTimeout(() => { if (!closed) renderGrid(); }, 80);
          return;
        }
        const r = game.sellStock(player, key, n);
        if (!r) { ui.toast?.(tr('ui.stockMarket.cannotSell')); return; }
        const grp = groups[key] || { icon: '📈', name: key };
        ui.log?.(tr('ui.stockMarket.soldLotsOf', { playerName: player.name, rN: r.n, grpIcon: grp.icon, grpName: grp.name, money: formatMoney(r.gain) }), 'card');
        onChange?.();
        renderGrid();
      };
    });
    const confirmShortDialog = (key, n) => new Promise((resolve) => {
      const grp = groups[key] || { icon: '📉', name: key };
      const sellP = game.sellStockPrice?.(key) ?? (game.stockPrice?.(key) ?? 0);
      const mult = typeof game.industryMult === 'function' ? game.industryMult(key) : 1;
      const baseFee = DIVIDEND_PER_SHARE;
      const estFee = Math.round(baseFee * n * mult);
      const proceeds = sellP * n;

      root.querySelector('.stock-confirm-backdrop')?.remove();
      const wrap = document.createElement('div');
      wrap.className = 'stock-confirm-backdrop';
      wrap.innerHTML = `
        <div class="stock-confirm-box" role="dialog" aria-modal="true">
          <div class="scb-head">⚠️ ${tr('ui.stockMarket.confirmShortTitle')}</div>
          <div class="scb-body">
            <div class="scb-row"><span>${tr('ui.stockMarket.sectorLabel')}</span><b>${grp.icon} ${grp.name}</b></div>
            <div class="scb-row"><span>${tr('ui.stockMarket.shortQtyLabel')}</span><b>${n}</b></div>
            <div class="scb-row"><span>${tr('ui.stockMarket.shortProceedsLabel')}</span><b class="gold">+${formatMoney(proceeds)}</b></div>
            <div class="scb-row"><span>${tr('ui.stockMarket.shortInterestLabel')}</span><b class="danger">-${formatMoney(estFee)} / ${tr('ui.stockMarket.perTurn')}</b></div>
            <p class="scb-note">${tr('ui.stockMarket.shortingChargesBorrowInterestDetail', { baseFee: formatMoney(baseFee), mult: mult.toFixed(2) })}</p>
          </div>
          <div class="scb-actions">
            <button type="button" class="danger" data-sc="yes">📉 ${tr('ui.stockMarket.confirmShortBtn')}</button>
            <button type="button" data-sc="no">${tr('common.cancel')}</button>
          </div>
        </div>`;
      root.appendChild(wrap);

      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        window.removeEventListener('keydown', onKey, true);
        wrap.remove();
        resolve(ok);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
      };
      window.addEventListener('keydown', onKey, true);
      wrap.addEventListener('click', (e) => { if (e.target === wrap) finish(false); });
      wrap.querySelector('[data-sc="yes"]').onclick = () => finish(true);
      wrap.querySelector('[data-sc="no"]').onclick = () => finish(false);
    });

    grid.querySelectorAll('[data-short]').forEach(btn => {
      btn.onclick = async () => {
        const key = btn.dataset.short;
        let n = readQty(key);
        n = Math.min(n, maxShortOpen(key));
        if (n <= 0) { ui.toast?.(tr('ui.stockMarket.cannotShortGateLimitHolding')); return; }
        const ok = await confirmShortDialog(key, n);
        if (!ok || closed) return;
        if (hooks.openShort) {
          hooks.openShort(key, n);
          setTimeout(() => { if (!closed) renderGrid(); }, 80);
          return;
        }
        const r = game.openShort(player, key, n);
        if (!r) { ui.toast?.(tr('ui.stockMarket.cannotShort')); return; }
        const grp = groups[key] || { icon: '📉', name: key };
        ui.log?.(
          tr('ui.stockMarket.shortedLotsOfOpen', { playerName: player.name, rN: r.n, grpIcon: grp.icon, grpName: grp.name, money: formatMoney(r.gain) }),
          'bad',
        );
        onChange?.();
        renderGrid();
      };
    });
    grid.querySelectorAll('[data-cover]').forEach(btn => {
      btn.onclick = () => {
        const key = btn.dataset.cover;
        let n = readQty(key);
        n = Math.min(n, maxShortCover(key));
        if (n <= 0) { ui.toast?.(tr('ui.stockMarket.cannotCoverNoShortInsufficient')); return; }
        if (hooks.coverShort) {
          hooks.coverShort(key, n);
          setTimeout(() => { if (!closed) renderGrid(); }, 80);
          return;
        }
        const r = game.coverShort(player, key, n);
        if (!r) { ui.toast?.(tr('ui.stockMarket.cannotCover')); return; }
        const grp = groups[key] || { icon: '📈', name: key };
        ui.log?.(
          tr('ui.stockMarket.coveredLotsOf', { playerName: player.name, rN: r.n, grpIcon: grp.icon, grpName: grp.name, money: formatMoney(r.cost) }),
          'good',
        );
        onChange?.();
        renderGrid();
      };
    });
    requestAnimationFrame(() => {
      grid.scrollLeft = scrollLeft;
      grid.scrollTop = scrollTop;
    });
  };

  if (closeBtn) closeBtn.onclick = destroy;
  const onKey = (e) => {
    if (e.key === 'Escape') {
      destroy();
      window.removeEventListener('keydown', onKey);
    }
  };
  window.addEventListener('keydown', onKey);

  renderNews();
  renderGrid();
  newsTimer = setInterval(rotateNews, 3200);

  return { close: destroy, refresh: () => { if (closed) return; refreshBanner(); renderNews(); renderGrid(); } };
}
