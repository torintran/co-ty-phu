// Decisions for a seat played by the computer (an AI player, or an online player who left).
// Shared by the offline game and the online server, so an AI plays the same way in both modes.
// DOM-free. Talks to the screen only through `view` (the match adapter's presentation side).
import { TILES, ttc } from '../data/tiles.js';
import { normalizeAction } from '../core/actions.js';

const ownable = (t) => !!t && ['property', 'railroad', 'utility'].includes(t.type);

/** How much the AI likes landing on tile `idx` (used for the loaded die). */
export function scoreLanding(g, p, idx) {
  const tiles = g.tiles || TILES;
  const t = tiles[idx];
  if (!ownable(t)) {
    return { tax: -1.5, gotojail: -4, chance: 0.3, chest: 0.2 }[t.type] ?? 0;
  }
  const o = g.owner[idx];
  if (o === -1) {
    if (p.money < t.price) return 0;
    let s = 2;
    if (t.type === 'property' && g.groupTiles(t.color).every(i => i === idx || g.owner[i] === p.id)) s += 3;
    return s;
  }
  if (o === p.id) return 0.5;
  return -Math.min(4, g.calcRent(idx) / 100);
}

/**
 * Turn an AI plan step into a legal action (the plan may name a target that is no longer valid),
 * or null when the step cannot be done. The result goes through performAction like a human's click.
 */
export function resolveAiAction(g, p, step) {
  const a = normalizeAction(step);
  if (!a?.op) return null;
  const n = Math.max(1, Math.min(20, Number(a.n) || 1));
  switch (a.op) {
    case 'borrow':
      return { op: 'borrow', amount: Math.max(ttc(50), Number(a.amount) || ttc(300)) };
    case 'repay':
      return { op: 'repay', amount: Math.max(1, Number(a.amount) || p.debt) };
    case 'invest': {
      const f = g.players[Number(a.founderId)];
      if (!f?.company) return null;
      const fromFloat = a.fromFloat !== false;
      if (g.canInvestCompany(p, f, n, fromFloat)) return { op: 'invest', founderId: f.id, n, fromFloat };
      if (g.canInvestCompany(p, f, n, !fromFloat)) return { op: 'invest', founderId: f.id, n, fromFloat: !fromFloat };
      return null;
    }
    case 'draw':
      return g.canPaidDraw(p) ? { op: 'draw' } : null;
    case 'playCard':
      return resolveAiCard(g, p, a);
    default:
      return a;
  }
}

function resolveAiCard(g, p, a) {
  const item = a.item;
  if (!item || (p.items?.[item] || 0) <= 0 || g.itemBlockReason(p, item)) return null;
  const pickTarget = (score) => {
    const legal = g.cardTargetPlayers(p, item);
    const wanted = legal.find(o => o.id === Number(a.targetId));
    return wanted || legal.sort((x, y) => score(y) - score(x))[0] || null;
  };
  switch (item) {
    case 'rob':
    case 'audit': {
      const t = pickTarget(o => o.money);
      return t ? { op: 'playCard', item, targetId: t.id } : null;
    }
    case 'hibernate':
    case 'poach':
    case 'freeze': {
      const t = pickTarget(o => g.netWorth(o));
      return t ? { op: 'playCard', item, targetId: t.id } : null;
    }
    case 'demolish': {
      const legal = g.cardTargetTiles(p, 'demolish');
      let tile = Number(a.tileIdx);
      if (!legal.includes(tile)) tile = legal.sort((x, y) => g.calcRent(y) - g.calcRent(x))[0] ?? -1;
      return tile >= 0 ? { op: 'playCard', item, tileIdx: tile } : null;
    }
    case 'swap':
      return { op: 'playCard', item, myTile: Number(a.myTile), tileIdx: Number(a.theirTile ?? a.tileIdx) };
    case 'intel': {
      const keys = g.stockIndustries();
      return { op: 'playCard', item, ind: keys.includes(a.ind) ? a.ind : keys[0], mode: a.mode === 'down' ? 'down' : 'up' };
    }
    case 'warp': {
      const legal = g.cardTargetTiles(p, 'warp');
      const own = g.playerProperties(p.id).filter(i => legal.includes(i));
      const tile = Number(a.tileIdx);
      const pick = legal.includes(tile) ? tile : (own[Math.floor(g.rng() * own.length)] ?? legal[0]);
      return pick == null ? null : { op: 'playCard', item, tileIdx: pick };
    }
    default:
      return { op: 'playCard', item };
  }
}

/**
 * The computer's side of every decision the engine asks for.
 * `ctx`: { game, brain, view, act(p, action) } — act runs an action exactly as for a human.
 */
export function createAiSeat(ctx) {
  const { game: g, brain, view } = ctx;
  const pause = (ms) => view.pause(ms);

  return {
    async waitFirstTurnRoll(p) {
      view.botThinking?.(p, 'firstTurn');
      await pause(320);
    },

    async waitRoll(p, { jailRoll = false } = {}) {
      view.botThinking?.(p, 'roll');
      await pause(400);
      if (jailRoll || p.inJail) return { type: 'roll', opSeconds: 0 };
      if (p.money < ttc(10)) return { type: 'skip', opSeconds: 0 };
      const landingScores = {};
      for (let k = 1; k <= 6; k++) landingScores[k] = scoreLanding(g, p, (p.position + k) % g.tiles.length);
      const d = (await brain.decideRoll(p, landingScores)) || { type: 'roll' };
      if (d.say) view.say?.(p, d.say);
      if (d.type === 'remote' && (p.items.remote || 0) > 0) {
        return { type: 'remote', total: Math.max(1, Math.min(6, Math.round(Number(d.total) || 4))), opSeconds: 0 };
      }
      return { type: 'roll', boost: !!d.boost && (p.items.boost || 0) > 0, opSeconds: 0 };
    },

    async waitEndTurn(p) {
      view.botThinking?.(p, 'endTurn');
      const plan = await brain.planTurnEnd(p);
      if (plan?.say) view.say?.(p, plan.say);
      for (const step of plan?.actions || []) {
        if (p.bankrupt) break;
        try {
          const action = resolveAiAction(g, p, step);
          if (action) await ctx.act(p, action, { fromAi: true });
        } catch (e) {
          console.warn('[ai action]', step, e);
        }
      }
      await pause(400);
    },

    async promptBuy(p, tileIdx) {
      const r = await brain.decideBuy(p, tileIdx);
      if (r?.say) view.say?.(p, r.say);
      return !!r?.buy;
    },

    async promptJail(p, opts) {
      await pause(400);
      return brain.decideJail(p, opts);
    },

    async promptItemUse(p, item, info) {
      return !!(await brain.decideItemUse(p, item, info));
    },

    async promptBankPledge(p) {
      return p.money < ttc(250) && g.rng() < 0.65;
    },

    // The engine bids for AI players itself; this is only reached for a seat the computer took over.
    async askAuction() { return 0; },

    async consent() { return true; },
  };
}
