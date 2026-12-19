// Online lobby: connect to a server, create/join a room, pick map/mode/token, start the match.
// Resolves with the open socket and the `begin` message; the match itself runs in src/net/online.js.
import { PLAYER_COLORS_CSS, TOKEN_NAMES } from '../three/world.js';
import { getMap, listMaps, getGameMode, DEFAULT_MAP_ID } from '../maps/registry.js';
import { tr, onLangChange } from '../i18n/index.js';
import { getSettings, setSetting } from '../settings/store.js';
import { TOKEN_ICONS, renderTokenGridHtml, bindTokenGrid } from '../ui/tokenPicker.js';

export function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

const $ = (s) => document.querySelector(s);
const SESSION_KEY = 'df_online_session_v1';
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

export function loadSavedSession() {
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

export function saveActiveSession(data) {
  try {
    const payload = JSON.stringify({ ...data, savedAt: Date.now() });
    localStorage.setItem(SESSION_KEY, payload);
    sessionStorage.setItem('ctp_online_session', payload);
  } catch { /* storage unavailable */ }
}

export function clearSavedSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem('ctp_online_session');
  } catch { /* ignore */ }
}

export function defaultWsUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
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

export function injectCSS() {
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
export function closeOverlay() { document.getElementById('ol-overlay')?.remove(); }

// ================= Connect + Lobby Flow =================
export function connectAndLobby(ui, opts = {}) {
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
