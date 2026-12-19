// Shared match path (no browser): the Engine driven through createMatchAdapter, as offline and online both do.
// - bot games: every seat is played by src/match/aiSeat.js (the AI both modes use)
// - scripted "human" seats: decisions and panel actions go through match.act → performAction
// Checks game invariants after every update. Run: node test/match.mjs [games]
import { GameState } from '../src/core/state.js';
import { Engine } from '../src/core/engine.js';
import { AIBrain } from '../src/llm/ai.js';
import { createMatchAdapter } from '../src/match/matchAdapter.js';
import { performAction } from '../src/core/actions.js';
import { GAME_MODES } from '../src/maps/registry.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function headlessView(g, errors, stats) {
  return {
    pause: () => Promise.resolve(),
    log() {},
    say() { stats.says++; },
    presentAction(p, action, r) { if (r.ok) stats.actions[action.op + (action.item ? ':' + action.item : '')] = (stats.actions[action.op + (action.item ? ':' + action.item : '')] || 0) + 1; },
    update() {
      for (const p of g.players) {
        if (!Number.isFinite(p.money)) errors.push(`money NaN: ${p.name}`);
        if (p.money < 0) errors.push(`negative money: ${p.name} ${p.money}`);
        if (p.debt < 0) errors.push(`negative debt: ${p.name}`);
        for (const [k, v] of Object.entries(p.items)) if (v < 0) errors.push(`negative item ${k}: ${p.name}`);
      }
      for (let i = 0; i < g.tiles.length; i++) {
        if (g.houses[i] < 0 || g.houses[i] > 5) errors.push(`bad houses at ${i}`);
        const o = g.owner[i];
        if (o >= 0 && g.players[o].bankrupt) errors.push(`bankrupt owner at ${i}`);
      }
    },
  };
}

/** A person who clicks around: buys, builds, borrows, trades stocks, plays cards — via match.act. */
function scriptedHuman(getMatch, g, rng, stats) {
  const rejected = (r) => { if (!r.ok) stats.rejected++; };
  return {
    async decide(kind, p, args) {
      const match = getMatch();
      switch (kind) {
        case 'waitFirstTurnRoll': return true;
        case 'waitRoll': {
          // Try an end-of-turn-only action in the roll phase: it must be refused.
          const r = await match.act(p, { op: 'draw' });
          if (r.ok) stats.wrongPhase++;
          if (rng() < 0.3) rejected(await match.act(p, { op: 'borrow', amount: 100 }));
          return { type: 'roll', boost: (p.items.boost || 0) > 0 && rng() < 0.3 };
        }
        case 'waitEndTurn': {
          for (const i of g.playerProperties(p.id)) if (g.canBuild(p, i)) rejected(await match.act(p, { op: 'build', tileIdx: i }));
          if (g.isMarketOpen() && p.money > 600) {
            const k = g.stockGroups[Math.floor(rng() * g.stockGroups.length)];
            rejected(await match.act(p, { op: 'buyStock', ind: k, n: 1 }));
          }
          if (p.money > 400 && g.canPaidDraw(p)) rejected(await match.act(p, { op: 'draw' }));
          for (const item of Object.keys(p.items)) {
            if ((p.items[item] || 0) <= 0 || g.itemBlockReason(p, item)) continue;
            const t = g.cardTargetPlayers(p, item)[0];
            const tile = g.cardTargetTiles(p, item)[0];
            const r = performAction(g, p, { op: 'playCard', item, targetId: t?.id, tileIdx: tile }); // direct: no phase check
            if (r.ok) stats.actions['playCard:' + item] = (stats.actions['playCard:' + item] || 0) + 1;
            break;
          }
          if (p.debt > 0 && p.money > 900) rejected(await match.act(p, { op: 'repay', amount: 'all' }));
          return null;
        }
        case 'promptBuy': return rng() < 0.7 && p.money - g.tiles[args[1]].price > 100;
        case 'promptJail': return args[1]?.hasCard ? 'card' : 'roll';
        case 'consent': return rng() < 0.5;
        default: return false;
      }
    },
  };
}

const N = Number(process.argv[2] || 60);
const errors = [];
const stats = { says: 0, actions: {}, rejected: 0, wrongPhase: 0 };
let finished = 0;
for (let s = 1; s <= N; s++) {
  const rng = mulberry32(s * 104729);
  const n = 2 + Math.floor(rng() * 5);
  const withHumans = s % 2 === 0;
  const configs = Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isAI: !(withHumans && i < 2) }));
  const modes = Object.keys(GAME_MODES);
  const game = new GameState(configs, { rng, mode: modes[s % modes.length] });
  const brain = new AIBrain({ enabled: false, chat: async () => null }, game);
  const gErr = [];
  let match = null;
  match = createMatchAdapter({
    game, brain,
    view: headlessView(game, gErr, stats),
    human: scriptedHuman(() => match, game, rng, stats),
  });
  const engine = new Engine(game, match);
  try {
    const winner = await engine.run();
    if (!winner) errors.push(`seed ${s}: no winner`);
    else finished++;
  } catch (e) {
    errors.push(`seed ${s}: EXCEPTION ${e.stack}`);
  }
  errors.push(...gErr.slice(0, 3).map(e => `seed ${s}: ${e}`));
}
if (stats.wrongPhase) errors.push(`an end-of-turn action ran in the roll phase ${stats.wrongPhase}×`);
console.log(`finished ${finished}/${N} · AI remarks ${stats.says} · refused actions ${stats.rejected}`);
console.log('actions:', Object.entries(stats.actions).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' '));
if (errors.length) {
  console.error(`\n${errors.length} problem(s):`);
  errors.slice(0, 12).forEach(e => console.error('  ' + e));
  process.exit(1);
}
console.log('✅ shared match path OK');
