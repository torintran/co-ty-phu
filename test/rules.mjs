// Regression tests for specific rule bugs (headless, no browser).
// Run: npm run test:rules
import assert from 'node:assert/strict';
import { GameState, JAIL_INDEX, JAIL_FINE, HAND_CAP, PAID_DRAW_COST } from '../src/core/state.js';
import { cryptoRandomFloat, cryptoRandomInt, cryptoShuffle } from '../src/core/rng.js';
import { Engine } from '../src/core/engine.js';
import { performAction } from '../src/core/actions.js';
import { Room, makeNetView, makeNetHuman } from '../server/room.mjs';
import { createMatchAdapter } from '../src/match/matchAdapter.js';
import { resolveAiAction } from '../src/match/aiSeat.js';
import { AIBrain } from '../src/llm/ai.js';
import { onMessage, onClose } from '../server/protocol.mjs';
import { rooms, destroyRoom } from '../server/rooms.mjs';
import { ttc } from '../src/data/currency.js';
import { ownerInfo, PLAYER_COLORS, PLAYER_COLORS_CSS } from '../src/three/world/layout.js';

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push([name, true]);
  } catch (e) {
    results.push([name, false, e]);
  }
}

function quietAdapter(overrides = {}) {
  const calls = { waitRoll: 0, moves: [] };
  const a = {
    calls,
    log() {}, update() {}, phase() {}, onEvent() {},
    pause: async () => {}, animateDice: async () => {}, animateTeleport: async () => {},
    animateMove: async (p, from, steps) => { calls.moves.push(steps); },
    showCard: async () => {}, gameOver: async () => {},
    waitRoll: async () => { calls.waitRoll++; return { type: 'roll' }; },
    waitEndTurn: async () => {}, promptBuy: async () => false,
    promptJail: async () => 'roll', promptItemUse: async () => false,
    ...overrides,
  };
  return a;
}

const twoPlayers = () => [{ name: 'A' }, { name: 'B' }];

await test('forced bail after 3 failed jail rolls releases the player', async () => {
  const g = new GameState(twoPlayers(), { rng: () => 0.99, mode: 'party' });
  const dice = [1, 2];
  g.rollDie = () => dice.shift();
  const p = g.players[0];
  g.sendToJail(p);
  p.jailTurns = 2;
  let charged = 0;
  const pay = g.forcePay.bind(g);
  g.forcePay = (pl, amount, cred) => { if (pl === p && amount === JAIL_FINE) charged++; return pay(pl, amount, cred); };
  const e = new Engine(g, quietAdapter());
  await e._handleJail(p);
  assert.equal(charged, 1, 'bail was charged once');
  assert.equal(p.inJail, false, 'player should be out of custody after paying bail');
  assert.equal(p.position, JAIL_INDEX + 3, 'player moved by the dice after paying bail');
});

await test('reverse card only applies to dice moves and reports signed steps', () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  const p = g.players[0];
  p.position = 20;
  p.reverseWalk = true;
  const card = g.moveSteps(p, 3); // card move: must not consume reverse
  assert.equal(card.steps, 3);
  assert.equal(p.position, 23);
  assert.equal(p.reverseWalk, true);
  const dice = g.moveSteps(p, 5, { dice: true });
  assert.equal(dice.steps, -5);
  assert.equal(p.position, 18);
  assert.equal(p.reverseWalk, false);
});

await test('engine animates a reversed dice move backwards', async () => {
  const g = new GameState(twoPlayers(), { rng: () => 0.99, mode: 'party' });
  const dice = [1, 2];
  g.rollDie = () => dice.shift();
  const p = g.players[0];
  p.position = 20;
  p.reverseWalk = true;
  const adapter = quietAdapter();
  await new Engine(g, adapter).playTurn(p);
  assert.equal(adapter.calls.moves[0], -3);
  assert.equal(p.position, 17);
});

await test('player bankrupted by start-of-turn costs does not get to roll', async () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  const p = g.players[0];
  p.money = 0;
  p.debt = 0;
  g.owner[1] = p.id; // owns a tile -> upkeep due, nothing to sell or borrow against
  g.mortgaged.add(1);
  g.creditLimit = () => 0;
  const adapter = quietAdapter();
  await new Engine(g, adapter).playTurn(p);
  assert.equal(p.bankrupt, true);
  assert.equal(adapter.calls.waitRoll, 0, 'bankrupt player must not be prompted to roll');
});

