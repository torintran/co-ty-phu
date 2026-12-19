// Client-side path without a browser: the real BrowserPresenter (src/adapter/presenter.js) and the real online
// client (src/net/online.js) on a stand-in screen that clicks like a player.
//   1. offline: presenter + match adapter + engine, 2 people at one screen + 2 AIs
//   2. online: real server + 2 clients running runOnlineMatch() + 2 AIs
// Each player rolls, opens the bank, borrows, plays a hand card, draws, and ends the turn by "clicking".
// Fails on any exception, unknown screen call, or if the two online screens disagree on money.
// Run: node test/client-sim.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

// ---- minimal browser globals (the modules only touch these at runtime through the stubs below) ----
globalThis.window = globalThis;
const noopEl = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, appendChild() {}, remove() {}, querySelector: () => null, querySelectorAll: () => [], getContext: () => null, addEventListener() {}, setAttribute() {} });
globalThis.document = {
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  createElement: noopEl, addEventListener() {}, body: noopEl(), head: noopEl(), documentElement: noopEl(),
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 16);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

const { GameState } = await import('../src/core/state.js');
const { Engine } = await import('../src/core/engine.js');
const { AIBrain } = await import('../src/llm/ai.js');
const { createMatchAdapter } = await import('../src/match/matchAdapter.js');
const { BrowserPresenter } = await import('../src/adapter/presenter.js');
const { runOnlineMatch } = await import('../src/net/online.js');
const { tr } = await import('../src/i18n/index.js');
const notYourTurn = tr('match.notYourTurn');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const problems = [];

class FakeButton extends EventTarget {
  constructor() { super(); this.disabled = true; this.onclick = null; this.textContent = ''; this.title = ''; }
  click() { if (this.disabled) return; this.onclick?.(); this.dispatchEvent(new Event('click')); }
}

/** A 3D world that does nothing but remembers the hand cards it was asked to show. */
function fakeWorld(tag) {
  const w = {
    hand: null,
    setHandCards(items, mode, onClick, opts) { w.hand = { items, mode, onClick, opts }; },
    clearHandCards() { w.hand = null; },
    cycleCameraMode: () => 'follow',
    onPick() {},
  };
  return new Proxy(w, {
    get(t, k) {
      if (k in t) return t[k];
      return () => Promise.resolve();
    },
  });
}

/** A screen that answers prompts like a reasonable player and records what it was asked to do. */
function fakeUI(tag) {
  const unknown = new Set();
  const ui = {
    tag, logs: 0, toasts: [], refused: [], unknown, borrowed: 0, cards: 0, bankOpenedFor: null,
    el: { btnRoll: new FakeButton(), btnEnd: new FakeButton(), btnDraw: new FakeButton(), itemBar: { innerHTML: '' } },
    modalOpen: false, pickOpen: false,
    setButtons(f) {
      this.el.btnRoll.disabled = !f.roll; this.el.btnEnd.disabled = !f.end; this.el.btnDraw.disabled = !f.draw;
    },
    setActionHandler(fn) { this._h = fn; },
    async act(action) {
      if (!this._h) return { ok: false };
      const r = await this._h(action);
      if (r && !r.ok && r.error) this.refused.push(r.error);
      return r || { ok: false };
    },
    log() { this.logs++; }, toast(t) { this.toasts.push(t); }, chatAdd() {},
    startRentMeter: () => () => 0,
    askDiceFace: async () => 3,
    promptBuy: async (p, i, g) => p.money - g.tiles[i].price > 300,
    promptAuction: async () => 0, promptJail: async () => 'roll', promptItemUse: async () => true,
    promptBankPledge: async () => false, confirmAction: async () => true,
    askPlayer: async (title, targets) => targets[0]?.id ?? null,
    pickTileOnMap: async (world, cfg) => cfg.tileIndices?.[0] ?? null,
    confirmDemolish: async () => true, askChoice: async (t, opts) => opts[0]?.id ?? null,
    askIndustry: async (keys) => keys[0],
    showGameOver: async () => {},
    openBank(g, p) { this.bankOpenedFor = p; },
  };
  for (const k of ['bindGameClock', 'refreshOpenPanel', 'closePanels', 'setTurnInfo', 'setDrawLabel', 'renderPlayers',
    'renderIndustries', 'renderStaminaBars', 'renderFirstTurnOverlay', 'hideFirstTurnOverlay', 'showCard', 'showHoloNotice',
    'showItemCast', 'closeModal', 'setRoundTimer', 'setCameraLabel', 'enterGame', 'applyGameMode', 'showTileInfo',
    'bindWorld', 'openSettings', 'openStock', 'openBuild', 'openCompany', 'openInvest', 'openBlackMarket']) {
    if (!(k in ui)) ui[k] = () => Promise.resolve();
  }
  return new Proxy(ui, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === 'string' && !k.startsWith('_') && k !== 'then') unknown.add(k);
      return undefined;
    },
  });
}

