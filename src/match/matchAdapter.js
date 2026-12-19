// The one adapter the Engine talks to, in every mode.
//
//   Engine ──> match adapter ──> view   (presentation: logs, animations, banners)
//                     │
//                     ├──> human input  (prompts for a person: a modal offline, a network ask online)
//                     └──> AI seat      (src/match/aiSeat.js, the same AI offline and online)
//
// Offline, `view` and `human` are the BrowserPresenter. Online, the server passes a view that sends each
// call to the browsers (which hand it to the same BrowserPresenter) and a human input that asks the
// player's browser. Rules, AI, player actions and the calendar therefore live in one place.
//
// Any engine call this file does not handle is passed to `view` unchanged, so a new presentation hook in
// the engine only needs a method on the presenter to work in both modes.
import { GameClock } from '../core/gameClock.js';
import { tr } from '../i18n/index.js';
import { performAction, actionConsent, normalizeAction, END_TURN_ONLY_OPS } from '../core/actions.js';
import { createAiSeat } from './aiSeat.js';

/** Engine calls that wait for a decision from the player whose turn it is. */
export const DECISIONS = {
  waitFirstTurnRoll: { def: true },
  waitRoll: { def: { type: 'roll' } },
  waitEndTurn: { def: null },
  promptBuy: { def: false },
  promptJail: { def: 'roll' },
  promptItemUse: { def: false },
  promptBankPledge: { def: false },
  askAuction: { def: 0 },
  consent: { def: false },
};

const noop = () => undefined;

/**
 * @param {object} o
 * @param {import('../core/state.js').GameState} o.game
 * @param {object} o.brain AIBrain
 * @param {object} o.view presentation target (BrowserPresenter offline, network view online)
 * @param {object} o.human `decide(kind, player, args)` → Promise of the player's answer
 * @param {(p: object) => boolean} [o.isBot] whether the computer plays this seat (default: p.isAI)
 */
