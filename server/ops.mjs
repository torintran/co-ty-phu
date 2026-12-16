// In-turn player operations sent by clients (buy, build, bank, stock, company, cards) and card play.
import { tr } from '../src/i18n/index.js';
import { ITEMS, STAMINA_BUILD, formatMoney, ttc } from '../src/core/state.js';
import { STAMINA_BANK, STAMINA_BLACKMARKET, STAMINA_CARD, STAMINA_COMPANY, STAMINA_DRAW, STAMINA_INVEST, STAMINA_MORTGAGE, STAMINA_SELLHOUSE, STAMINA_STOCK } from './config.mjs';

const KLINE_OPS = new Set(['buyStock', 'stockBuy', 'sellStock', 'stockSell', 'openShort', 'stockShort', 'coverShort', 'stockCover', 'intel']);

// ---------- 回合内操作（op） ----------
export function handleOp(room, seat, msg) {
  const g = room.game;
  const p = g?.players?.[seat];
  const err = (m) => room.sendSeat(seat, { t: 'error', msg: m });
  if (!g || !p || p.bankrupt) return;
  if (!room.canSeatAct(seat)) {
    err('Not your turn.');
    return;
  }

  room._enqueueOp(seat, async () => {
    if (p.bankrupt || !room.canSeatAct(seat)) return;

    const done = executeOp(room, seat, msg, err);
    if (done) {
      room.log(done, msg.op === 'playCard' ? 'card' : 'good');
      if (msg.op === 'playCard' && msg.item) {
        room.broadcast({ t: 'itemCast', playerId: p.id, item: msg.item, name: p.name });
      }
      if (msg.op === 'intel') {
        room.broadcast({ t: 'itemCast', playerId: p.id, item: 'intel', name: p.name });
      }
      room.update({ includeKline: KLINE_OPS.has(msg.op) });
    }
  });
}

