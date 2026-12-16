// 回合引擎：驱动完整一局游戏。所有表现（动画/弹窗/日志）通过 adapter 注入，
// 因此同一引擎既可用于浏览器（Three.js + DOM + DeepSeek），也可用于无头仿真测试。
import {
  GameState, TILES, JAIL_FINE, JAIL_INDEX, INDUSTRIES, INDUSTRY_STATES, ITEMS, STOCK_INDUSTRIES,
  formatMoney, ttc, GO_SALARY, GO_DRAW_N, PARKING_DRAW_N, BUY_LAND_DRAW_CHANCE, PAID_DRAW_COST,
  LOTTERY_COST, LOTTERY_JACKPOT, LOTTERY_WIN_CHANCE, HOSPITAL_FEE, DICE_COST,
  STAMINA_MAX, STAMINA_DICE, STAMINA_BUY_LAND, STAMINA_BUILD,
} from './state.js';
import { L, getLang } from '../i18n/index.js';

const MAX_TURNS = 12000;
const MAX_CARD_CHAIN = 3;

const NEWS_UP_VI = [
  'Ngành {name} đón gói chính sách ưu đãi lớn, sức nóng tăng vọt!',
  'Dòng vốn nghìn tỷ đổ vào {name}, tiền thuê tăng theo từng ngày!',
  '{name} tạo đột phá công nghệ gây sốt, triển vọng ngành cực kỳ tươi sáng!',
];
const NEWS_UP_EN = [
  '{name} receives a major policy boost — sector momentum surges!',
  'Massive capital floods into {name}, driving rents higher!',
  '{name} achieves a breakthrough innovation — outlook turns strongly bullish!',
];
const NEWS_DOWN_VI = [
  'Ngành {name} đối mặt đợt siết chặt quản lý, đà tăng chững lại…',
  'Nhu cầu {name} suy giảm, dòng vốn thị trường rút mạnh.',
  'Cuộc chiến giá nổ ra, biên lợi nhuận {name} chịu áp lực lớn.',
];
const NEWS_DOWN_EN = [
  '{name} faces a regulatory storm — sector momentum cools…',
  'Demand for {name} weakens as capital rotates out.',
  'A price war erupts, squeezing {name} profit margins.',
];

export class Engine {
  /**
   * adapter 方法（均可 async）:
   *  log(html, cls), update(), pause(ms),
   *  animateDice(d1,d2) — d2=0 表示单骰（遥控骰子）,
   *  animateMove(player, from, steps), animateTeleport(player, from, to),
   *  waitRoll(player) -> {type:'roll', boost?:bool} | {type:'remote', total:1~6},
   *  waitEndTurn(player),
   *  promptBuy(player, tileIdx) -> bool,
   *  promptJail(player, {canPay, hasCard}) -> 'card'|'pay'|'roll',
   *  promptItemUse(player, item, ctx) -> bool,   // 被动道具（免租卡）
   *  showCard(player, card, deck),
   *  phase(name, player), gameOver(winner)
   */
  constructor(game, adapter) {
    this.g = game;
    this.a = adapter;
  }

  _tiles() { return this.g.tiles || TILES; }
  _groups() { return this.g.groups || INDUSTRIES; }
  _stockGroups() { return this.g.stockGroups || STOCK_INDUSTRIES; }
  _mode() {
    return this.g.mode || {
      enableStocks: true,
      enableCompany: true,
      enableLivingRent: true,
      enableStamina: true,
      enableAuction: false,
    };
  }

  /** @param {number|null} resumeFrom 从指定玩家回合恢复（存档续玩） */
  async run(resumeFrom = null) {
    let idx = resumeFrom == null ? -1 : resumeFrom - 1;
    let prevIdx = idx;
    while (!this.g.winner() && this.g.turn < MAX_TURNS) {
      idx = this.g.nextPlayerIndex(idx);
      if (idx < 0) break;
      // 下标回绕：全员各操作完一轮 → 新 T+ 交易日
      if (prevIdx !== -1 && idx <= prevIdx) {
        this.a.phase?.('roundEnd');
        this.a.onRoundEnd?.();
        await this._maybeNews();
      }
      prevIdx = idx;
      this.g.turn++;
      // 市场自然涨跌 + 公告过期
      this.g.tickMarket();
      const p = this.g.players[idx];
      if ((p.skipTurns || 0) > 0) {
        p.skipTurns--;
        this.a.log(L(
          `😴 ${this._tag(p)} bị dính Thẻ Ngủ đông, bỏ qua lượt này`,
          `😴 ${this._tag(p)} was hit by Hibernate and skips this turn`,
        ), 'bad');
        this.a.update();
        continue;
      }
      this.a.phase('turnStart', p);
      this.a.log(L(`—— Lượt của ${this._tag(p)} ——`, `—— ${this._tag(p)}'s Turn ——`), 'turn');
      await this.playTurn(p);
      this.a.update();
    }
    let w = this.g.winner();
    if (!w) w = this.g.alivePlayers().sort((x, y) => this.g.netWorth(y) - this.g.netWorth(x))[0];
    await this.a.gameOver(w);
    return w;
  }

