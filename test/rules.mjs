// Regression tests for specific rule bugs (headless, no browser).
// Run: npm run test:rules
import assert from 'node:assert/strict';
import { GameState, JAIL_INDEX, JAIL_FINE } from '../src/core/state.js';
import { Engine } from '../src/core/engine.js';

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

let failed = 0;
for (const [name, ok, err] of results) {
  console.log(`${ok ? '✅' : '❌'} ${name}`);
  if (!ok) { failed++; console.log('   ', err?.message); }
}
if (failed) process.exit(1);
console.log(`\n${results.length} rule tests passed`);