await test('debt collection forecloses the property and pays down the loan', () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  const p = g.players[0];
  const i = g.tiles.findIndex(t => t.type === 'property');
  g.owner[i] = p.id;
  g.houses[i] = 2;
  p.debt = 10 ** 12;
  const moneyBefore = p.money;
  const r = g.forecloseProperty(p, i);
  assert.equal(g.owner[i], -1);
  assert.equal(g.houses[i], 0);
  assert.ok(r.proceeds > 0);
  assert.equal(r.repaid, r.proceeds);
  assert.equal(p.money, moneyBefore, 'proceeds go to the loan first');
});

await test('card weighting uses the player who drew the card', () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  let reads = 0;
  const drawer = new Proxy(g.players[1], {
    get(target, key) { if (key === 'money') reads++; return target[key]; },
  });
  g.drawCard('chance', drawer);
  assert.ok(reads > 0, "the drawer's cash should drive the card weights");
});

// ---------- Hand cards ("chọn bài"): availability, targets, server and AI ----------
const threePlayers = () => [{ name: 'A' }, { name: 'B' }, { name: 'C' }];

await test('cards whose effect is already on, or that would do nothing, are blocked instead of wasted', () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  const p = g.players[0];
  for (const k of ['hedge', 'rush', 'doubleGo', 'reverse', 'debtCut', 'bail']) p.items[k] = 1;
  p.debt = 0; p.inJail = false;
  assert.equal(g.itemBlockReason(p, 'hedge'), null);
  g.playHedge(p); g.playRush(p); g.playDoubleGo(p); g.playReverse(p);
  for (const k of ['hedge', 'rush', 'doubleGo', 'reverse']) {
    assert.equal(g.itemBlockReason(p, k), 'rules.items.blocked.alreadyActive', k);
  }
  assert.equal(g.itemBlockReason(p, 'debtCut'), 'rules.items.blocked.noDebt');
  assert.equal(g.itemBlockReason(p, 'bail'), 'rules.items.blocked.notInJail');
  p.debt = ttc(100);
  assert.equal(g.itemBlockReason(p, 'debtCut'), null);
  p.items.swap = 0;
  assert.equal(g.itemBlockReason(p, 'swap'), 'rules.items.blocked.none', 'not held');
});

await test('card targets: never yourself, a bankrupt player, a player with no cash to rob, or your own building', () => {
  const g = new GameState(threePlayers(), { mode: 'party' });
  const [a, b, c] = g.players;
  a.items.rob = 1; a.items.demolish = 1;
  c.bankrupt = true;
  b.money = 0;
  assert.equal(g.itemBlockReason(a, 'rob'), 'rules.items.blocked.noCashTarget');
  b.money = ttc(500);
  assert.deepEqual(g.cardTargetPlayers(a, 'rob').map(o => o.id), [b.id]);
  assert.equal(g.isValidCardTarget(a, 'rob', { targetId: a.id }), false, 'self');
  assert.equal(g.isValidCardTarget(a, 'rob', { targetId: c.id }), false, 'bankrupt');

  const props = g.tiles.map((t, i) => (t.type === 'property' ? i : -1)).filter(i => i >= 0);
  const [mine, theirs] = props;
  g.owner[mine] = a.id; g.houses[mine] = 2;
  assert.equal(g.itemBlockReason(a, 'demolish'), 'rules.items.blocked.noBuilding', 'own building is not a target');
  assert.equal(g.playDemolish(a, mine), false);
  assert.equal(g.houses[mine], 2);
  g.owner[theirs] = b.id; g.houses[theirs] = 3;
  assert.deepEqual(g.cardTargetTiles(a, 'demolish'), [theirs]);
  assert.equal(g.playDemolish(a, theirs), true);
  assert.equal(g.houses[theirs], 2);
});

await test('playCard (offline, online and AI) rejects a wasted or illegal card without spending it', () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  const [a, b] = g.players;
  const play = (act) => performAction(g, a, { op: 'playCard', ...act });
  a.items.hedge = 2;
  assert.ok(play({ item: 'hedge' }).ok);
  assert.equal(a.items.hedge, 1);
  assert.equal(play({ item: 'hedge' }).ok, false, 'second hedge while active is refused');
  assert.equal(a.items.hedge, 1, 'card kept');

  const props = g.tiles.map((t, i) => (t.type === 'property' ? i : -1)).filter(i => i >= 0);
  g.owner[props[0]] = a.id; g.houses[props[0]] = 1;
  g.owner[props[1]] = b.id; g.houses[props[1]] = 1;
  a.items.demolish = 1;
  const own = play({ item: 'demolish', tileIdx: props[0] });
  assert.equal(own.ok, false, 'own building refused');
  assert.ok(own.error, 'refusal carries a reason');
  assert.equal(a.items.demolish, 1);
  assert.ok(play({ item: 'demolish', tileIdx: props[1] }).ok);
  assert.equal(g.houses[props[1]], 0);

  a.items.rob = 1;
  assert.equal(play({ item: 'rob', targetId: a.id }).ok, false, 'cannot rob yourself');
  assert.equal(a.items.rob, 1);
});