  async _maybeNews() {
    if (this.g.rng() >= 0.42) return;
    const shift = this.g.randomIndustryShift();
    if (!shift) return;
    const ind = this._groups()[shift.key];
    const st = INDUSTRY_STATES[shift.to];
    const up = shift.to > shift.from;
    const pool = getLang() === 'en' ? (up ? NEWS_UP_EN : NEWS_DOWN_EN) : (up ? NEWS_UP_VI : NEWS_DOWN_VI);
    const tpl = pool[Math.floor(this.g.rng() * pool.length)];
    const msg = `${ind.icon}${ind.name} → ${st.icon}${st.name}. ${tpl.replace('{name}', ind.name)}`;
    this.a.log(L(
      `📰 <b>Tin nhanh ngành</b>: ${tpl.replace('{name}', `${ind.icon}${ind.name}`)} (${st.icon}${st.name})`,
      `📰 <b>Industry News</b>: ${tpl.replace('{name}', `${ind.icon}${ind.name}`)} (${st.icon}${st.name})`,
    ), 'card');
    // 写入公告板（3 回合后失效）+ K 线冲击
    this.g.pushNewsBoard?.({
      text: msg,
      icon: up ? '📈' : '📉',
      industry: shift.key,
      mode: up ? 'up' : 'down',
      ttlTurns: 3,
    });
    this.g.pushCandle?.(shift.key);
    if (this.a.showHoloNotice) {
      await this.a.showHoloNotice({
        kind: 'notice',
        icon: '📰',
        title: L('Tin nhanh ngành', 'Industry News'),
        text: msg,
        auto: true,
        duration: 3800,
      });
    }
    this.a.update();
  }

  _tag(p) { return p.isAI ? `${p.name}(AI)` : p.name; }

