// In-turn player operations sent by clients (buy, build, bank, stock, company, cards) and card play.
import { L } from '../src/i18n/index.js';
import { ITEMS, STAMINA_BUILD, formatMoney, ttc } from '../src/core/state.js';
import { STAMINA_BANK, STAMINA_BLACKMARKET, STAMINA_CARD, STAMINA_COMPANY, STAMINA_DRAW, STAMINA_INVEST, STAMINA_MORTGAGE, STAMINA_SELLHOUSE, STAMINA_STOCK, ownable } from './config.mjs';

// ---------- 回合内操作（op） ----------
export function handleOp(room, seat, msg) {
  const g = room.game;
  const p = g.players[seat];
  const err = (m) => room.sendSeat(seat, { t: 'error', msg: m });
  if (!g || p.bankrupt) return;

  room._enqueueOp(seat, async () => {
    if (p.bankrupt) return;

    const done = executeOp(room, seat, msg, err);
    if (done) {
      room.log(done, msg.op === 'playCard' ? 'card' : 'good');
      if (msg.op === 'playCard' && msg.item) {
        room.broadcast({ t: 'itemCast', playerId: p.id, item: msg.item, name: p.name });
      }
      if (msg.op === 'intel') {
        room.broadcast({ t: 'itemCast', playerId: p.id, item: 'intel', name: p.name });
      }
      room.update();
      if (g.mode?.enableStamina !== false && (p.stamina || 0) <= 0 && !room.roundEnded.has(seat)) {
        room.log(L(`${p.name} hết thể lực, tự động kết thúc lượt`, `${p.name} ran out of stamina and ended their turn`), 'muted');
        room.roundEnded.add(seat);
        room._checkRoundEnd();
      }
      if (p.bankrupt && !room.roundEnded.has(seat)) {
        room.roundEnded.add(seat);
        room._checkRoundEnd();
      }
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
  const lowStamina = (need) => err(L(`Không đủ thể lực, cần ${need}`, `Not enough stamina (need ${need})`));

  switch (msg.op) {
    case 'build': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_BUILD)) return lowStamina(STAMINA_BUILD);
      if (!tileOk(i) || !g.canBuild(p, i)) {
        return err((p.items?.permit || 0) < 1
          ? L('Cần Giấy phép Xây dựng để nâng cấp công trình', 'Requires a Build Permit to upgrade')
          : L('Không thể xây dựng tại đây', 'Cannot build here'));
      }
      g.buyHouse(p, i);
      return L(`${p.name} dùng Giấy phép Xây dựng, nâng cấp công trình tại ${tiles[i].name}`, `${p.name} used a Build Permit to upgrade ${tiles[i].name}`);
    }
    case 'sellHouse': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_SELLHOUSE)) return err(L('Không đủ thể lực', 'Not enough stamina'));
      if (!tileOk(i) || !g.canSellHouse(p, i)) return err(L('Không có công trình nào để bán tại đây', 'No buildings to sell here'));
      spendStamina(STAMINA_SELLHOUSE);
      g.sellHouse(p, i);
      return L(`${p.name} bán 1 cấp công trình tại ${tiles[i].name}`, `${p.name} sold 1 building level on ${tiles[i].name}`);
    }
    case 'borrow': {
      const amt = Math.max(1, Math.round(Number(msg.amount) || 0));
      if (needStamina(STAMINA_BANK)) return lowStamina(STAMINA_BANK);
      if (!g.canBorrow(p, amt)) return err(L('Vượt quá hạn mức tín dụng', 'Exceeds credit limit'));
      spendStamina(STAMINA_BANK);
      g.borrow(p, amt);
      return L(`${p.name} vay ngân hàng ${formatMoney(amt)}`, `${p.name} borrowed ${formatMoney(amt)} from the bank`);
    }
    case 'repay': {
      const amt = Math.max(1, Math.round(Number(msg.amount) || 0));
      if (needStamina(STAMINA_BANK)) return lowStamina(STAMINA_BANK);
      const r = g.repay(p, amt);
      if (r <= 0) return err(L('Không có khoản nợ nào để trả', 'Nothing to repay'));
      spendStamina(STAMINA_BANK);
      return L(`${p.name} trả nợ ngân hàng ${formatMoney(r)}`, `${p.name} repaid ${formatMoney(r)} in loans`);
    }
    case 'mortgage': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_MORTGAGE)) return err(L('Không đủ thể lực', 'Not enough stamina'));
      if (!tileOk(i) || !g.canMortgage(p, i)) return err(L('Không thể thế chấp bất động sản này', 'Cannot mortgage this property'));
      spendStamina(STAMINA_MORTGAGE);
      g.mortgage(p, i);
      return L(`${p.name} thế chấp ${tiles[i].name} (+${formatMoney(g.mortgageValue(i))})`, `${p.name} mortgaged ${tiles[i].name} (+${formatMoney(g.mortgageValue(i))})`);
    }
    case 'unmortgage': {
      const i = msg.tileIdx;
      if (needStamina(STAMINA_MORTGAGE)) return err(L('Không đủ thể lực', 'Not enough stamina'));
      if (!tileOk(i) || !g.canUnmortgage(p, i)) return err(L('Không thể chuộc bất động sản này', 'Cannot unmortgage this property'));
      spendStamina(STAMINA_MORTGAGE);
      g.unmortgage(p, i);
      return L(`${p.name} chuộc lại ${tiles[i].name}`, `${p.name} unmortgaged ${tiles[i].name}`);
    }
    case 'foundCompany': {
      const ind = msg.industry;
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!groups[ind] || ind === 'railroad' || ind === 'utility') return err(L('Ngành không hợp lệ', 'Invalid industry'));
      if (!g.canFoundCompany(p)) {
        return err((p.items?.charter || 0) < 1
          ? L('Cần Giấy phép Công ty để thành lập', 'Requires a Company Charter to found')
          : L('Hiện không thể thành lập công ty', 'Cannot found a company right now'));
      }
      spendStamina(STAMINA_COMPANY);
      g.foundCompany(p, ind);
      return L(`${p.name} dùng Giấy phép Công ty, thành lập công ty ${groups[ind].icon}${groups[ind].name}!`, `${p.name} used a Company Charter to found a ${groups[ind].icon}${groups[ind].name} company!`);
    }
    case 'upgradeCompany': {
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!g.canUpgradeCompany(p)) {
        return err((p.items?.charter || 0) < 1
          ? L('Cần Giấy phép Công ty để nâng cấp', 'Requires a Company Charter to upgrade')
          : L('Không thể nâng cấp công ty', 'Cannot upgrade company'));
      }
      spendStamina(STAMINA_COMPANY);
      g.upgradeCompany(p);
      return L(`${p.name} dùng Giấy phép Công ty, nâng cấp công ty lên Lv${p.company.level}`, `${p.name} used a Company Charter to upgrade company to Lv${p.company.level}`);
    }
    case 'buyStock': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.canBuyStock(p, ind, n)) {
        return err(L('Không thể mua cổ phiếu (cần sở hữu đất ngành này, đủ tiền mặt và chưa vượt trần cổ phần)', 'Cannot buy stock (requires property in sector, enough cash, and within share caps)'));
      }
      spendStamina(STAMINA_STOCK);
      const r = g.buyStock(p, ind, n);
      return L(
        `${p.name} mua ${n} lô cổ phiếu ${groups[ind].icon}${groups[ind].name} (${formatMoney(r.cost)}), tiền thuê ×${r.boost.toFixed(2)}`,
        `${p.name} bought ${n} ${groups[ind].icon}${groups[ind].name} stock(s) (${formatMoney(r.cost)}), rent ×${r.boost.toFixed(2)}`,
      );
    }
    case 'sellStock': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.canSellStock(p, ind, n)) return err(L('Không thể bán cổ phiếu', 'Cannot sell stock'));
      spendStamina(STAMINA_STOCK);
      const r = g.sellStock(p, ind, n);
      return L(
        `${p.name} bán ${n} lô cổ phiếu ${groups[ind].icon}${groups[ind].name} (+${formatMoney(r.gain)}), tiền thuê ×${r.boost.toFixed(2)}`,
        `${p.name} sold ${n} ${groups[ind].icon}${groups[ind].name} stock(s) (+${formatMoney(r.gain)}), rent ×${r.boost.toFixed(2)}`,
      );
    }
    case 'openShort': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.openShort || !g.canOpenShort?.(p, ind, n)) {
        return err(L('Không thể bán khống (cần sở hữu đất ngành, không giữ vị thế mua và chưa vượt trần)', 'Cannot short (requires sector property, no long position, within short cap)'));
      }
      spendStamina(STAMINA_STOCK);
      const r = g.openShort(p, ind, n);
      if (!r) return err(L('Không thể bán khống', 'Cannot open short'));
      return L(
        `${p.name} bán khống ${n} lô ${groups[ind].icon}${groups[ind].name} (+${formatMoney(r.gain)}, chờ đóng)`,
        `${p.name} shorted ${n} ${groups[ind].icon}${groups[ind].name} (+${formatMoney(r.gain)}, open)`,
      );
    }
    case 'coverShort': {
      const ind = msg.industry;
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      if (needStamina(STAMINA_STOCK)) return lowStamina(STAMINA_STOCK);
      if (!g.coverShort || !g.canCoverShort?.(p, ind, n)) return err(L('Không thể đóng vị thế bán khống', 'Cannot cover short'));
      spendStamina(STAMINA_STOCK);
      const r = g.coverShort(p, ind, n);
      if (!r) return err(L('Không thể đóng vị thế bán khống', 'Cannot cover short'));
      return L(
        `${p.name} đóng bán khống ${n} lô ${groups[ind].icon}${groups[ind].name} (-${formatMoney(r.cost)})`,
        `${p.name} covered ${n} short ${groups[ind].icon}${groups[ind].name} (-${formatMoney(r.cost)})`,
      );
    }
    case 'ipo': {
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!g.canIPO(p)) return err(L('Chưa đủ điều kiện IPO', 'Not eligible for IPO yet'));
      spendStamina(STAMINA_COMPANY);
      const r = g.doIPO(p);
      return L(`${p.name} IPO công ty! Phát hành ${r.n} cổ phần, huy động ${formatMoney(r.raised)}`, `${p.name} launched an IPO! Issued ${r.n} shares, raising ${formatMoney(r.raised)}`);
    }
    case 'invest': {
      const founder = g.players[msg.founderId];
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 1)));
      const fromFloat = !!msg.fromFloat;
      if (needStamina(STAMINA_INVEST)) return lowStamina(STAMINA_INVEST);
      if (!founder || !g.canInvestCompany(p, founder, n, fromFloat)) return err(L('Không thể góp vốn', 'Cannot invest'));
      spendStamina(STAMINA_INVEST);
      const r = g.investCompany(p, founder, n, fromFloat);
      return L(`${p.name} góp vốn ${n} cổ phần vào công ty của ${founder.name} (${formatMoney(r.cost)})`, `${p.name} bought ${n} share(s) in ${founder.name}'s company (${formatMoney(r.cost)})`);
    }
    case 'drawPack': {
      const mode = msg.mode === 'free' ? 'free' : 'paid';
      if (needStamina(STAMINA_DRAW)) return lowStamina(STAMINA_DRAW);
      const r = g.takeDraw(p, mode);
      if (!r) return err(mode === 'paid' ? L('Không thể rút bài trả phí (thiếu tiền hoặc hết lượt)', 'Cannot do paid draw (insufficient cash or limit reached)') : L('Đã hết lượt rút miễn phí', 'No free draws left'));
      spendStamina(STAMINA_DRAW);
      return mode === 'paid'
        ? L(`${p.name} rút bài trả phí (${formatMoney(r.cost)}): ${g.formatDrawLoot(r.got)}`, `${p.name} paid draw (${formatMoney(r.cost)}): ${g.formatDrawLoot(r.got)}`)
        : L(`${p.name} rút tiếp tế miễn phí: ${g.formatDrawLoot(r.got)}`, `${p.name} free supply draw: ${g.formatDrawLoot(r.got)}`);
    }
    case 'pledge': {
      const n = Math.max(1, Math.min(20, Math.round(Number(msg.n) || 5)));
      if (needStamina(STAMINA_COMPANY)) return lowStamina(STAMINA_COMPANY);
      if (!g.canPledgeShares(p, n)) return err(L('Không thể cầm cố cổ phần công ty', 'Cannot pledge company shares'));
      spendStamina(STAMINA_COMPANY);
      const r = g.pledgeSharesForLoan(p, n);
      return L(`${p.name} cầm cố ${r.n} lô cổ phần công ty, vay ${formatMoney(r.loan)}`, `${p.name} pledged ${r.n} company shares for ${formatMoney(r.loan)}`);
    }
    case 'intel': {
      const ind = msg.industry;
      const mode = msg.mode === 'down' ? 'down' : 'up';
      if ((p.items.intel || 0) <= 0) return err(L('Không có Thẻ Tin tức', 'No Market Intel card'));
      if (needStamina(STAMINA_CARD)) return lowStamina(STAMINA_CARD);
      if (!g.useItem(p, 'intel')) return err(L('Không có Thẻ Tin tức', 'No Market Intel card'));
      spendStamina(STAMINA_CARD);
      const r = g.applyNews(ind, mode);
      if (!r) return err(L('Ngành không hợp lệ', 'Invalid industry'));
      return L(
        `📰 ${p.name} tung ${mode === 'up' ? 'tin tốt' : 'tin xấu'}: ${groups[ind].icon}${groups[ind].name} ${r.from.toFixed(2)}→${r.to.toFixed(2)}`,
        `📰 ${p.name} published ${mode === 'up' ? 'bullish' : 'bearish'} news: ${groups[ind].icon}${groups[ind].name} ${r.from.toFixed(2)}→${r.to.toFixed(2)}`,
      );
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
      const price = Math.max(1, Math.round(Number(msg.price) || ttc(10)));
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      if (!p.pendingListings?.length) return err(L('Không có thẻ chờ định giá', 'No pending cards to list'));
      const idx = p.pendingListings.findIndex(it => it === item || !item);
      if (idx < 0) return err(L('Thẻ này không nằm trong danh sách chờ định giá', 'Card is not in pending list'));
      const [target] = p.pendingListings.splice(idx, 1);
      g.listOnMarket(p, target, price);
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return L(
        `🏴 ${p.name} rao bán ${ITEMS[target]?.icon || '🃏'}${ITEMS[target]?.name || target} lên Chợ Đen (${formatMoney(price)})`,
        `🏴 ${p.name} listed ${ITEMS[target]?.icon || '🃏'}${ITEMS[target]?.name || target} on Black Market (${formatMoney(price)})`,
      );
    }
    case 'buyCard': {
      const listingId = Number(msg.listingId);
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      if (!g.canBuyFromMarket(p, listingId)) return err(L('Không thể mua (thiếu tiền / đầy bài / không thể tự mua của mình)', 'Cannot buy (insufficient cash / hand full / own listing)'));
      const r = g.buyFromMarket(p, listingId);
      if (!r) return err(L('Mua thất bại', 'Purchase failed'));
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return L(
        `🏴 ${p.name} mua ${ITEMS[r.item]?.icon || '🃏'}${ITEMS[r.item]?.name || r.item} từ Chợ Đen (${formatMoney(r.price)})`,
        `🏴 ${p.name} bought ${ITEMS[r.item]?.icon || '🃏'}${ITEMS[r.item]?.name || r.item} from Black Market (${formatMoney(r.price)})`,
      );
    }
    case 'unlistCard': {
      const listingId = Number(msg.listingId);
      if (needStamina(STAMINA_BLACKMARKET)) return lowStamina(STAMINA_BLACKMARKET);
      if (!g.canUnlist(p, listingId)) return err(L('Không thể gỡ bán (đầy bài hoặc không phải thẻ của bạn)', 'Cannot unlist (hand full or not your listing)'));
      const r = g.unlistFromMarket(p, listingId);
      if (!r) return err(L('Gỡ bán thất bại', 'Unlist failed'));
      spendStamina(STAMINA_BLACKMARKET);
      room.broadcast({ t: 'marketRefresh' });
      return L(
        `🏴 ${p.name} gỡ ${ITEMS[r.item]?.icon || '🃏'}${ITEMS[r.item]?.name || r.item} khỏi Chợ Đen`,
        `🏴 ${p.name} unlisted ${ITEMS[r.item]?.icon || '🃏'}${ITEMS[r.item]?.name || r.item} from Black Market`,
      );
    }
    default:
      return err(L('Thao tác không hợp lệ', 'Unknown action'));
  }
}