export function executeOp(room, seat, msg, err) {
  const g = room.game;
  const p = g.players[seat];
  const tiles = g.tiles;
  const groups = g.groups;
  const useStamina = g.mode?.enableStamina !== false;
  const needStamina = (cost) => useStamina && (p.stamina || 0) < cost;
  const spendStamina = (cost) => { if (useStamina) p.stamina = Math.max(0, (p.stamina || 0) - cost); };
  const tileOk = (i) => Number.isInteger(i) && i >= 0 && i < tiles.length;
  const lowStamina = (need) => err(tr('server.ops.notEnoughStaminaNeed', { need }));

  switch (msg.op) {
    case 'build': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_BUILD)) return lowStamina(STAMINA_BUILD);
      if (!tileOk(i) || !g.canBuild(p, i)) {
        return err((p.items?.permit || 0) < 1
          ? tr('server.ops.requiresABuildPermitTo')
          : tr('server.ops.cannotBuildHere'));
      }
      g.buyHouse(p, i);
      return tr('common.usedABuildPermitTo', { pName: p.name, tilesName: tiles[i].name });
    }
    case 'sellHouse': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_SELLHOUSE)) return err(tr('server.ops.notEnoughStamina'));
      if (!tileOk(i) || !g.canSellHouse(p, i)) return err(tr('server.ops.noBuildingsToSellHere'));
      spendStamina(STAMINA_SELLHOUSE);
      g.sellHouse(p, i);
      return tr('server.ops.sold1BuildingLevelOn', { pName: p.name, tilesName: tiles[i].name });
    }
    case 'borrow': {
      const amt = Math.max(1, Math.round(Number(msg.amount) || 0));
      if (needStamina(STAMINA_BANK)) return lowStamina(STAMINA_BANK);
      if (!g.canBorrow(p, amt)) return err(tr('server.ops.exceedsCreditLimit'));
      spendStamina(STAMINA_BANK);
      g.borrow(p, amt);
      return tr('common.borrowedFromTheBank', { pName: p.name, money: formatMoney(amt) });
    }
    case 'repay': {
      const amt = Math.max(1, Math.round(Number(msg.amount) || 0));
      if (needStamina(STAMINA_BANK)) return lowStamina(STAMINA_BANK);
      const r = g.repay(p, amt);
      if (r <= 0) return err(tr('server.ops.nothingToRepay'));
      spendStamina(STAMINA_BANK);
      return tr('common.repaidInLoans', { pName: p.name, money: formatMoney(r) });
    }
    case 'mortgage': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_MORTGAGE)) return err(tr('server.ops.notEnoughStamina'));
      if (!tileOk(i) || !g.canMortgage(p, i)) return err(tr('server.ops.cannotMortgageThisProperty'));
      spendStamina(STAMINA_MORTGAGE);
      g.mortgage(p, i);
      return tr('server.ops.mortgaged', { pName: p.name, tilesName: tiles[i].name, money: formatMoney(g.mortgageValue(i)) });
    }
    case 'unmortgage': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_MORTGAGE)) return err(tr('server.ops.notEnoughStamina'));
      if (!tileOk(i) || !g.canUnmortgage(p, i)) return err(tr('server.ops.cannotUnmortgageThisProperty'));
      spendStamina(STAMINA_MORTGAGE);
      g.unmortgage(p, i);
      return tr('server.ops.unmortgaged', { pName: p.name, tilesName: tiles[i].name });
    }
    case 'foundCompany': {
      const ind = msg.industry;
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!groups[ind] || ind === 'railroad' || ind === 'utility') return err(tr('server.ops.invalidIndustry'));
      if (!g.canFoundCompany(p)) {
        return err((p.items?.charter || 0) < 1
          ? tr('server.ops.requiresACompanyCharterTo')
          : tr('server.ops.cannotFoundACompanyRight'));
      }
      spendStamina(STAMINA_COMPANY);
      g.foundCompany(p, ind);
      return tr('common.usedACompanyCharterTo', { pName: p.name, groupsIcon: groups[ind].icon, groupsName: groups[ind].name });
    }
    case 'upgradeCompany': {
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!g.canUpgradeCompany(p)) {
        return err((p.items?.charter || 0) < 1
          ? tr('server.ops.requiresACompanyCharterTo2')
          : tr('server.ops.cannotUpgradeCompany'));
      }
      spendStamina(STAMINA_COMPANY);
      g.upgradeCompany(p);
      return tr('common.usedACompanyCharterTo2', { pName: p.name, companyLevel: p.company.level });
    }
    case 'buyStock':
    case 'stockBuy': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.canBuyStock(p, ind, n)) {
        return err(tr('server.ops.cannotBuyStockRequiresProperty'));
      }
      spendStamina(STAMINA_STOCK);
      const r = g.buyStock(p, ind, n);
      return tr('server.ops.boughtStockSRent', { pName: p.name, n, groupsIcon: groups[ind].icon, groupsName: groups[ind].name, money: formatMoney(r.cost), rBoost: r.boost.toFixed(2) });
    }
    case 'sellStock':
    case 'stockSell': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.canSellStock(p, ind, n)) return err(tr('server.ops.cannotSellStock'));
      spendStamina(STAMINA_STOCK);
      const r = g.sellStock(p, ind, n);
      return tr('server.ops.soldStockSRent', { pName: p.name, n, groupsIcon: groups[ind].icon, groupsName: groups[ind].name, money: formatMoney(r.gain), rBoost: r.boost.toFixed(2) });
    }
    case 'openShort':
    case 'stockShort': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.openShort || !g.canOpenShort?.(p, ind, n)) {
        return err(tr('server.ops.cannotShortRequiresSectorProperty'));
      }
      spendStamina(STAMINA_STOCK);
      const r = g.openShort(p, ind, n);
      if (!r) return err(tr('server.ops.cannotOpenShort'));
      return tr('server.ops.shortedOpen', { pName: p.name, n, groupsIcon: groups[ind].icon, groupsName: groups[ind].name, money: formatMoney(r.gain) });
    }
    case 'coverShort':
    case 'stockCover': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.coverShort || !g.canCoverShort?.(p, ind, n)) return err(tr('server.ops.cannotCoverShort'));
      spendStamina(STAMINA_STOCK);
      const r = g.coverShort(p, ind, n);
      if (!r) return err(tr('server.ops.cannotCoverShort'));
      return tr('server.ops.coveredShort', { pName: p.name, n, groupsIcon: groups[ind].icon, groupsName: groups[ind].name, money: formatMoney(r.cost) });
    }
    case 'ipo': {
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!g.canIPO(p)) return err(tr('server.ops.notEligibleForIpoYet'));
      spendStamina(STAMINA_COMPANY);
      const r = g.doIPO(p);
      return tr('server.ops.launchedAnIpoIssuedShares', { pName: p.name, rN: r.n, money: formatMoney(r.raised) });
    }
    case 'invest': {
      const founder = g.players[msg.founderId];
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      const fromFloat = !!msg.fromFloat;
      if (needStamina(STAMINA_INVEST)) return lowStamina(STAMINA_INVEST);
      if (!founder || !g.canInvestCompany(p, founder, n, fromFloat)) return err(tr('common.cannotInvest'));
      spendStamina(STAMINA_INVEST);
      const r = g.investCompany(p, founder, n, fromFloat);
      return tr('server.ops.boughtShareSInS', { pName: p.name, n, founderName: founder.name, money: formatMoney(r.cost) });
    }
    case 'drawPack':
    case 'draw':
    case 'paidDraw': {
      const mode = msg.mode === 'free' ? 'free' : 'paid';
      if (needStamina(STAMINA_DRAW)) return lowStamina(STAMINA_DRAW);
      const r = g.takeDraw(p, mode);
      if (!r) return err(mode === 'paid' ? tr('server.ops.cannotDoPaidDrawInsufficient') : tr('server.ops.noFreeDrawsLeft'));
      spendStamina(STAMINA_DRAW);
      return mode === 'paid'
        ? tr('server.ops.paidDraw', { pName: p.name, money: formatMoney(r.cost), gFormatDrawLoot: g.formatDrawLoot(r.got) })
        : tr('server.ops.freeSupplyDraw', { pName: p.name, gFormatDrawLoot: g.formatDrawLoot(r.got) });
    }
    case 'pledge': {
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 5)));
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!g.canPledgeShares(p, n)) return err(tr('server.ops.cannotPledgeCompanyShares'));
      spendStamina(STAMINA_COMPANY);
      const r = g.pledgeSharesForLoan(p, n);
      return tr('server.ops.pledgedCompanySharesFor', { pName: p.name, rN: r.n, money: formatMoney(r.loan) });
    }
    case 'intel': {
      const ind = msg.industry;
      const mode = msg.mode === 'down' ? 'down' : 'up';
      if (!groups[ind] || ind === 'railroad' || ind === 'utility') return err(tr('server.ops.invalidIndustry'));
      if ((p.items.intel || 0) <= 0) return err(tr('server.ops.noMarketIntelCard'));
      if (needStamina(STAMINA_CARD)) return lowStamina(STAMINA_CARD);
      if (!g.useItem(p, 'intel')) return err(tr('server.ops.noMarketIntelCard'));
      spendStamina(STAMINA_CARD);
      const r = g.applyNews(ind, mode);
      if (!r) return err(tr('server.ops.invalidIndustry'));
      return tr('server.ops.publishedNews', { pName: p.name, v: mode === 'up' ? tr('server.ops.publishedNews.bullish') : tr('server.ops.publishedNews.bearish'), groupsIcon: groups[ind].icon, groupsName: groups[ind].name, rFrom: r.from.toFixed(2), rTo: r.to.toFixed(2) });
    }
    case 'demolish':
      return executeOp(room, seat, { op: 'playCard', item: 'demolish', tileIdx: msg.tileIdx }, err);
    case 'playCard': {
      if (needStamina(STAMINA_CARD)) return lowStamina(STAMINA_CARD);
      const result = playCard(room, p, msg, err);
      if (!result) return undefined;
      spendStamina(STAMINA_CARD);
      return result;
    }
    case 'listCard': {
      const item = msg.item;
      const rawPrice = Number(msg.price);
      const price = Number.isFinite(rawPrice) ? Math.max(1, Math.min(ttc(100_000), Math.round(rawPrice))) : ttc(10);
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      if (!p.pendingListings?.length) return err(tr('server.ops.noPendingCardsToList'));
      const idx = p.pendingListings.findIndex(it => it === item || !item);
      if (idx < 0) return err(tr('server.ops.cardIsNotInPending'));
      const [target] = p.pendingListings.splice(idx, 1);
      g.listOnMarket(p, target, price);
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return tr('server.ops.listedOnBlackMarket', { pName: p.name, v: ITEMS[target]?.icon || '🃏', v2: ITEMS[target]?.name || target, money: formatMoney(price) });
    }
    case 'listHandCard': {
      const item = msg.item;
      const rawPrice = Number(msg.price);
      const price = Number.isFinite(rawPrice) ? Math.max(1, Math.min(ttc(100_000), Math.round(rawPrice))) : ttc(10);
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      const r = g.sellHandCardToMarket(p, item, price);
      if (!r) return err(tr('server.ops.cardIsNotInPending'));
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return tr('server.ops.listedOnBlackMarket', { pName: p.name, v: ITEMS[r.item]?.icon || '🃏', v2: ITEMS[r.item]?.name || r.item, money: formatMoney(r.price) });
    }
    case 'buyCard': {
      const listingId = Number(msg.listingId);
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      if (!g.canBuyFromMarket(p, listingId)) return err(tr('server.ops.cannotBuyInsufficientCashHand'));
      const r = g.buyFromMarket(p, listingId);
      if (!r) return err(tr('server.ops.purchaseFailed'));
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return tr('server.ops.boughtFromBlackMarket', { pName: p.name, v: ITEMS[r.item]?.icon || '🃏', v2: ITEMS[r.item]?.name || r.item, money: formatMoney(r.price) });
    }
    case 'unlistCard': {
      const listingId = Number(msg.listingId);
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      if (!g.canUnlist(p, listingId)) return err(tr('server.ops.cannotUnlistHandFullOr'));
      const r = g.unlistFromMarket(p, listingId);
      if (!r) return err(tr('server.ops.unlistFailed'));
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return tr('server.ops.unlistedFromBlackMarket', { pName: p.name, v: ITEMS[r.item]?.icon || '🃏', v2: ITEMS[r.item]?.name || r.item });
    }
    default:
      return err(tr('server.ops.unknownAction'));
  }
}