  async playTurn(p) {
    // 回合开始：公司营收 + 股票/入股分红 + 贷款利息 + 监管抽查
    const { revenue, interest, dividend, stockDiv, equityDiv, maint } = this.g.applyTurnStart(p);
    if (revenue > 0) this.a.log(L(
      `Doanh thu công ty của ${this._tag(p)} <span class="gold">+${formatMoney(revenue)}</span> (Số dư ${formatMoney(p.money)})`,
      `${this._tag(p)}'s company revenue <span class="gold">+${formatMoney(revenue)}</span> (Bal ${formatMoney(p.money)})`,
    ), 'good');
    if (equityDiv > 0) this.a.log(L(
      `Cổ tức góp vốn của ${this._tag(p)} <span class="gold">+${formatMoney(equityDiv)}</span> (Số dư ${formatMoney(p.money)})`,
      `${this._tag(p)}'s equity dividend <span class="gold">+${formatMoney(equityDiv)}</span> (Bal ${formatMoney(p.money)})`,
    ), 'good');
    if (stockDiv > 0) this.a.log(L(
      `Cổ tức ngành của ${this._tag(p)} <span class="gold">+${formatMoney(stockDiv)}</span> (Số dư ${formatMoney(p.money)})`,
      `${this._tag(p)}'s stock dividend <span class="gold">+${formatMoney(stockDiv)}</span> (Bal ${formatMoney(p.money)})`,
    ), 'good');
    if (stockDiv < 0) {
      const shorts = p.shorts || {};
      const groups = this._groups();
      const detail = this._stockGroups().filter(k => shorts[k] > 0).map(k => `${groups[k]?.name || k}×${shorts[k]}`).join(', ');
      this.a.log(L(
        `Phí bán khống của ${this._tag(p)} <span class="bad">${formatMoney(stockDiv)}</span> (Số dư ${formatMoney(p.money)})${detail ? ` · Bán khống: ${detail}` : ''}`,
        `${this._tag(p)}'s short interest <span class="bad">${formatMoney(stockDiv)}</span> (Bal ${formatMoney(p.money)})${detail ? ` · Shorts: ${detail}` : ''}`,
      ), 'bad');
    }
    if (interest > 0) this.a.log(L(
      `Lãi vay ngân hàng của ${this._tag(p)}: ${formatMoney(interest)} (Tổng nợ ${formatMoney(p.debt)})`,
      `${this._tag(p)}'s loan interest ${formatMoney(interest)} (Debt ${formatMoney(p.debt)})`,
    ), 'bad');
    if (maint > 0) this.a.log(L(
      `Phí bảo trì BĐS của ${this._tag(p)} <span class="bad">-${formatMoney(maint)}</span> (Số dư ${formatMoney(p.money)})`,
      `${this._tag(p)}'s property upkeep <span class="bad">-${formatMoney(maint)}</span> (Bal ${formatMoney(p.money)})`,
    ), 'bad');
    if (p.bankrupt) {
      this.a.log(L(`${this._tag(p)} không đủ chi trả phí đầu lượt và đã phá sản!`, `${this._tag(p)} couldn't cover start-of-turn costs and went bankrupt!`), 'bad');
      this.a.update();
      return;
    }

    const audit = this.g.regulatorAudit(p);
    if (audit) {
      await this.a.showHoloNotice?.({
        kind: 'notice', icon: '🕵️', title: L('🏛️ Thông báo Thanh tra', '🏛️ Regulatory Notice'),
        text: `${audit.reason}${audit.fine > 0 ? L(`\nPhạt ${formatMoney(audit.fine)}`, `\nFine ${formatMoney(audit.fine)}`) : L('\nLần này không bị phạt', '\nNo fine this time')}`,
        auto: true, duration: 5000,
      });
      if (audit.fine > 0) {
        this.a.log(L(
          `🕵️ Cơ quan Giám sát: ${audit.reason}, phạt <span class="bad">${formatMoney(audit.fine)}</span>`,
          `🕵️ Regulator: ${audit.reason}, fine <span class="bad">${formatMoney(audit.fine)}</span>`,
        ), 'bad');
        const r = this.g.forcePay(p, audit.fine, null);
        this._logForcePay(p, r);
        if (!r.bankrupt && p.money < ttc(200) && this.g.creditLimit(p) - p.debt >= ttc(100)) {
          this.a.log(L(
            `⚠️ ${this._tag(p)} đang thiếu tiền mặt (${formatMoney(p.money)}), có thể vay ngân hàng`,
            `⚠️ ${this._tag(p)} is low on cash (${formatMoney(p.money)}) — bank loan available`,
          ), 'bad');
        }
        if (r.bankrupt) { this.a.log(L(`${this._tag(p)} bị phạt đến phá sản!`, `${this._tag(p)} went bankrupt from regulatory fines!`), 'bad'); return; }
      } else {
        this.a.log(L(`🕵️ Cơ quan Giám sát: ${audit.reason}`, `🕵️ Regulator: ${audit.reason}`), 'good');
      }
    }
    this.a.update();

    // 催收：连续欠债 3 回合强制拍卖地产
    if (p.debt > 0) {
      p._debtTurns = (p._debtTurns || 0) + 1;
      if (p._debtTurns >= 3) {
        const props = this.g.playerProperties(p.id);
        if (props.length) {
          const tiles = this._tiles();
          const i = props[Math.floor(this.g.rng() * props.length)];
          const fc = this.g.forecloseProperty(p, i);
          this.a.log(L(
            `🚨 Thu hồi nợ! ${this._tag(p)} nợ liên tiếp ${p._debtTurns} lượt, ${tiles[i].name} bị ngân hàng phát mãi (trừ nợ ${formatMoney(fc?.repaid || 0)})`,
            `🚨 Debt collection! ${this._tag(p)} stayed in debt for ${p._debtTurns} turns — the bank foreclosed ${tiles[i].name} (debt cut ${formatMoney(fc?.repaid || 0)})`,
          ), 'bad');
          this.a.update();
        }
        p._debtTurns = 0;
      }
    } else {
      p._debtTurns = 0;
    }

    let doublesCount = 0;
    while (true) {
      if (p.inJail) {
        const turnOver = await this._handleJail(p);
        if (turnOver) {
          if (!p.bankrupt && !this.g.winner()) {
            this.a.phase('endTurn', p);
            await this._endTurnWithBank(p);
          }
          return;
        }
      }
      this.a.phase('waitRoll', p);
      const action = await this.a.waitRoll(p);

      // 跳过回合（不掷骰不花钱）
      if (action && action.type === 'skip') {
        this.a.log(L(`${this._tag(p)} bỏ qua lượt để dưỡng sức`, `${this._tag(p)} skipped the turn to rest`), 'muted');
        this.a.phase('endTurn', p);
        await this._endTurnWithBank(p);
        return;
      }

      let d1, d2, remote = false, boost = false;
      if (action && action.type === 'remote' && this.g.useItem(p, 'remote')) {
        remote = true;
        d1 = Math.max(1, Math.min(6, action.total | 0));
        d2 = 0;
        this.a.log(L(
          `${this._tag(p)} dùng 🎯Xúc xắc điều khiển, chọn điểm <b>${d1}</b>`,
          `${this._tag(p)} used 🎯Loaded Dice and chose <b>${d1}</b>`,
        ), 'good');
        this.a.onItemCast?.(p, 'remote');
      } else {
        // 体力检查
        const mode = this._mode();
        if (mode.enableStamina && (p.stamina || 0) < STAMINA_DICE) {
          this.a.log(L(
            `${this._tag(p)} không đủ thể lực (${p.stamina || 0}/${STAMINA_MAX}), bỏ qua lượt`,
            `${this._tag(p)} is out of stamina (${p.stamina || 0}/${STAMINA_MAX}), skipping turn`,
          ), 'muted');
          this.a.phase('endTurn', p);
          await this._endTurnWithBank(p);
          return;
        }
        // 掷骰费随回合递增
        if (action && action.type !== 'remote') {
          const round = Math.floor(this.g.turn / Math.max(1, this.g.alivePlayers().length));
          const diceFee = DICE_COST + round * ttc(2);
          const dr = this.g.forcePay(p, diceFee, null);
          if (dr.paid > 0) this.a.log(L(
            `${this._tag(p)} trả phí tung xúc xắc ${formatMoney(dr.paid)} (Vòng ${round})`,
            `${this._tag(p)} paid roll fee ${formatMoney(dr.paid)} (Round ${round})`,
          ), 'bad');
          if (dr.bankrupt) { this.a.log(L(`${this._tag(p)} không trả nổi phí tung xúc xắc, phá sản!`, `${this._tag(p)} couldn't pay the roll fee and went bankrupt!`), 'bad'); return; }
        }
        if (mode.enableStamina) {
          p.stamina = Math.max(0, (p.stamina || 0) - STAMINA_DICE);
        }
        boost = !!(action && action.boost);
        if (boost && !this.g.useItem(p, 'boost')) boost = false;
        else if (boost) this.a.onItemCast?.(p, 'boost');
        if (p.reverseWalk) this.a.log(L(`${this._tag(p)} 🔄Thẻ Đi ngược kích hoạt, lượt này đi lùi`, `${this._tag(p)} 🔄Reverse Card active — moving backward`), 'card');
        d1 = this.g.rollDie();
        d2 = this.g.rollDie();
      }
      await this.a.animateDice(d1, d2);

      // 生活区房租：按掷骰前操作秒数结算 + 上限；第一颗骰定区域倍率；有房产豁免
      if (this._mode().enableLivingRent) {
        const opSec = action?.opSeconds != null ? Number(action.opSeconds) : 0;
        const live = this.g.resolveLivingRent(p, d1 || 1, opSec);
        const secTxt = `${Math.round(live.seconds || opSec)}s`;
        if (live.waived) {
          this.a.log(L(
            `${live.zone.icon} Khu sinh hoạt: ${live.zone.name} (suy nghĩ ${secTxt}, tạm tính ${formatMoney(live.rent)}) · Miễn do đã có BĐS`,
            `${live.zone.icon} Living zone: ${live.zone.name} (${secTxt} elapsed, est. ${formatMoney(live.rent)}) · Waived (owns property)`,
          ), 'good');
        } else if (live.rent <= 0) {
          this.a.log(L(
            `${live.zone.icon} Khu sinh hoạt: ${live.zone.name} · thao tác ${secTxt} trong thời gian miễn phí, tiền thuê ${formatMoney(0)}`,
            `${live.zone.icon} Living zone: ${live.zone.name} · ${secTxt} within free window, rent ${formatMoney(0)}`,
          ), 'good');
        } else {
          const capNote = live.capped ? L(' (đã chạm trần)', ' (capped)') : '';
          this.a.log(L(
            `${live.zone.icon} Khu sinh hoạt: ${live.zone.name} · thao tác ${secTxt} (tính phí ${live.billableSec || 0}s), tiền thuê <span class="bad">${formatMoney(live.paid)}</span>${capNote}`,
            `${live.zone.icon} Living zone: ${live.zone.name} · ${secTxt} (billed ${live.billableSec || 0}s), rent <span class="bad">${formatMoney(live.paid)}</span>${capNote}`,
          ), 'bad');
          if (live.bankrupt) { this.a.log(L(`${this._tag(p)} không trả nổi tiền thuê nhà, phá sản!`, `${this._tag(p)} couldn't pay living rent and went bankrupt!`), 'bad'); return; }
        }
      }

      const doubles = !remote && d1 === d2;
      if (doubles) { doublesCount++; this.a.onEvent?.(p, 'doubles'); }
      let total = d1 + d2;
      if (boost) {
        total += 3;
        this.a.log(L(`${this._tag(p)} dùng 🚀Thẻ Tăng tốc, đi thêm +3 bước`, `${this._tag(p)} activated 🚀Turbo Boost (+3 steps)`), 'good');
      }
      this.a.log(remote
        ? L(`${this._tag(p)} tiến <b>${total}</b> bước`, `${this._tag(p)} moves <b>${total}</b> steps`)
        : L(
          `${this._tag(p)} tung được <b>${d1}</b> + <b>${d2}</b>${doubles ? ' <span class="gold">Đôi!</span>' : ''}`,
          `${this._tag(p)} rolled <b>${d1}</b> + <b>${d2}</b>${doubles ? ' <span class="gold">Doubles!</span>' : ''}`,
        ));

      if (doublesCount >= 3) {
        this.a.log(L(
          `${this._tag(p)} tung đôi 3 lần liên tiếp, bị tạm giữ vì nghi thao túng thị trường!`,
          `${this._tag(p)} rolled doubles 3 times in a row — detained for market manipulation!`,
        ), 'bad');
        const from = p.position;
        this.g.sendToJail(p);
        await this.a.animateTeleport(p, from, JAIL_INDEX);
        this.a.update();
        return;
      }
      const { from, passedGo, steps: moved } = this.g.moveSteps(p, total, { dice: true });
      await this.a.animateMove(p, from, moved);
      if (passedGo) {
        this.a.log(L(
          `${this._tag(p)} đi qua điểm Xuất phát, nhận vốn <span class="gold">${formatMoney(GO_SALARY)}</span>`,
          `${this._tag(p)} passed GO and collected <span class="gold">${formatMoney(GO_SALARY)}</span>`,
        ), 'good');
        const loot = this.g.drawItemPack(p, GO_DRAW_N);
        if (loot.length) {
          this.a.log(L(`🎁 Quà tiếp tế Xuất phát: ${this.g.formatDrawLoot(loot)}`, `🎁 GO Supply Pack: ${this.g.formatDrawLoot(loot)}`), 'card');
          await this.a.showHoloNotice?.({
            kind: 'notice', icon: '🎁', title: L('Quà tiếp tế Xuất phát', 'GO Supply Pack'),
            text: this.g.formatDrawLoot(loot), auto: true, duration: 3600,
          });
        }
      }
      // 满手超限自动挂黑市
      if (p.isAI && p.pendingListings?.length) {
        const listed = this.g.resolvePendingListings(p);
        if (listed.length) {
          const txt = listed.map(l => `${ITEMS[l.item]?.icon || '🃏'}${ITEMS[l.item]?.name || l.item} ${formatMoney(l.price)}`).join(', ');
          this.a.log(L(`🏴 ${this._tag(p)} đầy bài trên tay, rao lên Chợ Đen: ${txt}`, `🏴 ${this._tag(p)}'s hand is full — listed on Black Market: ${txt}`), 'card');
        }
      }
      this.a.update();
      await this._resolveLanding(p, total, 0);
      this.a.update();
      if (p.bankrupt || this.g.winner()) return;
      if (!doubles || p.inJail) break;
      this.a.log(L(`${this._tag(p)} được thêm một lượt tung xúc xắc`, `${this._tag(p)} earned an extra roll`), 'good');
    }
    this.a.phase('endTurn', p);
    await this._endTurnWithBank(p);
  }