/** Clicks for whichever local player the screen is waiting on. */
function autopilot(ui, world, presenter, game, isMine, stop) {
  const done = new Set();
  return (async () => {
    while (!stop()) {
      await sleep(5);
      const p = game.players[presenter.activeId];
      if (!ui.el.btnRoll.disabled) { ui.el.btnRoll.click(); continue; }
      if (!ui.el.btnEnd.disabled && p && isMine(p)) {
        const key = `${p.id}:${game.turn}`;
        if (!done.has(key)) {
          done.add(key);
          presenter.openPanel('bank');
          if (ui.bankOpenedFor !== p) problems.push(`${ui.tag}: bank panel not offered to ${p.name}`);
          const r = await ui.act({ op: 'borrow', amount: 100 });
          if (r.ok) ui.borrowed = (ui.borrowed || 0) + 1;
          const card = world.hand?.items && Object.keys(world.hand.items).find(k => world.hand.items[k] > 0
            && ['hedge', 'rush', 'doubleGo', 'subsidy', 'rob', 'audit', 'demolish', 'warp'].includes(k)
            && !world.hand.opts?.blockReason?.(k));
          if (card) { await world.hand.onClick(card); ui.cards = (ui.cards || 0) + 1; }
          if (!ui.el.btnDraw.disabled) { ui.el.btnDraw.click(); await sleep(20); }
        }
        ui.el.btnEnd.click();
      }
    }
  })();
}

// ================= 1. Offline =================
{
  const ui = fakeUI('offline');
  const world = fakeWorld('offline');
  const game = new GameState([{ name: 'An' }, { name: 'Bình' }, { name: 'AI1', isAI: true }, { name: 'AI2', isAI: true }], { mode: 'tycoon' });
  const brain = new AIBrain({ enabled: false, chat: async () => null }, game);
  let match = null;
  const presenter = new BrowserPresenter(world, ui, game, {
    isLocal: (p) => !p.isAI,
    dispatch: (action) => match.act(game.players[match.state.activeId], action),
  });
  presenter.pause = () => Promise.resolve();
  match = createMatchAdapter({ game, brain, view: presenter, human: presenter });
  presenter.bindHud();
  let over = false;
  const engine = new Engine(game, match);
  const pilot = autopilot(ui, world, presenter, game, (p) => !p.isAI, () => over);
  const run = engine.run().then(() => { over = true; }, (e) => { over = true; problems.push(`offline engine: ${e.stack}`); });
  const t0 = Date.now();
  while (!over && game.turn < 40 && Date.now() - t0 < 60_000) await sleep(50);
  over = true;
  engine.stop?.();
  await pilot;
  if (game.turn < 10) problems.push(`offline: only ${game.turn} turns played`);
  if (!ui.borrowed) problems.push('offline: no borrow went through the bank panel path');
  if (ui.refused.includes(notYourTurn)) problems.push('offline: an action was refused as out of turn');
  if (ui.unknown.size) problems.push(`offline: presenter called UI methods the stub lacks: ${[...ui.unknown].join(', ')}`);
  console.log(`[offline] turns=${game.turn} logs=${ui.logs} borrows=${ui.borrowed || 0} cards=${ui.cards || 0}`);
  presenter.destroy();
  void run;
}

