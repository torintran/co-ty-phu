// BrowserAdapter mixin (offline game): human card play with target pickers, and trade proposals.
import { INDUSTRIES, TILES, formatMoney, ttc } from '../core/state.js';
import { L } from '../i18n/index.js';
import { soundManager } from '../audio.js';
import { ITEMS } from '../data/tiles.js';
import { PLAYER_COLORS_CSS } from '../three/world.js';

export class CardsTradeMixin {
  /** 全场可见出牌（列表高亮；HUD 已在 handUI 播过时可 silent） */
  async _announceCast(p, item, { silent = true, skipFx = true } = {}) {
    // 人类手牌路径已播 cast，这里默认只刷新列表高亮；AI/联机观众 skipFx=false
    try { await this.ui.showItemCast?.(p, item, { silent, skipFx }); } catch { /* */ }
  }

  /** 人类玩家打出主动卡（含目标选择流程），返回 Promise（完成后刷新牌角标） */
  async useCard(p, item) {
    if (this.ui.modalOpen || (p.items[item] || 0) <= 0) return;
    const tiles = this.g.tiles || TILES;
    const groups = this.g.groups || INDUSTRIES;
    const opponents = this.g.players.filter(o => o.id !== p.id && !o.bankrupt);
    switch (item) {
      case 'demolish':
        this.ui.openDemolish(this.g, p, async (tileIdx) => {
          if (!this.g.useItem(p, 'demolish')) return;
          this.g.houses[tileIdx]--;
          const owner = this.g.players[this.g.owner[tileIdx]];
          await this._announceCast(p, item);
          this.log(L(`${p.name} dùng 💥 Thẻ Phá dỡ, hạ 1 cấp công trình ${tiles[tileIdx].name} của ${owner?.name}!`, `${p.name} played 💥 Demolish on ${owner?.name}'s ${tiles[tileIdx].name}!`), 'bad');
          soundManager.play('pay');
          this.update();
        });
        break;
      case 'equalize':
        if (!this.g.useItem(p, 'equalize')) return;
        {
          const avg = this.g.playEqualize();
          await this._announceCast(p, item);
          this.log(L(`💳 ${p.name} dùng Thẻ Bình quân Tiền, tiền mặt cả bàn thành <span class="gold">${formatMoney(avg)}</span>`, `💳 ${p.name} played Wealth Equalizer — everyone's cash set to <span class="gold">${formatMoney(avg)}</span>`), 'card');
          soundManager.play('coin');
          this.update();
        }
        break;
      case 'rob': {
        if (!opponents.length) { this.ui.toast(L('Không có đối thủ nào để chiếm đoạt', 'No opponents to rob')); return; }
        const id = await this.ui.askPlayer(L('🥷 Thẻ Chiếm đoạt: Chọn mục tiêu', '🥷 Heist Card: Pick Target'), opponents);
        if (id == null) return;
        if (!this.g.useItem(p, 'rob')) return;
        const t = this.g.players[id];
        const amt = this.g.playRob(p, t);
        await this._announceCast(p, item);
        this.log(L(`🥷 ${p.name} chiếm đoạt <span class="gold">${formatMoney(amt)}</span> từ ${t.name}!`, `🥷 ${p.name} stole <span class="gold">${formatMoney(amt)}</span> from ${t.name}!`), 'bad');
        soundManager.play('rob');
        this.update();
        break;
      }
      case 'hibernate': {
        if (!opponents.length) { this.ui.toast(L('Không có đối thủ nào để ngủ đông', 'No opponents to hibernate')); return; }
        const id = await this.ui.askPlayer(L('😴 Thẻ Ngủ đông: Chọn mục tiêu', '😴 Hibernate: Pick Target'), opponents);
        if (id == null) return;
        if (!this.g.useItem(p, 'hibernate')) return;
        const t = this.g.players[id];
        this.g.playHibernate(t);
        await this._announceCast(p, item);
        this.log(L(`😴 ${p.name} khiến ${t.name} ngủ đông, bỏ qua lượt kế tiếp`, `😴 ${p.name} put ${t.name} to sleep, skipping their next turn`), 'card');
        soundManager.play('jail');
        this.update();
        break;
      }
      case 'swap':
        this.ui.openSwap(this.g, p, async ({ targetId, myTile, theirTile }) => {
          if (!this.g.useItem(p, 'swap')) return;
          const t = this.g.players[targetId];
          if (this.g.playSwap(p, t, myTile, theirTile)) {
            await this._announceCast(p, item);
            this.log(L(`🔀 ${p.name} hoán đổi ${tiles[myTile].name} lấy ${tiles[theirTile].name} của ${t.name}`, `🔀 ${p.name} swapped ${tiles[myTile].name} for ${t.name}'s ${tiles[theirTile].name}`), 'good');
            soundManager.play('trade');
            this.update();
          }
        });
        break;
      case 'intel': {
        const keys = this.g.stockIndustries();
        const mode = await this.ui.askChoice(L('📰 Hướng tin tức', '📰 News Direction'), [
          { id: 'up', label: L('📈 Tung tin tốt (Tăng giá)', '📈 Publish Bullish News') },
          { id: 'down', label: L('📉 Tung tin xấu (Giảm giá)', '📉 Publish Bearish News') },
        ]);
        if (!mode) return;
        const ind = await this.ui.askIndustry(keys, this.g);
        if (!ind) return;
        if (!this.g.useItem(p, 'intel')) return;
        const n = this.g.applyNews(ind, mode);
        if (n) {
          await this._announceCast(p, item);
          const grp = groups[ind] || { icon: '📰', name: ind };
          this.log(L(
            `📰 ${p.name} tung ${mode === 'up' ? 'tin tốt' : 'tin xấu'}: ${grp.icon}${grp.name} (${n.from.toFixed(2)}→${n.to.toFixed(2)})`,
            `📰 ${p.name} published ${mode === 'up' ? 'bullish' : 'bearish'} news: ${grp.icon}${grp.name} (${n.from.toFixed(2)}→${n.to.toFixed(2)})`,
          ), 'card');
          soundManager.play('news');
          this.update();
        }
        break;
      }
      case 'bail':
        if (!p.inJail) { this.ui.toast(L('Không ở Cục Giám sát, không cần bảo lãnh', 'Not in Custody — no bail needed')); return; }
        if (!this.g.useItem(p, 'bail')) return;
        this.g.playBail(p);
        await this._announceCast(p, item);
        this.log(L(`${p.name} dùng 🔓 Lệnh Bảo lãnh, lập tức được thả!`, `${p.name} used 🔓 Bail Order to leave custody!`), 'good');
        soundManager.play('coin');
        this.update();
        break;
      case 'subsidy':
        if (!this.g.useItem(p, 'subsidy')) return;
        this.g.playSubsidy(p);
        await this._announceCast(p, item);
        this.log(L(`${p.name} nhận 🎁 Trợ cấp Ngân sách +${formatMoney(2000000)}`, `${p.name} claimed 🎁 State Subsidy +${formatMoney(2000000)}`), 'good');
        soundManager.play('coin');
        this.update();
        break;
      case 'debtCut':
        if (!this.g.useItem(p, 'debtCut')) return;
        const cut = this.g.playDebtCut(p);
        await this._announceCast(p, item);
        this.log(
          cut > 0
            ? L(`${p.name} dùng ✂️ Miễn giảm Nợ, giảm ${formatMoney(cut)} nợ`, `${p.name} used ✂️ Debt Relief, cutting ${formatMoney(cut)} debt`)
            : L(`${p.name} không có nợ để miễn giảm`, `${p.name} has no debt to cut`),
          'card',
        );
        soundManager.play('coin');
        this.update();
        break;
      case 'audit': {
        if (!opponents.length) { this.ui.toast(L('Không có đối thủ nào để kiểm toán', 'No opponents to audit')); return; }
        const aid = await this.ui.askPlayer(L('🧾 Bão Kiểm toán: Chọn mục tiêu', '🧾 Tax Audit: Pick Target'), opponents);
        if (aid == null) return;
        if (!this.g.useItem(p, 'audit')) return;
        const t = this.g.players[aid];
        this.g.playAudit(p, t);
        await this._announceCast(p, item);
        this.log(L(`${p.name} tung 🧾 Bão Kiểm toán vào ${t.name}, buộc nộp bù ${formatMoney(ttc(150))} thuế`, `${p.name} launched 🧾 Tax Audit on ${t.name}, forcing ${formatMoney(ttc(150))} back-tax`), 'bad');
        soundManager.play('pay');
        this.update();
        break;
      }
      case 'poach': {
        const hasItems = opponents.filter(o => Object.values(o.items || {}).some(v => v > 0));
        if (!hasItems.length) { this.ui.toast(L('Không đối thủ nào có thẻ vật phẩm để cướp', 'No rival holds any item cards')); return; }
        const pid = await this.ui.askPlayer(L('🧲 Chiêu mộ Nhân tài: Chọn mục tiêu', '🧲 Poach Card: Pick Target'), hasItems);
        if (pid == null) return;
        if (!this.g.useItem(p, 'poach')) return;
        const t = this.g.players[pid];
        const stolen = this.g.playPoach(p, t);
        await this._announceCast(p, item);
        if (stolen) {
          const meta = ITEMS[stolen] || { icon: '🃏', name: stolen };
          this.log(L(`${p.name} 🧲 chiêu mộ từ ${t.name}, lấy được ${meta.icon}${meta.name}×1`, `${p.name} 🧲 poached ${meta.icon}${meta.name}×1 from ${t.name}`), 'card');
        }
        soundManager.play('rob');
        this.update();
        break;
      }
      case 'hedge':
        if (!this.g.useItem(p, 'hedge')) return;
        this.g.playHedge(p);
        await this._announceCast(p, item);
        this.log(L(`${p.name} mua ☂️ Bảo hiểm Phòng vệ: lần thuê kế giảm 50%`, `${p.name} activated ☂️ Rent Hedge: next rent halved`), 'card');
        soundManager.play('click');
        this.update();
        break;
      case 'rush':
        if (!this.g.useItem(p, 'rush')) return;
        this.g.playRush(p);
        await this._announceCast(p, item);
        this.log(L(`${p.name} kích hoạt ⚡ Thẻ Thi công Nhanh: lần xây kế không tốn Giấy phép XD`, `${p.name} activated ⚡ Fast-Track Build: next build costs no Permit`), 'card');
        soundManager.play('click');
        this.update();
        break;
      case 'warp': {
        const warps = this.g.playerProperties(p.id);
        if (!warps.length) { this.ui.toast(L('Bạn chưa có bất động sản nào để dịch chuyển', 'You own no property to warp to')); return; }
        const tileIdx = await this.ui.openPickOverlay({
          title: L('🌀 Thẻ Dịch chuyển · Chọn điểm đến', '🌀 Warp Card · Pick Destination'),
          sub: L('Dịch chuyển tới 1 bất động sản bạn sở hữu', 'Teleport to one of your owned properties'),
          options: warps.map(i => ({
            id: i, label: tiles[i].name, icon: '🏢', meta: formatMoney(tiles[i].price),
          })),
        });
        if (tileIdx == null) return;
        if (!this.g.useItem(p, 'warp')) return;
        this.g.playWarp(p, +tileIdx);
        await this._announceCast(p, item);
        this.log(L(`${p.name} 🌀 dịch chuyển đến ${tiles[+tileIdx].name}`, `${p.name} 🌀 warped to ${tiles[+tileIdx].name}`), 'card');
        soundManager.play('click');
        this.update();
        break;
      }
      case 'doubleGo':
        if (!this.g.useItem(p, 'doubleGo')) return;
        this.g.playDoubleGo(p);
        await this._announceCast(p, item);
        this.log(L(`${p.name} kích hoạt 🏦 Tài trợ Nhân đôi: lần qua ô Khởi hành kế ×2`, `${p.name} activated 🏦 Double GO Bonus: next GO pass ×2`), 'card');
        soundManager.play('coin');
        this.update();
        break;
      case 'freeze': {
        if (!opponents.length) { this.ui.toast(L('Không có đối thủ nào để đình chỉ', 'No opponents to freeze')); return; }
        const fid = await this.ui.askPlayer(L('🛑 Lệnh Đình chỉ: Chọn mục tiêu', '🛑 Build Freeze: Pick Target'), opponents);
        if (fid == null) return;
        if (!this.g.useItem(p, 'freeze')) return;
        const ft = this.g.players[fid];
        this.g.playFreeze(p, ft);
        await this._announceCast(p, item);
        this.log(L(`${p.name} ban 🛑 Lệnh Đình chỉ lên ${ft.name}, cấm xây dựng lượt kế`, `${p.name} issued 🛑 Build Freeze on ${ft.name} for next turn`), 'bad');
        soundManager.play('jail');
        this.update();
        break;
      }
      case 'equalizeDebt':
        if (!this.g.useItem(p, 'equalizeDebt')) return;
        const avgDebt = this.g.playEqualizeDebt();
        await this._announceCast(p, item);
        this.log(L(`💸 ${p.name} dùng Thẻ Bình quân Nợ, nợ cả bàn thành ${formatMoney(avgDebt)}`, `💸 ${p.name} played Debt Equalizer — all debt set to ${formatMoney(avgDebt)}`), 'card');
        soundManager.play('coin');
        this.update();
        break;
      case 'reverse':
        if (!this.g.useItem(p, 'reverse')) return;
        this.g.playReverse(p);
        await this._announceCast(p, item);
        this.log(L(`${p.name} kích hoạt 🔄 Thẻ Đảo chiều: lượt tung kế đi ngược chiều`, `${p.name} activated 🔄 Reverse Card: next roll moves backward`), 'card');
        soundManager.play('click');
        this.update();
        break;
    }
  }