/** Active item cards: returns log text (empty = failed & err sent) */
export function playCard(room, p, msg, err) {
  const g = room.game;
  const tiles = g.tiles;
  const item = msg.item;
  if ((p.items[item] || 0) <= 0) { err(tr('server.ops.youDoNotHaveThis')); return ''; }
  // Same availability rules as the offline hand: never spend a card that would do nothing.
  const blocked = g.itemBlockReason(p, item);
  if (blocked) { err(tr(blocked)); return ''; }
  const aliveTarget = (id) => (g.isValidCardTarget(p, item, { targetId: id }) ? g.players[Number(id)] : null);

  switch (item) {
    case 'demolish': {
      const i = Number(msg.tileIdx);
      if (!g.isValidCardTarget(p, 'demolish', { tileIdx: i })) { err(tr('server.ops.invalidDemolishTarget')); return ''; }
      const o = g.owner[i];
      g.useItem(p, 'demolish');
      g.playDemolish(p, i);
      return tr('server.ops.playedDemolishOnS', { pName: p.name, tilesName: tiles[i].name, playersName: g.players[o].name });
    }
    case 'equalize': {
      g.useItem(p, 'equalize');
      const avg = g.playEqualize();
      return tr('server.ops.playedWealthEqualizerEveryoneS', { pName: p.name, money: formatMoney(avg) });
    }
    case 'rob': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(tr('server.ops.invalidHeistTarget')); return ''; }
      g.useItem(p, 'rob');
      const steal = g.playRob(p, t);
      return tr('server.ops.playedHeistCardAndStole', { pName: p.name, money: formatMoney(steal), tName: t.name });
    }
    case 'swap': {
      const a = Number(msg.myTile), b = Number(msg.targetTile);
      if (!g.isValidCardTarget(p, 'swap', { myTile: a, tileIdx: b })) { err(tr('server.ops.invalidLandSwapTarget')); return ''; }
      const tb = g.players[g.owner[b]];
      g.useItem(p, 'swap');
      g.playSwap(p, tb, a, b);
      return tr('server.ops.playedLandSwapTradedFor', { pName: p.name, tilesName: tiles[a].name, tilesName2: tiles[b].name, tbName: tb.name });
    }
    case 'hibernate': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(tr('server.ops.invalidHibernateTarget')); return ''; }
      g.useItem(p, 'hibernate');
      g.playHibernate(t);
      return tr('server.ops.playedHibernateWillSkip1', { pName: p.name, tName: t.name });
    }
    case 'bail': {
      if (!p.inJail) { err(tr('server.ops.youAreNotInCustody')); return ''; }
      g.useItem(p, 'bail');
      g.playBail(p);
      return tr('server.ops.usedBailOrderAndWalked', { pName: p.name });
    }
    case 'subsidy': {
      g.useItem(p, 'subsidy');
      g.playSubsidy(p);
      return tr('server.ops.claimedStateSubsidy', { pName: p.name, money: formatMoney(ttc(200)) });
    }
    case 'debtCut': {
      g.useItem(p, 'debtCut');
      const cut = g.playDebtCut(p);
      return cut > 0
        ? tr('server.ops.hadDebtForgiven', { pName: p.name, money: formatMoney(cut) })
        : tr('server.ops.hasNoDebtToForgive', { pName: p.name });
    }
    case 'audit': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(tr('server.ops.invalidAuditTarget')); return ''; }
      g.useItem(p, 'audit');
      g.playAudit(p, t);
      return tr('server.ops.auditedForInBackTaxes', { pName: p.name, tName: t.name, money: formatMoney(ttc(150)) });
    }
    case 'poach': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(tr('server.ops.invalidPoachTarget')); return ''; }
      g.useItem(p, 'poach');
      const stolen = g.playPoach(p, t);
      return stolen
        ? tr('server.ops.poachedFrom', { pName: p.name, tName: t.name, v: ITEMS[stolen]?.icon || '🃏', v2: ITEMS[stolen]?.name || stolen })
        : tr('server.ops.poachFailed');
    }
    case 'hedge': {
      g.useItem(p, 'hedge');
      g.playHedge(p);
      return tr('server.ops.activatedRentHedgeNextRent', { pName: p.name });
    }
    case 'rush': {
      g.useItem(p, 'rush');
      g.playRush(p);
      return tr('server.ops.activatedRushBuild', { pName: p.name });
    }
    case 'warp': {
      const tile = Number(msg.tileIdx);
      if (!g.isValidCardTarget(p, 'warp', { tileIdx: tile })) { err(tr('server.ops.invalidWarpTarget')); return ''; }
      const from = p.position;
      g.useItem(p, 'warp');
      g.playWarp(p, tile);
      // Move the token on every client (the state snapshot alone does not animate it).
      room.broadcast({ t: 'tele', player: p.id, from, to: tile, playerName: p.name });
      return tr('server.ops.warpedTo', { pName: p.name, tilesName: tiles[tile].name });
    }
    case 'doubleGo': {
      g.useItem(p, 'doubleGo');
      g.playDoubleGo(p);
      return tr('server.ops.activatedDoubleGo', { pName: p.name });
    }
    case 'freeze': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(tr('server.ops.invalidFreezeTarget')); return ''; }
      g.useItem(p, 'freeze');
      g.playFreeze(p, t);
      return tr('server.ops.issuedAConstructionFreezeOn', { pName: p.name, tName: t.name });
    }
    case 'equalizeDebt': {
      g.useItem(p, 'equalizeDebt');
      const avg = g.playEqualizeDebt();
      return tr('server.ops.playedDebtEqualizerEveryoneS', { pName: p.name, money: formatMoney(avg) });
    }
    case 'reverse': {
      g.useItem(p, 'reverse');
      g.playReverse(p);
      return tr('server.ops.activatedReverseCardNextMove', { pName: p.name });
    }
    default:
      err(tr('server.ops.thisCardCannotBeActively'));
      return '';
  }
}
