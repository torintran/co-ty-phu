// Online multiplayer client: connect -> lobby -> match (event replay / input forwarding / lightweight panels)
// Usage: import { startOnline } from './net/online.js'; startOnline(world, ui);
import {
  GameState, TILES, INDUSTRIES, INDUSTRY_STATES, STOCK_INDUSTRIES,
  COMPANY_FOUND_COST, COMPANY_MAX_LEVEL, companyUpgradeCost,
  formatMoney, ttc, GO_SALARY, STAMINA_MAX, STAMINA_DICE, SHARE_PLEDGE_LOAN,
} from '../core/state.js';
import { ITEMS, PLAYABLE_ITEMS, MAX_SHARES_PER_IND, HAND_CAP, ITEM_MARKET_BASE, PAID_DRAW_COST } from '../data/tiles.js';
import { PLAYER_COLORS, PLAYER_COLORS_CSS, TOKEN_NAMES, ownerInfo } from '../three/world.js';
import { getMap, listMaps, getGameMode, DEFAULT_MAP_ID } from '../maps/registry.js';
import { setActiveCurrency } from '../data/currency.js';
import { tr, onLangChange } from '../i18n/index.js';
import { soundManager } from '../audio.js';
import { getSettings, setSetting } from '../settings/store.js';
import { TOKEN_ICONS, renderTokenGridHtml, bindTokenGrid } from '../ui/tokenPicker.js';

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

const $ = (s) => document.querySelector(s);
const ownable = (t) => ['property', 'railroad', 'utility'].includes(t.type);
const SESSION_KEY = 'df_online_session_v1';
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

function loadSavedSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem('ctp_online_session');
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s?.code) return null;
    if (s.savedAt && (Date.now() - s.savedAt) > SESSION_TTL_MS) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

function saveActiveSession(data) {
  try {
    const payload = JSON.stringify({ ...data, savedAt: Date.now() });
    localStorage.setItem(SESSION_KEY, payload);
    sessionStorage.setItem('ctp_online_session', payload);
  } catch { /* storage unavailable */ }
}

function clearSavedSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem('ctp_online_session');
  } catch { /* ignore */ }
}

function defaultWsUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

const ACTIVE_CARD_KEYS = [
  'demolish', 'equalize', 'rob', 'swap', 'hibernate', 'intel',
  'bail', 'subsidy', 'debtCut', 'audit', 'poach', 'hedge',
  'rush', 'warp', 'doubleGo', 'freeze', 'equalizeDebt', 'reverse',
];

function waitLabel(kind) {
  const map = {
    buy: tr('online.decidingToBuy'),
    auction: tr('online.biddingAuction'),
    jail: tr('online.leavingCustody'),
    itemUse: tr('online.decidingCardUse'),
    firstTurnRoll: tr('online.rollingFirstTurn'),
    roll: tr('online.rollingDice'),
    endTurn: tr('online.endingTurn'),
    trade: tr('online.reviewingTrade'),
  };
  return map[kind] || tr('online.acting');
}