await test('warp card reports the move so every screen animates the token', () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  const a = g.players[0];
  const tile = g.tiles.findIndex(t => t.type === 'property');
  g.owner[tile] = a.id;
  a.items.warp = 1;
  a.position = 0;
  const r = performAction(g, a, { op: 'playCard', item: 'warp', tileIdx: tile });
  assert.ok(r.ok);
  assert.equal(a.position, tile);
  assert.deepEqual(r.tele, { from: 0, to: tile });
});

await test('AI card plans with an illegal target fall back to a legal one', async () => {
  const g = new GameState(threePlayers(), { mode: 'party' });
  const [a, b, c] = g.players;
  b.money = ttc(400); c.money = ttc(900); a.money = ttc(100);
  const aiPlay = (step) => {
    const action = resolveAiAction(g, a, { op: 'playCard', ...step });
    return action ? performAction(g, a, action) : null;
  };
  a.items.rob = 1;
  const before = a.money;
  aiPlay({ item: 'rob', targetId: a.id });
  assert.equal(a.items.rob, 0);
  assert.ok(a.money > before, 'stole from a rival, not from itself');
  assert.ok(c.money < ttc(900), 'richest rival was the fallback target');

  const props = g.tiles.map((t, i) => (t.type === 'property' ? i : -1)).filter(i => i >= 0);
  g.owner[props[0]] = a.id; g.houses[props[0]] = 2;
  a.items.demolish = 1;
  aiPlay({ item: 'demolish', tileIdx: props[0] });
  assert.equal(g.houses[props[0]], 2, 'AI never demolishes its own building');
  assert.equal(a.items.demolish, 1, 'no legal target: card kept');
});

await test('a Bail Order hand card is offered and used at the custody prompt', async () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  const p = g.players[0];
  g.sendToJail(p);
  p.jailCards = 0;
  p.items.bail = 1;
  let offered = null;
  const e = new Engine(g, quietAdapter({ promptJail: async (_p, o) => { offered = o; return 'card'; } }));
  const over = await e._handleJail(p);
  assert.equal(offered.hasCard, true);
  assert.equal(over, false);
  assert.equal(p.inJail, false);
  assert.equal(p.items.bail, 0);
});

await test('online custody uses a Bail Order card before paying the fine', async () => {
  const room = new Room('TEST');
  const g = new GameState(twoPlayers(), { mode: 'party' });
  room.game = g;
  room.brain = new AIBrain({ enabled: false, chat: async () => null }, g);
  room.broadcast = () => {};
  room.log = () => {};
  room.match = createMatchAdapter({ game: g, brain: room.brain, view: makeNetView(room), human: makeNetHuman(room), isBot: (q) => !room.isHumanOnline(q.id) });
  const e = new Engine(g, room.match);
  const p = g.players[0];
  g.sendToJail(p);
  p.jailCards = 0;
  p.items.bail = 1;
  const money = p.money;
  const turnOver = await e._handleJail(p);
  assert.equal(turnOver, false);
  assert.equal(p.inJail, false);
  assert.equal(p.items.bail, 0);
  assert.equal(p.money, money, 'fine not charged');
});

await test('online server rejects out-of-turn roll, endTurn, op, and trade', () => {
  const mkWs = (seat, room) => {
    const sent = [];
    return { readyState: 1, _room: room, _seat: seat, sent, send(s) { sent.push(JSON.parse(s)); } };
  };
  const room = new Room('TURN');
  const g = new GameState(twoPlayers(), { mode: 'party' });
  room.game = g;
  room.started = true;
  room.activeSeat = 0;
  room.turnPhase = 'waitRoll';
  const ws0 = mkWs(0, room);
  const ws1 = mkWs(1, room);
  room.conns.set(0, ws0);
  room.conns.set(1, ws1);

  // Seat 1 is NOT activeSeat -> roll, endTurn, op, trade must all be rejected
  onMessage(ws1, { t: 'roll' });
  onMessage(ws1, { t: 'endTurn' });
  onMessage(ws1, { t: 'op', op: 'borrow', amount: 100 });
  onMessage(ws1, { t: 'trade', buyerId: 1, sellerId: 0, tileIdx: 1, price: 100 });

  const errs = ws1.sent.filter((m) => m.t === 'error' || (m.t === 'opResult' && !m.ok));
  assert.equal(errs.length, 4, `expected 4 out-of-turn rejections, got ${errs.length}`);
  assert.equal(g.players[1].debt, 0, 'out-of-turn borrow must not mutate state');
});