  /** 回合末：自动免费补给 → 银行诱导 → waitEndTurn（可再付费抽牌） */
  async _endTurnWithBank(p) {
    if ((p.noBuildTurns || 0) > 0) p.noBuildTurns--;
    // 未用完的免费抽：回合末自动发完，保证每回合至少能摸到牌
    while (this.g.canFreeDraw(p)) {
      const r = this.g.takeDraw(p, 'free');
      if (!r?.got?.length) break;
      this.a.log(L(`🃏 Tiếp tế lượt: ${this.g.formatDrawLoot(r.got)}`, `🃏 Turn supply: ${this.g.formatDrawLoot(r.got)}`), 'card');
    }
    this.a.update();

    if (!p.bankrupt && this._mode().enableCompany && this.g.bankShouldPitchPledge(p)) {
      const accept = await this.a.promptBankPledge?.(p, { shares: 5, loan: 5 * 8 * Math.max(1, p.company?.level || 1) });
      if (accept) {
        const r = this.g.pledgeSharesForLoan(p, 5);
        if (r) {
          this.a.log(L(
            `🏦 Ngân hàng: ${this._tag(p)} cầm cố ${r.n} lô cổ phần công ty, vay <span class="gold">${formatMoney(r.loan)}</span> (cổ phần cầm cố không nhận cổ tức)`,
            `🏦 Bank Agent: ${this._tag(p)} pledged ${r.n} company shares for a <span class="gold">${formatMoney(r.loan)}</span> loan (pledged shares earn no dividend)`,
          ), 'card');
          this.a.update();
        }
      } else if (accept === false) {
        this.a.log(L(
          `🏦 Đề nghị thất bại: ${this._tag(p)} từ chối vay cầm cố cổ phần`,
          `🏦 Bank pitch declined: ${this._tag(p)} refused share-pledge loan`,
        ), 'muted');
      }
    }
    await this.a.waitEndTurn(p);
  }

