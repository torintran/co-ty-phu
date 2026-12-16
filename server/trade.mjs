// Trade negotiation between seats (human prompts, AI evaluation, transfer).
import { L } from '../src/i18n/index.js';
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
      room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'reject', name: L('Hệ thống', 'System'), say: L('Điều kiện giao dịch đã thay đổi, không thể chốt', 'Trade conditions changed — cannot complete'), tileIdx, price: finalPrice });
      return;
    }
    g.executeTrade(buyer, seller, tileIdx, finalPrice);
    room.log(L(
      `🤝 Chốt giao dịch! ${buyer.name} mua <b>${tileName}</b> của ${seller.name} với giá <span class="gold">${formatMoney(finalPrice)}</span>`,
      `🤝 Deal closed! ${buyer.name} bought <b>${tileName}</b> from ${seller.name} for <span class="gold">${formatMoney(finalPrice)}</span>`,
    ), 'good');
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
      room.log(L(`${ai.name} từ chối đề nghị của ${bySeller ? buyer.name : seller.name}`, `${ai.name} rejected ${bySeller ? buyer.name : seller.name}'s offer`));
      result(initiator, { decision: 'reject', say: r.say, _bySeller: bySeller });
    } else {
      // 还价：转达发起方，等 tradeResp
      const reqId = room.reqSeq++;
      const timer = setTimeout(() => {
        room.pending.delete(reqId);
        room.log(L(`${bySeller ? buyer.name : seller.name} không phản hồi giá đề xuất, hủy giao dịch`, `${bySeller ? buyer.name : seller.name} did not respond to the counter-offer — trade cancelled`));
      }, ASK_TIMEOUT);
      room.pending.set(reqId, {
        cat: 'trade', seat: initiator, timer, def: false,
        resolve: (accept) => {
          if (accept && g.canTrade(buyer, seller, tileIdx, r.counterPrice)) execute(r.counterPrice);
          else room.log(L(`${bySeller ? buyer.name : seller.name} từ chối mức giá đề xuất ${formatMoney(r.counterPrice)}`, `${bySeller ? buyer.name : seller.name} declined the counter-offer of ${formatMoney(r.counterPrice)}`));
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
    room.log(L(`${seller.name} không phản hồi đề nghị của ${buyer.name}`, `${seller.name} did not respond to ${buyer.name}'s offer`));
    room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'reject', name: seller.name, say: L('Đối phương không phản hồi', 'No response from rival'), tileIdx, price });
  }, ASK_TIMEOUT);
  room.pending.set(reqId, {
    cat: 'trade', seat: sellerId, timer, def: false,
    resolve: (accept) => {
      if (accept) {
        execute(price);
        room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'accept', name: seller.name, say: '', tileIdx, price });
      } else {
        room.log(L(`${seller.name} từ chối đề nghị của ${buyer.name}`, `${seller.name} rejected ${buyer.name}'s offer`));
        room.sendSeat(initiator, { t: 'tradeResult', reqId: 0, decision: 'reject', name: seller.name, say: '', tileIdx, price });
      }
    },
  });
  room.sendSeat(sellerId, { t: 'ask', reqId, kind: 'trade', fromId: buyerId, fromName: buyer.name, tileIdx, price });
  room.broadcast({ t: 'wait', playerId: sellerId, kind: 'trade' }, sellerId);
}