  // ---------- Trade ----------
  async proposeTrade({ buyerId, sellerId, tileIdx, price }) {
    const g = this.g;
    const buyer = g.players[buyerId], seller = g.players[sellerId];
    if (!g.canTrade(buyer, seller, tileIdx, price)) { this.ui.toast(L('Giao dịch không hợp lệ: thiếu tiền hoặc tài sản không thể giao dịch', 'Invalid trade: insufficient cash or non-tradable asset')); return; }

    const execute = (finalPrice) => {
      const tiles = g.tiles || TILES;
      g.executeTrade(buyer, seller, tileIdx, finalPrice);
      this.log(L(`🤝 Thành công! ${buyer.name} mua <b>${tiles[tileIdx].name}</b> của ${seller.name} với giá <span class="gold">${formatMoney(finalPrice)}</span>`, `🤝 Deal! ${buyer.name} bought <b>${tiles[tileIdx].name}</b> from ${seller.name} for <span class="gold">${formatMoney(finalPrice)}</span>`), 'good');
      this.update();
    };

    if (seller.isAI) {
      this.ui.showThinking(seller.name);
      const r = await this.brain.evaluateTrade(buyer, seller, tileIdx, price);
      this.ui.closeModal();
      if (r.say) this.ui.chatAdd({ from: seller.name, color: PLAYER_COLORS_CSS[seller.id], text: r.say });
      const choice = await this.ui.showTradeResponse(seller.name, r.decision, r.counterPrice, r.say);
      if (r.decision === 'accept') execute(price);
      else if (r.decision === 'counter' && choice === 'accept') {
        if (g.canTrade(buyer, seller, tileIdx, r.counterPrice)) execute(r.counterPrice);
        else this.ui.toast(L('Không đủ tiền chấp nhận giá đề xuất', 'Insufficient cash for counter offer'));
      } else this.log(L(`${seller.name} từ chối lời đề nghị của ${buyer.name}`, `${seller.name} rejected ${buyer.name}'s offer`));
    } else if (buyer.isAI) {
      this.ui.showThinking(buyer.name);
      const r = await this.brain.evaluatePurchase(buyer, seller, tileIdx, price);
      this.ui.closeModal();
      if (r.say) this.ui.chatAdd({ from: buyer.name, color: PLAYER_COLORS_CSS[buyer.id], text: r.say });
      const choice = await this.ui.showTradeResponse(buyer.name, r.decision, r.counterPrice, r.say);
      if (r.decision === 'accept') execute(price);
      else if (r.decision === 'counter' && choice === 'accept') {
        if (g.canTrade(buyer, seller, tileIdx, r.counterPrice)) execute(r.counterPrice);
        else this.ui.toast(L('Đối phương không đủ tiền chấp nhận giá mới', 'Buyer cannot afford counter offer'));
      } else this.log(L(`${buyer.name} từ chối giao dịch này`, `${buyer.name} declined the trade`));
    } else {
      const initiator = this._panelTarget;
      const responder = initiator && initiator.id === buyer.id ? 'seller' : 'buyer';
      const c = await this.ui.promptIncomingTrade({
        buyerName: buyer.name, sellerName: seller.name, tileIdx, price,
        responder, buyerMoney: buyer.money, game: g,
      });
      if (c === 'accept') execute(price);
      else this.log(L(`${responder === 'seller' ? seller.name : buyer.name} từ chối giao dịch này`, `${responder === 'seller' ? seller.name : buyer.name} rejected the trade`));
    }
  }
}
