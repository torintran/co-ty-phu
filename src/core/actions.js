// Player actions during a turn (build, bank, company, stocks, black market, hand cards).
// One implementation for every mode: the offline game, the online server and the AI all call
// performAction(), so a rule or a new action added here works the same everywhere.
// DOM-free: runs in the browser and in Node.
import { tr } from '../i18n/index.js';
import { HAND_CAP, ITEMS, formatMoney, ttc } from '../data/tiles.js';

const STOCK_OPS = new Set(['buyStock', 'sellStock', 'openShort', 'coverShort']);
/** Actions that change the stock market (clients then also refresh the K-line charts). */
export const KLINE_OPS = new Set([...STOCK_OPS, 'playCard:intel']);

/** Actions allowed only in the end-of-turn phase (the stock screen trades, the draw button and the hand
 * cards are live only then); building, bank, company, investing and the black market work before rolling too. */
export const END_TURN_ONLY_OPS = new Set([...STOCK_OPS, 'draw', 'playCard']);

/** Normalise legacy op names sent by older clients. */
const ALIASES = {
  stockBuy: 'buyStock', stockSell: 'sellStock', stockShort: 'openShort', stockCover: 'coverShort',
  paidDraw: 'draw', drawPack: 'draw', demolish: 'playCard', intel: 'playCard',
};

export function normalizeAction(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const a = { ...raw };
  const op = ALIASES[a.op] || a.op;
  if (a.op === 'demolish') a.item = 'demolish';
  if (a.op === 'intel') { a.item = 'intel'; a.ind = a.ind ?? a.industry; }
  a.op = op;
  if (a.industry != null && a.ind == null) a.ind = a.industry;
  if (a.targetTile != null && a.tileIdx == null) a.tileIdx = a.targetTile;
  return a;
}

const qty = (v, def = 1) => Math.max(1, Math.min(20, Math.round(Number(v) || def)));
const int = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const fail = (key, vars) => ({ ok: false, error: tr(key, vars) });
const itemMeta = (item) => ITEMS[item] || { icon: '🃏', name: item };

/**
 * Whether `action` needs the consent of another player before it runs, and whose.
 * Selling or buying company shares privately with a human is agreed to by that human.
 * @returns {{ playerId: number, text: string } | null}
 */
export function actionConsent(g, p, raw) {
  const a = normalizeAction(raw);
  if (!a) return null;
  if (a.op === 'invest' && !a.fromFloat) {
    const f = g.players[int(a.founderId)];
    if (!f || f.isAI) return null;
    const n = qty(a.n);
    const unit = g.companySharePrice(f);
    return {
      playerId: f.id,
      text: tr('ui.investMarket.wantsToBuySharesOf', { meName: p.name, n, money: formatMoney(unit), money2: formatMoney(unit * n) }),
    };
  }
  if (a.op === 'privatePlacement') {
    const t = g.players[int(a.targetId)];
    if (!t || t.isAI) return null;
    const n = qty(a.n);
    const unit = g.companySharePrice(p);
    return {
      playerId: t.id,
      text: tr('ui.company.offersYouPrivateSharesSh', { playerName: p.name, n, money: formatMoney(unit), money2: formatMoney(unit * n) }),
    };
  }
  return null;
}

/**
 * Run one player action on the game state.
 * @param {import('./state.js').GameState} g
 * @param {object} p acting player
 * @param {object} raw `{ op, ...params }`
 * @returns {{ ok: true, log: string, cls?: string, sound?: string, cast?: string, tele?: {from:number,to:number},
 *   market?: boolean, kline?: boolean } | { ok: false, error: string }}
 */