await test('online host transfer on host disconnect (lobby & active match)', () => {
  const mkWs = () => {
    const sent = [];
    return { readyState: 1, sent, close() { this.closed = true; }, send(s) { sent.push(JSON.parse(s)); } };
  };
  const wsA = mkWs();
  const wsB = mkWs();
  onMessage(wsA, { t: 'create', name: 'Alice' });
  const code = wsA.sent.find(m => m.t === 'room').code;
  const room = rooms.get(code);
  onMessage(wsB, { t: 'join', code, name: 'Bob' });
  assert.equal(room.hostSeat, 0);

  // Host disconnects in lobby -> Bob (seat 1) becomes host and receives hostChanged
  onClose(wsA);
  assert.equal(room.hostSeat, 1, 'host transferred to seat 1 in lobby');
  const hcLobby = wsB.sent.find(m => m.t === 'hostChanged');
  assert.equal(hcLobby?.host, 1);
  assert.equal(hcLobby?.hostName, 'Bob');

  // Now simulate started match with Bob (host) + Carol (connected) -> Bob disconnects -> Carol becomes host, room stays alive
  const wsC = mkWs();
  onMessage(wsC, { t: 'join', code, name: 'Carol' });
  room.started = true;
  room.game = new GameState([{ name: 'Bob', isAI: false }, { name: 'Carol', isAI: false }], { mode: 'party' });
  room.slots[0].seat = 0; room.slots[1].seat = 1;
  room.conns.clear();
  room.conns.set(0, wsB); wsB._seat = 0;
  room.conns.set(1, wsC); wsC._seat = 1;
  room.hostSeat = 0;

  onClose(wsB);
  assert.equal(rooms.has(code), true, 'started room stays alive while Carol is connected');
  assert.equal(room.hostSeat, 1, 'host transferred to Carol in started match');
  assert.equal(room.aiManaged.has(0), true, 'disconnected Bob is AI-managed');
  assert.equal(wsC.sent.some(m => m.t === 'hostChanged' && m.host === 1 && m.hostName === 'Carol'), true);
  destroyRoom(code);
});

await test('online rejoin via sessionToken, disconnected name fallback, and hijack block', () => {
  const mkWs = () => {
    const sent = [];
    return { readyState: 1, sent, close() { this.closed = true; }, send(s) { sent.push(JSON.parse(s)); } };
  };
  const wsA = mkWs();
  const wsB = mkWs();
  onMessage(wsA, { t: 'create', name: 'Alice' });
  const roomMsgA = wsA.sent.find(m => m.t === 'room');
  const code = roomMsgA.code;
  const tokenA = roomMsgA.sessionToken;
  onMessage(wsB, { t: 'join', code, name: 'Bob' });
  const tokenB = wsB.sent.find(m => m.t === 'room').sessionToken;
  const room = rooms.get(code);

  // Start match state (without running loop)
  room.started = true;
  room.game = new GameState([{ name: 'Alice', isAI: false }, { name: 'Bob', isAI: false }], { mode: 'party' });
  room.activeSeat = 0;
  room.turnPhase = 'waitRoll';

  // 1) Attacker tries to hijack actively connected Alice by name without token -> BLOCKED
  const wsAttacker = mkWs();
  onMessage(wsAttacker, { t: 'join', code, name: 'Alice' });
  assert.ok(wsAttacker.sent.some(m => m.t === 'error'), 'hijack of connected seat must be rejected');
  assert.equal(room.conns.get(0), wsA, 'Alice stays connected');
  assert.equal(wsA.closed, undefined);

  // 2) Alice disconnects (AI takes over) and rejoins using her sessionToken -> RECLAIMED
  onClose(wsA);
  assert.equal(room.aiManaged.has(0), true);
  assert.equal(room.game.players[0].isAI, true);
  const wsA2 = mkWs();
  onMessage(wsA2, { t: 'join', code, name: 'Alice', sessionToken: tokenA });
  const beginA = wsA2.sent.find(m => m.t === 'begin');
  assert.ok(beginA && beginA.rejoin === true && beginA.yourSeat === 0);
  assert.equal(beginA.sessionToken, tokenA);
  assert.ok(beginA.state.kline, 'rejoin begin includes full kline');
  assert.equal(room.aiManaged.has(0), false);
  assert.equal(room.game.players[0].isAI, false);

  // 3) Bob disconnects and rejoins by name without token -> RECLAIMED with rotated token
  onClose(wsB);
  const wsB2 = mkWs();
  onMessage(wsB2, { t: 'join', code, name: 'bob' });
  const beginB = wsB2.sent.find(m => m.t === 'begin');
  assert.ok(beginB && beginB.rejoin === true && beginB.yourSeat === 1);
  assert.ok(beginB.sessionToken && beginB.sessionToken !== tokenB, 'fresh rotated sessionToken returned');
  assert.equal(room.aiManaged.has(1), false);
  assert.equal(room.game.players[1].isAI, false);

  destroyRoom(code);
});

