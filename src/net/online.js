// Online match client. The server runs the Engine with the same match adapter as the offline game; this
// file only carries messages between the socket and the same BrowserPresenter the offline game uses:
//
//   state    → copy into the mirror GameState (in place) and redraw
//   fx       → replay a presentation call (log, dice, move, card, banner, action result …) on the presenter
//   ask      → a decision for this player: the presenter shows the same prompt as offline, the answer goes back
//   askDone  → the server stopped waiting (timer ran out): close the prompt
//   opResult → answer to a player action this screen sent (build, bank, stock, card …)
//
// So a feature written for the offline game works online as soon as the server's engine uses it.
// The lobby (connect, create/join a room) is in src/net/lobby.js.
import { GameState } from '../core/state.js';
import { PLAYER_COLORS_CSS } from '../three/world.js';
import { getMap, getGameMode, DEFAULT_MAP_ID } from '../maps/registry.js';
import { setActiveCurrency } from '../data/currency.js';
import { tr, onLangChange } from '../i18n/index.js';
import { BrowserPresenter } from '../adapter/presenter.js';
import { decodeArgs } from '../match/wire.js';
import {
  connectAndLobby, injectCSS, closeOverlay, defaultWsUrl,
  saveActiveSession, clearSavedSession,
} from './lobby.js';

const $ = (s) => document.querySelector(s);
const OP_TIMEOUT_MS = 15_000;

export async function startOnline(world, ui, opts = {}) {
  injectCSS();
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
    perfOverlay, autoRejoin, onOpenSettings, onNavChange, registerBackHandler,
  }).catch(err => {
    ui.toast(err.message || tr('online.onlineConnectionFailed'));
    return null;
  });
  if (!session) {
    closeOverlay();
    perfOverlay?.setContext({ inGame: false, online: false });
    return { returned: true };
  }

  return runOnlineMatch(world, ui, session, { perfOverlay, registerBackHandler, onNavChange, onReturnToMenu });
}

/**
 * Play a started match on this screen. `session` is what the lobby resolved with: the open socket (any object
 * with the WebSocket send/onmessage/onclose API) and the server's `begin` message.
 */