export function performAction(g, p, raw) {
  const a = normalizeAction(raw);
  if (!a || typeof a.op !== 'string') return fail('server.ops.unknownAction');
  if (!p || p.bankrupt) return fail('server.ops.unknownAction');
  const tiles = g.tiles;
  const groups = g.groups;
  const tileOk = (i) => Number.isInteger(i) && i >= 0 && i < tiles.length;
  const grp = (k, icon = '📈') => groups[k] || { icon, name: k };

  if (STOCK_OPS.has(a.op)) {
    if (!g.stockGroups.includes(a.ind)) return fail('server.ops.invalidIndustry');
    if (g.isMarketOpen?.() === false) return fail('ui.stockMarket.marketClosed');
  }

  switch (a.op) {
    // ---------- Build ----------
    case 'build': {
      const i = int(a.tileIdx);
      if (!tileOk(i) || !g.canBuild(p, i)) {
        return fail((p.items?.permit || 0) < 1 ? 'ui.build.requiresBuildPermit' : 'ui.build.cannotBuild');
      }
      if (!g.buyHouse(p, i)) return fail('ui.build.cannotBuild');
      return { ok: true, log: tr('ui.build.built1LevelOn', { playerName: p.name, tilesName: tiles[i].name }), cls: 'good' };
    }
    case 'sellHouse': {
      const i = int(a.tileIdx);
      if (!tileOk(i) || !g.canSellHouse(p, i)) return fail('server.ops.noBuildingsToSellHere');
      g.sellHouse(p, i);
      return { ok: true, log: tr('server.ops.sold1BuildingLevelOn', { pName: p.name, tilesName: tiles[i].name }), cls: 'card' };
    }

    // ---------- Bank ----------
    case 'borrow': {
      const amt = Math.max(1, Math.round(Number(a.amount) || 0));
      if (!g.canBorrow(p, amt)) return fail('server.ops.exceedsCreditLimit');
      g.borrow(p, amt);
      return { ok: true, log: tr('common.borrowedFromTheBank', { pName: p.name, money: formatMoney(amt) }), cls: 'card' };
    }
    case 'repay': {
      const amt = a.amount === 'all' ? p.debt : Math.max(1, Math.round(Number(a.amount) || 0));
      if (!(p.debt > 0) || !(p.money > 0)) return fail('server.ops.nothingToRepay');
      const r = g.repay(p, amt);
      if (!(r > 0)) return fail('server.ops.nothingToRepay');
      return { ok: true, log: tr('common.repaidInLoans', { pName: p.name, money: formatMoney(r) }), cls: 'good' };
    }
    case 'mortgage': {
      const i = int(a.tileIdx);
      if (!tileOk(i) || !g.canMortgage(p, i)) return fail('server.ops.cannotMortgageThisProperty');
      g.mortgage(p, i);
      return { ok: true, log: tr('server.ops.mortgaged', { pName: p.name, tilesName: tiles[i].name, money: formatMoney(g.mortgageValue(i)) }), cls: 'card' };
    }
    case 'unmortgage': {
      const i = int(a.tileIdx);
      if (!tileOk(i) || !g.canUnmortgage(p, i)) return fail('server.ops.cannotUnmortgageThisProperty');
      g.unmortgage(p, i);
      return { ok: true, log: tr('server.ops.unmortgaged', { pName: p.name, tilesName: tiles[i].name }), cls: 'good' };
    }

    // ---------- Company ----------
    case 'foundCompany': {
      const ind = a.ind;
      if (!g.stockGroups.includes(ind)) return fail('server.ops.invalidIndustry');
      if (!g.canFoundCompany(p)) {
        return fail((p.items?.charter || 0) < 1 ? 'ui.company.requiresCompanyCharter' : 'ui.company.insufficientCashOrAlreadyOwn');
      }
      if (!g.foundCompany(p, ind)) return fail('ui.company.failedToFoundCompany');
      const gi = grp(ind, '🏢');
      return { ok: true, log: tr('ui.company.foundedACompany', { playerName: p.name, indIcon: gi.icon, indName: gi.name }), cls: 'good' };
    }
    case 'upgradeCompany': {
      if (!g.canUpgradeCompany(p)) {
        return fail((p.items?.charter || 0) < 1 ? 'ui.company.requiresCompanyCharter2' : 'ui.company.cannotUpgradeCashLevel');
      }
      if (!g.upgradeCompany(p)) return fail('ui.company.upgradeFailed');
      return { ok: true, log: tr('ui.company.upgradedTheirCompanyToLv', { playerName: p.name, companyLevel: p.company.level }), cls: 'good' };
    }
    case 'ipo': {
      if (!g.canIPO(p)) return fail('ui.company.cannotLaunchIpoYet');
      const r = g.doIPO(p);
      if (!r) return fail('ui.company.cannotLaunchIpoYet');
      return { ok: true, log: tr('ui.company.launchedIpoIssuedShRaised', { playerName: p.name, rN: r.n, money: formatMoney(r.raised) }), cls: 'good' };
    }
    case 'pledge': {
      const n = qty(a.n, 5);
      if (!g.canPledgeShares(p, n)) return fail('ui.company.cannotPledgeShares');
      const r = g.pledgeSharesForLoan(p, n);
      if (!r) return fail('ui.company.cannotPledgeShares');
      return { ok: true, log: tr('ui.company.pledgedSharesForALoan', { playerName: p.name, rN: r.n, money: formatMoney(r.loan) }), cls: 'card' };
    }
    case 'unpledge': {
      const n = Math.min(qty(a.n, 5), p.company?.pledged || 0);
      const r = n > 0 ? g.unpledgeShares(p, n) : null;
      if (!r) return fail('ui.company.redeemFailedInsufficientCashOr');
      return { ok: true, log: tr('ui.company.redeemedPledgedShares', { playerName: p.name, rN: r.n, money: formatMoney(r.cost) }), cls: 'good' };
    }
    case 'privatePlacement': {
      const t = g.players[int(a.targetId)];
      const n = qty(a.n);
      if (!p.company || !t || t.id === p.id || t.bankrupt) return fail('ui.company.transactionFailed');
      if (!g.canInvestCompany(t, p, n, false)) return fail('ui.company.transactionFailed');
      const r = g.investCompany(t, p, n, false);
      if (!r) return fail('ui.company.transactionFailed');
      return { ok: true, log: tr('ui.company.soldPrivateSharesTo', { playerName: p.name, rN: r.n, tName: t.name, money: formatMoney(r.cost) }), cls: 'good' };
    }
    case 'invest': {
      const f = g.players[int(a.founderId)];
      const n = qty(a.n);
      const fromFloat = !!a.fromFloat;
      const failKey = fromFloat ? 'ui.investMarket.insufficientFloatOrCash' : 'common.cannotInvest';
      if (!f || f.id === p.id || !g.canInvestCompany(p, f, n, fromFloat)) return fail(failKey);
      const r = g.investCompany(p, f, n, fromFloat);
      if (!r) return fail(failKey);
      return {
        ok: true,
        log: fromFloat
          ? tr('ui.investMarket.boughtIpoSharesOfS', { meName: p.name, rN: r.n, fName: f.name, money: formatMoney(r.cost) })
          : tr('ui.investMarket.investedInSharesOfS', { meName: p.name, rN: r.n, fName: f.name, money: formatMoney(r.cost) }),
        cls: 'good',
      };
    }

    // ---------- Stocks ----------
    case 'buyStock': {
      const n = qty(a.n);
      const r = g.canBuyStock(p, a.ind, n) ? g.buyStock(p, a.ind, n) : null;
      if (!r) return fail('ui.stockMarket.cannotBuyGateCashLimit');
      const gi = grp(a.ind);
      return { ok: true, kline: true, log: tr('ui.stockMarket.boughtLotsOf', { playerName: p.name, rN: r.n, grpIcon: gi.icon, grpName: gi.name, money: formatMoney(r.cost) }), cls: 'good' };
    }
    case 'sellStock': {
      const n = qty(a.n);
      const r = g.canSellStock(p, a.ind, n) ? g.sellStock(p, a.ind, n) : null;
      if (!r) return fail('ui.stockMarket.cannotSell');
      const gi = grp(a.ind);
      return { ok: true, kline: true, log: tr('ui.stockMarket.soldLotsOf', { playerName: p.name, rN: r.n, grpIcon: gi.icon, grpName: gi.name, money: formatMoney(r.gain) }), cls: 'card' };
    }
    case 'openShort': {
      const n = qty(a.n);
      const r = g.canOpenShort?.(p, a.ind, n) ? g.openShort(p, a.ind, n) : null;
      if (!r) return fail('ui.stockMarket.cannotShort');
      const gi = grp(a.ind, '📉');
      return { ok: true, kline: true, log: tr('ui.stockMarket.shortedLotsOfOpen', { playerName: p.name, rN: r.n, grpIcon: gi.icon, grpName: gi.name, money: formatMoney(r.gain) }), cls: 'bad' };
    }
    case 'coverShort': {
      const n = qty(a.n);
      const r = g.canCoverShort?.(p, a.ind, n) ? g.coverShort(p, a.ind, n) : null;
      if (!r) return fail('ui.stockMarket.cannotCover');
      const gi = grp(a.ind);
      return { ok: true, kline: true, log: tr('ui.stockMarket.coveredLotsOf', { playerName: p.name, rN: r.n, grpIcon: gi.icon, grpName: gi.name, money: formatMoney(r.cost) }), cls: 'good' };
    }

    // ---------- Item draws & black market ----------
    case 'draw': {
      if (g.countItems(p) >= HAND_CAP) return fail('main.handFullUseOrSell', { cur: g.countItems(p), max: HAND_CAP });
      if (!g.canPaidDraw(p)) return fail('main.cannotDrawInsufficientCashOr');
      const r = g.takeDraw(p, 'paid');
      if (!r) return fail('main.drawFailed');
      return { ok: true, sound: 'card', log: tr('main.paidDraw', { pName: p.name, money: formatMoney(r.cost), gFormatDrawLoot: g.formatDrawLoot(r.got) }), cls: 'card', toast: tr('main.drew', { gFormatDrawLoot: g.formatDrawLoot(r.got) }) };
    }
    case 'listHandCard': {
      const price = clampPrice(a.price);
      const r = g.sellHandCardToMarket(p, a.item, price);
      if (!r) return fail('server.ops.cardIsNotInPending');
      const m = itemMeta(r.item);
      return { ok: true, market: true, log: tr('ui.blackMarket.listedFromHand', { playerName: p.name, metaIcon: m.icon, metaName: m.name, money: formatMoney(r.price) }), cls: 'card' };
    }
    case 'listPending': {
      if (!p.pendingListings?.length) return fail('server.ops.noPendingCardsToList');
      const prices = {};
      for (const [k, v] of Object.entries(a.prices || {})) prices[k] = clampPrice(v);
      const listed = g.resolvePendingListings(p, prices);
      if (!listed.length) return fail('server.ops.noPendingCardsToList');
      return { ok: true, market: true, log: tr('ui.blackMarket.listedCardsOnTheBlack', { playerName: p.name, listedLength: listed.length }), cls: 'card' };
    }
    case 'buyCard': {
      const id = int(a.listingId);
      const r = g.buyFromMarket(p, id);
      if (!r) return fail('ui.blackMarket.purchaseFailedInsufficientCashHand');
      const m = itemMeta(r.item);
      return { ok: true, market: true, log: tr('ui.blackMarket.boughtFromBlackMarket', { playerName: p.name, metaIcon: m.icon, metaName: m.name, money: formatMoney(r.price) }), cls: 'good' };
    }
    case 'unlistCard': {
      const id = int(a.listingId);
      const r = g.unlistFromMarket(p, id);
      if (!r) return fail('ui.blackMarket.unlistFailedHandIsFull');
      const m = itemMeta(r.item);
      return { ok: true, market: true, log: tr('ui.blackMarket.unlistedFromBlackMarket', { playerName: p.name, metaIcon: m.icon, metaName: m.name }), cls: 'card' };
    }

    case 'playCard':
      return playCard(g, p, a);

    default:
      return fail('server.ops.unknownAction');
  }
}