await test('board owner details carry colour, name and mortgage state', () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  const i = g.tiles.findIndex((t) => t.type === 'property');
  assert.equal(ownerInfo(g, i), null, 'unowned tile has no owner');
  g.owner[i] = 1;
  assert.deepEqual(ownerInfo(g, i), {
    color: PLAYER_COLORS[1], css: PLAYER_COLORS_CSS[1], name: g.players[1].name, mortgaged: false,
  });
  g.mortgaged.add(i);
  assert.equal(ownerInfo(g, i).mortgaged, true);
  // online mirror shape (plain object + Set)
  const mirror = { owner: g.owner, players: g.players, mortgaged: new Set([i]) };
  assert.equal(ownerInfo(mirror, i).name, g.players[1].name);
});

await test('tokenKind persists through GameState serialize/deserialize and falls back on old saves', () => {
  const g = new GameState([
    { name: 'Alice', isAI: false, tokenKind: 3 },
    { name: 'Bob', isAI: true, tokenKind: 6 },
  ], { mode: 'party' });
  assert.equal(g.players[0].tokenKind, 3);
  assert.equal(g.players[1].tokenKind, 6);

  const restored = GameState.deserialize(JSON.parse(JSON.stringify(g.serialize())));
  assert.equal(restored.players[0].tokenKind, 3);
  assert.equal(restored.players[1].tokenKind, 6);

  // Old save without tokenKind falls back to player id % 8
  const legacy = JSON.parse(JSON.stringify(g.serialize()));
  for (const p of legacy.players) delete p.tokenKind;
  const fromLegacy = GameState.deserialize(legacy);
  assert.equal(fromLegacy.players[0].tokenKind, 0);
  assert.equal(fromLegacy.players[1].tokenKind, 1);
});

await test('online lobby enforces unique character tokens, rename validation, and ping/pong', () => {
  const makeWs = () => {
    const sent = [];
    return { readyState: 1, sent, send(raw) { sent.push(JSON.parse(raw)); } };
  };
  const wsA = makeWs();
  const wsB = makeWs();

  // ping / pong
  onMessage(wsA, { t: 'ping', ts: 12345 });
  assert.deepEqual(wsA.sent.at(-1), { t: 'pong', ts: 12345 });

  // A creates room with token 3 (dragon boat)
  onMessage(wsA, { t: 'create', name: 'Alice', tokenIdx: 3 });
  const roomMsg = wsA.sent.find((m) => m.t === 'room');
  assert.ok(roomMsg?.code);
  const code = roomMsg.code;
  const room = rooms.get(code);
  assert.equal(room.slots[0].tokenIdx, 3);

  // B tries to join with the same token 3 -> server assigns a free token instead
  onMessage(wsB, { t: 'join', code, name: 'Bob', tokenIdx: 3 });
  assert.notEqual(room.slots[1].tokenIdx, 3, 'joining player gets an unused token');

  // B tries to switch to A's token 3 -> rejected with error
  const prevB = room.slots[1].tokenIdx;
  wsB.sent.length = 0;
  onMessage(wsB, { t: 'setToken', tokenIdx: 3 });
  assert.equal(room.slots[1].tokenIdx, prevB, 'duplicate token rejected');
  assert.ok(wsB.sent.some((m) => m.t === 'error'), 'error sent on duplicate token');

  // B switches to free token 5 -> accepted
  onMessage(wsB, { t: 'setToken', tokenIdx: 5 });
  assert.equal(room.slots[1].tokenIdx, 5);

  // Rename: duplicate rejected, unique accepted
  wsB.sent.length = 0;
  onMessage(wsB, { t: 'setName', name: 'Alice' });
  assert.equal(room.slots[1].name, 'Bob', 'duplicate name rejected');
  assert.ok(wsB.sent.some((m) => m.t === 'error'));

  onMessage(wsB, { t: 'setName', name: 'Bobby' });
  assert.equal(room.slots[1].name, 'Bobby');

  rooms.delete(code);
});