  /** 适配器可调用：付费抽牌（人类按钮 / AI 策略） */
  tryPaidDraw(p) {
    const r = this.g.takeDraw(p, 'paid');
    if (!r) return null;
    this.a.log(L(
      `🃏 Rút bài trả phí (${formatMoney(r.cost)}): ${this.g.formatDrawLoot(r.got)}`,
      `🃏 Paid supply draw (${formatMoney(r.cost)}): ${this.g.formatDrawLoot(r.got)}`,
    ), 'card');
    this.a.update();
    return r;
  }

  async _handleJail(p) {
    const choice = await this.a.promptJail(p, { canPay: p.money >= JAIL_FINE, hasCard: p.jailCards > 0 });
    if (choice === 'card' && p.jailCards > 0) {
      p.jailCards--;
      p.inJail = false;
      this.a.log(L(`${this._tag(p)} dùng thẻ Miễn tạm giữ và rời đi nhẹ nhàng!`, `${this._tag(p)} used a Bail Pass and walked free!`), 'good');
      this.a.update();
      return false;
    }
    if (choice === 'pay' && p.money >= JAIL_FINE) {
      p.money -= JAIL_FINE;
      p.inJail = false;
      this.a.log(L(`${this._tag(p)} nộp ${formatMoney(JAIL_FINE)} tiền bảo lãnh để rời Cục Giám sát`, `${this._tag(p)} paid ${formatMoney(JAIL_FINE)} bail to leave Regulatory Custody`), 'good');
      this.a.update();
      return false;
    }
    this.a.phase('jailRoll', p);
    await this.a.waitRoll(p);
    const d1 = this.g.rollDie();
    const d2 = this.g.rollDie();
    await this.a.animateDice(d1, d2);
    this.a.log(L(`${this._tag(p)} tung được ${d1} + ${d2} tại Cục Giám sát`, `${this._tag(p)} rolled ${d1} + ${d2} in Custody`));
    if (d1 === d2) {
      p.inJail = false;
      p.jailTurns = 0;
      this.a.log(L(`Đôi! ${this._tag(p)} chứng minh trong sạch và được trả tự do`, `Doubles! ${this._tag(p)} cleared the review and is free`), 'good');
      const { from } = this.g.moveSteps(p, d1 + d2);
      await this.a.animateMove(p, from, d1 + d2);
      this.a.update();
      await this._resolveLanding(p, d1 + d2, 0);
      this.a.update();
      return true;
    }
    p.jailTurns++;
    if (p.jailTurns >= 3) {
      this.a.log(L(`${this._tag(p)} quá 3 lần không ra đôi, bắt buộc nộp ${formatMoney(JAIL_FINE)} bảo lãnh`, `${this._tag(p)} failed 3 times — forced to pay ${formatMoney(JAIL_FINE)} bail`), 'bad');
      const from = p.position;
      const r = this.g.forcePay(p, JAIL_FINE, null);
      this._logForcePay(p, r);
      p.inJail = false;
      p.jailTurns = 0;
      if (r.bankrupt) { this.a.log(L(`${this._tag(p)} không đủ tiền nộp bảo lãnh, phá sản!`, `${this._tag(p)} couldn't pay bail and went bankrupt!`), 'bad'); return true; }
      this.g.moveSteps(p, d1 + d2);
      await this.a.animateMove(p, from, d1 + d2);
      this.a.update();
      await this._resolveLanding(p, d1 + d2, 0);
      this.a.update();
      return true;
    }
    this.a.log(L(`${this._tag(p)} chưa tung được đôi, tiếp tục phối hợp điều tra (lần ${p.jailTurns}/3)`, `${this._tag(p)} didn't roll doubles — stays under review (${p.jailTurns}/3)`), 'bad');
    return true;
  }