export function createMatchAdapter({ game, brain, view, human, isBot = (p) => !!p?.isAI }) {
  const g = game;
  const state = { activeId: -1, phase: null, jailRoll: false };
  const clock = new GameClock({ dayNumber: g.calendarMeta?.dayNumber ?? 0 });
  g.syncCalendar?.(clock);
  const snap = new Map(); // bankrupt / custody snapshot → AI remarks

  const say = (p, text) => { if (text) view.say?.(p, text); };
  const banter = (p, kind) => {
    if (!isBot(p) || !brain?.banter) return;
    // Large tables: throttle remarks so the chat stays readable.
    if (g.players.length > 8 && g.rng() > 0.3 && kind !== 'bankrupt' && kind !== 'win') return;
    Promise.resolve(brain.banter(p, kind)).then(text => say(p, text)).catch(noop);
  };

  /** Whether `p` may do `action` right now (their turn, in a phase that has that button). */
  function canAct(p, action) {
    if (!p || p.bankrupt || state.activeId !== p.id) return false;
    if (state.phase !== 'waitRoll' && state.phase !== 'endTurn') return false;
    if (state.phase === 'waitRoll' && END_TURN_ONLY_OPS.has(action?.op)) return false;
    return true;
  }

  /**
   * Run a player action (the same path for a human click, an online op and an AI plan step):
   * check it is allowed now, ask another player's consent when needed, apply it, then show it.
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async function act(p, raw, { fromAi = false } = {}) {
    const action = normalizeAction(raw);
    if (!action) return { ok: false, error: tr('server.ops.unknownAction') };
    if (!canAct(p, action)) return { ok: false, error: tr('match.notYourTurn') };
    const consent = fromAi ? null : actionConsent(g, p, action);
    if (consent) {
      const other = g.players[consent.playerId];
      const yes = isBot(other) ? true : await human.decide('consent', other, [other, { fromId: p.id, text: consent.text }]);
      if (!yes) {
        const r = { ok: false, error: tr('match.offerDeclined', { name: other.name }) };
        view.presentAction?.(p, action, r);
        return r;
      }
      if (!canAct(p, action)) return { ok: false, error: tr('match.notYourTurn') };
    }
    const r = performAction(g, p, action);
    await view.presentAction?.(p, action, r);
    if (r.ok) adapter.update();
    return r;
  }

  async function decide(kind, p, args) {
    if (isBot(p)) return ai[kind](...args);
    return human.decide(kind, p, args);
  }

  const handlers = {
    get state() { return state; },
    get clock() { return clock; },
    act,
    canAct,
    isBot,

    update() {
      for (const p of g.players) {
        const prev = snap.get(p.id) || { bankrupt: p.bankrupt, inJail: p.inJail };
        if (!prev.bankrupt && p.bankrupt) banter(p, 'bankrupt');
        else if (!prev.inJail && p.inJail && !p.bankrupt) banter(p, 'jail');
        snap.set(p.id, { bankrupt: p.bankrupt, inJail: p.inJail });
      }
      return view.update?.();
    },

    phase(name, p) {
      if (p && typeof p.id === 'number') state.activeId = p.id;
      state.phase = name;
      if (name === 'jailRoll' || name === 'waitRoll') state.jailRoll = name === 'jailRoll';
      if (name === 'turnStart') {
        state.jailRoll = false;
        clock.onTurnStart();
        g.syncCalendar?.(clock);
      }
      if (name === 'roundEnd') {
        const info = clock.onRoundComplete();
        g.syncCalendar?.(clock);
        view.log?.(info.marketOpen
          ? tr('main.tMarketOpenRoundComplete', { infoTPlus: info.tPlus, infoWeekday: info.weekday })
          : tr('main.dayMarketClosedWeekend', { clockDayIndex: clock.dayIndex, infoWeekday: info.weekday }), 'turn');
        view.onCalendar?.(info);
      }
      return view.phase?.(name, p);
    },

    onEvent(p, kind, extra) {
      view.onEvent?.(p, kind, extra);
      banter(p, kind);
    },

    async gameOver(winner) {
      state.activeId = -1;
      state.phase = 'over';
      if (isBot(winner)) banter(winner, 'win');
      return view.gameOver?.(winner);
    },

    // ---------- Decisions ----------
    waitFirstTurnRoll(p, info) {
      state.activeId = p.id;
      state.phase = 'firstTurn';
      return decide('waitFirstTurnRoll', p, [p, info]);
    },
    waitRoll(p) {
      state.activeId = p.id;
      const jailRoll = state.jailRoll;
      state.phase = jailRoll ? 'jailRoll' : 'waitRoll';
      return decide('waitRoll', p, isBot(p) ? [p, { jailRoll }] : [p]);
    },
    waitEndTurn(p) {
      state.activeId = p.id;
      state.phase = 'endTurn';
      return decide('waitEndTurn', p, [p]);
    },
    promptBuy(p, tileIdx) { return decide('promptBuy', p, [p, tileIdx]); },
    promptJail(p, ctx) { return decide('promptJail', p, [p, ctx]); },
    promptItemUse(p, item, ctx) { return decide('promptItemUse', p, [p, item, ctx]); },
    promptBankPledge(p, ctx) { return decide('promptBankPledge', p, [p, ctx]); },
    askAuction(tileIdx, minBid, bidder) { return decide('askAuction', bidder, [tileIdx, minBid, bidder]); },
  };

  const ai = createAiSeat({ game: g, brain, view, act });

  // Everything else the engine calls goes straight to the view (log, animations, notices, …).
  const adapter = new Proxy(handlers, {
    get(target, name) {
      if (name in target) return target[name];
      if (typeof name !== 'string') return undefined;
      const fn = view[name];
      return typeof fn === 'function' ? fn.bind(view) : noop;
    },
    has() { return true; },
  });
  return adapter;
}