await test('roll for first turn picks highest total and re-rolls ties', async () => {
  const g = new GameState([{ name: 'A' }, { name: 'B' }, { name: 'C' }], { mode: 'party' });
  // Round 1: A=4+4=8, B=5+3=8 (tie!), C=2+1=3
  // Round 2 (tie-breaker A vs B): A=2+2=4, B=6+5=11 -> B wins!
  const dice = [4, 4, 5, 3, 2, 1, 2, 2, 6, 5];
  g.rollDie = () => dice.shift();
  const ties = [];
  const adapter = quietAdapter({
    onTurnOrderTie: async (leaders, max) => { ties.push({ ids: leaders.map(p => p.id), max }); },
  });
  const e = new Engine(g, adapter);
  await e._determineTurnOrder();
  assert.deepEqual(ties, [{ ids: [0, 1], max: 8 }], 'tie-breaker triggered for A and B at 8');
  assert.deepEqual(g.turnOrder, [1, 0, 2], 'B goes first, then A, then C');
  assert.equal(g.nextPlayerIndex(-1), 1);
  assert.equal(g.nextPlayerIndex(1), 0);
  assert.equal(g.nextPlayerIndex(0), 2);
  assert.equal(g.nextPlayerIndex(2), 1);

  const restored = GameState.deserialize(g.serialize());
  assert.deepEqual(restored.turnOrder, [1, 0, 2], 'turnOrder survives save/load');
});

await test('CSPRNG is tamper-resistant against Math.random hijack and unbiased on dice', () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  // 1. Default rng property is locked against external overwrite
  assert.throws(() => { g.rng = () => 0.99; }, TypeError, 'game.rng must be non-writable');

  // 2. Hijacking Math.random must not affect rollDie or cryptoRandomFloat
  const origMathRandom = Math.random;
  try {
    Math.random = () => 0.999999;
    const counts = [0, 0, 0, 0, 0, 0];
    const N = 12000;
    for (let i = 0; i < N; i++) {
      const d = g.rollDie();
      assert.ok(Number.isInteger(d) && d >= 1 && d <= 6);
      counts[d - 1]++;
    }
    const expected = N / 6;
    const chi2 = counts.reduce((s, c) => s + ((c - expected) ** 2) / expected, 0);
    assert.ok(chi2 < 30, `dice distribution should be uniform (chi2=${chi2.toFixed(2)}, counts=${counts})`);

    const f = cryptoRandomFloat();
    assert.ok(f >= 0 && f < 1, 'cryptoRandomFloat in [0, 1)');
    const arr = [0, 1, 2, 3, 4, 5, 6, 7];
    const shuf = cryptoShuffle(arr);
    assert.deepEqual([...shuf].sort((a, b) => a - b), arr, 'cryptoShuffle preserves all elements');
    assert.equal(cryptoRandomInt(5, 5), 5);
  } finally {
    Math.random = origMathRandom;
  }
});

await test('paid draw is blocked when hand is full and never charges for an empty draw', () => {
  const g = new GameState(twoPlayers(), { mode: 'tycoon' });
  const p = g.players[0];
  // Fill hand to HAND_CAP
  p.items = { remote: 1, permit: 2, charter: 1, boost: Math.max(1, HAND_CAP - 4) };
  assert.equal(g.countItems(p), HAND_CAP);
  const cashBefore = p.money;
  assert.equal(g.canPaidDraw(p), false, 'canPaidDraw must be false when hand is full');
  assert.equal(g.canFreeDraw(p), false, 'canFreeDraw must be false when hand is full');
  assert.equal(g.takeDraw(p, 'paid'), null, 'takeDraw returns null when hand is full');
  assert.equal(p.money, cashBefore, 'money must not be deducted when hand is full');

  // Use 1 card so there is room in hand
  g.useItem(p, 'boost');
  assert.equal(g.canPaidDraw(p), true, 'canPaidDraw becomes true once a hand slot is free');
  const res = g.takeDraw(p, 'paid');
  assert.ok(res && res.got.length === 1, 'paid draw returns an actual card');
  assert.equal(p.money, cashBefore - PAID_DRAW_COST, 'money deducted only when card is granted');
});