export function runOnlineMatch(world, ui, session, opts = {}) {
  const { perfOverlay = null, registerBackHandler = null, onNavChange = null, onReturnToMenu = null } = opts;
  const WebSocketImpl = opts.WebSocket || globalThis.WebSocket;
  let { ws, url: serverUrl, code, mySeat, myName, sessionToken, begin } = session;
  const send = (obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

  // ---------- Match setup ----------
  closeOverlay();
  $('#start-screen')?.classList.add('hidden');
  onNavChange?.('online-game');
  perfOverlay?.setContext({ inGame: true, online: true });

  let pingTimer = setInterval(() => { if (ws && ws.readyState === 1) send({ t: 'ping', ts: performance.now() }); }, 3000);
  send({ t: 'ping', ts: performance.now() });

  const mapId = begin.mapId || begin.state?.mapId || DEFAULT_MAP_ID;
  const modeId = begin.mode || begin.state?.modeId || 'party';
  const mode = getGameMode(modeId);
  const map = getMap(mapId);
  if (map?.currency) setActiveCurrency(map.currency);
  if (map && world.loadMap) world.loadMap(map);
  world.setLivingZonesVisible?.(!!mode.enableLivingRent);
  ui.enterGame();
  ui.applyGameMode(mode);

  // The mirror: a real GameState (so every rule helper the panels call works), filled from server snapshots.
  const mirror = new GameState([], { mapId, mode: modeId });
  mirror.applySnapshot(begin.state);

  world.setPlayerCount(begin.roster?.length || mirror.players.length);
  for (const p of mirror.players) {
    if (!p.bankrupt) world.createToken(p.id, p.position ?? 0, Number.isInteger(p.tokenKind) ? p.tokenKind : p.id % 8);
  }
  world.setCameraMode?.('follow');
  ui.setCameraLabel('follow');

  let over = false;
  let opSeq = 1;
  const opWaiters = new Map(); // op id → resolve
  const asks = new Map();      // reqId → kind (prompts open on this screen)

  /** Send a player action to the server; resolves with its answer. */
  const dispatch = (action) => new Promise((resolve) => {
    const id = opSeq++;
    const timer = setTimeout(() => { opWaiters.delete(id); resolve({ ok: false }); }, OP_TIMEOUT_MS);
    opWaiters.set(id, (r) => { clearTimeout(timer); resolve(r); });
    send({ t: 'op', id, action });
  });

  let leaveMatchToMenu = () => {};
  const presenter = new BrowserPresenter(world, ui, mirror, {
    isLocal: (p) => !!p && p.id === mySeat,
    viewer: () => mirror.players[mySeat],
    dispatch,
    toastAllTurns: false,
    onGameOver: () => leaveMatchToMenu(),
  });
  presenter.activeId = begin.state?.activeSeat ?? -1;
  presenter.bindHud();
  presenter.update();
  if (presenter.activeId >= 0) world.setFollow?.(presenter.activeId);

  // ---------- Turn timer badge ----------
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
      ui.setRoundTimer?.(Math.max(0, left));
      if (left <= 0) { clearInterval(roundTimerHandle); roundTimerHandle = null; }
    };
    tick();
    roundTimerHandle = setInterval(tick, 250);
  };
  if (begin.state?.turnTimer) startRoundTimer(begin.state.turnTimer);

  // ---------- Reconnect banner ----------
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
  const hideReconnectBanner = () => { reconnectBanner?.remove(); reconnectBanner = null; };

  // ---------- Leaving ----------
  const unsubLang = onLangChange(() => { if (!over) presenter.update(); });
  const cleanup = () => {
    clearRoundTimer();
    hideReconnectBanner();
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    unsubLang?.();
    presenter.destroy();
    registerBackHandler?.(null);
  };
  leaveMatchToMenu = () => {
    if (over) return;
    over = true;
    clearSavedSession();
    cleanup();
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
    const ok = await ui.confirmAction(tr('ui.settings.confirmReturnOnline'), tr('ui.settings.returnToMenu'), tr('common.cancel'));
    if (ok) leaveMatchToMenu();
  });
  const settingsBtn = $('#btn-settings');
  if (settingsBtn) settingsBtn.onclick = () => ui.openSettings({ isOnline: true, inGame: true, onReturnToMenu: leaveMatchToMenu });
  ui.onChatSend = (text) => send({ t: 'chat', text });

  ui.log(tr('online.joinedRoomAsSeat', { code, myName, v: mySeat + 1 }), 'turn');
  ui.chatAdd({ sys: true, text: tr('online.onlineMatchStartedRoom', { code }) });

  // ---------- Messages, replayed in order ----------
  // Animations, prompts and state changes run one after another, in the order they happened on the server.
  let queue = Promise.resolve();
  const enqueue = (fn) => { queue = queue.then(fn).catch(err => console.error('[online]', err)); };

  const answer = (m) => {
    // Open the prompt once everything before it has been shown, but don't hold the queue on it: snapshots
    // and the results of this player's own actions must keep arriving while the prompt is open.
    asks.set(m.reqId, m.kind);
    const me = mirror.players[mySeat];
    Promise.resolve(presenter.decide(m.kind, me, decodeArgs(mirror, m.a || [])))
      .then((value) => {
        if (!asks.has(m.reqId)) return; // the server stopped waiting
        asks.delete(m.reqId);
        send({ t: 'resp', reqId: m.reqId, value: value ?? null });
      })
      .catch(err => console.error('[online ask]', err));
  };

  const dismissPrompt = () => {
    presenter.cancelInput();
    const pickRoot = document.getElementById('dice-pick-overlay');
    if (pickRoot?._release) pickRoot._release(null);
    if (ui.modalOpen && !ui._panelRender) ui.closeModal();
  };

  const handleMessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    switch (m.t) {
      case 'pong':
        if (m.ts) perfOverlay?.setPing(performance.now() - Number(m.ts));
        break;
      case 'joined':
        if (awaitingReconnectBegin) { hideReconnectBanner(); reconnecting = false; }
        break;
      case 'begin': {
        hideReconnectBanner();
        reconnecting = false;
        if (m.yourSeat != null) mySeat = m.yourSeat;
        if (m.sessionToken) sessionToken = m.sessionToken;
        saveActiveSession({ code, name: myName, sessionToken, seat: mySeat, url: serverUrl });
        const rejoined = awaitingReconnectBegin;
        awaitingReconnectBegin = false;
        enqueue(() => {
          mirror.applySnapshot(m.state);
          if (rejoined) {
            for (const p of mirror.players) if (!p.bankrupt) world.placeToken?.(p.id, p.position ?? 0);
            ui.toast(tr('online.reconnectedToMatch'), 2200);
          }
          presenter.update();
        });
        if (m.state?.turnTimer) startRoundTimer(m.state.turnTimer);
        break;
      }
      case 'hostChanged': {
        const hostName = m.hostName || mirror.players?.[m.host]?.name || `#${(m.host ?? 0) + 1}`;
        const text = tr('online.hostChanged', { hostName });
        ui.toast(text, 2800);
        ui.chatAdd({ sys: true, text });
        break;
      }
      case 'state':
        enqueue(() => {
          mirror.applySnapshot(m.state);
          presenter.update();
        });
        if (m.state?.turnTimer) startRoundTimer(m.state.turnTimer);
        break;
      case 'fx':
        enqueue(() => {
          const fn = presenter[m.m];
          if (typeof fn !== 'function') return undefined;
          return fn.apply(presenter, decodeArgs(mirror, m.a || []));
        });
        break;
      case 'log': enqueue(() => presenter.log(m.html, m.cls)); break;
      case 'say': enqueue(() => presenter.say(mirror.players[m.seat] || { id: m.seat, name: `#${m.seat + 1}` }, m.text)); break;
      case 'chat': ui.chatAdd({ from: m.name, color: PLAYER_COLORS_CSS[m.seat], text: m.text }); break;
      case 'wait': enqueue(() => presenter.showWaiting(mirror.players[m.playerId], m.kind)); break;
      case 'turnTimer':
      case 'roundTimer':
        startRoundTimer(m);
        break;
      case 'ask': enqueue(() => answer(m)); break;
      case 'askDone':
        if (asks.delete(m.reqId)) dismissPrompt();
        break;
      case 'opResult':
        enqueue(() => {
          const done = opWaiters.get(m.id);
          if (done) { opWaiters.delete(m.id); done({ ok: !!m.ok, error: m.error }); }
        });
        break;
      case 'error': ui.toast(m.msg); break;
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
          const s = new WebSocketImpl(serverUrl || defaultWsUrl());
          const timer = setTimeout(() => { try { s.close(); } catch { /* */ } rej(new Error('reconnect timeout')); }, 8000);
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
      } catch { /* next backoff */ }
    }
    hideReconnectBanner();
    reconnecting = false;
    awaitingReconnectBegin = false;
    ui.toast(tr('online.failedToReconnectToServer'), 5000);
    if (!over) {
      const retry = await ui.confirmAction(tr('online.failedToReconnectToServer'), tr('online.refreshRoomList'), tr('ui.settings.returnToMenu'));
      if (retry) tryReconnect();
      else leaveMatchToMenu();
    }
  };

  function handleClose() {
    if (over) return;
    asks.clear();
    dismissPrompt();
    ui.setButtons({});
    for (const done of opWaiters.values()) done({ ok: false });
    opWaiters.clear();
    tryReconnect();
  }

  ws.onmessage = handleMessage;
  ws.onclose = handleClose;

  globalThis.__df = { game: mirror, world, presenter, adapter: presenter, ui };
  return { started: true, presenter, mirror };
}