function toRollsMap(src) {
  const map = new Map();
  if (!src) return map;
  if (src instanceof Map) {
    for (const [k, v] of src.entries()) map.set(Number(k), v);
  } else if (Array.isArray(src)) {
    for (const entry of src) {
      if (Array.isArray(entry) && entry.length >= 2) map.set(Number(entry[0]), entry[1]);
    }
  } else if (typeof src === 'object') {
    for (const [k, v] of Object.entries(src)) map.set(Number(k), v);
  }
  return map;
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Revive server snapshot into a GameState mirror with methods & map/mode (preserving kline on lean state updates) */
function revive(data, fallbackMapId = null, fallbackModeId = null, prevKline = null) {
  const mapId = data?.mapId || fallbackMapId || 'classic-biz';
  const modeId = data?.modeId || fallbackModeId || 'tycoon';
  const g = new GameState([], { mapId, mode: modeId });
  Object.assign(g, data);
  g.mapId = mapId;
  g.map = getMap(mapId);
  g.modeId = modeId;
  g.mode = getGameMode(modeId);
  g.mortgaged = new Set(data.mortgaged || []);
  if (data?.kline == null && prevKline) {
    g.kline = prevKline;
  }
  const stockKeys = g.stockGroups || STOCK_INDUSTRIES;
  if (!g.marketHeat) g.marketHeat = Object.fromEntries(stockKeys.map(k => [k, 0]));
  if (!g.newsMult) g.newsMult = Object.fromEntries(stockKeys.map(k => [k, 1]));
  for (const p of g.players || []) {
    if (!p.stocks) p.stocks = Object.fromEntries(stockKeys.map(k => [k, 0]));
    if (!p.shorts) p.shorts = Object.fromEntries(stockKeys.map(k => [k, 0]));
    if (p.items && p.items.intel == null) p.items.intel = 0;
    if (p.items && p.items.permit == null) p.items.permit = 0;
    if (p.items && p.items.charter == null) p.items.charter = 0;
    if (p.freeDrawsLeft == null) p.freeDrawsLeft = 0;
    if (p.paidDrawsUsed == null) p.paidDrawsUsed = 0;
    if (p.company && !p.company.holders) {
      p.company.holders = { [p.id]: 100 };
      p.company.totalShares = 100;
      p.company.freeFloat = 0;
      p.company.pledged = 0;
      p.company.ipo = !!p.company.ipo;
    }
  }
  return g;
}

function injectCSS() {
  if (document.getElementById('ol-style')) return;
  const style = document.createElement('style');
  style.id = 'ol-style';
  style.textContent = `
    .ol-overlay{position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;
      background:rgba(5,9,18,.72);backdrop-filter:blur(6px);}
    .ol-card{width:min(460px,94vw);max-height:90vh;overflow:auto;background:rgba(16,24,40,.95);
      border:1px solid rgba(240,199,94,.45);border-radius:12px;padding:22px 24px 24px;color:#dfe6f3;
      box-shadow:0 18px 60px rgba(0,0,0,.6);}
    .ol-topbar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;}
    .ol-back-btn,.ol-gear-btn{padding:6px 11px;border-radius:8px;border:1px solid rgba(255,255,255,.18);
      background:rgba(255,255,255,.07);color:#dfe6f3;font-size:13px;cursor:pointer;}
    .ol-back-btn:hover,.ol-gear-btn:hover{border-color:rgba(240,199,94,.6);color:#f0c75e;}
    .ol-card h1{margin:0 0 14px;font-size:21px;text-align:center;color:#f0c75e;letter-spacing:1.5px;}
    .ol-rename-btn{padding:2px 6px;border-radius:5px;border:1px solid rgba(255,255,255,.16);
      background:rgba(255,255,255,.06);color:#f0c75e;font-size:11px;cursor:pointer;}
    .ol-rename-btn:hover{background:rgba(240,199,94,.18);}
    .ol-rename-row{display:flex;gap:6px;align-items:center;flex:1;}
    .ol-rename-row input{flex:1;min-width:0;padding:4px 8px;border-radius:6px;font-size:13px;
      background:rgba(255,255,255,.1);border:1px solid rgba(240,199,94,.55);color:#fff;outline:none;}
    .ol-rename-row button{padding:4px 8px;font-size:12px;border-radius:6px;}
    .ol-token-section{margin:10px 0 12px;padding:10px;border-radius:8px;
      background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);}
    .ol-token-title{font-size:12px;color:#9ab;margin-bottom:8px;font-weight:600;}
    .ol-field{margin-bottom:14px;}
    .ol-field label{display:block;font-size:12px;color:#8fa0bd;margin-bottom:5px;}
    .ol-field input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;font-size:14px;
      background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);color:#fff;outline:none;}
    .ol-field input:focus{border-color:#f0c75e;}
    .ol-btn{width:100%;padding:11px;border-radius:8px;border:1px solid rgba(255,255,255,.18);cursor:pointer;
      background:rgba(255,255,255,.08);color:#dfe6f3;font-size:15px;margin-top:10px;transition:filter .15s;}
    .ol-btn:hover:not(:disabled){filter:brightness(1.25);}
    .ol-btn:disabled{opacity:.35;cursor:not-allowed;}
    .ol-btn.primary{background:linear-gradient(135deg,#f0c75e,#d9a83c);border:none;color:#3a2805;font-weight:bold;}
    .ol-row{display:flex;gap:10px;}
    .ol-row .ol-btn{flex:1;}
    .ol-hint{margin-top:14px;font-size:12px;color:#7787a5;text-align:center;line-height:1.7;}
    .ol-code{font-size:34px;letter-spacing:10px;text-align:center;color:#f0c75e;font-weight:bold;margin:6px 0 2px;}
    .ol-player{display:flex;align-items:center;gap:9px;padding:8px 12px;border-radius:8px;
      background:rgba(255,255,255,.06);margin-bottom:7px;font-size:14px;}
    .ol-dot{width:12px;height:12px;border-radius:50%;flex:none;}
    .ol-ai{font-size:10px;background:#f0c75e;color:#3a2805;border-radius:6px;padding:1px 6px;font-weight:bold;}
    .ol-host{margin-left:auto;font-size:11px;color:#f0c75e;}
    .ol-ready{font-size:11px;padding:1px 6px;border-radius:6px;background:rgba(46,204,113,.18);color:#6dff9a;border:1px solid rgba(46,204,113,.35);}
    .ol-unready{font-size:11px;padding:1px 6px;border-radius:6px;background:rgba(255,255,255,.06);color:#8fa0bd;}
    .ol-kick{margin-left:4px;padding:2px 6px;border-radius:5px;border:1px solid rgba(231,76,60,.45);background:rgba(231,76,60,.16);color:#ff8a80;font-size:11px;cursor:pointer;}
    .ol-kick:hover{background:rgba(231,76,60,.32);}
    .ol-cfg-box{margin:8px 0 12px;padding:10px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);}
    .ol-cfg-row{display:flex;gap:8px;align-items:center;margin-bottom:6px;font-size:12px;}
    .ol-cfg-row:last-child{margin-bottom:0;}
    .ol-cfg-row label{color:#8fa0bd;min-width:62px;}
    .ol-cfg-row select{flex:1;padding:6px 8px;border-radius:6px;background:rgba(12,20,34,.9);border:1px solid rgba(255,255,255,.18);color:#fff;font-size:12px;}
    .ol-reconnect-banner{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:260;padding:8px 16px;border-radius:999px;
      background:rgba(20,30,48,.94);border:1px solid rgba(240,199,94,.6);color:#f0c75e;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.45);}
    .ol-wait{text-align:center;color:#8fa0bd;margin:16px 0 4px;animation:ol-blink 1.6s ease-in-out infinite;}
    @keyframes ol-blink{50%{opacity:.4;}}
  `;
  document.head.appendChild(style);
}

/** 通用覆盖层（连接界面 / 大厅） */
function showOverlay(html) {
  closeOverlay();
  const el = document.createElement('div');
  el.className = 'ol-overlay';
  el.id = 'ol-overlay';
  el.innerHTML = `<div class="ol-card">${html}</div>`;
  document.body.appendChild(el);
  return el;
}
function closeOverlay() { document.getElementById('ol-overlay')?.remove(); }

/** 联机版弹窗（挂在 #modal/#modal-box，与 UI 艺术 grid 壳共用） */
const modal = () => document.getElementById('modal');
const modalBox = () => document.getElementById('modal-box');
/** @type {import('../ui/ui.js').UI | null} */
let _uiRef = null;
function openModal(html, opts = {}) {
  if (_uiRef?._openModal) {
    _uiRef._openModal(html, opts);
    return;
  }
  // 进局前兜底
  modalBox().innerHTML = html;
  modal().classList.remove('hidden');
}
function closeModal() {
  if (_uiRef?.closeModal) {
    _uiRef.closeModal();
    return;
  }
  modal().classList.add('hidden');
}

export async function startOnline(world, ui, opts = {}) {
  injectCSS();
  _uiRef = ui;
  ui.bindWorld?.(world);

  const {
    perfOverlay = null,
    autoRejoin = false,
    onOpenSettings = null,
    onNavChange = null,
    registerBackHandler = null,
    onReturnToMenu = null,
  } = opts;

  const session = await connectAndLobby(ui, {
    perfOverlay,
    autoRejoin,
    onOpenSettings,
    onNavChange,
    registerBackHandler,
  }).catch(err => {
    ui.toast(err.message || tr('online.onlineConnectionFailed'));
    return null;
  });
  if (!session) {
    closeOverlay();
    perfOverlay?.setContext({ inGame: false, online: false });
    return { returned: true };
  }

  let { ws, url: serverUrl, code, mySeat, myName, sessionToken, begin } = session;
  const send = (obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

  // ================= Step 2: Match Initialization =================
  closeOverlay();
  $('#start-screen')?.classList.add('hidden');
  onNavChange?.('online-game');
  perfOverlay?.setContext({ inGame: true, online: true });

  // Measure RTT (ping) every 3s while connected
  let pingTimer = setInterval(() => {
    if (ws && ws.readyState === 1) {
      send({ t: 'ping', ts: performance.now() });
    }
  }, 3000);
  send({ t: 'ping', ts: performance.now() });

  const activeMapId = begin.mapId || begin.state?.mapId || DEFAULT_MAP_ID;
  const activeModeId = begin.mode || begin.state?.modeId || 'party';
  const activeMode = getGameMode(activeModeId);
  const activeMap = getMap(activeMapId);

  if (activeMap?.currency) {
    setActiveCurrency(activeMap.currency);
  }
  if (activeMap && world.loadMap) {
    world.loadMap(activeMap);
  }
  world.setLivingZonesVisible?.(!!activeMode.enableLivingRent);
  ui.enterGame();
  ui.applyGameMode(activeMode);

  let mirror = revive(begin.state, activeMapId, activeModeId);
  let activeId = begin.state?.activeSeat ?? -1;
  let turnPhase = begin.state?.turnPhase || null;
  let acting = false;
  let pendingRollReq = null; // { reqId, kind: 'firstTurnRoll'|'roll', inJail?: boolean }
  let pendingEndReq = null;  // { reqId }
  let rollBoost = false;
  let stopRentFn = null;
  let ftHideTimer = null;
  const ftState = { round: 1, contenders: new Set(), rolls: new Map(), sub: '' };
  const deadTokens = new Set();
  let panelOpen = null;
  let over = false;
  let roundTimerHandle = null;

  const stopRentMeter = () => {
    if (stopRentFn) { try { stopRentFn(); } catch { /* ignore */ } stopRentFn = null; }
    ui.stopRentMeter?.();
  };
  const clearRoundTimer = () => {
    if (roundTimerHandle) { clearInterval(roundTimerHandle); roundTimerHandle = null; }
    ui.setRoundTimer?.(null);
  };
  const startRoundTimer = (rt) => {
    clearRoundTimer();
    if (!rt) return;
    const deadline = rt.deadline || (Date.now() + (rt.sec || 45) * 1000);
    const tick = () => {
      const left = (deadline - Date.now()) / 1000;
      if (left <= 0) {
        ui.setRoundTimer?.(0);
        clearInterval(roundTimerHandle);
        roundTimerHandle = null;
      } else {
        ui.setRoundTimer?.(left);
      }
    };
    tick();
    roundTimerHandle = setInterval(tick, 250);
  };
  if (begin.state?.turnTimer) startRoundTimer(begin.state.turnTimer);

  world.setPlayerCount(begin.roster.length);
  for (const p of mirror.players) {
    if (!p.bankrupt) {
      const rosterEntry = begin.roster?.find(r => r.seat === p.id);
      const tk = Number.isInteger(p.tokenKind) ? p.tokenKind : (rosterEntry?.tokenIdx ?? (p.id % 8));
      world.createToken(p.id, p.position ?? 0, tk);
    }
  }
  // Strict turn-by-turn mode: default camera to follow active player (matching offline)
  if (typeof world.setCameraMode === 'function') {
    world.setCameraMode('follow');
  }
  if (activeId >= 0) world.setFollow?.(activeId);
  ui.setCameraLabel('follow');
  world.onPick((tileIdx, x, y) => ui.showTileInfo(tileIdx, mirror, x, y));

  document.getElementById('btn-cards')?.remove();
  document.getElementById('btn-market')?.remove();
  const cardsBtn = document.createElement('button');
  cardsBtn.id = 'btn-cards';
  cardsBtn.textContent = `🃏 ${tr('online.cards')}`;
  cardsBtn.disabled = true;
  $('#btn-company').after(cardsBtn);
  const marketBtn = document.createElement('button');
  marketBtn.id = 'btn-market';
  marketBtn.textContent = `🏴 ${tr('online.market')}`;
  if (activeMode.enableStocks === false) marketBtn.classList.add('hidden');
  cardsBtn.after(marketBtn);

  const canActNow = () => acting && activeId === mySeat && (turnPhase === 'waitRoll' || turnPhase === 'endTurn');
  const canTradeStockNow = () => acting && activeId === mySeat && turnPhase === 'endTurn' && !!pendingEndReq;

  const setActing = (on) => {
    acting = on;
    cardsBtn.disabled = !on;
    marketBtn.disabled = !on;
  };
  const tryOpen = (name, fn) => {
    if (!canActNow() && name !== 'stock') return;
    if (ui.modalOpen || over) return;
    fn();
  };
  $('#btn-build').onclick = () => tryOpen('build', openBuild);
  $('#btn-bank').onclick = () => tryOpen('bank', openBank);
  $('#btn-company').onclick = () => tryOpen('company', openCompanyOnline);
  const onStockClick = () => openStock(canTradeStockNow());
  $('#btn-stock')?.addEventListener('click', onStockClick);
  if (ui.el.btnStock) ui.el.btnStock.disabled = false;
  cardsBtn.onclick = () => tryOpen('cards', openCards);
  marketBtn.onclick = () => { if (!over && canActNow()) openBlackMarketOnline(); };
  $('#btn-trade').onclick = () => tryOpen('invest', openInvest);
  if (ui.el.btnDraw) {
    ui.el.btnDraw.disabled = true;
    ui.el.btnDraw.onclick = () => {
      if (!canTradeStockNow()) return;
      const p = me();
      if (!p) return;
      const count = mirror.countItems?.(p) || 0;
      if (count >= HAND_CAP) {
        ui.toast(tr('main.handFullUseOrSell', { cur: count, max: HAND_CAP }));
        return;
      }
      if (!mirror.canPaidDraw?.(p)) {
        ui.toast(tr('main.cannotDrawInsufficientCashOr'));
        return;
      }
      send({ t: 'op', op: 'draw' });
    };
  }

  const syncOnlineBtnLabels = () => {
    cardsBtn.textContent = `🃏 ${tr('online.cards')}`;
    marketBtn.textContent = `🏴 ${tr('online.market')}`;
    ui.el.btnRoll.textContent = `🎲 ${tr('online.rollDice')}`;
    ui.el.btnEnd.textContent = `✅ ${tr('online.endTurn')}`;
  };
  syncOnlineBtnLabels();
  const unsubMatchLang = onLangChange(() => {
    if (over) return;
    syncOnlineBtnLabels();
    renderMirror();
  });

  const closeNonStockPanels = () => {
    if (panelOpen === 'stock') stockUi?.refresh?.();
    else if (panelOpen === 'invest') { investUi?.close?.(); panelOpen = null; }
    else if (panelOpen === 'bmarket') {
      document.getElementById('black-market')?.classList.add('hidden');
      detachBlackMarketEsc();
      panelOpen = null;
    } else if (panelOpen) {
      closeModal();
      panelOpen = null;
    }
  };

  const bindRollHandCards = () => {
    const p = me();
    if (!p || !pendingRollReq || pendingRollReq.kind !== 'roll' || pendingRollReq.inJail) {
      world.clearHandCards();
      return;
    }
    world.setHandCards(p.items, 'roll', async (item) => {
      if (!pendingRollReq || pendingRollReq.kind !== 'roll') return;
      if (item === 'remote') {
        const n = await ui.askDiceFace(tr('common.loadedDicePickRoll'));
        if (n != null && pendingRollReq?.kind === 'roll') {
          const reqId = pendingRollReq.reqId;
          pendingRollReq = null;
          stopRentMeter();
          world.clearHandCards();
          setActing(false);
          ui.setButtons({ stock: activeMode.enableStocks !== false });
          send({ t: 'resp', reqId, value: { type: 'remote', total: n } });
        }
      } else if (item === 'boost') {
        rollBoost = !rollBoost;
        ui.toast(rollBoost
          ? tr('common.turboBoostActive3Steps')
          : tr('common.turboBoostCancelled'));
        bindRollHandCards();
      }
    }, { active: rollBoost ? ['boost'] : [] });
  };

  const syncEndTurnControls = () => {
    const p = me();
    if (!p || !pendingEndReq || activeId !== mySeat || turnPhase !== 'endTurn') return;
    const canDraw = !!mirror.canPaidDraw?.(p);
    const count = mirror.countItems?.(p) || 0;
    const full = count >= HAND_CAP;
    const left = Math.max(0, 3 - (p.paidDrawsUsed || 0));
    ui.setButtons({
      end: true,
      build: true,
      bank: true,
      trade: true,
      company: true,
      stock: activeMode.enableStocks !== false,
      draw: canDraw,
      market: true,
    });
    const costTxt = formatMoney(PAID_DRAW_COST);
    if (full) {
      ui.setDrawLabel?.(`🃏 ${tr('main.drawHandFull', { cur: count, max: HAND_CAP })}`);
    } else {
      ui.setDrawLabel?.(canDraw ? `🃏 ${tr('common.draw')} · ${costTxt} (${left})` : `🃏 ${tr('common.draw')} · ${costTxt}`);
    }
    if (ui.el?.btnDraw) {
      ui.el.btnDraw.title = full
        ? tr('main.handFullUseOrSell', { cur: count, max: HAND_CAP })
        : tr('hud.drawTitleCost', { cost: costTxt, left });
    }
    world.setHandCards(p.items, 'endTurn', (item) => {
      if (!pendingEndReq) return;
      useCard(item);
    }, {
      blockReason: (item) => {
        const key = mirror.itemBlockReason?.(p, item);
        return key ? tr(key) : null;
      },
    });
  };

  ui.el.btnRoll.onclick = () => {
    if (!pendingRollReq) return;
    const req = pendingRollReq;
    pendingRollReq = null;
    ui.el.btnRoll.disabled = true;
    if (req.kind === 'firstTurnRoll') {
      send({ t: 'resp', reqId: req.reqId, value: true });
      return;
    }
    stopRentMeter();
    world.clearHandCards();
    setActing(false);
    ui.setButtons({ stock: activeMode.enableStocks !== false });
    send({ t: 'resp', reqId: req.reqId, value: { type: 'roll', boost: !req.inJail && rollBoost } });
    rollBoost = false;
    ui.toast(tr('online.rollSent'), 800);
  };
  ui.el.btnEnd.onclick = () => {
    if (!pendingEndReq) return;
    const reqId = pendingEndReq.reqId;
    pendingEndReq = null;
    send({ t: 'resp', reqId, value: true });
    world.clearHandCards();
    ui.setButtons({ stock: activeMode.enableStocks !== false });
    setActing(false);
    ui.el.itemBar.innerHTML = '';
    ui.setTurnInfo(tr('online.turnEndedWaitingForOther'));
    closeNonStockPanels();
  };
  $('#btn-camera').onclick = () => {
    const mode = world.cycleCameraMode();
    ui.setCameraLabel(mode);
    const tips = {
      follow: tr('common.followingActivePlayer'),
      free: tr('common.freeCameraDiceCloseUp'),
      orbit: tr('common.orbitViewAutoOrbitingBoard'),
    };
    ui.toast(tips[mode] || tips.follow, 1600);
  };
  let blackMarketEscHandler = null;
  const detachBlackMarketEsc = () => {
    if (blackMarketEscHandler) {
      window.removeEventListener('keydown', blackMarketEscHandler);
      blackMarketEscHandler = null;
    }
  };
  const dismissStalePrompt = () => {
    const pickRoot = document.getElementById('dice-pick-overlay');
    if (pickRoot?._release) pickRoot._release(null);
    if (ui.modalOpen && !panelOpen) {
      const cancelBtn = modalBox()?.querySelector('[data-choice="skip"], [data-choice="no"], [data-choice="0"], [data-choice="close"], [data-a="0"]');
      if (cancelBtn) cancelBtn.click();
      else closeModal();
    }
  };
  const cleanupMatchResources = () => {
    clearRoundTimer();
    stopRentMeter();
    if (ftHideTimer) { clearTimeout(ftHideTimer); ftHideTimer = null; }
    ui.hideFirstTurnOverlay?.();
    hideReconnectBanner();
    detachBlackMarketEsc();
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    unsubMatchLang?.();
    $('#btn-stock')?.removeEventListener('click', onStockClick);
    if (ui.el.btnDraw) ui.el.btnDraw.onclick = null;
    cardsBtn.remove();
    marketBtn.remove();
    registerBackHandler?.(null);
  };
  const leaveMatchToMenu = () => {
    over = true;
    clearSavedSession();
    cleanupMatchResources();
    perfOverlay?.setContext({ inGame: false, online: false });
    try { ws?.close(); } catch { /* ignore */ }
    if (onReturnToMenu) onReturnToMenu();
    else location.reload();
  };

  registerBackHandler?.(async () => {
    if (over) return;
    if (ui.modalOpen) {
      const closeBtn = document.querySelector('#modal-box [data-close]');
      if (closeBtn) { closeBtn.click(); return; }
    }
    const ok = await ui.confirmAction(
      tr('ui.settings.confirmReturnOnline'),
      tr('ui.settings.returnToMenu'),
      tr('common.cancel'),
    );
    if (ok) leaveMatchToMenu();
  });

  $('#btn-settings').onclick = () => {
    ui.openSettings({
      isOnline: true,
      inGame: true,
      onReturnToMenu: leaveMatchToMenu,
    });
  };

  ui.onChatSend = (text) => send({ t: 'chat', text });

  // ---------- Mirror -> Presentation ----------
  const prevMoney = new Map();
  const ownerSig = new Array(40).fill(null);
  const houseSig = new Array(40).fill(-1);
  const companySig = new Map();
  let prevIndSig = '';

  function renderMirror() {
    const tiles = mirror.tiles || TILES;
    let builtAny = false;
    for (let i = 0; i < tiles.length; i++) {
      const o = mirror.owner[i];
      const op = o >= 0 ? mirror.players[o] : null;
      const os = op ? `${o}|${op.name}|${mirror.isMortgaged(i) ? 1 : 0}` : '';
      if (os !== ownerSig[i]) {
        world.setOwner(i, ownerInfo(mirror, i));
        ownerSig[i] = os;
      }
      const h = mirror.houses[i] || 0;
      if (h !== houseSig[i]) {
        if (houseSig[i] >= 0 && h > houseSig[i]) builtAny = true;
        world.setHouses(i, h);
        houseSig[i] = h;
      }
    }
    if (builtAny) soundManager.play('build');

    const deltas = {};
    for (const p of mirror.players) {
      const cs = p.bankrupt ? 'dead' : (p.company ? `${p.company.industry}:${p.company.level}` : '');
      if (companySig.get(p.id) !== cs) {
        world.setCompany(p.id, p.bankrupt ? null : p.company, p.name);
        companySig.set(p.id, cs);
      }
      if (p.bankrupt && !deadTokens.has(p.id)) {
        deadTokens.add(p.id);
        world.removeToken(p.id);
        soundManager.play('bankrupt');
      }
      if (prevMoney.has(p.id)) {
        const dm = p.money - prevMoney.get(p.id);
        if (dm !== 0) deltas[p.id] = dm;
      }
      prevMoney.set(p.id, p.money);
    }
    const indSig = JSON.stringify(mirror.industry || {});
    if (prevIndSig && prevIndSig !== indSig) soundManager.play('news');
    prevIndSig = indSig;

    ui.renderPlayers(mirror, activeId, deltas);
    if (activeMode.enableStamina !== false) updateStaminaBars();
    ui.renderIndustries(mirror);
    world.syncLivingZones?.(mirror.players, PLAYER_COLORS);
    if (pendingEndReq && activeId === mySeat && turnPhase === 'endTurn') {
      syncEndTurnControls();
    } else if (pendingRollReq?.kind === 'roll' && !pendingRollReq.inJail && activeId === mySeat) {
      bindRollHandCards();
    }
    if (panelOpen === 'stock') {
      stockUi?.refresh?.();
    } else if (panelOpen) {
      if (ui.modalOpen) rerenderPanel();
      else panelOpen = null;
    }
  }
  function updateStaminaBars() {
    const cards = document.querySelectorAll('.player-card');
    cards.forEach(el => {
      const pid = parseInt(el.dataset.pid);
      const p = mirror.players[pid];
      if (!p || p.bankrupt) return;
      let bar = el.querySelector('.stamina-bar');
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'stamina-bar';
        bar.style.cssText = 'height:3px;background:rgba(255,255,255,.1);border-radius:2px;margin-top:3px;overflow:hidden';
        bar.innerHTML = '<div class="stamina-fill" style="height:100%;border-radius:2px;transition:width .3s"></div>';
        el.querySelector('.pmeta')?.after(bar);
      }
      const fill = bar.querySelector('.stamina-fill');
      const ratio = (p.stamina || 0) / STAMINA_MAX;
      fill.style.width = `${ratio * 100}%`;
      fill.style.background = ratio > 0.5 ? '#6dff9a' : ratio > 0.2 ? '#f0c75e' : '#e74c3c';
      bar.title = `${tr('online.stamina')} ${p.stamina || 0}/${STAMINA_MAX}`;
    });
  }
  renderMirror();
  ui.log(tr('online.joinedRoomAsSeat', { code, myName, v: mySeat + 1 }), 'turn');
  ui.chatAdd({ sys: true, text: tr('online.onlineMatchStartedRoom', { code }) });

  // ================= Step 3: Message Routing (Per-player animation queues + auto-reconnect) =================
  let queue = Promise.resolve(); // UI prompts / modals stay sequential
  const enqueue = (fn) => { queue = queue.then(fn).catch(err => console.error('[online]', err)); };
  const playerQueues = new Map();
  const enqueueFor = (seat, fn) => {
    const key = seat ?? -1;
    const prev = playerQueues.get(key) || Promise.resolve();
    const next = prev.then(fn).catch(err => console.error('[online anim]', err));
    playerQueues.set(key, next);
  };

  let reconnectBanner = null;
  let reconnecting = false;
  let awaitingReconnectBegin = false;
  const showReconnectBanner = (text) => {
    if (!reconnectBanner) {
      reconnectBanner = document.createElement('div');
      reconnectBanner.className = 'ol-reconnect-banner';
      document.body.appendChild(reconnectBanner);
    }
    reconnectBanner.textContent = text;
  };
  const hideReconnectBanner = () => {
    reconnectBanner?.remove();
    reconnectBanner = null;
  };

  const syncTokensToMirror = () => {
    for (const p of mirror.players || []) {
      if (p.bankrupt) {
        if (!deadTokens.has(p.id)) {
          deadTokens.add(p.id);
          world.removeToken(p.id);
        }
        continue;
      }
      const pos = p.position ?? 0;
      if (typeof world.placeToken === 'function') {
        world.placeToken(p.id, pos);
      } else if (typeof world.createToken === 'function') {
        const tk = Number.isInteger(p.tokenKind) ? p.tokenKind : (p.id % 8);
        world.createToken(p.id, pos, tk);
      }
    }
  };

  const applyStateSnapshot = (st) => {
    if (!st) return;
    mirror = revive(st, activeMapId, activeModeId, mirror?.kline || null);
    if (st.activeSeat !== undefined) {
      activeId = st.activeSeat ?? -1;
      if (activeId >= 0) world.setFollow?.(activeId);
    }
    if (st.turnPhase !== undefined) turnPhase = st.turnPhase;
    if (st.turnTimer) startRoundTimer(st.turnTimer);
    renderMirror();
  };

  const renderFirstTurn = (extra = {}) => {
    ui.renderFirstTurnOverlay?.({
      title: ftState.round > 1
        ? tr('main.firstTurnTieTitle', { round: ftState.round })
        : tr('main.firstTurnTitle'),
      subtitle: ftState.sub || tr('main.firstTurnSub'),
      players: mirror.players,
      contenderIds: ftState.contenders,
      activeId,
      rolls: ftState.rolls,
      ...extra,
    });
  };

  const restoreOffTurnBaseline = () => {
    pendingRollReq = null;
    pendingEndReq = null;
    stopRentMeter();
    world.clearHandCards();
    setActing(false);
    ui.setButtons({ stock: activeMode.enableStocks !== false });
    if (activeId >= 0) world.setFollow?.(activeId);
  };

  const handleMessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    switch (m.t) {
      case 'pong': {
        if (m.ts) perfOverlay?.setPing(performance.now() - Number(m.ts));
        break;
      }
      case 'joined':
        if (awaitingReconnectBegin) {
          hideReconnectBanner();
          reconnecting = false;
        }
        break;
      case 'begin':
        hideReconnectBanner();
        reconnecting = false;
        if (m.yourSeat != null) mySeat = m.yourSeat;
        if (m.sessionToken) sessionToken = m.sessionToken;
        saveActiveSession({ code, name: myName, sessionToken, seat: mySeat, url: serverUrl });
        if (m.state) applyStateSnapshot(m.state);
        if (m.turnTimer) startRoundTimer(m.turnTimer);
        if (awaitingReconnectBegin) {
          awaitingReconnectBegin = false;
          syncTokensToMirror();
          restoreOffTurnBaseline();
          ui.toast(tr('online.reconnectedToMatch'), 2200);
        }
        break;
      case 'hostChanged': {
        const hostName = m.hostName || mirror.players?.[m.host]?.name || `#${(m.host ?? 0) + 1}`;
        const msg = tr('online.hostChanged', { hostName });
        ui.toast(msg, 2800);
        ui.chatAdd({ sys: true, text: msg });
        break;
      }
      case 'state': applyStateSnapshot(m.state); break;
      case 'log': ui.log(m.html, m.cls); break;
      case 'chat': ui.chatAdd({ from: m.name, color: PLAYER_COLORS_CSS[m.seat], text: m.text }); break;
      case 'say': {
        const p = mirror.players[m.seat];
        ui.chatAdd({ from: p ? p.name : `${tr('common.player')} ${m.seat + 1}`, color: PLAYER_COLORS_CSS[m.seat], text: m.text });
        break;
      }
      case 'wait': {
        if (m.playerId !== mySeat) {
          const p = mirror.players[m.playerId];
          ui.setTurnInfo(tr('online.waitingFor', { v: p ? p.name : tr('online.waitingFor.opponent'), waitLabel: waitLabel(m.kind) }));
        }
        break;
      }
      case 'turnTimer':
      case 'roundTimer': startRoundTimer(m); break;
      case 'firstTurnStart': {
        if (ftHideTimer) { clearTimeout(ftHideTimer); ftHideTimer = null; }
        ftState.round = m.round || 1;
        ftState.contenders = new Set((m.contenders || []).map(Number));
        ftState.rolls = toRollsMap(m.lastRolls);
        const cNames = [...ftState.contenders].map(id => mirror.players[id]?.name || '').filter(Boolean).join(', ');
        ftState.sub = ftState.round > 1
          ? tr('main.firstTurnTieSub', { names: cNames })
          : tr('main.firstTurnSub');
        activeId = -1;
        turnPhase = 'firstTurn';
        restoreOffTurnBaseline();
        ui.setButtons({});
        renderFirstTurn({ activeId: -1 });
        break;
      }
      case 'firstTurnRoll': {
        const pid = Number(m.playerId);
        ftState.rolls.set(pid, { d1: m.d1, d2: m.d2, total: m.total, round: m.round || ftState.round });
        if (m.scores) {
          for (const [k, v] of toRollsMap(m.scores).entries()) ftState.rolls.set(k, v);
        }
        renderFirstTurn({ activeId: -1 });
        break;
      }
      case 'firstTurnTie': {
        const leaders = (m.leaders || []).map(Number);
        const names = leaders.map(id => mirror.players[id]?.name || '').filter(Boolean).join(', ');
        ftState.sub = tr('main.firstTurnTieNotice', { max: m.max, names });
        renderFirstTurn({ activeId: -1 });
        ui.toast(ftState.sub, 2000);
        break;
      }
      case 'firstTurnDone': {
        const order = (m.order || []).map(Number);
        const winner = mirror.players[order[0]];
        const orderText = order.map((id, i) => `${i + 1}. ${mirror.players[id]?.name || ''}`).join(' → ');
        soundManager.play('coin');
        if (winner) {
          ui.setTurnInfo(tr('main.firstTurnWinnerBanner', { winner: winner.name }));
          ui.toast(tr('main.firstTurnWinnerToast', { winner: winner.name }), 2400);
        }
        const finalRolls = m.lastRolls ? toRollsMap(m.lastRolls) : ftState.rolls;
        ui.renderFirstTurnOverlay?.({
          title: tr('main.firstTurnWinnerTitle', { winner: winner?.name || '' }),
          subtitle: tr('main.firstTurnOrderSub', { order: orderText }),
          players: mirror.players,
          activeId: -1,
          rolls: finalRolls,
          winnerId: winner?.id,
          order,
        });
        if (ftHideTimer) clearTimeout(ftHideTimer);
        ftHideTimer = setTimeout(() => {
          ftHideTimer = null;
          ui.hideFirstTurnOverlay?.();
        }, 1500);
        break;
      }
      case 'turnStart': onTurnStart(m); break;
      case 'newRound': {
        if (m.state) applyStateSnapshot(m.state);
        break;
      }
      case 'playerEnded': {
        if (m.state) applyStateSnapshot(m.state);
        const p = mirror.players[m.seat];
        if (p) ui.log(tr('online.endedTurn', { pName: p.name }), 'muted');
        break;
      }
      case 'phase': onPhase(m); break;
      case 'dice': {
        const pid = m.playerId ?? m.player;
        const isMe = pid === mySeat || pid == null;
        if (!isMe) {
          const pl = mirror.players[pid];
          const label = pl?.name || `P${(pid ?? 0) + 1}`;
          const msg = m.d2 === 0
            ? `🎯 ${label}: ${m.d1}`
            : `🎲 ${label}: ${m.d1} + ${m.d2} = ${m.d1 + m.d2}`;
          ui.toast(msg, 1400);
        }
        enqueueFor(pid, () => world.animateDice(m.d1, m.d2, { ...(m.opts || {}), focusCamera: isMe }));
        break;
      }
      case 'move': enqueueFor(m.player, () => world.moveToken(m.player, m.from, m.steps)); break;
      case 'tele': enqueueFor(m.player, () => {
        const pl = mirror.players[m.player];
        const name = m.playerName || pl?.name;
        return world.teleportToken(m.player, m.from, m.to, { playerName: name });
      }); break;
      case 'card': enqueue(() => { soundManager.play('card'); return ui.showCard(m.card, m.deck, m.player !== mySeat); }); break;
      case 'itemCast': enqueue(async () => {
        const pl = mirror.players[m.playerId] || { id: m.playerId, name: m.name || tr('common.player') };
        const mine = m.playerId === mySeat;
        if (!mine) soundManager.play('card');
        await ui.showItemCast?.(pl, m.item, { silent: mine, skipFx: mine });
      }); break;
      case 'holo':
      case 'holoNotice': enqueue(() => ui.showHoloNotice({
        kind: m.kind || 'notice',
        icon: m.icon || '📡',
        title: m.title || tr('online.notice'),
        text: m.text || '',
        auto: m.auto !== false,
        duration: m.duration || 3800,
      })); break;
      case 'ask': {
        // Non-blocking HUD asks (firstTurnRoll / roll / endTurn) arm HUD buttons directly
        if (m.kind === 'firstTurnRoll' || m.kind === 'roll' || m.kind === 'endTurn') {
          onHudAsk(m);
        } else {
          enqueue(() => onAsk(m));
        }
        break;
      }
      case 'tradeResult': enqueue(() => onTradeResult(m)); break;
      case 'over': enqueue(() => onOver(m)); break;
      case 'error': ui.toast(m.msg); break;
      case 'marketRefresh': renderMirror(); if (panelOpen === 'bmarket') renderBlackMarket(); break;
    }
  };

  const tryReconnect = async () => {
    if (over || reconnecting) return;
    reconnecting = true;
    const delays = [1000, 2000, 4000, 8000, 8000];
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (over) { hideReconnectBanner(); reconnecting = false; return; }
      showReconnectBanner(tr('online.disconnectedReconnectingAttempt', { v: attempt + 1, delaysLength: delays.length }));
      await new Promise(r => setTimeout(r, delays[attempt]));
      if (over) { hideReconnectBanner(); reconnecting = false; return; }
      try {
        const sock = await new Promise((res, rej) => {
          const s = new WebSocket(serverUrl || defaultWsUrl());
          const timer = setTimeout(() => {
            try { s.close(); } catch { /* ignore */ }
            rej(new Error('reconnect timeout'));
          }, 8000);
          s.onopen = () => { clearTimeout(timer); res(s); };
          s.onerror = () => { clearTimeout(timer); rej(new Error('reconnect failed')); };
        });
        ws = sock;
        awaitingReconnectBegin = true;
        ws.onmessage = handleMessage;
        ws.onclose = handleClose;
        ws.send(JSON.stringify({ t: 'join', code, name: myName, sessionToken }));
        reconnecting = false;
        return;
      } catch { /* retry next backoff */ }
    }
    hideReconnectBanner();
    reconnecting = false;
    awaitingReconnectBegin = false;
    ui.toast(tr('online.failedToReconnectToServer'), 5000);
    if (!over && typeof ui.confirmAction === 'function') {
      const retry = await ui.confirmAction(
        tr('online.failedToReconnectToServer'),
        tr('online.refreshRoomList'),
        tr('ui.settings.returnToMenu'),
      );
      if (retry) tryReconnect();
      else leaveMatchToMenu();
    }
  };

  const handleClose = () => {
    if (over) return;
    dismissStalePrompt();
    ui.setButtons({});
    setActing(false);
    tryReconnect();
  };

  ws.onmessage = handleMessage;
  ws.onclose = handleClose;

  function onTurnStart(m) {
    if (ftHideTimer) { clearTimeout(ftHideTimer); ftHideTimer = null; }
    ui.hideFirstTurnOverlay?.();
    dismissStalePrompt();
    stopRentMeter();
    pendingRollReq = null;
    pendingEndReq = null;
    rollBoost = false;
    activeId = m.seat ?? m.playerId ?? -1;
    turnPhase = 'turnStart';
    if (m.state) applyStateSnapshot(m.state);
    else renderMirror();
    world.setFollow?.(activeId);
    world.clearHandCards();
    ui.el.itemBar.innerHTML = '';
    setActing(false);
    ui.setButtons({ stock: activeMode.enableStocks !== false });
    closeNonStockPanels();
    const p = mirror.players[activeId];
    ui.setTurnInfo(tr('main.sTurn', { tPlus: '', pName: p ? p.name : '' }));
    if (activeId === mySeat && p) {
      ui.toast(tr('main.sTurn2', { pName: p.name }));
    }
  }

  function onPhase(m) {
    const ph = m.phase || m.name;
    if (ph) turnPhase = ph;
    if (m.playerId != null) {
      activeId = m.playerId;
      world.setFollow?.(activeId);
    }
    const p = mirror.players[activeId];
    if (ph === 'turnStart') {
      ui.setTurnInfo(tr('online.acting2', { v: p ? p.name : '' }));
      if (activeId !== mySeat) {
        restoreOffTurnBaseline();
        closeNonStockPanels();
      }
      ui.renderPlayers(mirror, activeId);
      if (activeMode.enableStamina !== false) updateStaminaBars();
    } else if ((ph === 'waitRoll' || ph === 'jailRoll') && activeId !== mySeat) {
      restoreOffTurnBaseline();
      ui.setTurnInfo(tr('online.rollingClickStocksToSpectate', { v: p ? p.name : tr('online.rollingClickStocksToSpectate.opponent') }));
    } else if (ph === 'endTurn' && activeId !== mySeat) {
      restoreOffTurnBaseline();
      ui.setTurnInfo(tr('online.actingClickStocksToSpectate', { v: p ? p.name : tr('online.actingClickStocksToSpectate.opponent') }));
    }
  }

  function onHudAsk(m) {
    const p = me();
    if (m.kind === 'firstTurnRoll') {
      activeId = mySeat;
      turnPhase = 'firstTurn';
      pendingRollReq = { reqId: m.reqId, kind: 'firstTurnRoll' };
      pendingEndReq = null;
      world.setFollow?.(mySeat);
      renderFirstTurn({ activeId: mySeat });
      ui.setTurnInfo(tr('main.firstTurnHumanPrompt', { pName: p ? p.name : '' }));
      ui.setButtons({ roll: true });
      return;
    }
    if (m.kind === 'roll') {
      if (ftHideTimer) { clearTimeout(ftHideTimer); ftHideTimer = null; }
      ui.hideFirstTurnOverlay?.();
      activeId = mySeat;
      const inJail = !!m.inJail;
      turnPhase = inJail ? 'jailRoll' : 'waitRoll';
      pendingRollReq = { reqId: m.reqId, kind: 'roll', inJail };
      pendingEndReq = null;
      rollBoost = false;
      world.setFollow?.(mySeat);
      stopRentMeter();
      if (activeMode.enableLivingRent !== false && p) {
        stopRentFn = ui.startRentMeter?.({ waived: mirror.hasHousing?.(p) });
      }
      if (inJail) {
        setActing(false);
        world.clearHandCards();
        ui.setButtons({ roll: true, stock: activeMode.enableStocks !== false });
        ui.setTurnInfo(tr('main.rollDoublesToLeaveCustody', { pName: p ? p.name : '' }));
      } else {
        setActing(true);
        ui.setButtons({
          roll: true,
          build: true,
          bank: true,
          trade: true,
          company: true,
          stock: activeMode.enableStocks !== false,
          market: true,
        });
        const livingRentOn = activeMode.enableLivingRent !== false;
        ui.setTurnInfo(livingRentOn
          ? tr('main.rollDiceClickHandCards', { pName: p?.name || '', v: p?.stamina ?? STAMINA_MAX, v2: (p?.money || 0) < ttc(100) ? tr('main.rollDiceClickHandCards.lowCash') : '' })
          : tr('main.rollDiceClickHandCards2', { pName: p?.name || '', v: (p?.money || 0) < ttc(100) ? tr('main.rollDiceClickHandCards2.lowCash') : '' }));
        bindRollHandCards();
      }
      return;
    }
    if (m.kind === 'endTurn') {
      stopRentMeter();
      activeId = mySeat;
      turnPhase = 'endTurn';
      pendingRollReq = null;
      pendingEndReq = { reqId: m.reqId };
      setActing(true);
      ui.setTurnInfo(tr('main.buildStocksInvestDrawClick', { pName: p ? p.name : '' }));
      syncEndTurnControls();
    }
  }

  async function onAsk(m) {
    const me = () => mirror.players[mySeat];
    switch (m.kind) {
      case 'buy': {
        const yes = await ui.promptBuy(me(), m.tileIdx, mirror);
        send({ t: 'resp', reqId: m.reqId, value: yes });
        break;
      }
      case 'auction': {
        const bid = await ui.promptAuction(me(), m.tileIdx, m.minBid, mirror);
        send({ t: 'resp', reqId: m.reqId, value: bid });
        break;
      }
      case 'jail': {
        const choice = await ui.promptJail(me(), { canPay: m.canPay, hasCard: m.hasCard });
        send({ t: 'resp', reqId: m.reqId, value: choice });
        break;
      }
      case 'itemUse': {
        const yes = await ui.promptItemUse(me(), m.item, m.ctx || { rent: m.rent });
        send({ t: 'resp', reqId: m.reqId, value: yes });
        break;
      }
      case 'bankPledge': {
        const yes = await ui.promptBankPledge(me(), { shares: m.shares || 5, loan: m.loan || (5 * SHARE_PLEDGE_LOAN) });
        send({ t: 'resp', reqId: m.reqId, value: !!yes });
        break;
      }
      case 'trade': {
        const accept = await incomingTradeUI(m);
        send({ t: 'tradeResp', reqId: m.reqId, accept });
        break;
      }
    }
  }

  function incomingTradeUI(m) {
    const tiles = mirror.tiles || TILES;
    const t = tiles[m.tileIdx];
    openModal(`
      <h2>🤝 ${tr('online.buyoutOffer')}</h2>
      <div class="modal-body">
        <p>${tr('online.offersToBuyYourMarket', { mFromName: escHtml(m.fromName), tName: escHtml(t.name), money: formatMoney(m.price), money2: formatMoney(t.price) })}</p>
      </div>
      <div class="btn-row">
        <button class="primary" data-a="1">✅ ${tr('online.accept')}</button>
        <button class="danger" data-a="0">❌ ${tr('common.reject')}</button>
      </div>`);
    return new Promise((res) => {
      modalBox().querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
        closeModal();
        res(b.dataset.a === '1');
      });
    });
  }

  /** 发起方收到议价结果（AI 或人类回应） */
  async function onTradeResult(m) {
    if (m.decision === 'counter') {
      const choice = await ui.showTradeResponse(m.name, 'counter', m.counterPrice, m.say || '');
      send({ t: 'tradeResp', reqId: m.reqId, accept: choice === 'accept' });
    } else {
      if (m.decision === 'accept') soundManager.play('trade');
      await ui.showTradeResponse(m.name, m.decision, 0, m.say || '');
    }
  }

  async function onOver(m) {
    over = true;
    clearSavedSession();
    cleanupMatchResources();
    activeId = -1;
    world.setFollow(null);
    ui.setButtons({});
    setActing(false);
    ui.el.itemBar.innerHTML = '';
    ui.setTurnInfo(tr('common.gameOver'));
    soundManager.play('win');
    const winner = mirror.players[m.winnerId];
    await ui.showGameOver(winner, mirror);
    if (onReturnToMenu) onReturnToMenu();
    else location.reload();
  }

  // ================= 第四步：联机操作面板（自建轻量版） =================
  const me = () => mirror.players[mySeat];

  function rerenderPanel() {
    if (panelOpen === 'build') renderBuild();
    else if (panelOpen === 'bank') renderBank();
    else if (panelOpen === 'company') renderCompanyOnline();
    else if (panelOpen === 'cards') renderCards();
    else     if (panelOpen === 'stock') renderStock();
    if (panelOpen === 'bmarket') renderBlackMarket();
    else if (panelOpen === 'invest') renderInvest();
  }

  // ---------- 入股（全屏） ----------
  let investUi = null;
  function openInvest() {
    panelOpen = 'invest';
    import('../ui/investMarket.js').then(({ openInvestMarket }) => {
      investUi?.close?.();
      const canTrade = !!acting;
      const api = openInvestMarket(mirror, me(), () => {}, {
        log: (html, cls) => ui.log(html, cls),
        toast: (m) => ui.toast(m),
      }, canTrade ? {
        invest: (founderId, n = 1, fromFloat = false) =>
          send({ t: 'op', op: 'invest', founderId, n, fromFloat: !!fromFloat }),
      } : {}, { tradeable: canTrade });
      const orig = api.close;
      api.close = () => { orig(); panelOpen = null; investUi = null; };
      investUi = api;
    });
  }
  function renderInvest() {
    investUi?.refresh?.();
  }

  function openCompanyOnline() { panelOpen = 'company'; renderCompanyOnline(); }
  function renderCompanyOnline() {
    const p = me();
    if (!p.company) {
      openCompany();
      return;
    }
    const c = p.company;
    const groups = mirror.groups || INDUSTRIES;
    const ind = groups[c.industry] || { icon: '🏢', name: tr('common.company'), css: '#888' };
    const st = INDUSTRY_STATES[mirror.industry[c.industry] ?? 1];
    const charters = p.items?.charter || 0;
    const held = c.holders?.[mySeat] ?? 0;
    const unit = mirror.companySharePrice?.(p) ?? 0;
    const value = mirror.companyValue?.(p) ?? 0;
    const myRev = mirror.companyRevenue?.(p) ?? 0;
    modal()?.classList.add('company-fs');
    modalBox()?.classList.add('company-wide');
    openModal(`
      <div class="company-fs-shell">
        <header class="company-fs-head co-hero" style="background:
          radial-gradient(ellipse 70% 100% at 100% 0%, ${ind.css}33, transparent 55%),
          linear-gradient(135deg, #152238, #0b1320)">
          <div class="co-hero-top">
            <div class="co-hero-icon" style="border-color:${ind.css}88">${ind.icon}</div>
            <div class="co-hero-meta">
              <h2>🏢 ${escHtml(p.name)} · ${ind.name}
                <span class="co-badge lv">Lv${c.level}/${COMPANY_MAX_LEVEL}</span>
                ${c.ipo ? '<span class="co-badge ipo">IPO</span>' : `<span class="co-badge private">${tr('common.private')}</span>`}
              </h2>
              <div class="co-sub">${ind.name} · ${tr('common.cycle')} ${st.icon}${st.name}
                · ${tr('common.cash')} ${formatMoney(p.money)} · 📜 ${tr('common.charter')} ${charters}</div>
            </div>
          </div>
        </header>
        <div class="company-fs-body">
          <div class="co-panel co-panel-kpis">
            <div class="co-kpi-grid">
              <div class="co-kpi"><div class="k">${tr('common.valuation')}</div><div class="v">${formatMoney(value)}</div></div>
              <div class="co-kpi"><div class="k">${tr('online.priceSh')}</div><div class="v">${formatMoney(unit)}</div></div>
              <div class="co-kpi"><div class="k">${tr('online.turnRevenue')}</div><div class="v">${formatMoney(myRev)}</div></div>
              <div class="co-kpi"><div class="k">${tr('online.heldPledgedFloat')}</div>
                <div class="v soft">${held} / ${c.pledged || 0} / ${c.freeFloat || 0}</div></div>
            </div>
          </div>
          <div class="co-panel co-panel-ops" style="grid-column:1/-1;grid-row:2">
            <h3>${tr('common.operations')}</h3>
            <div class="co-actions">
              <button type="button" class="co-act primary-act" data-up ${mirror.canUpgradeCompany(p) ? '' : 'disabled'}>
                <div class="t">⬆️ ${tr('online.upgrade')}</div><div class="d">${tr('online.requiresCharter')}</div>
              </button>
              <button type="button" class="co-act" data-ipo ${mirror.canIPO(p) ? '' : 'disabled'}>
                <div class="t">📢 IPO</div><div class="d">${c.ipo ? tr('online.ipoListed') : tr('common.launchIpo')}</div>
              </button>
              <button type="button" class="co-act danger-act" data-pledge ${mirror.canPledgeShares(p, 5) ? '' : 'disabled'}>
                <div class="t">🏦 ${tr('online.pledge5Sh')}</div><div class="d">${tr('common.bankLoan')}</div>
              </button>
              <button type="button" class="co-act" data-close>
                <div class="t">${tr('common.close')}</div><div class="d">${tr('online.backToBoard')}</div>
              </button>
            </div>
          </div>
        </div>
        <footer class="company-fs-foot btn-row">
          <button type="button" class="primary" data-close>${tr('common.done')}</button>
        </footer>
      </div>`, { layout: 'wide', kind: 'company' });
    modalBox().querySelector('[data-up]')?.addEventListener('click', () => send({ t: 'op', op: 'upgradeCompany' }));
    modalBox().querySelector('[data-ipo]')?.addEventListener('click', () => send({ t: 'op', op: 'ipo' }));
    modalBox().querySelector('[data-pledge]')?.addEventListener('click', () => send({ t: 'op', op: 'pledge', n: 5 }));
    bindClose();
  }

  // ---------- 股市（全屏 K 线） ----------
  let stockUi = null;
  function openStock(tradeable = false) {
    panelOpen = 'stock';
    import('../ui/stockMarket.js').then(({ openStockMarket }) => {
      stockUi?.close?.();
      const canTrade = !!tradeable && !!acting;
      // 观战：仍传入完整 mirror + 本座位玩家（用于高亮「我的持仓」），只读展示全场
      const api = openStockMarket(mirror, me(), () => {}, {
        log: (html, cls) => ui.log(html, cls),
        toast: (m) => ui.toast(m),
      }, canTrade ? {
        buy: (key, n = 1) => send({ t: 'op', op: 'buyStock', industry: key, n }),
        sell: (key, n = 1) => send({ t: 'op', op: 'sellStock', industry: key, n }),
        openShort: (key, n = 1) => send({ t: 'op', op: 'openShort', industry: key, n }),
        coverShort: (key, n = 1) => send({ t: 'op', op: 'coverShort', industry: key, n }),
      } : {}, { tradeable: canTrade, readOnly: !canTrade });
      const orig = api.close;
      api.close = () => { orig(); panelOpen = null; stockUi = null; };
      stockUi = api;
    });
  }
  function renderStock() {
    stockUi?.refresh?.();
  }

  function bindClose() {
    modalBox().querySelectorAll('[data-close]').forEach((el) => {
      el.onclick = () => {
        modal()?.classList.remove('company-fs');
        modalBox()?.classList.remove('company-wide');
        closeModal();
        panelOpen = null;
      };
    });
  }

  // ---------- Build ----------
  function openBuild() { panelOpen = 'build'; renderBuild(); }
  function renderBuild() {
    const p = me();
    const tiles = mirror.tiles || TILES;
    const groups = mirror.groups || INDUSTRIES;
    const props = mirror.playerProperties(mySeat).filter(i => tiles[i].type === 'property');
    const permits = p.items?.permit || 0;
    let rows = '';
    for (const i of props) {
      const t = tiles[i], h = mirror.houses[i];
      const stars = h >= 5 ? `🏙️ ${tr('common.landmark')}` : '🏬'.repeat(h) + '·'.repeat(4 - h);
      rows += `<div class="build-prop">
        <span class="bp-name">${(groups[t.color]?.icon) || ''}${t.name}</span>
        <span class="bp-houses">${stars}</span>
        <button data-build="${i}" ${mirror.canBuild(p, i) ? '' : 'disabled'}>＋${tr('common.build')} ${formatMoney(t.houseCost)}</button>
        <button data-sell="${i}" ${mirror.canSellHouse(p, i) ? '' : 'disabled'}>－${tr('common.sell')}</button>
      </div>`;
    }
    openModal(`
      <h2>🏠 ${tr('common.buildTowers')} <small style="color:#9ab">${tr('common.cash')} ${formatMoney(p.money)} · 🏗️ ${tr('online.permit')} ${permits} · ${tr('online.n1PerLevel')}</small></h2>
      <div class="modal-body">
        ${permits < 1 ? `<p style="color:#e67e22">${tr('online.noBuildPermitAvailable')}</p>` : ''}
        ${rows || `<p class="muted">${tr('online.youDoNotOwnAny')}</p>`}
      </div>
      <div class="btn-row"><button class="primary" data-close>${tr('common.done')}</button></div>`);
    modalBox().querySelectorAll('[data-build]').forEach(b => b.onclick = () => send({ t: 'op', op: 'build', tileIdx: +b.dataset.build }));
    modalBox().querySelectorAll('[data-sell]').forEach(b => b.onclick = () => send({ t: 'op', op: 'sellHouse', tileIdx: +b.dataset.sell }));
    bindClose();
  }

  // ---------- Bank ----------
  function openBank() { panelOpen = 'bank'; renderBank(); }
  function renderBank() {
    const p = me();
    const tiles = mirror.tiles || TILES;
    const groups = mirror.groups || INDUSTRIES;
    const limit = mirror.creditLimit(p);
    const avail = limit - p.debt;
    let rows = '';
    for (const i of mirror.playerProperties(mySeat)) {
      const t = tiles[i];
      const mort = mirror.isMortgaged(i);
      rows += `<div class="panel-row">
        <span class="grow">${t.type === 'property' ? (groups[t.color]?.icon || '') : ''}${t.name}
          ${mirror.houses[i] > 0 ? `<span class="tag">${tr('online.lv', { mirrorHouses: mirror.houses[i] })}</span>` : ''}
          ${mort ? `<span class="mort-flag">${tr('common.mortgaged')}</span>` : ''}</span>
        ${mort
          ? `<button data-unmort="${i}" ${mirror.canUnmortgage(p, i) ? '' : 'disabled'}>${tr('online.redeem')} ${formatMoney(mirror.unmortgageCost(i))}</button>`
          : `<button data-mort="${i}" ${mirror.canMortgage(p, i) ? '' : 'disabled'}>${tr('common.mortgage')} +${formatMoney(mirror.mortgageValue(i))}</button>`}
      </div>`;
    }
    openModal(`
      <h2>🏦 ${tr('common.empireBank')}</h2>
      <div class="modal-body">
        <div class="panel-section">
          <h3>💰 ${tr('common.credit')} <small class="muted">${tr('online.n5InterestPerTurn')}</small></h3>
          <div class="panel-row"><span class="grow">${tr('common.cash')} <b style="color:var(--gold)">${formatMoney(p.money)}</b>  ${tr('common.debt')} <b class="debt">${formatMoney(p.debt)}</b></span></div>
          <div class="panel-row"><span class="grow">${tr('common.creditLimit')} ${formatMoney(limit)}, ${tr('online.avail')} <b>${formatMoney(avail)}</b></span></div>
          <div class="panel-row"><span>${tr('common.borrow')}</span>
            ${[ttc(100), ttc(300), ttc(500)].map(v => `<button data-borrow="${v}" ${mirror.canBorrow(p, v) ? '' : 'disabled'}>+${formatMoney(v)}</button>`).join('')}
          </div>
          <div class="panel-row"><span>${tr('common.repay')}</span>
            ${[ttc(100), ttc(500)].map(v => `<button data-repay="${v}" ${p.debt > 0 && p.money > 0 ? '' : 'disabled'}>-${formatMoney(v)}</button>`).join('')}
            <button data-repay="all" ${p.debt > 0 && p.money > 0 ? '' : 'disabled'}>${tr('common.payAll')}</button>
          </div>
        </div>
        <div class="panel-section">
          <h3>🏢 ${tr('common.propertyMortgage')}</h3>
          ${rows || `<p class="muted">${tr('online.noPropertiesOwned')}</p>`}
        </div>
      </div>
      <div class="btn-row"><button class="primary" data-close>${tr('common.close')}</button></div>`);
    modalBox().querySelectorAll('[data-borrow]').forEach(b => b.onclick = () => send({ t: 'op', op: 'borrow', amount: +b.dataset.borrow }));
    modalBox().querySelectorAll('[data-repay]').forEach(b => b.onclick = () => {
      const v = b.dataset.repay === 'all' ? me().debt : +b.dataset.repay;
      send({ t: 'op', op: 'repay', amount: v });
    });
    modalBox().querySelectorAll('[data-mort]').forEach(b => b.onclick = () => send({ t: 'op', op: 'mortgage', tileIdx: +b.dataset.mort }));
    modalBox().querySelectorAll('[data-unmort]').forEach(b => b.onclick = () => send({ t: 'op', op: 'unmortgage', tileIdx: +b.dataset.unmort }));
    bindClose();
  }

  // ---------- Company ----------
  function openCompany() { panelOpen = 'company'; renderCompany(); }
  function renderCompany() {
    const p = me();
    const charters = p.items?.charter || 0;
    modal()?.classList.add('company-fs');
    modalBox()?.classList.add('company-wide');
    if (!p.company) {
      const groups = mirror.groups || INDUSTRIES;
      const canFound = mirror.canFoundCompany(p);
      const cards = Object.entries(groups)
        .filter(([k]) => k !== 'railroad' && k !== 'utility')
        .map(([k, ind]) => {
          const st = INDUSTRY_STATES[mirror.industry[k] ?? 1] || INDUSTRY_STATES[1];
          return `<button type="button" class="co-found-card" data-ind="${k}" ${canFound ? '' : 'disabled'}
            style="border-color:${ind.css}44;--ind:${ind.css}">
            <div class="fi">${ind.icon}</div>
            <div class="fn">${ind.name}</div>
            <div class="fs">${tr('common.cycle')} ${st.icon}${st.name} · ×${st.mult}</div>
            <div class="fm"><span>${tr('common.selectSector')}</span></div>
          </button>`;
        }).join('');
      openModal(`
        <div class="company-fs-shell">
          <header class="company-fs-head co-hero" style="background:linear-gradient(135deg,#1a2a44,#0c1524)">
            <div class="co-hero-top">
              <div class="co-hero-icon">🏢</div>
              <div class="co-hero-meta">
                <h2>${tr('common.foundYourCompany')}</h2>
                <div class="co-sub">${tr('common.registration')} <b style="color:var(--gold)">${formatMoney(COMPANY_FOUND_COST)}</b>
                  · 📜 ${tr('common.charter')} ${charters} · ${tr('common.cash')} ${formatMoney(p.money)}</div>
                ${charters < 1 ? `<div class="co-sub" style="color:#e67e22;margin-top:6px">${tr('online.noCompanyCharterAvailable')}</div>` : ''}
              </div>
            </div>
          </header>
          <div class="company-fs-body co-found-layout">
            <div class="co-panel co-panel-span">
              <h3>${tr('online.chooseSector')}</h3>
              <div class="co-found-grid">${cards}</div>
            </div>
          </div>
          <footer class="company-fs-foot btn-row">
            <button type="button" data-close>${tr('common.maybeLater')}</button>
          </footer>
        </div>`, { layout: 'wide', kind: 'company' });
      modalBox().querySelectorAll('[data-ind]').forEach(b => {
        b.onclick = () => send({ t: 'op', op: 'foundCompany', industry: b.dataset.ind });
      });
      bindClose();
      return;
    }
    renderCompanyOnline();
  }

  // ---------- Active Cards ----------
  function openCards() { panelOpen = 'cards'; renderCards(); }
  function renderCards() {
    const p = me();
    const rows = ACTIVE_CARD_KEYS
      .filter((k) => (p.items[k] || 0) > 0)
      .map((k) => {
        const c = ITEMS[k] || { icon: '🃏', name: k, desc: '' };
        // Same availability rules as the server: a card that would do nothing is shown greyed with the reason.
        const why = mirror.itemBlockReason?.(p, k);
        return `<div class="panel-row${why ? ' is-locked' : ''}">
          <span class="grow">${c.icon} ${c.name} ×${p.items[k]} <small class="muted">${c.desc}</small>${why ? `<br><small class="card-block-reason">⛔ ${tr(why)}</small>` : ''}</span>
          <button data-card="${k}" ${why ? 'disabled' : ''}>${tr('online.use')}</button>
        </div>`;
      }).join('');
    openModal(`
      <h2>🃏 ${tr('online.itemCards')} <small style="color:#9ab">${tr('online.usableOnYourTurn')}</small></h2>
      <div class="modal-body">${rows || `<p class="muted">${tr('online.noActiveCardsAvailableLoaded')}</p>`}</div>
      <div class="btn-row"><button class="primary" data-close>${tr('common.close')}</button></div>`);
    modalBox().querySelectorAll('[data-card]').forEach(b => b.onclick = () => useCard(b.dataset.card));
    bindClose();
  }

  function openBlackMarketOnline() { panelOpen = 'bmarket'; renderBlackMarket(); }
  function renderBlackMarket() {
    if (!mirror) return;
    const panel = document.getElementById('black-market');
    const body = document.getElementById('black-market-body');
    const closeBtn = panel?.querySelector('.black-market-close');
    if (!panel || !body) return;
    panel.classList.remove('hidden');

    const closePanel = () => {
      panel.classList.add('hidden');
      panelOpen = null;
      if (closeBtn) closeBtn.onclick = null;
      detachBlackMarketEsc();
    };
    if (closeBtn) closeBtn.onclick = closePanel;
    // Esc 键关闭
    detachBlackMarketEsc();
    blackMarketEscHandler = (e) => { if (e.key === 'Escape') closePanel(); };
    window.addEventListener('keydown', blackMarketEscHandler);

    const p = me();
    const market = mirror.blackMarket || [];
    const total = mirror.countItems?.(p) || 0;
    const room = Math.max(0, HAND_CAP - total);
    const myListings = market.filter(e => e.sellerId === mySeat);
    const otherListings = market.filter(e => e.sellerId !== mySeat);
    const pending = p.pendingListings || [];

    const row = (e, isMine) => {
      const seller = mirror.players[e.sellerId] || { name: '???' };
      const meta = ITEMS[e.item] || { icon: '🃏', name: e.item };
      const canBuy = !isMine && room > 0 && p.money >= e.price;
      return `<div class="panel-row bm-card">
        <span class="grow bm-item-text">${meta.icon} <b>${escHtml(meta.name)}</b> · ${escHtml(seller.name)} · <b class="bm-price">${formatMoney(e.price)}</b></span>
        ${isMine
          ? `<button type="button" class="bm-unlist-btn" data-bm="unlist" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${tr('common.unlist')}</button>`
          : `<button type="button" class="bm-buy-btn" data-bm="buy" data-id="${e.id}" ${canBuy ? '' : 'disabled'}>${tr('common.buy')}</button>`}
      </div>`;
    };

    const handEntries = Object.entries(p.items || {}).filter(([, n]) => n > 0);
    const sellRows = handEntries.length
      ? handEntries.map(([item, n]) => {
        const meta = ITEMS[item] || { icon: '🃏', name: item };
        const base = (ITEM_MARKET_BASE || {})[item] || ttc(10);
        return `<div class="panel-row bm-card">
          <span class="grow bm-item-text">${meta.icon} <b>${escHtml(meta.name)}</b>${n > 1 ? ` <span class="tag">×${n}</span>` : ''} · <span class="bm-ref">${tr('common.ref')} ${formatMoney(base)}</span></span>
          <div class="bm-btn-group">
            <button type="button" class="bm-price-btn" data-bm="sell" data-item="${item}" data-val="${Math.round(base * 0.5)}">½</button>
            <button type="button" class="bm-price-btn" data-bm="sell" data-item="${item}" data-val="${base}">1×</button>
            <button type="button" class="bm-price-btn" data-bm="sell" data-item="${item}" data-val="${Math.round(base * 2)}">2×</button>
          </div>
        </div>`;
      }).join('')
      : `<p class="muted">${tr('ui.blackMarket.noHandCardsToSell')}</p>`;

    const pendingRows = pending.length
      ? pending.map((item, idx) => {
        const meta = ITEMS[item] || { icon: '🃏', name: item };
        const base = (ITEM_MARKET_BASE || {})[item] || ttc(10);
        return `<div class="panel-row bm-card">
          <span class="grow bm-item-text">📦 ${tr('common.price')}: ${meta.icon} <b>${escHtml(meta.name)}</b> · <span class="bm-ref">${tr('common.ref')} ${formatMoney(base)}</span></span>
          <div class="bm-btn-group">
            <button type="button" class="bm-price-btn" data-bm="price" data-idx="${idx}" data-item="${item}" data-val="${Math.round(base * 0.5)}">½</button>
            <button type="button" class="bm-price-btn" data-bm="price" data-idx="${idx}" data-item="${item}" data-val="${base}">1×</button>
            <button type="button" class="bm-price-btn" data-bm="price" data-idx="${idx}" data-item="${item}" data-val="${Math.round(base * 2)}">2×</button>
          </div>
        </div>`;
      }).join('')
      : '';

    body.innerHTML = `
      <div class="bm-section">
        <div class="bm-info">${tr('common.hand')} <b style="color:var(--gold)">${total}</b>/${HAND_CAP} · ${tr('online.canBuy')} <b style="color:#6dff9a">${room}</b></div>
        ${room <= 0 ? `<div class="bm-warn">${tr('common.handIsFullCannotBuy')}</div>` : ''}
      </div>
      ${pending.length
        ? `<div class="bm-section">
          <h3 class="bm-sec-title gold">📦 ${tr('common.pendingPricing', { pendingLength: pending.length })}</h3>
          ${pendingRows}
        </div>`
        : ''}
      <div class="bm-section">
        <h3 class="bm-sec-title green">🛒 ${tr('common.forSale', { otherListingsLength: otherListings.length })}</h3>
        ${otherListings.length ? otherListings.map(e => row(e, false)).join('') : `<p class="muted">${tr('common.noListingsFromOtherPlayers')}</p>`}
      </div>
      <div class="bm-section">
        <h3 class="bm-sec-title blue">🏷️ ${tr('common.myListings', { myListingsLength: myListings.length })}</h3>
        ${myListings.length ? myListings.map(e => row(e, true)).join('') : `<p class="muted">${tr('common.youHaveNoActiveListings')}</p>`}
      </div>
      <div class="bm-section">
        <h3 class="bm-sec-title gold">💼 ${tr('ui.blackMarket.sellFromHand')}</h3>
        ${sellRows}
      </div>`;

    body.querySelectorAll('[data-bm="sell"]').forEach(b => {
      b.onclick = () => { send({ t: 'op', op: 'listHandCard', item: b.dataset.item, price: +b.dataset.val }); };
    });
    body.querySelectorAll('[data-bm="buy"]').forEach(b => {
      b.onclick = () => { send({ t: 'op', op: 'buyCard', listingId: +b.dataset.id }); };
    });
    body.querySelectorAll('[data-bm="unlist"]').forEach(b => {
      b.onclick = () => { send({ t: 'op', op: 'unlistCard', listingId: +b.dataset.id }); };
    });
    body.querySelectorAll('[data-bm="price"]').forEach(b => {
      b.onclick = () => { send({ t: 'op', op: 'listCard', item: b.dataset.item, price: +b.dataset.val }); };
    });
  }

  /** Card target selection flow */
  function useCard(item) {
    const p = me();
    const tiles = mirror.tiles || TILES;
    const groups = mirror.groups || INDUSTRIES;
    const back = () => renderCards();
    const why = mirror.itemBlockReason?.(p, item);
    if (why) { ui.toast(tr(why)); return; }
    if (item === 'equalize') {
      send({ t: 'op', op: 'playCard', item: 'equalize' });
      return;
    }
    if (item === 'rob' || item === 'hibernate') {
      const targets = mirror.cardTargetPlayers(p, item);
      pickRow(tr('online.chooseTargetPlayer'), targets.map(q => ({
        label: `${escHtml(q.name)} (${tr('common.cash')} ${formatMoney(q.money)})`,
        cb: () => send({ t: 'op', op: 'playCard', item, targetId: q.id }),
      })), back);
      return;
    }
    if (item === 'demolish') {
      const targetIds = mirror.cardTargetTiles(p, 'demolish');
      if (!targetIds.length) { ui.toast(tr('common.noBuildingsToDemolish')); return; }
      closeModal();
      (async () => {
        const tileIdx = await ui.pickTileOnMap(world, {
          title: `💥 ${ITEMS.demolish.name}: ${tr('ui.pickers.clickHighlightedTileOnMap')}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: targetIds,
          color: 0xff5a5a,
        });
        if (tileIdx == null) return;
        const ok = await ui.confirmDemolish(mirror, tileIdx);
        if (ok) send({ t: 'op', op: 'playCard', item: 'demolish', tileIdx });
      })();
      return;
    }
    if (item === 'swap') {
      const tradable = (pid) => mirror.playerProperties(pid).filter(i => mirror.houses[i] === 0 && !mirror.isMortgaged(i));
      const mine = tradable(mySeat);
      if (!mine.length) { ui.toast(tr('online.youHaveNoSwappableProperty')); return; }
      const rivalTiles = mirror.players
        .filter(q => q.id !== mySeat && !q.bankrupt)
        .flatMap(q => tradable(q.id));
      if (!rivalTiles.length) { ui.toast(tr('online.noRivalHasSwappableProperty')); return; }
      closeModal();
      (async () => {
        const myTile = await ui.pickTileOnMap(world, {
          title: `🔀 ${tr('ui.pickers.swapStep1Title')}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: mine,
          color: 0x4ade80,
        });
        if (myTile == null) return;
        const theirTile = await ui.pickTileOnMap(world, {
          title: `🔀 ${tr('ui.pickers.swapStep2Title', { tileName: tiles[myTile]?.name || '' })}`,
          sub: tr('ui.pickers.mapPickHint'),
          tileIndices: rivalTiles,
          color: 0xfacc15,
        });
        if (theirTile != null) send({ t: 'op', op: 'playCard', item: 'swap', myTile, targetTile: theirTile });
      })();
      return;
    }
    if (item === 'intel') {
      const keys = mirror.stockGroups || STOCK_INDUSTRIES;
      pickRow(tr('common.newsDirection'), [
        { label: tr('online.bullishNews'), cb: () => {
          pickRow(tr('online.chooseSector2'), keys.filter(k => groups[k]).map(k => ({
            label: `${groups[k].icon} ${groups[k].name}`,
            cb: () => send({ t: 'op', op: 'intel', industry: k, mode: 'up' }),
          })), back);
        }},
        { label: tr('online.bearishNews'), cb: () => {
          pickRow(tr('online.chooseSector2'), keys.filter(k => groups[k]).map(k => ({
            label: `${groups[k].icon} ${groups[k].name}`,
            cb: () => send({ t: 'op', op: 'intel', industry: k, mode: 'down' }),
          })), back);
        }},
      ], back);
      return;
    }
    if (item === 'audit' || item === 'freeze') {
      const targets = mirror.cardTargetPlayers(p, item);
      pickRow(tr('online.chooseTargetPlayer'), targets.map(q => ({
        label: `${escHtml(q.name)} (${tr('common.cash')} ${formatMoney(q.money)})`,
        cb: () => send({ t: 'op', op: 'playCard', item, targetId: q.id }),
      })), back);
      return;
    }
    if (item === 'poach') {
      const targets = mirror.cardTargetPlayers(p, 'poach');
      if (!targets.length) { ui.toast(tr('online.noRivalHoldsAnyItem')); return; }
      pickRow(tr('online.chooseTargetPlayer'), targets.map(q => ({
        label: `${escHtml(q.name)}`,
        cb: () => send({ t: 'op', op: 'playCard', item, targetId: q.id }),
      })), back);
      return;
    }
    if (item === 'warp') {
      const mine = mirror.playerProperties(mySeat);
      if (!mine.length) { ui.toast(tr('online.youOwnNoProperties')); return; }
      closeModal();
      ui.pickTileOnMap(world, {
        title: `🌀 ${ITEMS.warp.name}: ${tr('ui.pickers.clickHighlightedTileOnMap')}`,
        sub: tr('ui.pickers.mapPickHint'),
        tileIndices: mine,
        color: 0x38bdf8,
      }).then((tileIdx) => {
        if (tileIdx != null) send({ t: 'op', op: 'playCard', item: 'warp', tileIdx });
      });
      return;
    }
    send({ t: 'op', op: 'playCard', item });
  }

  function pickRow(title, options, onBack) {
    openModal(`
      <h2>${title}</h2>
      <div class="modal-body">
        ${options.map((o, idx) => `<div class="panel-row"><span class="grow">${o.label}</span><button data-pick="${idx}">${tr('online.pick')}</button></div>`).join('')}
      </div>
      <div class="btn-row"><button data-back>${tr('online.back')}</button></div>`);
    modalBox().querySelectorAll('[data-pick]').forEach(b => b.onclick = () => options[+b.dataset.pick].cb());
    modalBox().querySelector('[data-back]').onclick = onBack;
  }
}