function clampPrice(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(1, Math.min(ttc(100_000), Math.round(n))) : ttc(10);
}

/** Active hand cards. The card is spent only after every check passed. */
function playCard(g, p, a) {
  const item = a.item;
  const tiles = g.tiles;
  if (!item || !ITEMS[item] || (p.items?.[item] || 0) <= 0) return fail('server.ops.youDoNotHaveThis');
  const blocked = g.itemBlockReason(p, item);
  if (blocked) return { ok: false, error: tr(blocked) };
  const ok = (log, cls, sound, extra = {}) => ({ ok: true, cast: item, log, cls, sound, ...extra });
  const target = () => {
    const id = int(a.targetId);
    return g.isValidCardTarget(p, item, { targetId: id }) ? g.players[id] : null;
  };

  switch (item) {
    case 'demolish': {
      const i = int(a.tileIdx);
      if (!g.isValidCardTarget(p, 'demolish', { tileIdx: i })) return fail('server.ops.invalidDemolishTarget');
      const owner = g.players[g.owner[i]];
      g.useItem(p, 'demolish');
      g.playDemolish(p, i);
      return ok(tr('adapter.cardsAndTrade.playedDemolishOnS', { pName: p.name, tilesName: tiles[i].name, ownerName: owner?.name }), 'bad', 'pay');
    }
    case 'equalize': {
      g.useItem(p, 'equalize');
      const avg = g.playEqualize();
      return ok(tr('adapter.cardsAndTrade.playedWealthEqualizerEveryoneS', { pName: p.name, money: formatMoney(avg) }), 'card', 'coin');
    }
    case 'rob': {
      const t = target();
      if (!t) return fail('server.ops.invalidHeistTarget');
      g.useItem(p, 'rob');
      const amt = g.playRob(p, t);
      return ok(tr('adapter.cardsAndTrade.stoleFrom', { pName: p.name, money: formatMoney(amt), tName: t.name }), 'bad', 'rob');
    }
    case 'hibernate': {
      const t = target();
      if (!t) return fail('server.ops.invalidHibernateTarget');
      g.useItem(p, 'hibernate');
      g.playHibernate(t);
      return ok(tr('adapter.cardsAndTrade.putToSleepSkippingTheir', { pName: p.name, tName: t.name }), 'card', 'jail');
    }
    case 'swap': {
      const my = int(a.myTile);
      const their = int(a.tileIdx);
      if (!g.isValidCardTarget(p, 'swap', { myTile: my, tileIdx: their })) return fail('server.ops.invalidLandSwapTarget');
      const t = g.players[g.owner[their]];
      g.useItem(p, 'swap');
      g.playSwap(p, t, my, their);
      return ok(tr('adapter.cardsAndTrade.swappedForS', { pName: p.name, tilesName: tiles[my].name, tilesName2: tiles[their].name, tName: t.name }), 'good', 'trade');
    }
    case 'intel': {
      const ind = a.ind;
      const mode = a.mode === 'down' ? 'down' : 'up';
      if (!g.stockIndustries().includes(ind)) return fail('server.ops.invalidIndustry');
      g.useItem(p, 'intel');
      const n = g.applyNews(ind, mode);
      if (!n) return fail('server.ops.invalidIndustry');
      const gi = g.groups[ind] || { icon: '📰', name: ind };
      return ok(tr('adapter.cardsAndTrade.publishedNews', {
        pName: p.name,
        v: mode === 'up' ? tr('adapter.cardsAndTrade.publishedNews.bullish') : tr('adapter.cardsAndTrade.publishedNews.bearish'),
        grpIcon: gi.icon, grpName: gi.name, nFrom: n.from.toFixed(2), nTo: n.to.toFixed(2),
      }), 'card', 'news', { kline: true });
    }
    case 'bail':
      if (!p.inJail) return fail('server.ops.youAreNotInCustody');
      g.useItem(p, 'bail');
      g.playBail(p);
      return ok(tr('common.usedBailOrderToLeave', { pName: p.name }), 'good', 'coin');
    case 'subsidy':
      g.useItem(p, 'subsidy');
      g.playSubsidy(p);
      return ok(tr('common.claimedStateSubsidy', { pName: p.name, money: formatMoney(ttc(200)) }), 'good', 'coin');
    case 'debtCut': {
      g.useItem(p, 'debtCut');
      const cut = g.playDebtCut(p);
      return ok(tr('adapter.cardsAndTrade.usedDebtReliefCuttingDebt', { pName: p.name, money: formatMoney(cut) }), 'card', 'coin');
    }
    case 'audit': {
      const t = target();
      if (!t) return fail('server.ops.invalidAuditTarget');
      g.useItem(p, 'audit');
      g.playAudit(p, t);
      return ok(tr('adapter.cardsAndTrade.launchedTaxAuditOnForcing', { pName: p.name, tName: t.name, money: formatMoney(ttc(150)) }), 'bad', 'pay');
    }
    case 'poach': {
      const t = target();
      if (!t) return fail('server.ops.invalidPoachTarget');
      g.useItem(p, 'poach');
      const stolen = g.playPoach(p, t);
      const m = itemMeta(stolen);
      return ok(tr('adapter.cardsAndTrade.poached1From', { pName: p.name, tName: t.name, metaIcon: m.icon, metaName: m.name }), 'card', 'rob');
    }
    case 'hedge':
      g.useItem(p, 'hedge');
      g.playHedge(p);
      return ok(tr('adapter.cardsAndTrade.activatedRentHedgeNextRent', { pName: p.name }), 'card', 'click');
    case 'rush':
      g.useItem(p, 'rush');
      g.playRush(p);
      return ok(tr('adapter.cardsAndTrade.activatedFastTrackBuildNext', { pName: p.name }), 'card', 'click');
    case 'warp': {
      const i = int(a.tileIdx);
      if (!g.isValidCardTarget(p, 'warp', { tileIdx: i })) return fail('server.ops.invalidWarpTarget');
      const from = p.position;
      g.useItem(p, 'warp');
      g.playWarp(p, i);
      return ok(tr('common.warpedTo', { pName: p.name, tilesName: tiles[i].name }), 'card', 'click', { tele: { from, to: p.position } });
    }
    case 'doubleGo':
      g.useItem(p, 'doubleGo');
      g.playDoubleGo(p);
      return ok(tr('adapter.cardsAndTrade.activatedDoubleGoBonusNext', { pName: p.name }), 'card', 'coin');
    case 'freeze': {
      const t = target();
      if (!t) return fail('server.ops.invalidFreezeTarget');
      g.useItem(p, 'freeze');
      g.playFreeze(p, t);
      return ok(tr('adapter.cardsAndTrade.issuedBuildFreezeOnFor', { pName: p.name, ftName: t.name }), 'bad', 'jail');
    }
    case 'equalizeDebt': {
      g.useItem(p, 'equalizeDebt');
      const avg = g.playEqualizeDebt();
      return ok(tr('common.playedDebtEqualizerAllDebt', { pName: p.name, money: formatMoney(avg) }), 'card', 'coin');
    }
    case 'reverse':
      g.useItem(p, 'reverse');
      g.playReverse(p);
      return ok(tr('adapter.cardsAndTrade.activatedReverseCardNextRoll', { pName: p.name }), 'card', 'click');
    default:
      return fail('server.ops.thisCardCannotBeActively');
  }
}