await test('black market supports selling hand cards, buying, and unlisting within HAND_CAP', () => {
  const g = new GameState(twoPlayers(), { mode: 'tycoon' });
  const seller = g.players[0];
  const buyer = g.players[1];
  seller.items = { remote: 1, permit: 1 };
  buyer.items = { permit: 1 };
  const sellerCash0 = seller.money;
  const buyerCash0 = buyer.money;

  // Seller lists a card from hand
  const listed = g.sellHandCardToMarket(seller, 'remote', ttc(15));
  assert.ok(listed && listed.id > 0);
  assert.equal(seller.items.remote, 0, 'card removed from seller hand');
  assert.equal(g.blackMarket.length, 1);

  // Buyer buys it
  const bought = g.buyFromMarket(buyer, listed.id);
  assert.ok(bought && bought.item === 'remote');
  assert.equal(buyer.items.remote, 1, 'card added to buyer hand');
  assert.equal(buyer.money, buyerCash0 - ttc(15));
  assert.equal(seller.money, sellerCash0 + ttc(15));
  assert.equal(g.blackMarket.length, 0);

  // Seller lists permit and then unlists it back to hand (even when already holding 1 permit)
  seller.items.permit = 2;
  const listed2 = g.sellHandCardToMarket(seller, 'permit', ttc(5));
  assert.ok(listed2);
  assert.equal(seller.items.permit, 1);
  const unlisted = g.unlistFromMarket(seller, listed2.id);
  assert.ok(unlisted && unlisted.item === 'permit');
  assert.equal(seller.items.permit, 2, 'unlisted duplicate card returned to hand without being dropped');
  assert.equal(g.blackMarket.length, 0, 'unlisted card removed from black market');

  // Buyer buys a card they already hold 1 copy of
  const listed3 = g.sellHandCardToMarket(seller, 'permit', ttc(5));
  assert.ok(listed3);
  const boughtDup = g.buyFromMarket(buyer, listed3.id);
  assert.ok(boughtDup && boughtDup.item === 'permit');
  assert.equal(buyer.items.permit, 2, 'bought duplicate card added to hand without being dropped');
  assert.equal(g.blackMarket.length, 0, 'bought card removed from black market');
});

await test('stock market tracks weighted avg cost basis, unrealized P&L, and survives save/load', () => {
  const g = new GameState(twoPlayers(), { mode: 'tycoon' });
  const p = g.players[0];
  const ind = g.stockGroups[0];
  // Own an unmortgaged property in `ind` to unlock trading
  const propIdx = g.tiles.findIndex(t => t.type === 'property' && t.color === ind);
  assert.ok(propIdx >= 0);
  g.owner[propIdx] = p.id;
  p.money = ttc(5000);

  const p1 = g.stockPrice(ind);
  const b1 = g.buyStock(p, ind, 2);
  assert.ok(b1 && p.stockAvgCost[ind] === p1, 'avg cost equals first buy unit price');

  // Price increases via industry boom, buy 2 more
  g.industry[ind] = 3;
  const p2 = g.stockPrice(ind);
  assert.ok(p2 > p1);
  g.buyStock(p, ind, 2);
  const expectedAvg = Math.round((2 * p1 + 2 * p2) / 4);
  assert.equal(p.stockAvgCost[ind], expectedAvg, 'weighted average cost updated accurately');

  const pos = g.stockPositionSummary(p, ind);
  assert.ok(pos && pos.side === 'long' && pos.qty === 4 && pos.avgPrice === expectedAvg);
  assert.equal(pos.pnl, pos.marketValue - pos.costBasis);

  const sum = g.stockPortfolioSummary(p);
  assert.equal(sum.positions, 1);
  assert.equal(sum.costBasis, pos.costBasis);

  const restored = GameState.deserialize(g.serialize());
  assert.equal(restored.players[0].stockAvgCost[ind], expectedAvg, 'stockAvgCost survives save/load');

  // Selling all resets avg cost to 0
  g.sellStock(p, ind, 4);
  assert.equal(p.stockAvgCost[ind], 0);
});

// ---------- One game, two modes: the shared match path ----------
function testMatch(g, humanAnswers = {}) {
  const shown = [];
  const view = { pause: async () => {}, log() {}, update() {}, presentAction(p, a, r) { shown.push({ p, a, r }); } };
  const human = { decide: async (kind) => humanAnswers[kind] };
  const brain = new AIBrain({ enabled: false, chat: async () => null }, g);
  return { match: createMatchAdapter({ game: g, brain, view, human }), shown };
}