// ================= Connect + Lobby Flow =================
function connectAndLobby(ui, opts = {}) {
  const {
    perfOverlay = null,
    autoRejoin = false,
    onOpenSettings = null,
    onNavChange = null,
    registerBackHandler = null,
  } = opts;

  return new Promise((resolve) => {
    let ws = null;
    let settled = false;
    let connecting = false;
    let listSock = null;
    let view = 'connect'; // 'connect' | 'lobby'
    let lastLobbyMsg = null;
    let editingName = false;
    let lobbyPingTimer = null;
    let intentionalClose = false;

    const stopLobbyPing = () => {
      if (lobbyPingTimer) { clearInterval(lobbyPingTimer); lobbyPingTimer = null; }
      perfOverlay?.setContext({ inGame: false, online: false });
    };

    const urlRoom = (() => {
      try {
        const r = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() || '';
        return /^[A-Z0-9]{4}$/.test(r) ? r : '';
      } catch {
        return '';
      }
    })();
    const savedSess = loadSavedSession();
    const profile = getSettings();
    const defaultNick = profile.profileName || savedSess?.name || `${tr('common.player')}${Math.floor(Math.random() * 900 + 100)}`;
    const sess = {
      code: urlRoom || savedSess?.code || '',
      mySeat: savedSess?.seat ?? -1,
      myName: defaultNick,
      isHost: false,
      sessionToken: savedSess?.sessionToken || '',
      tokenCode: savedSess?.code || '',
      savedUrl: savedSess?.url || defaultWsUrl(),
      savedName: defaultNick,
      savedCode: urlRoom || savedSess?.code || '',
    };

    const cleanup = () => {
      stopLobbyPing();
      try { listSock?.close(); } catch { /* ignore */ }
      listSock = null;
      unsubLang?.();
      registerBackHandler?.(null);
    };

    const returnToStart = () => {
      if (settled) return;
      settled = true;
      intentionalClose = true;
      cleanup();
      try { ws?.close(); } catch { /* ignore */ }
      closeOverlay();
      resolve(null);
    };

    const leaveLobby = () => {
      if (settled) return;
      intentionalClose = true;
      clearSavedSession();
      sess.sessionToken = '';
      sess.tokenCode = '';
      stopLobbyPing();
      editingName = false;
      lastLobbyMsg = null;
      try { ws?.close(); } catch { /* ignore */ }
      ws = null;
      renderConnect();
    };

    const unsubLang = onLangChange(() => {
      if (settled) return;
      if (view === 'connect') {
        const u = $('#ol-url')?.value;
        const n = $('#ol-name')?.value;
        const c = $('#ol-code')?.value;
        if (u != null) sess.savedUrl = u;
        if (n != null) sess.savedName = n;
        if (c != null) sess.savedCode = c;
        renderConnect();
      } else if (view === 'lobby' && lastLobbyMsg) {
        renderLobby(lastLobbyMsg);
      }
    });

    const fail = (msg) => {
      if (settled) return;
      stopLobbyPing();
      ui.toast(msg);
      intentionalClose = true;
      try { ws?.close(); } catch { /* ignore */ }
      ws = null;
      renderConnect();
    };

    // ---------- Connect Screen ----------
    function renderConnect() {
      view = 'connect';
      onNavChange?.('online-connect');
      registerBackHandler?.(() => {
        if (ui.modalOpen) {
          document.querySelector('#modal-box [data-close]')?.click();
          return;
        }
        returnToStart();
      });
      const hasInvite = !!urlRoom;
      const activeSaved = loadSavedSession();
      const canQuickRejoin = !!(activeSaved?.code && !hasInvite);
      const el = showOverlay(`
        <div class="ol-topbar">
          <button type="button" class="ol-back-btn" id="ol-back">← ${tr('common.back')}</button>
          <button type="button" class="ol-gear-btn" id="ol-settings" title="${escHtml(tr('ui.settings.title'))}">⚙️</button>
        </div>
        <h1>🌐 ${tr('online.onlineMultiplayer')}</h1>
        ${hasInvite ? `<div style="margin:-6px 0 12px;padding:8px 12px;border-radius:8px;background:rgba(240,199,94,.14);border:1px solid rgba(240,199,94,.4);color:#f0c75e;font-size:13px;text-align:center;">
          🎟️ ${tr('online.invitedToRoomClickJoin', { urlRoom })}
        </div>` : ''}
        ${canQuickRejoin ? `<button type="button" class="ol-btn primary" id="ol-rejoin" style="margin:0 0 12px;">
          🔄 ${escHtml(tr('online.rejoinRoom', { code: activeSaved.code }))}
        </button>` : ''}
        <div class="ol-field"><label>${tr('online.yourNickname')}</label>
          <input id="ol-name" maxlength="12" value="${escHtml(sess.savedName)}" /></div>
        <div class="ol-row" style="margin-top:10px;">
          <input id="ol-code" maxlength="4" value="${escHtml(sess.savedCode)}" placeholder="${escHtml(tr('online.roomCode'))}" style="flex:1;padding:11px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.07);color:#fff;text-transform:uppercase;text-align:center;letter-spacing:3px;font-weight:bold;" />
          <button class="ol-btn${hasInvite ? ' primary' : ''}" id="ol-join" style="flex:2;margin-top:0;">${tr('online.joinRoom')}</button>
        </div>
        <button class="ol-btn${(hasInvite || canQuickRejoin) ? '' : ' primary'}" id="ol-create">${tr('online.createNewRoom28p')}</button>
        <details style="margin-top:10px;font-size:12px;color:#8fa0bd;">
          <summary style="cursor:pointer;user-select:none;">⚙️ ${tr('online.customServerUrlAutoDetected')}</summary>
          <div class="ol-field" style="margin-top:8px;margin-bottom:4px;">
            <input id="ol-url" value="${escHtml(sess.savedUrl)}" />
          </div>
        </details>
        <div id="ol-room-list" style="margin-top:12px;max-height:160px;overflow-y:auto"></div>
        <button class="ol-btn" id="ol-refresh" style="margin-top:8px;width:100%;">🔄 ${tr('online.refreshRoomList')}</button>
        <p class="ol-hint">${tr('online.n4CharRoomCodeSupports')}</p>`);
      el.querySelector('#ol-back').onclick = () => returnToStart();
      el.querySelector('#ol-settings').onclick = () => onOpenSettings?.({ isOnline: true, inGame: false });
      el.querySelector('#ol-create').onclick = () => doConnect('create');
      el.querySelector('#ol-join').onclick = () => doConnect('join');
      const rejoinBtn = el.querySelector('#ol-rejoin');
      if (rejoinBtn && activeSaved) {
        rejoinBtn.onclick = () => {
          const inp = $('#ol-code');
          if (inp) inp.value = activeSaved.code;
          const nInp = $('#ol-name');
          if (nInp && activeSaved.name) nInp.value = activeSaved.name;
          sess.savedCode = activeSaved.code;
          sess.sessionToken = activeSaved.sessionToken || '';
          sess.tokenCode = activeSaved.code;
          doConnect('join');
        };
      }

      const doListRooms = () => {
        const url = ($('#ol-url')?.value || sess.savedUrl || defaultWsUrl()).trim();
        try { listSock?.close(); } catch { /* ignore */ }
        let sock;
        try { sock = new WebSocket(url); } catch { return; }
        listSock = sock;
        const timer = setTimeout(() => {
          try { sock.close(); } catch { /* ignore */ }
        }, 6000);
        const done = () => {
          clearTimeout(timer);
          if (listSock === sock) listSock = null;
        };
        sock.onopen = () => sock.send(JSON.stringify({ t: 'listRooms' }));
        sock.onmessage = (ev) => {
          done();
          try {
            const data = JSON.parse(ev.data);
            if (data.t === 'roomList') {
              const listEl = $('#ol-room-list');
              if (!listEl) return;
              if (data.list.length) {
                listEl.innerHTML = data.list.map(r => `
                  <div class="ol-room-row" data-room-code="${r.code}" style="padding:6px 8px;margin:4px 0;border-radius:6px;background:rgba(255,255,255,0.05);cursor:pointer">
                    <span style="color:var(--gold)">🏠 ${r.code}</span>
                    <span style="margin-left:8px;color:#9ab">${escHtml(r.name)} · ${tr('online.pSeats', { rHumans: r.humans, rSeats: r.seats })}</span>
                  </div>`).join('');
                listEl.querySelectorAll('[data-room-code]').forEach(row => {
                  row.onclick = () => {
                    const rc = row.dataset.roomCode;
                    const inp = $('#ol-code');
                    if (inp) inp.value = rc;
                    sess.savedCode = rc;
                    ui.toast(tr('online.filledRoomCode', { rc }));
                  };
                });
              } else {
                listEl.innerHTML = `<p class="ol-hint">${tr('online.noOpenRoomsYetCreate')}</p>`;
              }
            }
          } catch {}
          sock.close();
        };
        sock.onerror = () => {
          done();
          try { sock.close(); } catch { /* ignore */ }
          const listEl = $('#ol-room-list');
          if (listEl) listEl.innerHTML = `<p class="ol-hint" style="color:#e67e22">${tr('online.cannotConnectToServerTo')}</p>`;
        };
        sock.onclose = done;
      };
      el.querySelector('#ol-refresh').onclick = () => doListRooms();
      doListRooms();
    }

    async function doConnect(mode) {
      if (connecting) return;
      const url = ($('#ol-url')?.value || sess.savedUrl || defaultWsUrl()).trim();
      const name = $('#ol-name').value.trim() || tr('common.player');
      const code = $('#ol-code')?.value.trim().toUpperCase() || '';
      sess.savedUrl = url;
      sess.savedName = name;
      sess.savedCode = code;
      if (mode === 'join' && code.length !== 4) { ui.toast(tr('online.pleaseEnterA4Character')); return; }
      sess.myName = name;
      setSetting('profileName', name.slice(0, 12));
      connecting = true;
      const createBtn = $('#ol-create');
      const joinBtn = $('#ol-join');
      if (createBtn) createBtn.disabled = true;
      if (joinBtn) joinBtn.disabled = true;
      intentionalClose = false;
      try {
        ws = await new Promise((res, rej) => {
          const s = new WebSocket(url);
          const timer = setTimeout(() => {
            try { s.close(); } catch { /* ignore */ }
            rej(new Error(tr('online.cannotConnectToServer')));
          }, 8000);
          s.onopen = () => { clearTimeout(timer); res(s); };
          s.onerror = () => { clearTimeout(timer); rej(new Error(tr('online.cannotConnectToServer'))); };
        });
      } catch {
        connecting = false;
        return fail(tr('online.cannotConnectToServerCheck'));
      }
      connecting = false;
      ws.onmessage = onLobbyMsg;
      ws.onclose = () => {
        if (!settled && !intentionalClose) fail(tr('online.connectionLost'));
      };
      const preferredToken = getSettings().profileToken ?? 0;
      const latestSaved = loadSavedSession();
      const matchingToken = (sess.sessionToken && sess.tokenCode === code)
        ? sess.sessionToken
        : (latestSaved?.code === code ? latestSaved.sessionToken : undefined);
      const payload = mode === 'create'
        ? { t: 'create', name, tokenIdx: preferredToken }
        : { t: 'join', code, name, tokenIdx: preferredToken, sessionToken: matchingToken || undefined };
      ws.send(JSON.stringify(payload));
    }

    // ---------- Lobby ----------
    function onLobbyMsg(ev) {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'pong') {
        if (m.ts) perfOverlay?.setPing(performance.now() - Number(m.ts));
        return;
      }
      if (m.t === 'room' || m.t === 'joined') {
        sess.code = m.code || sess.code;
        sess.mySeat = m.seat ?? sess.mySeat;
        sess.isHost = !!m.host;
        if (m.sessionToken) {
          sess.sessionToken = m.sessionToken;
          sess.tokenCode = sess.code;
        }
        saveActiveSession({
          code: sess.code,
          name: sess.myName,
          sessionToken: sess.sessionToken,
          seat: sess.mySeat,
          url: sess.savedUrl,
        });
        // Start lobby RTT measurement
        perfOverlay?.setContext({ inGame: false, online: true });
        if (!lobbyPingTimer) {
          const sendPing = () => {
            if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping', ts: performance.now() }));
          };
          sendPing();
          lobbyPingTimer = setInterval(sendPing, 3000);
        }
      } else if (m.t === 'hostChanged') {
        sess.isHost = m.host === sess.mySeat;
        const hostName = m.hostName || lastLobbyMsg?.players?.find(p => p.seat === m.host)?.name || `#${(m.host ?? 0) + 1}`;
        ui.toast(tr('online.hostChanged', { hostName }), 2800);
        if (lastLobbyMsg) {
          lastLobbyMsg.host = m.host;
          if (view === 'lobby') renderLobby(lastLobbyMsg);
        }
      } else if (m.t === 'lobby') {
        lastLobbyMsg = m;
        const me = m.players?.find(p => p.seat === sess.mySeat);
        if (me?.name) {
          sess.myName = me.name;
          sess.savedName = me.name;
        }
        renderLobby(m);
      } else if (m.t === 'kicked') {
        clearSavedSession();
        fail(m.msg || tr('server.protocol.youWereRemovedFromThe'));
      } else if (m.t === 'error') {
        ui.toast(m.msg);
        if (view !== 'lobby') {
          intentionalClose = true;
          try { ws?.close(); } catch { /* ignore */ }
          ws = null;
          renderConnect();
        }
      } else if (m.t === 'begin') {
        settled = true;
        if (m.sessionToken) {
          sess.sessionToken = m.sessionToken;
          sess.tokenCode = sess.code;
        }
        saveActiveSession({
          code: sess.code,
          name: sess.myName,
          sessionToken: sess.sessionToken,
          seat: m.yourSeat ?? sess.mySeat,
          url: sess.savedUrl,
        });
        if (lobbyPingTimer) { clearInterval(lobbyPingTimer); lobbyPingTimer = null; }
        unsubLang?.();
        registerBackHandler?.(null);
        resolve({
          ws,
          url: sess.savedUrl,
          code: sess.code,
          mySeat: m.yourSeat,
          myName: sess.myName,
          sessionToken: sess.sessionToken,
          begin: m,
        });
      }
    }

    function renderLobby(m) {
      const firstEnter = view !== 'lobby';
      view = 'lobby';
      if (firstEnter) onNavChange?.('online-lobby');
      registerBackHandler?.(() => {
        if (ui.modalOpen) {
          document.querySelector('#modal-box [data-close]')?.click();
          return;
        }
        leaveLobby();
      });

      sess.isHost = m.host === sess.mySeat;
      const curMapId = m.mapId || DEFAULT_MAP_ID;
      const curModeId = m.mode || 'party';
      const curMap = getMap(curMapId);
      const curMode = getGameMode(curModeId);
      const inviteUrl = `${location.origin}${location.pathname}?room=${m.code}`;
      const myPlayer = m.players.find(p => p.seat === sess.mySeat);
      const amReady = !!myPlayer?.ready;
      const myTokenIdx = myPlayer?.tokenIdx ?? (sess.mySeat >= 0 ? sess.mySeat % 8 : 0);

      const takenBy = {};
      for (const p of m.players) {
        if (p.seat !== sess.mySeat && p.tokenIdx != null) {
          takenBy[p.tokenIdx] = p.name;
        }
      }

      const rows = m.players.map(p => {
        const tIdx = p.tokenIdx ?? (p.seat % 8);
        const tIcon = TOKEN_ICONS[tIdx] || '🎲';
        const tName = tIdx < 8 ? (TOKEN_NAMES[tIdx] || '') : '';
        const isMe = p.seat === sess.mySeat;
        const namePart = (isMe && editingName)
          ? `<span class="ol-rename-row">
              <input id="ol-rename-input" maxlength="12" value="${escHtml(p.name)}" />
              <button type="button" class="primary" id="ol-rename-ok">✓</button>
              <button type="button" id="ol-rename-cancel">✕</button>
            </span>`
          : `<span>${p.seat + 1}. ${escHtml(p.name)}${isMe ? tr('online.you') : ''}</span>
             ${isMe ? `<button type="button" class="ol-rename-btn" id="ol-rename-open" title="${escHtml(tr('online.renameTitle'))}">✏️</button>` : ''}`;
        return `
        <div class="ol-player">
          <span class="ol-dot" style="background:${PLAYER_COLORS_CSS[p.seat]}"></span>
          ${namePart}
          ${tName ? `<span class="setup-token-badge">${tIcon} ${escHtml(tName)}</span>` : ''}
          ${p.isAI ? '<span class="ol-ai">AI</span>' : ''}
          ${p.seat === m.host ? `<span class="ol-host">👑 ${tr('online.host')}</span>` : ''}
          ${!p.isAI && p.seat !== m.host
            ? (p.ready
              ? `<span class="ol-ready">✅ ${tr('online.ready')}</span>`
              : `<span class="ol-unready">⏳ ${tr('online.wait')}</span>`)
            : ''}
          ${sess.isHost && p.seat !== m.host
            ? `<button type="button" class="ol-kick" data-kick="${p.seat}" title="${escHtml(tr('online.kick'))}">✕</button>`
            : ''}
        </div>`;
      }).join('');

      const mapOptionsHtml = listMaps().map(mp =>
        `<option value="${mp.id}" ${mp.id === curMapId ? 'selected' : ''}>${mp.flag || '🗺️'} ${mp.name}</option>`,
      ).join('');

      const configHtml = sess.isHost
        ? `<div class="ol-cfg-box">
            <div class="ol-cfg-row">
              <label>${tr('online.map')}</label>
              <select id="ol-map">${mapOptionsHtml}</select>
            </div>
            <div class="ol-cfg-row">
              <label>${tr('online.mode')}</label>
              <select id="ol-mode">
                <option value="party" ${curModeId === 'party' ? 'selected' : ''}>🎉 ${tr('online.partyModeQuick45s')}</option>
                <option value="tycoon" ${curModeId === 'tycoon' ? 'selected' : ''}>💼 ${tr('online.tycoonModeFull60s')}</option>
              </select>
            </div>
          </div>`
        : `<div class="ol-cfg-box">
            <div class="ol-cfg-row"><label>${tr('online.map')}</label><b style="color:#fff">${curMap.flag || '🗺️'} ${curMap.name}</b></div>
            <div class="ol-cfg-row"><label>${tr('online.mode')}</label><b style="color:var(--gold)">${curModeId === 'party' ? '🎉' : '💼'} ${curMode.name}</b></div>
          </div>`;

      const el = showOverlay(`
        <div class="ol-topbar">
          <button type="button" class="ol-back-btn" id="ol-leave">← ${tr('online.leaveRoom')}</button>
          <button type="button" class="ol-gear-btn" id="ol-settings" title="${escHtml(tr('ui.settings.title'))}">⚙️</button>
        </div>
        <h1>🌐 ${tr('online.roomLobby')}</h1>
        <div class="ol-code">${m.code}</div>
        <div class="ol-row" style="margin:6px 0 10px;">
          <button class="ol-btn" id="ol-copy-code" style="margin-top:0;font-size:13px;padding:8px;">📋 ${tr('online.copyCode')}</button>
          <button class="ol-btn" id="ol-copy-link" style="margin-top:0;font-size:13px;padding:8px;">🔗 ${tr('online.copyInviteLink')}</button>
        </div>
        ${configHtml}
        <p class="ol-hint" style="margin:0 0 10px;">${tr('online.shareTheRoomCodeOr')}</p>
        ${rows}
        <div class="ol-token-section">
          <div class="ol-token-title">${tr('online.pickYourToken')}</div>
          <div id="ol-token-grid">${renderTokenGridHtml({ selected: myTokenIdx, takenBy, compact: true })}</div>
        </div>
        ${sess.isHost ? `
          <div class="ol-row">
            <button class="ol-btn" id="ol-addai" ${m.players.length >= (m.maxSeats || 8) ? 'disabled' : ''}>＋ AI</button>
            <button class="ol-btn" id="ol-rmai">－ AI</button>
          </div>
          <button class="ol-btn primary" id="ol-start" ${m.players.length >= 2 ? '' : 'disabled'}>${tr('online.startMatch')}</button>`
        : `
          <button class="ol-btn${amReady ? '' : ' primary'}" id="ol-ready">${amReady ? tr('online.unready') : tr('online.ready2')}</button>
          <p class="ol-wait">${tr('online.waitingForHostToStart')}</p>`}`);

      el.querySelector('#ol-leave').onclick = () => leaveLobby();
      el.querySelector('#ol-settings').onclick = () => onOpenSettings?.({ isOnline: true, inGame: false });

      const tkRoot = el.querySelector('#ol-token-grid');
      bindTokenGrid(tkRoot, (idx) => {
        if (idx === myTokenIdx) return;
        setSetting('profileToken', idx);
        ws?.send(JSON.stringify({ t: 'setToken', tokenIdx: idx }));
      });

      const renameOpen = el.querySelector('#ol-rename-open');
      if (renameOpen) {
        renameOpen.onclick = () => {
          editingName = true;
          renderLobby(m);
          document.getElementById('ol-rename-input')?.focus();
        };
      }
      const renameInput = el.querySelector('#ol-rename-input');
      const submitRename = () => {
        const nextName = (renameInput?.value || '').trim().slice(0, 12);
        if (!nextName) { ui.toast(tr('server.protocol.nameRequired')); return; }
        editingName = false;
        sess.myName = nextName;
        sess.savedName = nextName;
        setSetting('profileName', nextName);
        saveActiveSession({
          code: sess.code,
          name: nextName,
          sessionToken: sess.sessionToken,
          seat: sess.mySeat,
          url: sess.savedUrl,
        });
        ws?.send(JSON.stringify({ t: 'setName', name: nextName }));
      };
      if (renameInput) {
        renameInput.onkeydown = (e) => {
          if (e.key === 'Enter') submitRename();
          else if (e.key === 'Escape') { editingName = false; renderLobby(m); }
        };
        el.querySelector('#ol-rename-ok').onclick = submitRename;
        el.querySelector('#ol-rename-cancel').onclick = () => { editingName = false; renderLobby(m); };
      }

      el.querySelector('#ol-copy-code').onclick = async () => {
        const ok = await copyText(m.code);
        ui.toast(ok ? tr('online.copiedRoomCode', { mCode: m.code }) : m.code, 2000);
      };
      el.querySelector('#ol-copy-link').onclick = async () => {
        const ok = await copyText(inviteUrl);
        ui.toast(ok ? tr('online.inviteLinkCopiedSendIt') : inviteUrl, 2400);
      };
      if (sess.isHost) {
        const mapSel = el.querySelector('#ol-map');
        const modeSel = el.querySelector('#ol-mode');
        const sendCfg = () => ws.send(JSON.stringify({ t: 'setConfig', mapId: mapSel.value, mode: modeSel.value }));
        if (mapSel) mapSel.onchange = sendCfg;
        if (modeSel) modeSel.onchange = sendCfg;
        el.querySelector('#ol-addai').onclick = () => ws.send(JSON.stringify({ t: 'addAI' }));
        el.querySelector('#ol-rmai').onclick = () => ws.send(JSON.stringify({ t: 'removeAI' }));
        el.querySelector('#ol-start').onclick = () => ws.send(JSON.stringify({ t: 'start' }));
        el.querySelectorAll('[data-kick]').forEach(btn => {
          btn.onclick = () => ws.send(JSON.stringify({ t: 'kick', seat: +btn.dataset.kick }));
        });
      } else {
        const readyBtn = el.querySelector('#ol-ready');
        if (readyBtn) readyBtn.onclick = () => ws.send(JSON.stringify({ t: 'ready' }));
      }
    }

    renderConnect();
    if (autoRejoin && savedSess?.code) {
      doConnect('join');
    }
  });
}