  async _resolveLanding(p, diceSum, depth) {
    if (p.bankrupt) return;
    const i = p.position;
    const t = this._tiles()[i];
    this.a.log(L(`${this._tag(p)} đến <b>${t.name}</b>`, `${this._tag(p)} landed on <b>${t.name}</b>`));
    switch (t.type) {
      case 'go': break;
      case 'parking': {
        this.a.log(L('Nạp lại năng lượng tại Khu Nghỉ dưỡng, mở gói tiếp tế!', 'Recharging at the Resort — opening supply pack!'));
        const loot = this.g.drawItemPack(p, PARKING_DRAW_N);
        if (loot.length) {
          this.a.log(L(`🎁 Quà nghỉ dưỡng: ${this.g.formatDrawLoot(loot)}`, `🎁 Resort Supply: ${this.g.formatDrawLoot(loot)}`), 'card');
          await this.a.showHoloNotice?.({
            kind: 'notice', icon: '🏝️', title: L('Quà Khu Nghỉ dưỡng', 'Resort Supply Pack'),
            text: this.g.formatDrawLoot(loot), auto: true, duration: 3600,
          });
        } else {
          this.a.log(L('Túi bài đã đầy, không có gì xảy ra~', 'Supply pack full — nothing happened~'));
        }
        await this.a.pause(400);
        break;
      }
      case 'jail':
        this.a.log(L('Chỉ đi ngang qua cổng Cục Giám sát.', 'Just visiting Regulatory Custody.'));
        await this.a.pause(400);
        break;
      case 'lottery': {
        this.a.log(L(`${this._tag(p)} mua vé số cào tại Trạm Xổ số (${formatMoney(LOTTERY_COST)})`, `${this._tag(p)} bought a lottery ticket (${formatMoney(LOTTERY_COST)})`));
        const r = this.g.forcePay(p, LOTTERY_COST, null);
        this._logForcePay(p, r);
        if (r.bankrupt) { this.a.log(L(`${this._tag(p)} không trả nổi tiền vé số, phá sản!`, `${this._tag(p)} couldn't even afford the lottery ticket — bankrupt!`), 'bad'); break; }
        if (this.g.rng() < LOTTERY_WIN_CHANCE) {
          p.money += LOTTERY_JACKPOT;
          this.a.log(L(`🎉 ${this._tag(p)} TRÚNG ĐỘC ĐẮC! +${formatMoney(LOTTERY_JACKPOT)}`, `🎉 ${this._tag(p)} HIT THE JACKPOT! +${formatMoney(LOTTERY_JACKPOT)}`), 'good');
        } else {
          this.a.log(L('😞 Chúc bạn may mắn lần sau.', '😞 Better luck next time.'));
        }
        break;
      }
      case 'hospital': {
        const worth = this.g.netWorth(p);
        const fee = Math.max(HOSPITAL_FEE, HOSPITAL_FEE + Math.floor(worth * 0.03));
        this.a.log(L(`${this._tag(p)} khám tại Bệnh viện Đa khoa (${formatMoney(fee)}, gồm phí theo tài sản)`, `${this._tag(p)} visited General Hospital (${formatMoney(fee)}, incl. wealth fee)`));
        const r = this.g.forcePay(p, fee, null);
        this._logForcePay(p, r);
        if (r.bankrupt) this.a.log(L(`${this._tag(p)} không trả nổi viện phí, phá sản!`, `${this._tag(p)} couldn't pay hospital fees — bankrupt!`), 'bad');
        break;
      }
      case 'tax': {
        this.a.log(L(`${this._tag(p)} nộp ${t.name} <span class="bad">${formatMoney(t.amount)}</span>`, `${this._tag(p)} paid ${t.name} <span class="bad">${formatMoney(t.amount)}</span>`));
        const r = this.g.forcePay(p, t.amount, null);
        this._logForcePay(p, r);
        if (r.bankrupt) this.a.log(L(`${this._tag(p)} phá sản vì tiền thuế!`, `${this._tag(p)} went bankrupt from taxes!`), 'bad');
        break;
      }
      case 'gotojail': {
        this.a.log(L(`${this._tag(p)} vi phạm quy định, bị đưa đi điều tra ngay lập tức!`, `${this._tag(p)} violated market rules and was sent straight to Custody!`), 'bad');
        this.g.sendToJail(p);
        await this.a.animateTeleport(p, i, JAIL_INDEX);
        break;
      }
      case 'chance':
      case 'chest': {
        if (depth >= MAX_CARD_CHAIN) { this.a.log(L('Mọi chuyện êm ả, không có gì xảy ra.', 'All calm — nothing happened.')); break; }
        const { card, deck } = this.g.drawCard(t.type, p);
        await this.a.showCard(p, card, deck);
        await this._applyCard(p, card, diceSum, depth);
        break;
      }
      case 'property':
      case 'railroad':
      case 'utility':
        await this._resolveProperty(p, i, diceSum);
        break;
    }
  }

  _logForcePay(p, r) {
    if (r.soldHouses > 0) this.a.log(L(`${this._tag(p)} buộc phải bán ${r.soldHouses} công trình để xoay tiền`, `${this._tag(p)} had to sell ${r.soldHouses} building(s) to raise cash`), 'bad');
    if (r.mortgaged > 0) this.a.log(L(`${this._tag(p)} đã thế chấp ${r.mortgaged} bất động sản`, `${this._tag(p)} mortgaged ${r.mortgaged} property(ies)`), 'bad');
    if (r.borrowed > 0) this.a.log(L(`${this._tag(p)} vay khẩn cấp ngân hàng ${formatMoney(r.borrowed)}`, `${this._tag(p)} took an emergency bank loan of ${formatMoney(r.borrowed)}`), 'bad');
  }