// ================= 2. Online =================
const PORT = 18131;
const server = spawn(process.execPath, [path.join(ROOT, 'server', 'server.mjs')], {
  env: { ...process.env, PORT: String(PORT), DF_FAST: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let serverOut = '';
server.stdout.on('data', d => { serverOut += d; });
server.stderr.on('data', d => { serverOut += d; });
try {
  const t0 = Date.now();
  while (!serverOut.includes('listening')) { if (Date.now() - t0 > 8000) throw new Error('server did not start'); await sleep(50); }
  const URL = `ws://127.0.0.1:${PORT}`;

  /** Run the lobby by hand, then hand the socket to the real online client. */
  const lobby = (name) => new Promise((resolve) => {
    const ws = new WebSocket(URL);
    const s = { ws, url: URL, myName: name };
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.t === 'room') { s.code = m.code; s.mySeat = m.seat; s.sessionToken = m.sessionToken; }
      if (m.t === 'begin') { s.begin = m; s.mySeat = m.yourSeat; ws.onmessage = null; resolve(s); }
      if (s.onMsg) s.onMsg(m);
    };
    s.ready = new Promise(r => { ws.onopen = r; });
    s.out = (o) => ws.send(JSON.stringify(o));
    resolve.s = s;
    lobby.last = s;
  });
  const pA = lobby('An'); const A = lobby.last;
  await A.ready; A.out({ t: 'create', name: 'An' });
  while (!A.code) await sleep(20);
  const pB = lobby('Bình'); const B = lobby.last;
  await B.ready; B.out({ t: 'join', code: A.code, name: 'Bình' });
  while (B.mySeat == null) await sleep(20);
  A.out({ t: 'addAI' }); A.out({ t: 'addAI' });
  await sleep(300);
  A.out({ t: 'start' });
  const [sa, sb] = await Promise.all([pA, pB]);

  const clients = [sa, sb].map((s, i) => {
    const ui = fakeUI(`online-${i ? 'B' : 'A'}`);
    const world = fakeWorld(ui.tag);
    const res = runOnlineMatch(world, ui, s, { WebSocket });
    return { s, ui, world, ...res };
  });
  let stop = false;
  const pilots = clients.map(c => autopilot(c.ui, c.world, c.presenter, c.mirror, (p) => p.id === c.s.mySeat, () => stop));
  const tStart = Date.now();
  while (Date.now() - tStart < 45_000 && clients[0].mirror.turn < 16) await sleep(100);
  await sleep(600);
  stop = true;
  await Promise.all(pilots);
  const [ca, cb] = clients;
  const money = (c) => c.mirror.players.map(p => p.money).join(',');
  console.log(`[online] turns=${ca.mirror.turn} A logs=${ca.ui.logs} borrows A=${ca.ui.borrowed || 0} B=${cb.ui.borrowed || 0} cards A=${ca.ui.cards || 0} B=${cb.ui.cards || 0}`);
  if (ca.mirror.turn < 8) problems.push(`online: only ${ca.mirror.turn} turns played`);
  if (!(ca.ui.borrowed || cb.ui.borrowed)) problems.push('online: no borrow went through the panel path');
  if (money(ca) !== money(cb)) problems.push(`online: screens disagree on money: ${money(ca)} vs ${money(cb)}`);
  for (const c of clients) {
    if (c.ui.unknown.size) problems.push(`${c.ui.tag}: unknown UI calls: ${[...c.ui.unknown].join(', ')}`);
    const odd = c.ui.refused.filter(t => t === notYourTurn);
    if (odd.length) problems.push(`${c.ui.tag}: ${odd.length} action(s) refused as out of turn`);
  }
  for (const c of clients) { try { c.s.ws.close(); } catch { /* */ } }
} catch (e) {
  problems.push(`online: ${e.stack}`);
} finally {
  server.kill();
}
if (/Error|error/.test(serverOut.replace(/listening.*/g, ''))) problems.push(`server output:\n${serverOut.slice(-1500)}`);

if (problems.length) {
  console.error(`\n❌ ${problems.length} problem(s):`);
  problems.forEach(p => console.error('  ' + p));
  process.exit(1);
}
console.log('✅ presenter and online client OK (offline + 2 online screens)');
process.exit(0);
