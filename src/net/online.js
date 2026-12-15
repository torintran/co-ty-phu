// Online multiplayer client: connect -> lobby -> match (event replay / input forwarding / lightweight panels)
// Usage: import { startOnline } from './net/online.js'; startOnline(world, ui);
import {
  GameState, TILES, INDUSTRIES, INDUSTRY_STATES, STOCK_INDUSTRIES,
  COMPANY_FOUND_COST, COMPANY_MAX_LEVEL, companyUpgradeCost,
  formatMoney, ttc, GO_SALARY, STAMINA_MAX, STAMINA_DICE,
} from '../core/state.js';
import { ITEMS, PLAYABLE_ITEMS, MAX_SHARES_PER_IND, HAND_CAP } from '../data/tiles.js';
import { PLAYER_COLORS, PLAYER_COLORS_CSS, TOKEN_NAMES } from '../three/world.js';
import { getMap, listMaps, getGameMode, DEFAULT_MAP_ID } from '../maps/registry.js';
import { setActiveCurrency } from '../data/currency.js';
import { L, onLangChange } from '../i18n/index.js';

const $ = (s) => document.querySelector(s);
const ownable = (t) => ['property', 'railroad', 'utility'].includes(t.type);
const SESSION_KEY = 'ctp_online_session';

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
    buy: L('cân nhắc mua đất', 'deciding to buy'),
    jail: L('rời Cục Giám sát', 'leaving custody'),
    itemUse: L('chọn dùng thẻ', 'deciding card use'),
    roll: L('tung xúc xắc', 'rolling dice'),
    endTurn: L('kết thúc lượt', 'ending turn'),
    trade: L('cân nhắc giao dịch', 'reviewing trade'),
  };
  return map[kind] || L('thao tác', 'acting');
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