  async _resolveProperty(p, i, diceSum) {
    const tiles = this._tiles();
    const groups = this._groups();
    const t = tiles[i];
    const ownerId = this.g.owner[i];
    if (ownerId === p.id) {
      this.a.log(L('Tài sản của mình, ghé thăm kiểm tra một vòng.', 'Own property — stopping by for an inspection.'));
      await this.a.pause(300);
      return;
    }
    if (ownerId < 0) {
      if (p.money < t.price) {
        this.a.log(L(`${this._tag(p)} không đủ tiền mua ${t.name} (${formatMoney(t.price)})`, `${this._tag(p)} lacks funds to buy ${t.name} (${formatMoney(t.price)})`), 'bad');
        if (this._mode().enableAuction) await this._runAuction(i, p);
        return;
      }
      const buy = await this.a.promptBuy(p, i);
      if (buy) {
        this.g.buyProperty(p, i);
        if (this._mode().enableStamina) {
          p.stamina = Math.max(0, (p.stamina || 0) - STAMINA_BUY_LAND);
        }
        this.a.log(L(
          `${this._tag(p)} mua <b>${t.name}</b> với giá <span class="gold">${formatMoney(t.price)}</span>!`,
          `${this._tag(p)} bought <b>${t.name}</b> for <span class="gold">${formatMoney(t.price)}</span>!`,
        ), 'good');
        if (t.type === 'property' && t.color) {
          const boost = this.g.industryRentBoost(t.color, p.id);
          const ind = groups[t.color];
          if (ind && boost > 1) {
            this.a.log(L(
              `${ind.icon}${ind.name} hệ số tiền thuê <b>×${boost.toFixed(2)}</b> (độ nóng BĐS + cổ phiếu chủ sở hữu)`,
              `${ind.icon}${ind.name} rent multiplier <b>×${boost.toFixed(2)}</b> (market heat + owner shares)`,
            ), 'card');
          }
        }
        // 买地开业礼：概率抽补给
        if (this.g.rng() < BUY_LAND_DRAW_CHANCE) {
          const loot = this.g.drawItemPack(p, 1);
          if (loot.length) this.a.log(L(`🎁 Quà khai trương: ${this.g.formatDrawLoot(loot)}`, `🎁 Opening Gift: ${this.g.formatDrawLoot(loot)}`), 'card');
        }
        this.a.update();
        this.a.onEvent?.(p, 'buy', { tileIdx: i });
      } else {
        this.a.log(L(`${this._tag(p)} từ chối mua ${t.name}`, `${this._tag(p)} passed on buying ${t.name}`));
        this.a.onEvent?.(p, 'skip', { tileIdx: i });
        if (this._mode().enableAuction) await this._runAuction(i, p);
      }
      return;
    }
    const owner = this.g.players[ownerId];
    if (this.g.isMortgaged(i)) {
      this.a.log(L(`${t.name} đang thế chấp tại ngân hàng, tạm ngừng thu tiền thuê.`, `${t.name} is mortgaged to the bank — no rent due.`));
      await this.a.pause(300);
      return;
    }
    let rent = this.g.calcRent(i, diceSum);
    this.a.log(L(
      `${t.name} thuộc về ${this._tag(owner)}, tiền thuê cần trả <span class="bad">${formatMoney(rent)}</span>`,
      `${t.name} belongs to ${this._tag(owner)} — rent due <span class="bad">${formatMoney(rent)}</span>`,
    ));
    if (rent > 0 && p.hedgeRent) {
      rent = Math.ceil(rent / 2);
      p.hedgeRent = false;
      this.a.log(L(`${this._tag(p)} kích hoạt ☂️Bảo hiểm Phòng vệ, giảm nửa tiền thuê còn ${formatMoney(rent)}`, `${this._tag(p)} triggered ☂️Rent Hedge — rent halved to ${formatMoney(rent)}`), 'good');
    }
    if (rent > 0 && (p.items.rentFree || 0) > 0) {
      const use = await this.a.promptItemUse(p, 'rentFree', { rent });
      if (use) {
        this.g.useItem(p, 'rentFree');
        this.a.log(L(`${this._tag(p)} dùng 🛡️Thẻ Miễn thuê, miễn toàn bộ ${formatMoney(rent)}!`, `${this._tag(p)} used 🛡️Rent Shield — waived ${formatMoney(rent)} rent!`), 'good');
        return;
      }
    }
    const r = this.g.forcePay(p, rent, owner);
    this._logForcePay(p, r);
    if (r.bankrupt) {
      this.a.log(L(
        `${this._tag(p)} dốc toàn bộ ${formatMoney(r.paid)} trả cho ${this._tag(owner)} và phá sản rời cuộc chơi!`,
        `${this._tag(p)} paid all remaining ${formatMoney(r.paid)} to ${this._tag(owner)} and went bankrupt!`,
      ), 'bad');
    } else {
      this.a.log(L(`${this._tag(p)} trả ${formatMoney(r.paid)} cho ${this._tag(owner)}`, `${this._tag(p)} paid ${formatMoney(r.paid)} to ${this._tag(owner)}`));
      if (r.paid >= ttc(150)) this.a.onEvent?.(p, 'rent', { rent: r.paid });
    }
  }

  /** Fast Party Mode auction when an unowned property is declined */
  async _runAuction(tileIdx, declinedBy) {
    const t = this._tiles()[tileIdx];
    const bidders = this.g.alivePlayers().filter(pl => pl.id !== declinedBy.id);
    if (!bidders.length) return;
    const step = Math.max(ttc(10), Math.round(t.price * 0.1));
    let currentBid = Math.max(ttc(10), Math.round(t.price * 0.6));
    let highestBidder = null;
    let highestBid = 0;

    this.a.log(L(
      `🔨 Đấu giá <b>${t.name}</b>! Giá khởi điểm ${formatMoney(currentBid)}`,
      `🔨 Auction for <b>${t.name}</b>! Starting bid ${formatMoney(currentBid)}`,
    ), 'card');

    const active = new Set(bidders.map(b => b.id));
    for (let round = 0; round < 3 && active.size > 0; round++) {
      let anyBidThisRound = false;
      for (const bidder of bidders) {
        if (!active.has(bidder.id)) continue;
        if (highestBidder && highestBidder.id === bidder.id) continue;
        const minBid = highestBid > 0 ? highestBid + step : currentBid;
        if (bidder.money < minBid) {
          active.delete(bidder.id);
          continue;
        }
        let offered = 0;
        if (bidder.isAI) {
          const completes = t.type === 'property' &&
            this.g.groupTiles(t.color).every(idx => idx === tileIdx || this.g.owner[idx] === bidder.id);
          const fair = Math.round(t.price * (completes ? 1.3 : 0.92));
          if (minBid <= fair && bidder.money - minBid >= ttc(80)) {
            offered = minBid;
          }
        } else if (typeof this.a.askAuction === 'function') {
          const res = await this.a.askAuction(tileIdx, minBid, bidder);
          const num = typeof res === 'object' && res !== null ? Number(res.bid) : (res === true ? minBid : Number(res));
          if (Number.isFinite(num) && num >= minBid && num <= bidder.money) {
            offered = Math.round(num);
          }
        }
        if (offered >= minBid) {
          highestBid = offered;
          highestBidder = bidder;
          anyBidThisRound = true;
          this.a.log(L(
            `🔨 ${this._tag(bidder)} trả giá ${formatMoney(offered)} cho ${t.name}`,
            `🔨 ${this._tag(bidder)} bids ${formatMoney(offered)} for ${t.name}`,
          ));
        } else {
          active.delete(bidder.id);
        }
      }
      if (!anyBidThisRound || active.size <= 1) break;
    }

    if (highestBidder && highestBid > 0) {
      this.g.buyProperty(highestBidder, tileIdx, highestBid);
      this.a.log(L(
        `🎉 ${this._tag(highestBidder)} thắng đấu giá <b>${t.name}</b> với giá <span class="gold">${formatMoney(highestBid)}</span>!`,
        `🎉 ${this._tag(highestBidder)} won the auction for <b>${t.name}</b> at <span class="gold">${formatMoney(highestBid)}</span>!`,
      ), 'good');
      this.a.update();
      this.a.onEvent?.(highestBidder, 'buy', { tileIdx });
    } else {
      this.a.log(L(`🔨 Không ai đấu giá ${t.name}, đất vẫn bỏ trống.`, `🔨 No bids for ${t.name} — remains unowned.`), 'muted');
    }
  }

