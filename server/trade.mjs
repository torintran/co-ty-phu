// Trade negotiation between seats (human prompts, AI evaluation, transfer).
import { tr } from '../src/i18n/index.js';
import { formatMoney } from '../src/core/state.js';
import { ASK_TIMEOUT } from './config.mjs';

// ---------- 交易议价 ----------
export async function runTrade(room, offer) {
  const g = room.game;
  const { buyerId, sellerId, tileIdx, price, initiator } = offer;
  const buyer = g.players[buyerId], seller = g.players[sellerId];
  const tileName = g.tiles[tileIdx].name;
  const buyerAI = !room.isHumanOnline(buyerId);
  const sellerAI = !room.isHumanOnline(sellerId);

  const execute = (finalPrice) => {
    if (!g.canTrade(buyer, seller, tileIdx, finalPrice)) {
      room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'reject', name: tr('server.trade.system'), say: tr('server.trade.tradeConditionsChangedCannotComplete'), tileIdx, price: finalPrice });
      return;
    }
    g.executeTrade(buyer, seller, tileIdx, finalPrice);
    room.log(tr('server.trade.dealClosedBoughtFromFor', { buyerName: buyer.name, tileName, sellerName: seller.name, money: formatMoney(finalPrice) }), 'good');
    room.update();
  };
  const result = (seat, r, reqId = 0) => room.sendSeat(seat, {
    t: 'tradeResult', reqId, decision: r.decision, counterPrice: r.counterPrice || 0,
    say: r.say || '', name: sellerAI || r._bySeller ? seller.name : buyer.name, tileIdx, price,
  });

  if (sellerAI || buyerAI) {
    // 一方为 AI：由 AIBrain 评估
    const bySeller = sellerAI;
    const ai = bySeller ? seller : buyer;
    const r = bySeller
      ? await room.brain.evaluateTrade(buyer, seller, tileIdx, price)
      : await room.brain.evaluatePurchase(buyer, seller, tileIdx, price);
    if (r.say) room.say(ai.id, r.say);
    if (r.decision === 'accept') {
      execute(price);
      result(initiator, { decision: 'accept', say: r.say, _bySeller: bySeller });
    } else if (r.decision === 'reject') {
      room.log(tr('server.trade.rejectedSOffer', { aiName: ai.name, v: bySeller ? buyer.name : seller.name }));
      result(initiator, { decision: 'reject', say: r.say, _bySeller: bySeller });
    } else {
      // 还价：转达发起方，等 tradeResp
      const reqId = room.reqSeq++;
      const timer = setTimeout(() => {
        room.pending.delete(reqId);
        room.log(tr('server.trade.didNotRespondToThe', { v: bySeller ? buyer.name : seller.name }));
      }, ASK_TIMEOUT);
      room.pending.set(reqId, {
        cat: 'trade', seat: initiator, timer, def: false,
        resolve: (accept) => {
          if (accept && g.canTrade(buyer, seller, tileIdx, r.counterPrice)) execute(r.counterPrice);
          else room.log(tr('server.trade.declinedTheCounterOfferOf', { v: bySeller ? buyer.name : seller.name, money: formatMoney(r.counterPrice) }));
        },
      });
      result(initiator, { decision: 'counter', counterPrice: r.counterPrice, say: r.say, _bySeller: bySeller }, reqId);
    }
    return;
  }

  // 人类 ↔ 人类：问卖方
  const reqId = room.reqSeq++;
  const timer = setTimeout(() => {
    room.pending.delete(reqId);
    room.log(tr('server.trade.didNotRespondToS', { sellerName: seller.name, buyerName: buyer.name }));
    room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'reject', name: seller.name, say: tr('server.trade.noResponseFromRival'), tileIdx, price });
  }, ASK_TIMEOUT);
  room.pending.set(reqId, {
    cat: 'trade', seat: sellerId, timer, def: false,
    ctx: { fromId: buyerId, fromName: buyer.name, tileIdx, price },
    resolve: (accept) => {
      if (accept) {
        execute(price);
        room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'accept', name: seller.name, say: '', tileIdx, price });
      } else {
        room.log(tr('server.trade.rejectedSOffer2', { sellerName: seller.name, buyerName: buyer.name }));
        room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'reject', name: seller.name, say: '', tileIdx, price });
      }
    },
  });
  room.sendSeat(sellerId, { t: 'ask', reqId, kind: 'trade', fromId: buyerId, fromName: buyer.name, tileIdx, price });
  room.broadcast({ t: 'wait', playerId: sellerId, kind: 'trade' }, sellerId);
}