/** Revive server snapshot into a GameState mirror with methods & map/mode */
function revive(data, fallbackMapId = null, fallbackModeId = null) {
  const mapId = data?.mapId || fallbackMapId || 'classic-biz';
  const modeId = data?.modeId || fallbackModeId || 'tycoon';
  const g = new GameState([], { mapId, mode: modeId });
  Object.assign(g, data);
  g.mapId = mapId;
  g.map = getMap(mapId);
  g.modeId = modeId;
  g.mode = getGameMode(modeId);
  g.mortgaged = new Set(data.mortgaged || []);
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
  const style = document.createElement('style');
  style.textContent = `
    .ol-overlay{position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;
      background:rgba(5,9,18,.72);backdrop-filter:blur(6px);}
    .ol-card{width:min(420px,92vw);max-height:88vh;overflow:auto;background:rgba(16,24,40,.95);
      border:1px solid rgba(240,199,94,.45);border-radius:12px;padding:26px 28px;color:#dfe6f3;
      box-shadow:0 18px 60px rgba(0,0,0,.6);}
    .ol-card h1{margin:0 0 18px;font-size:22px;text-align:center;color:#f0c75e;letter-spacing:2px;}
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

export async function startOnline(world, ui) {
  injectCSS();
  _uiRef = ui;
  ui.bindWorld?.(world);

  const session = await connectAndLobby(ui).catch(err => {
    ui.toast(err.message || L('Kết nối trực tuyến thất bại', 'Online connection failed'));
    return null;
  });
  if (!session) return; // 用户放弃或失败（界面已提示）

  let { ws, url: serverUrl, code, mySeat, myName, sessionToken, begin } = session;
  const send = (obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

  // ================= Step 2: Match Initialization =================
  closeOverlay();
  $('#start-screen')?.classList.add('hidden');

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
  let activeId = -1;
  let acting = false;
  let myRoundEnded = false;
  let currentRound = begin.state.round || 0;
  const deadTokens = new Set();
  let panelOpen = null;
  let over = false;
  let roundTimerHandle = null;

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

  world.setPlayerCount(begin.roster.length);
  for (const p of mirror.players) {
    if (!p.bankrupt) world.createToken(p.id, p.position ?? 0);
  }
  // Default online camera mode to free overview so other players don't hijack camera
  if (typeof world.setCameraMode === 'function') {
    world.setCameraMode('free');
  } else {
    world.setFollow?.(null);
  }
  ui.setCameraLabel('free');
  world.onPick((tileIdx, x, y) => ui.showTileInfo(tileIdx, mirror, x, y));

  const cardsBtn = document.createElement('button');
  cardsBtn.id = 'btn-cards';
  cardsBtn.textContent = `🃏 ${L('Thẻ bài', 'Cards')}`;
  cardsBtn.disabled = true;
  $('#btn-company').after(cardsBtn);
  const marketBtn = document.createElement('button');
  marketBtn.id = 'btn-market';
  marketBtn.textContent = `🏴 ${L('Chợ đen', 'Market')}`;
  if (activeMode.enableStocks === false) marketBtn.classList.add('hidden');
  cardsBtn.after(marketBtn);

  const setActing = (on) => {
    acting = on;
    cardsBtn.disabled = !on;
    marketBtn.disabled = !on;
  };
  const tryOpen = (name, fn) => {
    if ((!acting || myRoundEnded) && name !== 'stock') return;
    if (ui.modalOpen || over) return;
    fn();
  };
  $('#btn-build').onclick = () => tryOpen('build', openBuild);
  $('#btn-bank').onclick = () => tryOpen('bank', openBank);
  $('#btn-company').onclick = () => tryOpen('company', openCompanyOnline);
  $('#btn-stock')?.addEventListener('click', () => openStock(!!acting && !myRoundEnded));
  if (ui.el.btnStock) ui.el.btnStock.disabled = false;
  cardsBtn.onclick = () => tryOpen('cards', openCards);
  marketBtn.onclick = () => openBlackMarketOnline();
  $('#btn-trade').onclick = () => tryOpen('invest', openInvest);

  const syncOnlineBtnLabels = () => {
    cardsBtn.textContent = `🃏 ${L('Thẻ bài', 'Cards')}`;
    marketBtn.textContent = `🏴 ${L('Chợ đen', 'Market')}`;
    ui.el.btnRoll.textContent = `🎲 ${L('Tung xúc xắc', 'Roll Dice')}`;
    ui.el.btnEnd.textContent = `✅ ${L('Kết thúc lượt', 'End Turn')}`;
  };
  syncOnlineBtnLabels();
  onLangChange(() => {
    syncOnlineBtnLabels();
    renderMirror();
  });

  ui.el.btnRoll.onclick = () => {
    if (myRoundEnded || !acting) return;
    ui.el.btnRoll.disabled = true;
    send({ t: 'roll' });
    ui.toast(L('Đã gửi lệnh tung xúc xắc…', 'Roll sent…'), 800);
  };
  ui.el.btnEnd.onclick = () => {
    if (myRoundEnded) return;
    myRoundEnded = true;
    send({ t: 'endRound' });
    world.clearHandCards();
    ui.setButtons({ stock: true, roll: false });
    setActing(false);
    ui.el.itemBar.innerHTML = '';
    ui.setTurnInfo(L('⏳ Đã kết thúc lượt, đang chờ người chơi khác…', '⏳ Turn ended, waiting for other players…'));
    if (panelOpen === 'stock') stockUi?.refresh?.();
    else if (panelOpen === 'invest') investUi?.refresh?.();
    else if (panelOpen) { closeModal(); panelOpen = null; }
  };
  $('#btn-camera').onclick = () => {
    const mode = world.cycleCameraMode();
    ui.setCameraLabel(mode);
    const tips = {
      follow: L('📷 Theo dõi người chơi hiện tại', '📷 Following active player'),
      free: L('📷 Góc nhìn tự do (cận cảnh xúc xắc không cướp camera)', '📷 Free camera (dice close-up will not hijack view)'),
      orbit: L('🎥 Quay toàn cảnh · Tự động xoay quanh bàn cờ', '🎥 Orbit view · Auto-orbiting board'),
    };
    ui.toast(tips[mode] || tips.follow, 1600);
  };
  $('#btn-settings').onclick = () => ui.toast(L('Chế độ trực tuyến: AI do máy chủ điều khiển', 'Online mode: AI is hosted on the server'));

  ui.onChatSend = (text) => send({ t: 'chat', text });

  // ---------- Mirror -> Presentation ----------
  function renderMirror() {
    const tiles = mirror.tiles || TILES;
    for (let i = 0; i < tiles.length; i++) {
      const o = mirror.owner[i];
      world.setOwner(i, o >= 0 ? PLAYER_COLORS[o] : null);
      world.setHouses(i, mirror.houses[i]);
    }
    for (const p of mirror.players) {
      world.setCompany(p.id, p.company, p.name);
      if (p.bankrupt && !deadTokens.has(p.id)) {
        deadTokens.add(p.id);
        world.removeToken(p.id);
        world.setCompany(p.id, null, p.name);
      }
    }
    ui.renderPlayers(mirror, activeId);
    if (activeMode.enableStamina !== false) updateStaminaBars();
    ui.renderIndustries(mirror);
    world.syncLivingZones?.(mirror.players, PLAYER_COLORS);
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
      bar.title = `${L('Thể lực', 'Stamina')} ${p.stamina || 0}/${STAMINA_MAX}`;
    });
  }
  renderMirror();
  ui.log(L(`Đã vào phòng <b>${code}</b>, bạn là ${myName} (Vị trí #${mySeat + 1})`, `Joined room <b>${code}</b> as ${myName} (Seat #${mySeat + 1})`), 'turn');
  ui.chatAdd({ sys: true, text: L(`Bắt đầu đấu trực tuyến! Mã phòng ${code}`, `Online match started! Room ${code}`) });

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

  const handleMessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    switch (m.t) {
      case 'begin':
        hideReconnectBanner();
        reconnecting = false;
        if (m.yourSeat != null) mySeat = m.yourSeat;
        if (m.state) { mirror = revive(m.state, activeMapId, activeModeId); renderMirror(); }
        break;
      case 'state': mirror = revive(m.state, activeMapId, activeModeId); renderMirror(); break;
      case 'log': ui.log(m.html, m.cls); break;
      case 'chat': ui.chatAdd({ from: m.name, color: PLAYER_COLORS_CSS[m.seat], text: m.text }); break;
      case 'say': {
        const p = mirror.players[m.seat];
        ui.chatAdd({ from: p ? p.name : `${L('Người chơi', 'Player')} ${m.seat + 1}`, color: PLAYER_COLORS_CSS[m.seat], text: m.text });
        break;
      }
      case 'wait': {
        if (m.playerId !== mySeat) {
          const p = mirror.players[m.playerId];
          ui.setTurnInfo(L(
            `⏳ Đang chờ ${p ? p.name : 'đối thủ'} ${waitLabel(m.kind)}…`,
            `⏳ Waiting for ${p ? p.name : 'opponent'} (${waitLabel(m.kind)})…`,
          ));
        }
        break;
      }
      case 'roundTimer': startRoundTimer(m); break;
      case 'roundStart': onRoundStart(m); break;
      case 'newRound': onNewRound(m); break;
      case 'playerEnded': onPlayerEnded(m); break;
      case 'phase': onPhase(m); break;
      case 'dice': {
        const isMe = m.player === mySeat || m.player == null;
        if (!isMe) {
          const pl = mirror.players[m.player];
          ui.toast(`🎲 ${pl?.name || `P${(m.player ?? 0) + 1}`}: ${m.d1} + ${m.d2} = ${m.d1 + m.d2}`, 1400);
        }
        enqueueFor(m.player, () => world.animateDice(m.d1, m.d2, { focusCamera: isMe }));
        break;
      }
      case 'move': enqueueFor(m.player, () => world.moveToken(m.player, m.from, m.steps)); break;
      case 'tele': enqueueFor(m.player, () => {
        const pl = mirror.players[m.player];
        const name = m.playerName || pl?.name;
        return world.teleportToken(m.player, m.from, m.to, { playerName: name });
      }); break;
      case 'card': enqueue(() => ui.showCard(m.card, m.deck, m.player !== mySeat)); break;
      case 'itemCast': enqueue(async () => {
        const pl = mirror.players[m.playerId] || { id: m.playerId, name: m.name || L('Người chơi', 'Player') };
        const mine = m.playerId === mySeat;
        await ui.showItemCast?.(pl, m.item, { silent: mine, skipFx: mine });
      }); break;
      case 'holo': enqueue(() => ui.showHoloNotice({
        kind: m.kind || 'notice',
        icon: m.icon || '📡',
        title: m.title || L('Thông báo', 'Notice'),
        text: m.text || '',
        auto: m.auto !== false,
        duration: m.duration || 3800,
      })); break;
      case 'ask': enqueue(() => onAsk(m)); break;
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
      if (over) { hideReconnectBanner(); return; }
      showReconnectBanner(L(
        `🔄 Mất kết nối · Đang kết nối lại (lần ${attempt + 1}/${delays.length})…`,
        `🔄 Disconnected · Reconnecting (attempt ${attempt + 1}/${delays.length})…`,
      ));
      await new Promise(r => setTimeout(r, delays[attempt]));
      if (over) { hideReconnectBanner(); return; }
      try {
        const sock = await new Promise((res, rej) => {
          const s = new WebSocket(serverUrl || defaultWsUrl());
          s.onopen = () => res(s);
          s.onerror = () => rej(new Error('reconnect failed'));
        });
        ws = sock;
        ws.onmessage = handleMessage;
        ws.onclose = handleClose;
        ws.send(JSON.stringify({ t: 'join', code, name: myName, sessionToken }));
        hideReconnectBanner();
        reconnecting = false;
        ui.toast(L('✅ Đã kết nối lại phòng đấu!', '✅ Reconnected to match!'), 2200);
        return;
      } catch { /* retry next backoff */ }
    }
    hideReconnectBanner();
    reconnecting = false;
    ui.toast(L('❌ Không thể kết nối lại với máy chủ', '❌ Failed to reconnect to server'), 5000);
  };

  const handleClose = () => {
    if (over) return;
    ui.setButtons({});
    setActing(false);
    tryReconnect();
  };

  ws.onmessage = handleMessage;
  ws.onclose = handleClose;

  function onRoundStart(m) {
    currentRound = m.round;
    myRoundEnded = false;
    if (m.state) { mirror = revive(m.state, activeMapId, activeModeId); renderMirror(); }
    if (m.roundTimer) startRoundTimer(m.roundTimer);
    const me = () => mirror.players[mySeat];
    const myP = me();
    const useStamina = activeMode.enableStamina !== false;
    ui.setTurnInfo(useStamina
      ? L(
        `🔄 Vòng ${m.round + 1} · Hành động đồng thời · Thể lực ${myP ? (myP.stamina || 0) : '?'}/${STAMINA_MAX}`,
        `🔄 Round ${m.round + 1} · Simultaneous turn · Stamina ${myP ? (myP.stamina || 0) : '?'}/${STAMINA_MAX}`,
      )
      : L(
        `🔄 Vòng ${m.round + 1} · Hành động đồng thời`,
        `🔄 Round ${m.round + 1} · Simultaneous turn`,
      ));
    setActing(true);
    const staminaOk = !useStamina || (myP && (myP.stamina || 0) >= STAMINA_DICE);
    ui.setButtons({ roll: staminaOk && !myRoundEnded, end: true, build: true, bank: true, trade: true, company: true, stock: true });
    if (staminaOk) {
      ui.toast(L(`🔄 Bắt đầu vòng ${m.round + 1}!`, `🔄 Round ${m.round + 1} started!`));
    } else {
      ui.toast(L(`🔄 Bắt đầu vòng ${m.round + 1}! Thiếu thể lực, chờ hồi phục vòng sau…`, `🔄 Round ${m.round + 1}! Out of stamina, recovering next round…`));
      ui.setButtons({ roll: false, end: true, build: false, bank: false, trade: false, company: false, stock: true });
    }
    world.clearHandCards();
    ui.el.itemBar.innerHTML = '';
    if (useStamina) updateStaminaBars();
  }

  function onNewRound(m) {
    if (m.state) { mirror = revive(m.state, activeMapId, activeModeId); renderMirror(); }
    if (m.roundTimer) startRoundTimer(m.roundTimer);
    currentRound = m.round;
    myRoundEnded = false;
    const me = () => mirror.players[mySeat];
    const myP = me();
    const useStamina = activeMode.enableStamina !== false;
    ui.setTurnInfo(useStamina
      ? L(
        `🔄 Vòng ${m.round + 1} · Hành động đồng thời · Thể lực ${myP ? (myP.stamina || 0) : '?'}/${STAMINA_MAX}`,
        `🔄 Round ${m.round + 1} · Simultaneous turn · Stamina ${myP ? (myP.stamina || 0) : '?'}/${STAMINA_MAX}`,
      )
      : L(
        `🔄 Vòng ${m.round + 1} · Hành động đồng thời`,
        `🔄 Round ${m.round + 1} · Simultaneous turn`,
      ));
    setActing(true);
    const staminaOk = !useStamina || (myP && (myP.stamina || 0) >= STAMINA_DICE);
    ui.setButtons({ roll: staminaOk && !myRoundEnded, end: true, build: true, bank: true, trade: true, company: true, stock: true });
    if (useStamina) updateStaminaBars();
  }

  function onPlayerEnded(m) {
    if (m.state) { mirror = revive(m.state, activeMapId, activeModeId); renderMirror(); }
    const p = mirror.players[m.seat];
    if (p) {
      ui.log(L(`🏁 ${p.name} đã kết thúc lượt`, `🏁 ${p.name} ended turn`), 'muted');
    }
    if (activeMode.enableStamina !== false) updateStaminaBars();
  }

  function onPhase(m) {
    const p = mirror.players[m.playerId];
    const me = () => mirror.players[mySeat];
    if (m.name === 'turnStart') {
      activeId = m.playerId;
      world.setFollow(m.playerId);
      ui.setTurnInfo(L(`🎯 ${p ? p.name : ''} đang hành động`, `🎯 ${p ? p.name : ''} acting`));
      if (m.playerId === mySeat) {
        setActing(true);
        ui.setButtons({ roll: (me().stamina || 0) >= STAMINA_DICE, build: true, bank: true, trade: true, company: true, stock: true });
      } else {
        setActing(false);
      }
      ui.el.itemBar.innerHTML = '';
      ui.renderPlayers(mirror, activeId);
      updateStaminaBars();
    } else if (m.name === 'waitRoll' && m.playerId !== mySeat) {
      world.clearHandCards();
      ui.setTurnInfo(L(
        `⏳ ${p ? p.name : 'Đối thủ'} đang đi… · Nhấn «Chứng khoán» để xem bảng giá`,
        `⏳ ${p ? p.name : 'Opponent'} rolling… · Click "Stocks" to spectate`,
      ));
      ui.setButtons({ stock: true });
    } else if (m.name === 'endTurn' && m.playerId !== mySeat) {
      world.clearHandCards();
      ui.setTurnInfo(L(
        `⏳ ${p ? p.name : 'Đối thủ'} đang thao tác… · Nhấn «Chứng khoán» để xem bảng giá`,
        `⏳ ${p ? p.name : 'Opponent'} acting… · Click "Stocks" to spectate`,
      ));
      ui.setButtons({ stock: true });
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
      case 'jail': {
        const choice = await ui.promptJail(me(), { canPay: m.canPay, hasCard: m.hasCard });
        send({ t: 'resp', reqId: m.reqId, value: choice });
        break;
      }
      case 'itemUse': {
        const yes = await ui.promptItemUse(me(), m.item, m.ctx);
        send({ t: 'resp', reqId: m.reqId, value: yes });
        break;
      }
      case 'bankPledge': {
        const yes = await ui.promptBankPledge(me(), { shares: m.shares || 5, loan: m.loan || 40 });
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
      <h2>🤝 ${L('Đề nghị mua lại', 'Buyout Offer')}</h2>
      <div class="modal-body">
        <p>${L(
          `<b>${m.fromName}</b> muốn mua <b>${t.name}</b> của bạn với giá <b style="color:var(--gold)">${formatMoney(m.price)}</b> (giá thị trường ${formatMoney(t.price)}).`,
          `<b>${m.fromName}</b> offers <b style="color:var(--gold)">${formatMoney(m.price)}</b> to buy your <b>${t.name}</b> (market value ${formatMoney(t.price)}).`,
        )}</p>
      </div>
      <div class="btn-row">
        <button class="primary" data-a="1">✅ ${L('Đồng ý bán', 'Accept')}</button>
        <button class="danger" data-a="0">❌ ${L('Từ chối', 'Reject')}</button>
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
      await ui.showTradeResponse(m.name, m.decision, 0, m.say || '');
    }
  }

  async function onOver(m) {
    over = true;
    clearRoundTimer();
    hideReconnectBanner();
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* */ }
    activeId = -1;
    world.setFollow(null);
    ui.setButtons({});
    setActing(false);
    ui.el.itemBar.innerHTML = '';
    ui.setTurnInfo(L('Trận đấu kết thúc', 'Game Over'));
    const winner = mirror.players[m.winnerId];
    await ui.showGameOver(winner, mirror);
    location.reload();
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
    const ind = groups[c.industry] || { icon: '🏢', name: L('Công ty', 'Company'), css: '#888' };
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
              <h2>🏢 ${p.name} · ${ind.name}
                <span class="co-badge lv">Lv${c.level}/${COMPANY_MAX_LEVEL}</span>
                ${c.ipo ? '<span class="co-badge ipo">IPO</span>' : `<span class="co-badge private">${L('Chưa IPO', 'Private')}</span>`}
              </h2>
              <div class="co-sub">${ind.name} · ${L('Chu kỳ', 'Cycle')} ${st.icon}${st.name}
                · ${L('Tiền mặt', 'Cash')} ${formatMoney(p.money)} · 📜 ${L('Giấy phép CT', 'Charter')} ${charters}</div>
            </div>
          </div>
        </header>
        <div class="company-fs-body">
          <div class="co-panel co-panel-kpis">
            <div class="co-kpi-grid">
              <div class="co-kpi"><div class="k">${L('Định giá', 'Valuation')}</div><div class="v">${formatMoney(value)}</div></div>
              <div class="co-kpi"><div class="k">${L('Giá / CP', 'Price / Sh')}</div><div class="v">${formatMoney(unit)}</div></div>
              <div class="co-kpi"><div class="k">${L('Doanh thu lượt này', 'Turn Revenue')}</div><div class="v">${formatMoney(myRev)}</div></div>
              <div class="co-kpi"><div class="k">${L('Giữ / Thế chấp / IPO', 'Held / Pledged / Float')}</div>
                <div class="v soft">${held} / ${c.pledged || 0} / ${c.freeFloat || 0}</div></div>
            </div>
          </div>
          <div class="co-panel co-panel-ops" style="grid-column:1/-1;grid-row:2">
            <h3>${L('Điều hành doanh nghiệp', 'Operations')}</h3>
            <div class="co-actions">
              <button type="button" class="co-act primary-act" data-up ${mirror.canUpgradeCompany(p) ? '' : 'disabled'}>
                <div class="t">⬆️ ${L('Nâng cấp', 'Upgrade')}</div><div class="d">${L('Cần 📜 Giấy phép CT', 'Requires 📜 Charter')}</div>
              </button>
              <button type="button" class="co-act" data-ipo>
                <div class="t">📢 IPO</div><div class="d">${c.ipo ? L('Đã niêm yết', 'IPO Listed') : L('Niêm yết IPO', 'Launch IPO')}</div>
              </button>
              <button type="button" class="co-act danger-act" data-pledge>
                <div class="t">🏦 ${L('Thế chấp 5 CP', 'Pledge 5 Sh')}</div><div class="d">${L('Vay ngân hàng', 'Bank loan')}</div>
              </button>
              <button type="button" class="co-act" data-close>
                <div class="t">${L('Đóng', 'Close')}</div><div class="d">${L('Về bàn cờ', 'Back to board')}</div>
              </button>
            </div>
          </div>
        </div>
        <footer class="company-fs-foot btn-row">
          <button type="button" class="primary" data-close>${L('Hoàn tất', 'Done')}</button>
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
      const stars = h >= 5 ? `🏙️ ${L('Biểu tượng', 'Landmark')}` : '🏬'.repeat(h) + '·'.repeat(4 - h);
      rows += `<div class="build-prop">
        <span class="bp-name">${(groups[t.color]?.icon) || ''}${t.name}</span>
        <span class="bp-houses">${stars}</span>
        <button data-build="${i}" ${mirror.canBuild(p, i) ? '' : 'disabled'}>＋${L('Xây', 'Build')} ${formatMoney(t.houseCost)}</button>
        <button data-sell="${i}" ${mirror.canSellHouse(p, i) ? '' : 'disabled'}>－${L('Bán', 'Sell')}</button>
      </div>`;
    }
    openModal(`
      <h2>🏠 ${L('Xây dựng Cao ốc', 'Build Towers')} <small style="color:#9ab">${L('Tiền mặt', 'Cash')} ${formatMoney(p.money)} · 🏗️ ${L('Giấy phép XD', 'Permit')} ${permits} · ${L('Mỗi cấp tốn 1 thẻ', '1 per level')}</small></h2>
      <div class="modal-body">
        ${permits < 1 ? `<p style="color:#e67e22">${L('Chưa có Giấy phép Xây dựng, không thể xây nhà.', 'No Build Permit available.')}</p>` : ''}
        ${rows || `<p class="muted">${L('Bạn chưa sở hữu bất động sản nào.', 'You do not own any property yet.')}</p>`}
      </div>
      <div class="btn-row"><button class="primary" data-close>${L('Hoàn tất', 'Done')}</button></div>`);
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
          ${mirror.houses[i] > 0 ? `<span class="tag">${L(`Cấp ${mirror.houses[i]}`, `Lv${mirror.houses[i]}`)}</span>` : ''}
          ${mort ? `<span class="mort-flag">${L('Đã thế chấp', 'Mortgaged')}</span>` : ''}</span>
        ${mort
          ? `<button data-unmort="${i}" ${mirror.canUnmortgage(p, i) ? '' : 'disabled'}>${L('Chuộc', 'Redeem')} ${formatMoney(mirror.unmortgageCost(i))}</button>`
          : `<button data-mort="${i}" ${mirror.canMortgage(p, i) ? '' : 'disabled'}>${L('Thế chấp', 'Mortgage')} +${formatMoney(mirror.mortgageValue(i))}</button>`}
      </div>`;
    }
    openModal(`
      <h2>🏦 ${L('Ngân hàng Đế Chế', 'Empire Bank')}</h2>
      <div class="modal-body">
        <div class="panel-section">
          <h3>💰 ${L('Tín dụng', 'Credit')} <small class="muted">${L('Lãi suất nợ 5% mỗi lượt', '5% interest per turn')}</small></h3>
          <div class="panel-row"><span class="grow">${L('Tiền mặt', 'Cash')} <b style="color:var(--gold)">${formatMoney(p.money)}</b>  ${L('Nợ', 'Debt')} <b class="debt">${formatMoney(p.debt)}</b></span></div>
          <div class="panel-row"><span class="grow">${L('Hạn mức tín dụng', 'Credit limit')} ${formatMoney(limit)}, ${L('còn lại', 'avail')} <b>${formatMoney(avail)}</b></span></div>
          <div class="panel-row"><span>${L('Vay:', 'Borrow:')}</span>
            ${[ttc(100), ttc(300), ttc(500)].map(v => `<button data-borrow="${v}" ${mirror.canBorrow(p, v) ? '' : 'disabled'}>+${formatMoney(v)}</button>`).join('')}
          </div>
          <div class="panel-row"><span>${L('Trả nợ:', 'Repay:')}</span>
            ${[ttc(100), ttc(500)].map(v => `<button data-repay="${v}" ${p.debt > 0 && p.money > 0 ? '' : 'disabled'}>-${formatMoney(v)}</button>`).join('')}
            <button data-repay="all" ${p.debt > 0 && p.money > 0 ? '' : 'disabled'}>${L('Trả hết', 'Pay All')}</button>
          </div>
        </div>
        <div class="panel-section">
          <h3>🏢 ${L('Thế chấp BĐS', 'Property Mortgage')}</h3>
          ${rows || `<p class="muted">${L('Bạn chưa có bất động sản nào', 'No properties owned')}</p>`}
        </div>
      </div>
      <div class="btn-row"><button class="primary" data-close>${L('Đóng', 'Close')}</button></div>`);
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
            <div class="fs">${L('Chu kỳ', 'Cycle')} ${st.icon}${st.name} · ×${st.mult}</div>
            <div class="fm"><span>${L('Chọn ngành này', 'Select Sector')}</span></div>
          </button>`;
        }).join('');
      openModal(`
        <div class="company-fs-shell">
          <header class="company-fs-head co-hero" style="background:linear-gradient(135deg,#1a2a44,#0c1524)">
            <div class="co-hero-top">
              <div class="co-hero-icon">🏢</div>
              <div class="co-hero-meta">
                <h2>${L('Thành lập Công ty', 'Found Your Company')}</h2>
                <div class="co-sub">${L('Phí đăng ký', 'Registration')} <b style="color:var(--gold)">${formatMoney(COMPANY_FOUND_COST)}</b>
                  · 📜 ${L('Giấy phép CT', 'Charter')} ${charters} · ${L('Tiền mặt', 'Cash')} ${formatMoney(p.money)}</div>
                ${charters < 1 ? `<div class="co-sub" style="color:#e67e22;margin-top:6px">${L('Chưa có Giấy phép Công ty, không thể thành lập', 'No Company Charter available')}</div>` : ''}
              </div>
            </div>
          </header>
          <div class="company-fs-body co-found-layout">
            <div class="co-panel co-panel-span">
              <h3>${L('Chọn lĩnh vực', 'Choose Sector')}</h3>
              <div class="co-found-grid">${cards}</div>
            </div>
          </div>
          <footer class="company-fs-foot btn-row">
            <button type="button" data-close>${L('Để sau', 'Maybe Later')}</button>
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
        return `<div class="panel-row">
          <span class="grow">${c.icon} ${c.name} ×${p.items[k]} <small class="muted">${c.desc}</small></span>
          <button data-card="${k}">${L('Dùng', 'Use')}</button>
        </div>`;
      }).join('');
    openModal(`
      <h2>🃏 ${L('Thẻ vật phẩm', 'Item Cards')} <small style="color:#9ab">${L('Chỉ dùng trong lượt của bạn', 'Usable on your turn')}</small></h2>
      <div class="modal-body">${rows || `<p class="muted">${L('Không có thẻ chủ động nào (Xúc xắc điều khiển / Tăng tốc dùng khi tung xúc xắc).', 'No active cards available (Loaded Dice & Turbo Boost are used when rolling).')}</p>`}</div>
      <div class="btn-row"><button class="primary" data-close>${L('Đóng', 'Close')}</button></div>`);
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
    };
    if (closeBtn) closeBtn.onclick = closePanel;
    // Esc 键关闭
    const onEsc = (e) => { if (e.key === 'Escape') { closePanel(); window.removeEventListener('keydown', onEsc); } };
    window.addEventListener('keydown', onEsc);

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
      return `<div class="panel-row">
        <span class="grow">${meta.icon} ${meta.name} · ${seller.name} · <b style="color:var(--gold)">${formatMoney(e.price)}</b></span>
        ${isMine
          ? `<button data-bm="unlist" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${L('Gỡ bán', 'Unlist')}</button>`
          : `<button data-bm="buy" data-id="${e.id}" ${room <= 0 ? 'disabled' : ''}>${L('Mua', 'Buy')}</button>`}
      </div>`;
    };

    const pendingRows = pending.length
      ? pending.map((item, idx) => {
        const meta = ITEMS[item] || { icon: '🃏', name: item };
        const base = 100000;
        return `<div class="panel-row">
          <span class="grow">📦 ${L('Chờ định giá', 'Price')}: ${meta.icon} ${meta.name} · ${L('Tham chiếu', 'Ref')} ${formatMoney(base)}</span>
          <button data-bm="price" data-idx="${idx}" data-item="${item}" data-val="${Math.round(base*0.5)}">½</button>
          <button data-bm="price" data-idx="${idx}" data-item="${item}" data-val="${base}">1×</button>
          <button data-bm="price" data-idx="${idx}" data-item="${item}" data-val="${Math.round(base*2)}">2×</button>
        </div>`;
      }).join('')
      : '';

    body.innerHTML = `
      <div class="bm-section">
        <div class="bm-info">${L('Bài trên tay', 'Hand')} <b style="color:var(--gold)">${total}</b>/10 · ${L('Mua thêm tối đa', 'Can buy')} <b style="color:#6dff9a">${room}</b></div>
        ${room <= 0 ? `<div class="bm-warn">${L('⚠️ Bài trên tay đã đầy, không thể mua hoặc gỡ bán', '⚠️ Hand is full, cannot buy or unlist')}</div>` : ''}
      </div>
      ${pending.length
        ? `<div class="bm-section">
          <h3 style="color:#f0c75e">📦 ${L(`Chờ định giá (${pending.length})`, `Pending Pricing (${pending.length})`)}</h3>
          ${pendingRows}
        </div>`
        : ''}
      ${myListings.length
        ? `<div class="bm-section">
          <h3 style="color:#9fd4ff">${L(`Thẻ tôi đang rao (${myListings.length})`, `My Listings (${myListings.length})`)}</h3>
          ${myListings.map(e => row(e, true)).join('')}
        </div>`
        : `<div class="bm-section"><p class="muted">${L('Bạn chưa rao bán thẻ bài nào', 'You have no active listings')}</p></div>`}
      ${otherListings.length
        ? `<div class="bm-section">
          <h3 style="color:#6dff9a">${L(`Đang rao bán (${otherListings.length})`, `For Sale (${otherListings.length})`)}</h3>
          ${otherListings.map(e => row(e, false)).join('')}
        </div>`
        : `<div class="bm-section"><p class="muted">${L('Chưa có người chơi nào khác rao bán', 'No listings from other players')}</p></div>`}`;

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
    if (item === 'equalize') {
      send({ t: 'op', op: 'playCard', item: 'equalize' });
      return;
    }
    if (item === 'rob' || item === 'hibernate') {
      const targets = mirror.players.filter(q => q.id !== mySeat && !q.bankrupt);
      pickRow(L('Chọn người chơi mục tiêu', 'Choose Target Player'), targets.map(q => ({
        label: `${q.name} (${L('Tiền mặt', 'Cash')} ${formatMoney(q.money)})`,
        cb: () => send({ t: 'op', op: 'playCard', item, targetId: q.id }),
      })), back);
      return;
    }
    if (item === 'demolish') {
      const targets = [];
      for (const q of mirror.players) {
        if (q.id === mySeat || q.bankrupt) continue;
        for (const i of mirror.playerProperties(q.id)) {
          if (mirror.houses[i] > 0) targets.push({ i, owner: q });
        }
      }
      if (!targets.length) { ui.toast(L('Không có công trình nào để phá dỡ', 'No buildings to demolish')); return; }
      targets.sort((a, b) => mirror.houses[b.i] - mirror.houses[a.i]);
      pickRow(L('💥 Chọn công trình cần phá dỡ', '💥 Choose Target Building'), targets.slice(0, 8).map(({ i, owner }) => ({
        label: `${tiles[i].name} (${owner.name}, ${mirror.houses[i] >= 5 ? L('Biểu tượng', 'Landmark') : L(`Cấp ${mirror.houses[i]}`, `Lv${mirror.houses[i]}`)})`,
        cb: () => send({ t: 'op', op: 'playCard', item: 'demolish', tileIdx: i }),
      })), back);
      return;
    }
    if (item === 'swap') {
      const tradable = (pid) => mirror.playerProperties(pid).filter(i => mirror.houses[i] === 0 && !mirror.isMortgaged(i));
      const mine = tradable(mySeat);
      if (!mine.length) { ui.toast(L('Bạn không có đất để đổi (phải chưa xây và chưa thế chấp)', 'You have no swappable property (unbuilt & unmortgaged)')); return; }
      const others = mirror.players.filter(q => q.id !== mySeat && !q.bankrupt && tradable(q.id).length);
      if (!others.length) { ui.toast(L('Đối thủ không có đất để đổi', 'No rival has swappable property')); return; }
      pickRow(L('🔁 Bước 1: Chọn đối thủ hoán đổi', '🔁 Step 1: Pick Rival'), others.map(q => ({
        label: q.name,
        cb: () => pickRow(L('🔁 Bước 2: Chọn đất của đối thủ', '🔁 Step 2: Pick Rival Property'), tradable(q.id).map(j => ({
          label: `${tiles[j].name} (${L('Giá', 'Value')} ${formatMoney(tiles[j].price)})`,
          cb: () => pickRow(L('🔁 Bước 3: Chọn đất của bạn để đổi', '🔁 Step 3: Pick Your Property'), mine.map(i => ({
            label: `${tiles[i].name} (${L('Giá', 'Value')} ${formatMoney(tiles[i].price)})`,
            cb: () => send({ t: 'op', op: 'playCard', item: 'swap', myTile: i, targetTile: j }),
          })), back),
        })), back),
      })), back);
      return;
    }
    if (item === 'intel') {
      const keys = mirror.stockGroups || STOCK_INDUSTRIES;
      pickRow(L('📰 Hướng tin tức', '📰 News Direction'), [
        { label: L('📈 Tung tin tốt', '📈 Bullish News'), cb: () => {
          pickRow(L('Chọn ngành', 'Choose Sector'), keys.filter(k => groups[k]).map(k => ({
            label: `${groups[k].icon} ${groups[k].name}`,
            cb: () => send({ t: 'op', op: 'intel', industry: k, mode: 'up' }),
          })), back);
        }},
        { label: L('📉 Tung tin xấu', '📉 Bearish News'), cb: () => {
          pickRow(L('Chọn ngành', 'Choose Sector'), keys.filter(k => groups[k]).map(k => ({
            label: `${groups[k].icon} ${groups[k].name}`,
            cb: () => send({ t: 'op', op: 'intel', industry: k, mode: 'down' }),
          })), back);
        }},
      ], back);
      return;
    }
    if (item === 'audit' || item === 'freeze') {
      const targets = mirror.players.filter(q => q.id !== mySeat && !q.bankrupt);
      pickRow(L('Chọn người chơi mục tiêu', 'Choose Target Player'), targets.map(q => ({
        label: `${q.name} (${L('Tiền mặt', 'Cash')} ${formatMoney(q.money)})`,
        cb: () => send({ t: 'op', op: 'playCard', item, targetId: q.id }),
      })), back);
      return;
    }
    if (item === 'poach') {
      const targets = mirror.players.filter(q => q.id !== mySeat && !q.bankrupt && Object.values(q.items || {}).some(v => v > 0));
      if (!targets.length) { ui.toast(L('Không đối thủ nào có thẻ vật phẩm', 'No rival holds any item cards')); return; }
      pickRow(L('Chọn người chơi mục tiêu', 'Choose Target Player'), targets.map(q => ({
        label: `${q.name}`,
        cb: () => send({ t: 'op', op: 'playCard', item, targetId: q.id }),
      })), back);
      return;
    }
    if (item === 'warp') {
      const mine = mirror.playerProperties(mySeat);
      if (!mine.length) { ui.toast(L('Bạn chưa có bất động sản nào', 'You own no properties')); return; }
      pickRow(L('Chọn điểm đến dịch chuyển', 'Choose Warp Destination'), mine.map(i => ({
        label: `${tiles[i].name} (${formatMoney(tiles[i].price)})`,
        cb: () => send({ t: 'op', op: 'playCard', item: 'warp', tileIdx: i }),
      })), back);
      return;
    }
    send({ t: 'op', op: 'playCard', item });
  }

  function pickRow(title, options, onBack) {
    openModal(`
      <h2>${title}</h2>
      <div class="modal-body">
        ${options.map((o, idx) => `<div class="panel-row"><span class="grow">${o.label}</span><button data-pick="${idx}">${L('Chọn', 'Pick')}</button></div>`).join('')}
      </div>
      <div class="btn-row"><button data-back>${L('Quay lại', 'Back')}</button></div>`);
    modalBox().querySelectorAll('[data-pick]').forEach(b => b.onclick = () => options[+b.dataset.pick].cb());
    modalBox().querySelector('[data-back]').onclick = onBack;
  }
}

// ================= Connect + Lobby Flow =================
function connectAndLobby(ui) {
  return new Promise((resolve, reject) => {
    let ws = null;
    let settled = false;
    let view = 'connect'; // 'connect' | 'lobby'
    let lastLobbyMsg = null;
    const urlRoom = (() => {
      try {
        const r = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() || '';
        return /^[A-Z0-9]{4}$/.test(r) ? r : '';
      } catch {
        return '';
      }
    })();
    const savedSess = (() => {
      try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
    })();
    const sess = {
      code: urlRoom || savedSess?.code || '',
      mySeat: -1,
      myName: savedSess?.name || '',
      isHost: false,
      sessionToken: savedSess?.sessionToken || '',
      savedUrl: savedSess?.url || defaultWsUrl(),
      savedName: savedSess?.name || `${L('Người chơi', 'Player')}${Math.floor(Math.random() * 900 + 100)}`,
      savedCode: urlRoom || savedSess?.code || '',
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
      ui.toast(msg);
      try { ws?.close(); } catch { /* ignore */ }
      renderConnect();
    };

    // ---------- Connect Screen ----------
    function renderConnect() {
      view = 'connect';
      const hasInvite = !!urlRoom;
      const el = showOverlay(`
        <h1>🌐 ${L('Đấu Trực Tuyến', 'Online Multiplayer')}</h1>
        ${hasInvite ? `<div style="margin:-6px 0 12px;padding:8px 12px;border-radius:8px;background:rgba(240,199,94,.14);border:1px solid rgba(240,199,94,.4);color:#f0c75e;font-size:13px;text-align:center;">
          🎟️ ${L(`Bạn được mời vào phòng <b>${urlRoom}</b> — nhấn «Vào phòng» để tham gia ngay!`, `Invited to room <b>${urlRoom}</b> — click "Join Room" to enter!`)}
        </div>` : ''}
        <div class="ol-field"><label>${L('Tên hiển thị', 'Your Nickname')}</label>
          <input id="ol-name" maxlength="12" value="${sess.savedName}" /></div>
        <div class="ol-row" style="margin-top:10px;">
          <input id="ol-code" maxlength="4" value="${sess.savedCode}" placeholder="${L('Mã phòng', 'Room Code')}" style="flex:1;padding:11px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.07);color:#fff;text-transform:uppercase;text-align:center;letter-spacing:3px;font-weight:bold;" />
          <button class="ol-btn${hasInvite ? ' primary' : ''}" id="ol-join" style="flex:2;margin-top:0;">${L('Vào phòng', 'Join Room')}</button>
        </div>
        <button class="ol-btn${hasInvite ? '' : ' primary'}" id="ol-create">${L('Tạo phòng mới (2–8 người)', 'Create New Room (2–8P)')}</button>
        <details style="margin-top:10px;font-size:12px;color:#8fa0bd;">
          <summary style="cursor:pointer;user-select:none;">⚙️ ${L('Tùy chỉnh địa chỉ máy chủ (mặc định tự động)', 'Custom Server URL (auto-detected)')}</summary>
          <div class="ol-field" style="margin-top:8px;margin-bottom:4px;">
            <input id="ol-url" value="${sess.savedUrl}" />
          </div>
        </details>
        <div id="ol-room-list" style="margin-top:12px;max-height:160px;overflow-y:auto"></div>
        <button class="ol-btn" id="ol-refresh" style="margin-top:8px;width:100%;">🔄 ${L('Làm mới danh sách phòng', 'Refresh Room List')}</button>
        <p class="ol-hint">${L('Mã phòng gồm 4 ký tự · Hỗ trợ 2–8 người chơi & link mời 1 chạm · Tự động kết nối lại nếu rớt mạng', '4-char room code · Supports 2–8 players & 1-click invite links · Auto-reconnects on drop')}</p>`);
      el.querySelector('#ol-create').onclick = () => doConnect('create');
      el.querySelector('#ol-join').onclick = () => doConnect('join');

      const doListRooms = () => {
        const url = ($('#ol-url')?.value || sess.savedUrl || defaultWsUrl()).trim();
        const sock = new WebSocket(url);
        sock.onopen = () => sock.send(JSON.stringify({ t: 'listRooms' }));
        sock.onmessage = (ev) => {
          try {
            const data = JSON.parse(ev.data);
            if (data.t === 'roomList') {
              const listEl = $('#ol-room-list');
              if (data.list.length) {
                listEl.innerHTML = data.list.map(r => `
                  <div class="ol-room-row" data-room-code="${r.code}" style="padding:6px 8px;margin:4px 0;border-radius:6px;background:rgba(255,255,255,0.05);cursor:pointer">
                    <span style="color:var(--gold)">🏠 ${r.code}</span>
                    <span style="margin-left:8px;color:#9ab">${r.name} · ${L(`${r.humans} người · ${r.seats} ghế`, `${r.humans}P · ${r.seats} seats`)}</span>
                  </div>`).join('');
                listEl.querySelectorAll('[data-room-code]').forEach(row => {
                  row.onclick = () => {
                    const rc = row.dataset.roomCode;
                    const inp = $('#ol-code');
                    if (inp) inp.value = rc;
                    sess.savedCode = rc;
                    ui.toast(L(`Đã điền mã phòng: ${rc}`, `Filled room code: ${rc}`));
                  };
                });
              } else {
                listEl.innerHTML = `<p class="ol-hint">${L('Chưa có phòng nào đang mở, hãy tạo phòng mới!', 'No open rooms yet — create your own!')}</p>`;
              }
            }
          } catch {}
          sock.close();
        };
        sock.onerror = () => {
          const listEl = $('#ol-room-list');
          if (listEl) listEl.innerHTML = `<p class="ol-hint" style="color:#e67e22">${L('Không thể kết nối máy chủ để lấy danh sách phòng', 'Cannot connect to server to fetch rooms')}</p>`;
        };
      };
      el.querySelector('#ol-refresh').onclick = () => doListRooms();
      doListRooms();
    }

    async function doConnect(mode) {
      const url = ($('#ol-url')?.value || sess.savedUrl || defaultWsUrl()).trim();
      const name = $('#ol-name').value.trim() || L('Người chơi', 'Player');
      const code = $('#ol-code')?.value.trim().toUpperCase() || '';
      sess.savedUrl = url;
      sess.savedName = name;
      sess.savedCode = code;
      if (mode === 'join' && code.length !== 4) { ui.toast(L('Vui lòng nhập mã phòng 4 ký tự', 'Please enter a 4-character room code')); return; }
      sess.myName = name;
      try {
        ws = await new Promise((res, rej) => {
          const s = new WebSocket(url);
          s.onopen = () => res(s);
          s.onerror = () => rej(new Error(L('Không thể kết nối máy chủ', 'Cannot connect to server')));
        });
      } catch {
        return fail(L('Không thể kết nối máy chủ, hãy kiểm tra địa chỉ', 'Cannot connect to server — check the address'));
      }
      ws.onmessage = onLobbyMsg;
      ws.onclose = () => { if (!settled) fail(L('Kết nối đã bị ngắt', 'Connection lost')); };
      const payload = mode === 'create'
        ? { t: 'create', name }
        : { t: 'join', code, name, sessionToken: sess.sessionToken || undefined };
      ws.send(JSON.stringify(payload));
    }

    // ---------- Lobby ----------
    function onLobbyMsg(ev) {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'room' || m.t === 'joined') {
        sess.code = m.code || sess.code;
        sess.mySeat = m.seat ?? sess.mySeat;
        sess.isHost = !!m.host;
        if (m.sessionToken) sess.sessionToken = m.sessionToken;
        try {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify({
            code: sess.code,
            name: sess.myName,
            sessionToken: sess.sessionToken,
            url: sess.savedUrl,
          }));
        } catch { /* */ }
      } else if (m.t === 'lobby') {
        lastLobbyMsg = m;
        renderLobby(m);
      } else if (m.t === 'error') {
        ui.toast(m.msg);
        try { ws?.close(); } catch { /* ignore */ }
        renderConnect();
      } else if (m.t === 'begin') {
        settled = true;
        unsubLang?.();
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
      view = 'lobby';
      sess.isHost = m.host === sess.mySeat;
      const curMapId = m.mapId || DEFAULT_MAP_ID;
      const curModeId = m.mode || 'party';
      const curMap = getMap(curMapId);
      const curMode = getGameMode(curModeId);
      const inviteUrl = `${location.origin}${location.pathname}?room=${m.code}`;
      const myPlayer = m.players.find(p => p.seat === sess.mySeat);
      const amReady = !!myPlayer?.ready;

      const rows = m.players.map(p => {
        const tIdx = p.tokenIdx ?? p.seat;
        const tName = tIdx < 8 ? (TOKEN_NAMES[tIdx] || '') : '';
        return `
        <div class="ol-player">
          <span class="ol-dot" style="background:${PLAYER_COLORS_CSS[p.seat]}"></span>
          <span>${p.seat + 1}. ${p.name}${p.seat === sess.mySeat ? L(' (Bạn)', ' (You)') : ''}</span>
          ${tName ? `<span class="setup-token-badge">${tName}</span>` : ''}
          ${p.isAI ? '<span class="ol-ai">AI</span>' : ''}
          ${p.seat === m.host ? `<span class="ol-host">👑 ${L('Chủ phòng', 'Host')}</span>` : ''}
          ${!p.isAI && p.seat !== m.host
            ? (p.ready
              ? `<span class="ol-ready">✅ ${L('Sẵn sàng', 'Ready')}</span>`
              : `<span class="ol-unready">⏳ ${L('Chờ', 'Wait')}</span>`)
            : ''}
          ${sess.isHost && p.seat !== m.host
            ? `<button type="button" class="ol-kick" data-kick="${p.seat}" title="${L('Mời ra khỏi phòng', 'Kick')}">✕</button>`
            : ''}
        </div>`;
      }).join('');

      const mapOptionsHtml = listMaps().map(mp =>
        `<option value="${mp.id}" ${mp.id === curMapId ? 'selected' : ''}>${mp.flag || '🗺️'} ${mp.name}</option>`,
      ).join('');

      const configHtml = sess.isHost
        ? `<div class="ol-cfg-box">
            <div class="ol-cfg-row">
              <label>${L('Bản đồ', 'Map')}</label>
              <select id="ol-map">${mapOptionsHtml}</select>
            </div>
            <div class="ol-cfg-row">
              <label>${L('Chế độ', 'Mode')}</label>
              <select id="ol-mode">
                <option value="party" ${curModeId === 'party' ? 'selected' : ''}>🎉 ${L('Party Mode — Chơi nhanh (45s)', 'Party Mode — Quick (45s)')}</option>
                <option value="tycoon" ${curModeId === 'tycoon' ? 'selected' : ''}>💼 ${L('Tycoon Mode — Nâng cao (60s)', 'Tycoon Mode — Full (60s)')}</option>
              </select>
            </div>
          </div>`
        : `<div class="ol-cfg-box">
            <div class="ol-cfg-row"><label>${L('Bản đồ', 'Map')}</label><b style="color:#fff">${curMap.flag || '🗺️'} ${curMap.name}</b></div>
            <div class="ol-cfg-row"><label>${L('Chế độ', 'Mode')}</label><b style="color:var(--gold)">${curModeId === 'party' ? '🎉' : '💼'} ${curMode.name}</b></div>
          </div>`;

      const el = showOverlay(`
        <h1>🌐 ${L('Phòng chờ trực tuyến', 'Room Lobby')}</h1>
        <div class="ol-code">${m.code}</div>
        <div class="ol-row" style="margin:6px 0 10px;">
          <button class="ol-btn" id="ol-copy-code" style="margin-top:0;font-size:13px;padding:8px;">📋 ${L('Sao chép mã phòng', 'Copy Code')}</button>
          <button class="ol-btn" id="ol-copy-link" style="margin-top:0;font-size:13px;padding:8px;">🔗 ${L('Sao chép link mời', 'Copy Invite Link')}</button>
        </div>
        ${configHtml}
        <p class="ol-hint" style="margin:0 0 10px;">${L('Chia sẻ mã phòng hoặc link mời cho bạn bè (2–8 người chơi)', 'Share the room code or invite link with friends (2–8 players)')}</p>
        ${rows}
        ${sess.isHost ? `
          <div class="ol-row">
            <button class="ol-btn" id="ol-addai">＋ AI</button>
            <button class="ol-btn" id="ol-rmai">－ AI</button>
          </div>
          <button class="ol-btn primary" id="ol-start" ${m.players.length >= 2 ? '' : 'disabled'}>${L('Bắt đầu ván đấu', 'Start Match')}</button>`
        : `
          <button class="ol-btn${amReady ? '' : ' primary'}" id="ol-ready">${amReady ? L('Hủy sẵn sàng', 'Unready') : L('✅ Sẵn sàng', '✅ Ready')}</button>
          <p class="ol-wait">${L('Đang chờ chủ phòng bắt đầu…', 'Waiting for host to start…')}</p>`}`);

      el.querySelector('#ol-copy-code').onclick = async () => {
        const ok = await copyText(m.code);
        ui.toast(ok ? L(`✅ Đã sao chép mã phòng: ${m.code}`, `✅ Copied room code: ${m.code}`) : m.code, 2000);
      };
      el.querySelector('#ol-copy-link').onclick = async () => {
        const ok = await copyText(inviteUrl);
        ui.toast(ok ? L('✅ Đã sao chép link mời! Gửi cho bạn bè để vào ngay', '✅ Invite link copied! Send it to friends to join in 1 click') : inviteUrl, 2400);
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
  });
}