await test('player actions charge no extra stamina (online used to take 5 per action)', () => {
  const g = new GameState(twoPlayers(), { mode: 'tycoon' });
  const p = g.players[0];
  const before = p.stamina;
  assert.ok(performAction(g, p, { op: 'borrow', amount: ttc(100) }).ok);
  assert.ok(performAction(g, p, { op: 'repay', amount: ttc(50) }).ok);
  assert.equal(p.stamina, before);
});

await test('end-of-turn actions are refused while waiting for the roll, and only on your turn', async () => {
  const g = new GameState(twoPlayers(), { mode: 'tycoon' });
  const [a, b] = g.players;
  const { match } = testMatch(g);
  match.phase('waitRoll', a);
  assert.equal((await match.act(a, { op: 'draw' })).ok, false, 'no paid draw before rolling');
  assert.equal((await match.act(b, { op: 'borrow', amount: ttc(100) })).ok, false, 'not your turn');
  assert.ok((await match.act(a, { op: 'borrow', amount: ttc(100) })).ok, 'bank is open before rolling');
  match.phase('endTurn', a);
  a.items = { remote: 0, boost: 0, permit: 0, charter: 0 };
  const r = await match.act(a, { op: 'draw' });
  assert.ok(r.ok, r.error);
});

await test('the calendar closes the stock market at weekends in every mode', async () => {
  const g = new GameState(twoPlayers(), { mode: 'tycoon' });
  const a = g.players[0];
  const { match } = testMatch(g);
  for (let d = 0; d < 5; d++) match.phase('roundEnd');
  assert.equal(g.isMarketOpen(), false, 'day 6 is a Saturday');
  match.phase('endTurn', a);
  const ind = g.stockGroups[0];
  const r = await match.act(a, { op: 'buyStock', ind, n: 1 });
  assert.equal(r.ok, false);
  assert.equal(a.stocks[ind], 0);
  const snap = JSON.parse(JSON.stringify(g.netSnapshot()));
  assert.equal(snap.marketOpen, false, 'online snapshot carries the market state');
  assert.equal(snap.calendarMeta.dayNumber, 5);
  assert.equal(snap.chanceDeck, undefined, 'card deck order stays secret');
  for (let d = 0; d < 2; d++) match.phase('roundEnd');
  assert.equal(g.isMarketOpen(), true, 'open again on Monday');
});

await test('a private share sale waits for the other person to agree', async () => {
  const g = new GameState(twoPlayers(), { mode: 'tycoon' });
  const [a, b] = g.players;
  a.items.charter = 1;
  a.money = ttc(5000);
  b.money = ttc(5000);
  assert.ok(g.foundCompany(a, g.stockGroups[0]));
  const no = testMatch(g, { consent: false });
  no.match.phase('waitRoll', a);
  const r1 = await no.match.act(a, { op: 'privatePlacement', targetId: b.id, n: 1 });
  assert.equal(r1.ok, false);
  assert.equal(a.company.holders[b.id] || 0, 0);
  const yes = testMatch(g, { consent: true });
  yes.match.phase('waitRoll', a);
  const r2 = await yes.match.act(a, { op: 'privatePlacement', targetId: b.id, n: 1 });
  assert.ok(r2.ok, r2.error);
  assert.ok((a.company.holders[b.id] || 0) > 0);
  assert.equal(yes.shown.at(-1).r.ok, true, 'the result is shown to everyone');
});

await test('online mirror keeps the same game and player objects across snapshots', () => {
  const g = new GameState(twoPlayers(), { mode: 'party' });
  const mirror = new GameState([], { mapId: g.mapId, mode: g.modeId });
  mirror.applySnapshot(JSON.parse(JSON.stringify(g.netSnapshot({ includeKline: true }))));
  const p0 = mirror.players[0];
  g.players[0].money = 123;
  g.owner[1] = 0;
  mirror.applySnapshot(JSON.parse(JSON.stringify(g.netSnapshot())));
  assert.equal(mirror.players[0], p0, 'an open panel holding the player sees new values');
  assert.equal(p0.money, 123);
  assert.equal(mirror.owner[1], 0);
  assert.ok(Object.keys(mirror.kline).length > 0, 'K-line kept when a snapshot leaves it out');
});

let failed = 0;
for (const [name, ok, err] of results) {
  console.log(`${ok ? '✅' : '❌'} ${name}`);
  if (!ok) { failed++; console.log('   ', err?.message); }
}
if (failed) process.exit(1);
console.log(`\n${results.length} rule tests passed`);