/** Active item cards: returns log text (empty = failed & err sent) */
export function playCard(room, p, msg, err) {
  const g = room.game;
  const tiles = g.tiles;
  const item = msg.item;
  if ((p.items[item] || 0) <= 0) { err(L('Không có thẻ vật phẩm này', 'You do not have this card')); return ''; }
  const aliveTarget = (id) => {
    const t = g.players[id];
    return t && t.id !== p.id && !t.bankrupt ? t : null;
  };
  const tradable = (i, pid) => ownable(tiles[i]) && g.owner[i] === pid && g.houses[i] === 0 && !g.isMortgaged(i);

  switch (item) {
    case 'demolish': {
      const i = msg.tileIdx;
      const o = g.owner[i];
      if (!(o >= 0 && o !== p.id && !g.players[o].bankrupt && g.houses[i] > 0)) { err(L('Mục tiêu phá dỡ không hợp lệ', 'Invalid demolish target')); return ''; }
      g.useItem(p, 'demolish');
      g.houses[i]--;
      return L(`💥 ${p.name} dùng Thẻ Phá dỡ, hạ 1 cấp công trình tại ${tiles[i].name} của ${g.players[o].name}!`, `💥 ${p.name} played Demolish on ${g.players[o].name}'s ${tiles[i].name}!`);
    }
    case 'equalize': {
      g.useItem(p, 'equalize');
      const alive = g.alivePlayers();
      const avg = Math.floor(alive.reduce((s, x) => s + x.money, 0) / alive.length);
      for (const x of alive) x.money = avg;
      return L(`⚖️ ${p.name} dùng Thẻ Bình quân Tiền, chia đều tiền mặt mọi người về ${formatMoney(avg)}!`, `⚖️ ${p.name} played Wealth Equalizer — everyone's cash is now ${formatMoney(avg)}!`);
    }
    case 'rob': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu chiếm đoạt không hợp lệ', 'Invalid heist target')); return ''; }
      const steal = Math.min(Math.floor(t.money * 0.2), ttc(300));
      if (steal <= 0) { err(L('Đối thủ không có tiền mặt để lấy', 'Target has no cash to steal')); return ''; }
      g.useItem(p, 'rob');
      t.money -= steal;
      p.money += steal;
      return L(`🥷 ${p.name} dùng Thẻ Chiếm đoạt, lấy ${formatMoney(steal)} từ ${t.name}!`, `🥷 ${p.name} played Heist Card and stole ${formatMoney(steal)} from ${t.name}!`);
    }
    case 'swap': {
      const a = msg.myTile, b = msg.targetTile;
      const tb = g.players[g.owner[b]];
      if (!(tradable(a, p.id) && tb && tb.id !== p.id && !tb.bankrupt && tradable(b, tb.id))) { err(L('Mục tiêu hoán đổi không hợp lệ', 'Invalid land swap target')); return ''; }
      g.useItem(p, 'swap');
      g.owner[a] = tb.id;
      g.owner[b] = p.id;
      return L(`🔁 ${p.name} dùng Thẻ Hoán đổi Đất, đổi ${tiles[a].name} lấy ${tiles[b].name} của ${tb.name}!`, `🔁 ${p.name} played Land Swap — traded ${tiles[a].name} for ${tb.name}'s ${tiles[b].name}!`);
    }
    case 'hibernate': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu ngủ đông không hợp lệ', 'Invalid hibernate target')); return ''; }
      g.useItem(p, 'hibernate');
      t.skipTurns = (t.skipTurns || 0) + 1;
      return L(`💤 ${p.name} dùng Thẻ Ngủ đông, ${t.name} sẽ bỏ qua 1 vòng!`, `💤 ${p.name} played Hibernate — ${t.name} will skip 1 round!`);
    }
    case 'bail': {
      if (!p.inJail) { err(L('Bạn không bị tạm giữ', 'You are not in Custody')); return ''; }
      g.useItem(p, 'bail');
      g.playBail(p);
      return L(`🔓 ${p.name} dùng Lệnh Bảo lãnh, lập tức tự do!`, `🔓 ${p.name} used Bail Order and walked free!`);
    }
    case 'subsidy': {
      g.useItem(p, 'subsidy');
      g.playSubsidy(p);
      return L(`🎁 ${p.name} nhận Trợ cấp Ngân sách +${formatMoney(ttc(200))}`, `🎁 ${p.name} claimed State Subsidy +${formatMoney(ttc(200))}`);
    }
    case 'debtCut': {
      g.useItem(p, 'debtCut');
      const cut = g.playDebtCut(p);
      return cut > 0
        ? L(`✂️ ${p.name} được Miễn giảm Nợ ${formatMoney(cut)}`, `✂️ ${p.name} had ${formatMoney(cut)} debt forgiven`)
        : L(`✂️ ${p.name} không có nợ để miễn`, `✂️ ${p.name} has no debt to forgive`);
    }
    case 'audit': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu kiểm toán không hợp lệ', 'Invalid audit target')); return ''; }
      g.useItem(p, 'audit');
      g.playAudit(p, t);
      return L(`🧾 ${p.name} kích hoạt Bão Kiểm toán lên ${t.name}, truy thu ${formatMoney(ttc(150))} tiền thuế`, `🧾 ${p.name} audited ${t.name} for ${formatMoney(ttc(150))} in back taxes`);
    }
    case 'poach': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu săn nhân tài không hợp lệ', 'Invalid poach target')); return ''; }
      const hasItems = Object.values(t.items || {}).some(v => v > 0);
      if (!hasItems) { err(L('Đối thủ không có thẻ vật phẩm nào', 'Target has no item cards')); return ''; }
      g.useItem(p, 'poach');
      const stolen = g.playPoach(p, t);
      return stolen
        ? L(`🧲 ${p.name} săn bài của ${t.name}, lấy được ${ITEMS[stolen]?.icon || '🃏'}${ITEMS[stolen]?.name || stolen}`, `🧲 ${p.name} poached ${ITEMS[stolen]?.icon || '🃏'}${ITEMS[stolen]?.name || stolen} from ${t.name}`)
        : L('🧲 Săn bài thất bại', '🧲 Poach failed');
    }
    case 'hedge': {
      g.useItem(p, 'hedge');
      g.playHedge(p);
      return L(`☂️ ${p.name} kích hoạt Bảo hiểm Phòng vệ: giảm nửa tiền thuê lần tới`, `☂️ ${p.name} activated Rent Hedge: next rent halved`);
    }
    case 'rush': {
      g.useItem(p, 'rush');
      g.playRush(p);
      return L(`⚡ ${p.name} kích hoạt Thẻ Thi công nhanh`, `⚡ ${p.name} activated Rush Build`);
    }
    case 'warp': {
      const tile = Number(msg.tileIdx);
      if (!(tile >= 0 && g.owner[tile] === p.id)) { err(L('Mục tiêu dịch chuyển không hợp lệ', 'Invalid warp target')); return ''; }
      g.useItem(p, 'warp');
      g.playWarp(p, tile);
      return L(`🌀 ${p.name} dịch chuyển đến ${tiles[tile].name}`, `🌀 ${p.name} warped to ${tiles[tile].name}`);
    }
    case 'doubleGo': {
      g.useItem(p, 'doubleGo');
      g.playDoubleGo(p);
      return L(`🏦 ${p.name} kích hoạt Gọi vốn Nhân đôi`, `🏦 ${p.name} activated Double GO`);
    }
    case 'freeze': {
      const t = aliveTarget(msg.targetId);
      if (!t) { err(L('Mục tiêu đình chỉ không hợp lệ', 'Invalid freeze target')); return ''; }
      g.useItem(p, 'freeze');
      g.playFreeze(p, t);
      return L(`🛑 ${p.name} ban hành Lệnh Đình chỉ xây dựng đối với ${t.name}`, `🛑 ${p.name} issued a Construction Freeze on ${t.name}`);
    }
    case 'equalizeDebt': {
      g.useItem(p, 'equalizeDebt');
      const avg = g.playEqualizeDebt();
      return L(`💸 ${p.name} dùng Thẻ Bình quân Nợ, chia đều nợ của mọi người về ${formatMoney(avg)}`, `💸 ${p.name} played Debt Equalizer — everyone's debt is now ${formatMoney(avg)}`);
    }
    case 'reverse': {
      g.useItem(p, 'reverse');
      g.playReverse(p);
      return L(`🔄 ${p.name} kích hoạt Thẻ Đi ngược, lần tung tới đi lùi`, `🔄 ${p.name} activated Reverse Card — next move goes backward`);
    }
    default:
      err(L('Thẻ này không thể dùng chủ động', 'This card cannot be actively played'));
      return '';
  }
}