  async _applyCard(p, card, diceSum, depth) {
    const a = card.action;
    this.a.log(L(`Thẻ sự kiện: ${card.text}`, `Card: ${card.text}`), 'card');
    switch (a.kind) {
      case 'money':
        if (a.amount >= 0) p.money += a.amount;
        else {
          const r = this.g.forcePay(p, -a.amount, null);
          this._logForcePay(p, r);
          if (r.bankrupt) this.a.log(L(`${this._tag(p)} phá sản vì không đủ tiền thanh toán!`, `${this._tag(p)} went bankrupt trying to pay!`), 'bad');
        }
        break;
      case 'moneyEach':
        for (const other of this.g.players) {
          if (other.id === p.id || other.bankrupt) continue;
          if (a.amount >= 0) {
            const r = this.g.forcePay(other, a.amount, p);
            if (r.bankrupt) this.a.log(L(`${this._tag(other)} bị thẻ này đẩy đến phá sản!`, `${this._tag(other)} was bankrupted by this card!`), 'bad');
          } else {
            const r = this.g.forcePay(p, -a.amount, other);
            if (r.bankrupt) { this.a.log(L(`${this._tag(p)} phá sản khi bồi thường!`, `${this._tag(p)} went bankrupt paying others!`), 'bad'); break; }
          }
        }
        break;
      case 'jailCard':
        p.jailCards++;
        break;
      case 'item':
        this.g.giveItem(p, a.item, a.n || 1);
        break;
      case 'industry': {
        const shift = this.g.setIndustryExtreme(this.g.rng, a.mode);
        const ind = this._groups()[shift.key];
        const st = INDUSTRY_STATES[shift.to];
        this.a.log(L(
          `Ngành ${ind.icon}<b>${ind.name}</b> chuyển sang trạng thái ${st.icon}<b>${st.name}</b>!`,
          `${ind.icon}<b>${ind.name}</b> shifted to ${st.icon}<b>${st.name}</b>!`,
        ), 'card');
        break;
      }
      case 'news': {
        const n = this.g.applyRandomNews(a.mode);
        if (n) {
          const ind = this._groups()[n.key];
          const txt = L(
            `${ind.icon}${ind.name} ${a.mode === 'up' ? 'tin tốt' : 'tin xấu'}, hệ số tin tức ${n.from.toFixed(2)}→${n.to.toFixed(2)}`,
            `${ind.icon}${ind.name} ${a.mode === 'up' ? 'bullish' : 'bearish'} news — multiplier ${n.from.toFixed(2)}→${n.to.toFixed(2)}`,
          );
          this.a.log(L(`📰 Tin thị trường: ${txt}`, `📰 Market News: ${txt}`), 'card');
          await this.a.showHoloNotice?.({
            kind: 'notice', icon: '📰', title: L('Tin thị trường', 'Market News'), text: txt, auto: true, duration: 3600,
          });
        }
        break;
      }
      case 'jail': {
        const from = p.position;
        this.g.sendToJail(p);
        await this.a.animateTeleport(p, from, JAIL_INDEX);
        break;
      }
      case 'repair': {
        let houses = 0, hotels = 0;
        const tiles = this._tiles();
        for (const i of this.g.playerProperties(p.id)) {
          if (tiles[i].type !== 'property') continue;
          if (this.g.houses[i] >= 5) hotels++; else houses += this.g.houses[i];
        }
        const cost = houses * a.house + hotels * a.hotel;
        this.a.log(L(
          `Cần bảo trì ${houses} công trình và ${hotels} cao ốc biểu tượng, tổng cộng <span class="bad">${formatMoney(cost)}</span>`,
          `Upkeep for ${houses} building(s) & ${hotels} landmark(s): <span class="bad">${formatMoney(cost)}</span>`,
        ));
        if (cost > 0) {
          const r = this.g.forcePay(p, cost, null);
          this._logForcePay(p, r);
          if (r.bankrupt) this.a.log(L(`${this._tag(p)} phá sản vì chi phí bảo trì!`, `${this._tag(p)} went bankrupt from repair costs!`), 'bad');
        }
        break;
      }
      case 'moveTo': {
        const len = this._tiles().length;
        const from = p.position;
        const steps = (a.to - from + len) % len;
        if (steps > 0) {
          const r = this.g.moveSteps(p, steps);
          await this.a.animateMove(p, from, steps);
          if (a.collectGo && r.passedGo) this.a.log(L(`Qua điểm Xuất phát, nhận vốn ${formatMoney(GO_SALARY)}`, `Passed GO and collected ${formatMoney(GO_SALARY)}`), 'good');
          this.a.update();
          await this._resolveLanding(p, diceSum, depth + 1);
        }
        break;
      }
      case 'moveSteps': {
        const from = p.position;
        this.g.moveSteps(p, a.steps);
        await this.a.animateMove(p, from, a.steps);
        this.a.update();
        await this._resolveLanding(p, diceSum, depth + 1);
        break;
      }
      case 'nearest': {
        const len = this._tiles().length;
        const from = p.position;
        const target = this.g.nearestOfType(from, a.target);
        const steps = (target - from + len) % len;
        if (steps > 0) {
          const r = this.g.moveSteps(p, steps);
          await this.a.animateMove(p, from, steps);
          if (r.passedGo) this.a.log(L(`Qua điểm Xuất phát, nhận vốn ${formatMoney(GO_SALARY)}`, `Passed GO and collected ${formatMoney(GO_SALARY)}`), 'good');
          this.a.update();
          await this._resolveLanding(p, diceSum, depth + 1);
        }
        break;
      }
    }
  }
}
