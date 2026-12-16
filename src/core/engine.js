// 回合引擎：驱动完整一局游戏。所有表现（动画/弹窗/日志）通过 adapter 注入，
// 因此同一引擎既可用于浏览器（Three.js + DOM + DeepSeek），也可用于无头仿真测试。
import {
  GameState, TILES, JAIL_FINE, JAIL_INDEX, INDUSTRIES, INDUSTRY_STATES, ITEMS, STOCK_INDUSTRIES,
  formatMoney, ttc, GO_SALARY, GO_DRAW_N, PARKING_DRAW_N, BUY_LAND_DRAW_CHANCE, PAID_DRAW_COST,
  LOTTERY_COST, LOTTERY_JACKPOT, LOTTERY_WIN_CHANCE, HOSPITAL_FEE, DICE_COST,
  STAMINA_MAX, STAMINA_DICE, STAMINA_BUY_LAND, STAMINA_BUILD, SHARE_PLEDGE_LOAN,
} from './state.js';
import { tr, trList } from '../i18n/index.js';

const MAX_TURNS = 12000;
const MAX_CARD_CHAIN = 3;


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
    if (resumeFrom == null && this.g.turn === 0 && this.g.alivePlayers().length > 1) {
      await this._determineTurnOrder();
    }
    const order = Array.isArray(this.g.turnOrder) && this.g.turnOrder.length === this.g.players.length
      ? this.g.turnOrder
      : this.g.players.map(p => p.id);
    let idx = -1;
    let prevPos = -1;
    if (resumeFrom != null) {
      const resumePos = order.indexOf(resumeFrom);
      if (resumePos > 0) {
        idx = order[resumePos - 1];
        prevPos = resumePos - 1;
      }
    }
    while (!this.g.winner() && this.g.turn < MAX_TURNS) {
      idx = this.g.nextPlayerIndex(idx);
      if (idx < 0) break;
      const curPos = order.indexOf(idx);
      // 下标回绕：全员各操作完一轮 → 新 T+ 交易日
      if (prevPos !== -1 && curPos !== -1 && curPos <= prevPos) {
        this.a.phase?.('roundEnd');
        this.a.onRoundEnd?.();
        await this._maybeNews();
      }
      prevPos = curPos;
      this.g.turn++;
      // 市场自然涨跌 + 公告过期
      this.g.tickMarket();
      const p = this.g.players[idx];
      if ((p.skipTurns || 0) > 0) {
        p.skipTurns--;
        this.a.log(tr('engine.wasHitByHibernateAnd', { who: this._tag(p) }), 'bad');
        this.a.update();
        continue;
      }
      this.a.phase('turnStart', p);
      this.a.log(tr('engine.sTurn', { who: this._tag(p) }), 'turn');
      await this.playTurn(p);
      this.a.update();
    }
    let w = this.g.winner();
    if (!w) w = this.g.alivePlayers().sort((x, y) => this.g.netWorth(y) - this.g.netWorth(x))[0];
    await this.a.gameOver(w);
    return w;
  }

  /** Đổ xúc xắc giành lượt đi trước (có đổ lại nếu hòa điểm cao nhất) */
  async _determineTurnOrder() {
    const alive = this.g.alivePlayers();
    if (alive.length <= 1) return;

    const firstRoundTotals = new Map();
    const lastRolls = new Map();
    let contenders = alive.slice();
    let round = 1;
    const fastRoll = alive.length > 4;
    const diceOpts = fastRoll ? { duration: 0.65, holdSec: 0.45 } : { duration: 0.85, holdSec: 0.65 };

    this.a.log(tr('engine.firstTurnStart'), 'turn');

    while (contenders.length > 1 && round <= 10) {
      await this.a.onTurnOrderStart?.(contenders, round, lastRolls);
      const roundScores = new Map();

      for (const p of contenders) {
        await this.a.waitFirstTurnRoll?.(p, { round, contenders, scores: roundScores });
        const d1 = this.g.rollDie();
        const d2 = this.g.rollDie();
        const total = d1 + d2;
        await this.a.animateDice?.(d1, d2, diceOpts);
        const rec = { d1, d2, total, round };
        roundScores.set(p.id, rec);
        lastRolls.set(p.id, rec);
        if (round === 1) firstRoundTotals.set(p.id, total);
        this.a.log(tr('engine.firstTurnRoll', { who: this._tag(p), d1, d2, total }), 'good');
        await this.a.onTurnOrderRoll?.(p, rec, roundScores);
      }

      let max = -1;
      for (const rec of roundScores.values()) if (rec.total > max) max = rec.total;
      const leaders = contenders.filter(p => (roundScores.get(p.id)?.total ?? -1) === max);
      if (leaders.length === 1) {
        contenders = leaders;
        break;
      }
      const names = leaders.map(p => this._tag(p)).join(', ');
      this.a.log(tr('engine.firstTurnTie', { max, names }), 'card');
      await this.a.onTurnOrderTie?.(leaders, max, round);
      contenders = leaders;
      round++;
    }

    const winner = contenders[0];
    const rest = this.g.players
      .filter(p => p.id !== winner.id)
      .sort((a, b) => {
        const sa = firstRoundTotals.get(a.id) ?? -1;
        const sb = firstRoundTotals.get(b.id) ?? -1;
        if (sb !== sa) return sb - sa;
        const la = lastRolls.get(a.id)?.total ?? -1;
        const lb = lastRolls.get(b.id)?.total ?? -1;
        if (lb !== la) return lb - la;
        return a.id - b.id;
      });
    const finalOrder = [winner.id, ...rest.map(p => p.id)];
    this.g.setTurnOrder(finalOrder);

    const orderNames = finalOrder.map((id, i) => `${i + 1}. ${this._tag(this.g.players[id])}`).join(' → ');
    this.a.log(tr('engine.firstTurnResult', { winner: this._tag(winner), order: orderNames }), 'turn');
    await this.a.onTurnOrderDone?.(finalOrder, lastRolls, firstRoundTotals);
  }

  async _maybeNews() {
    if (this.g.rng() >= 0.42) return;
    const shift = this.g.randomIndustryShift();
    if (!shift) return;
    const ind = this._groups()[shift.key];
    const st = INDUSTRY_STATES[shift.to];
    const up = shift.to > shift.from;
    const pool = trList(up ? 'engine.newsUp' : 'engine.newsDown');
    const tpl = pool[Math.floor(this.g.rng() * pool.length)];
    const msg = `${ind.icon}${ind.name} → ${st.icon}${st.name}. ${tpl.replace('{name}', ind.name)}`;
    this.a.log(tr('engine.industryNews', { news: tpl.replace('{name}', `${ind.icon}${ind.name}`), stIcon: st.icon, stName: st.name }), 'card');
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
        title: tr('engine.industryNews2'),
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
    if (revenue > 0) this.a.log(tr('engine.sCompanyRevenueBal', { who: this._tag(p), money: formatMoney(revenue), money2: formatMoney(p.money) }), 'good');
    if (equityDiv > 0) this.a.log(tr('engine.sEquityDividendBal', { who: this._tag(p), money: formatMoney(equityDiv), money2: formatMoney(p.money) }), 'good');
    if (stockDiv > 0) this.a.log(tr('engine.sStockDividendBal', { who: this._tag(p), money: formatMoney(stockDiv), money2: formatMoney(p.money) }), 'good');
    if (stockDiv < 0) {
      const shorts = p.shorts || {};
      const groups = this._groups();
      const detail = this._stockGroups().filter(k => shorts[k] > 0).map(k => `${groups[k]?.name || k}×${shorts[k]}`).join(', ');
      this.a.log(tr('engine.sShortInterestBal', { who: this._tag(p), money: formatMoney(stockDiv), money2: formatMoney(p.money), v: detail ? tr('engine.sShortInterestBal.shorts', { detail }) : '' }), 'bad');
    }
    if (interest > 0) this.a.log(tr('engine.sLoanInterestDebt', { who: this._tag(p), money: formatMoney(interest), money2: formatMoney(p.debt) }), 'bad');
    if (maint > 0) this.a.log(tr('engine.sPropertyUpkeepBal', { who: this._tag(p), money: formatMoney(maint), money2: formatMoney(p.money) }), 'bad');
    if (p.bankrupt) {
      this.a.log(tr('engine.couldnTCoverStartOf', { who: this._tag(p) }), 'bad');
      this.a.update();
      return;
    }

    const audit = this.g.regulatorAudit(p);
    if (audit) {
      await this.a.showHoloNotice?.({
        kind: 'notice', icon: '🕵️', title: tr('engine.regulatoryNotice'),
        text: `${audit.reason}${audit.fine > 0 ? tr('engine.fine', { money: formatMoney(audit.fine) }) : tr('engine.noFineThisTime')}`,
        auto: true, duration: 5000,
      });
      if (audit.fine > 0) {
        this.a.log(tr('engine.regulatorFine', { auditReason: audit.reason, money: formatMoney(audit.fine) }), 'bad');
        const r = this.g.forcePay(p, audit.fine, null);
        this._logForcePay(p, r);
        if (!r.bankrupt && p.money < ttc(200) && this.g.creditLimit(p) - p.debt >= ttc(100)) {
          this.a.log(tr('engine.isLowOnCashBank', { who: this._tag(p), money: formatMoney(p.money) }), 'bad');
        }
        if (r.bankrupt) { this.a.log(tr('engine.wentBankruptFromRegulatoryFines', { who: this._tag(p) }), 'bad'); return; }
      } else {
        this.a.log(tr('engine.regulator', { auditReason: audit.reason }), 'good');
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
          this.a.log(tr('engine.debtCollectionStayedInDebt', { who: this._tag(p), p_debtTurns: p._debtTurns, tilesName: tiles[i].name, money: formatMoney(fc?.repaid || 0) }), 'bad');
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
        this.a.log(tr('engine.skippedTheTurnToRest', { who: this._tag(p) }), 'muted');
        this.a.phase('endTurn', p);
        await this._endTurnWithBank(p);
        return;
      }

      let d1, d2, remote = false, boost = false;
      if (action && action.type === 'remote' && this.g.useItem(p, 'remote')) {
        remote = true;
        d1 = Math.max(1, Math.min(6, action.total | 0));
        d2 = 0;
        this.a.log(tr('engine.usedLoadedDiceAndChose', { who: this._tag(p), d1 }), 'good');
        this.a.onItemCast?.(p, 'remote');
      } else {
        // 体力检查
        const mode = this._mode();
        if (mode.enableStamina && (p.stamina || 0) < STAMINA_DICE) {
          this.a.log(tr('engine.isOutOfStaminaSkipping', { who: this._tag(p), v: p.stamina || 0, STAMINA_MAX }), 'muted');
          this.a.phase('endTurn', p);
          await this._endTurnWithBank(p);
          return;
        }
        // 掷骰费随回合递增
        if (action && action.type !== 'remote') {
          const round = Math.floor(this.g.turn / Math.max(1, this.g.alivePlayers().length));
          const diceFee = DICE_COST + round * ttc(2);
          const dr = this.g.forcePay(p, diceFee, null);
          if (dr.paid > 0) this.a.log(tr('engine.paidRollFeeRound', { who: this._tag(p), money: formatMoney(dr.paid), round }), 'bad');
          if (dr.bankrupt) { this.a.log(tr('engine.couldnTPayTheRoll', { who: this._tag(p) }), 'bad'); return; }
        }
        if (mode.enableStamina) {
          p.stamina = Math.max(0, (p.stamina || 0) - STAMINA_DICE);
        }
        boost = !!(action && action.boost);
        if (boost && !this.g.useItem(p, 'boost')) boost = false;
        else if (boost) this.a.onItemCast?.(p, 'boost');
        if (p.reverseWalk) this.a.log(tr('engine.reverseCardActiveMovingBackward', { who: this._tag(p) }), 'card');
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
          this.a.log(tr('engine.livingZoneElapsedEstWaived', { zoneIcon: live.zone.icon, zoneName: live.zone.name, secTxt, money: formatMoney(live.rent) }), 'good');
        } else if (live.rent <= 0) {
          this.a.log(tr('engine.livingZoneWithinFreeWindow', { zoneIcon: live.zone.icon, zoneName: live.zone.name, secTxt, money: formatMoney(0) }), 'good');
        } else {
          const capNote = live.capped ? tr('engine.capped') : '';
          this.a.log(tr('engine.livingZoneBilledSRent', { zoneIcon: live.zone.icon, zoneName: live.zone.name, secTxt, v: live.billableSec || 0, money: formatMoney(live.paid), capNote }), 'bad');
          if (live.bankrupt) { this.a.log(tr('engine.couldnTPayLivingRent', { who: this._tag(p) }), 'bad'); return; }
        }
      }

      const doubles = !remote && d1 === d2;
      if (doubles) { doublesCount++; this.a.onEvent?.(p, 'doubles'); }
      let total = d1 + d2;
      if (boost) {
        total += 3;
        this.a.log(tr('engine.activatedTurboBoost3Steps', { who: this._tag(p) }), 'good');
      }
      this.a.log(remote
        ? tr('engine.movesSteps', { who: this._tag(p), total })
        : tr('engine.rolled', { who: this._tag(p), d1, d2, v: doubles ? tr('engine.rolled.doubles') : '' }));

      if (doublesCount >= 3) {
        this.a.log(tr('engine.rolledDoubles3TimesIn', { who: this._tag(p) }), 'bad');
        const from = p.position;
        this.g.sendToJail(p);
        await this.a.animateTeleport(p, from, JAIL_INDEX);
        this.a.update();
        return;
      }
      const moneyBeforeMove = p.money;
      const { from, passedGo, steps: moved } = this.g.moveSteps(p, total, { dice: true });
      await this.a.animateMove(p, from, moved);
      if (passedGo) {
        const gained = Math.max(GO_SALARY, p.money - moneyBeforeMove);
        this.a.log(tr('engine.passedGoAndCollected', { who: this._tag(p), money: formatMoney(gained) }), 'good');
        const loot = this.g.drawItemPack(p, GO_DRAW_N);
        if (loot.length) {
          this.a.log(tr('engine.goSupplyPack', { gFormatDrawLoot: this.g.formatDrawLoot(loot) }), 'card');
        }
        this.a.update();
        await this.a.showHoloNotice?.({
          kind: 'notice',
          icon: '💰',
          title: tr('engine.passedGoBannerTitle', { money: formatMoney(gained) }),
          text: tr('engine.passedGoBannerText', {
            who: this._tag(p),
            money: formatMoney(gained),
            balance: formatMoney(p.money),
            loot: loot.length ? ` · 🎁 ${this.g.formatDrawLoot(loot)}` : '',
          }),
          auto: true,
          duration: 3000,
        });
      }
      // 满手超限自动挂黑市
      if (p.isAI && p.pendingListings?.length) {
        const listed = this.g.resolvePendingListings(p);
        if (listed.length) {
          const txt = listed.map(l => `${ITEMS[l.item]?.icon || '🃏'}${ITEMS[l.item]?.name || l.item} ${formatMoney(l.price)}`).join(', ');
          this.a.log(tr('engine.sHandIsFullListed', { who: this._tag(p), txt }), 'card');
        }
      }
      this.a.update();
      await this._resolveLanding(p, total, 0);
      this.a.update();
      if (p.bankrupt || this.g.winner()) return;
      if (!doubles || p.inJail) break;
      this.a.log(tr('engine.earnedAnExtraRoll', { who: this._tag(p) }), 'good');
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
      this.a.log(tr('common.turnSupply', { gFormatDrawLoot: this.g.formatDrawLoot(r.got) }), 'card');
    }
    this.a.update();

    if (!p.bankrupt && this._mode().enableCompany && this.g.bankShouldPitchPledge(p)) {
      const accept = await this.a.promptBankPledge?.(p, { shares: 5, loan: 5 * SHARE_PLEDGE_LOAN * Math.max(1, p.company?.level || 1) });
      if (accept) {
        const r = this.g.pledgeSharesForLoan(p, 5);
        if (r) {
          this.a.log(tr('engine.bankAgentPledgedCompanyShares', { who: this._tag(p), rN: r.n, money: formatMoney(r.loan) }), 'card');
          this.a.update();
        }
      } else if (accept === false) {
        this.a.log(tr('engine.bankPitchDeclinedRefusedShare', { who: this._tag(p) }), 'muted');
      }
    }
    await this.a.waitEndTurn(p);
  }

  /** 适配器可调用：付费抽牌（人类按钮 / AI 策略） */
  tryPaidDraw(p) {
    const r = this.g.takeDraw(p, 'paid');
    if (!r) return null;
    this.a.log(tr('engine.paidSupplyDraw', { money: formatMoney(r.cost), gFormatDrawLoot: this.g.formatDrawLoot(r.got) }), 'card');
    this.a.update();
    return r;
  }

  async _handleJail(p) {
    // A bail-pass (jailCards) or a Bail Order hand card both count as "use a card" here.
    const hasCard = p.jailCards > 0 || (p.items?.bail || 0) > 0;
    const choice = await this.a.promptJail(p, { canPay: p.money >= JAIL_FINE, hasCard });
    if (choice === 'card' && hasCard) {
      if (p.jailCards > 0) {
        p.jailCards--;
        p.inJail = false;
        p.jailTurns = 0;
        this.a.log(tr('engine.usedABailPassAnd', { who: this._tag(p) }), 'good');
      } else {
        this.g.useItem(p, 'bail');
        this.g.playBail(p);
        this.a.onItemCast?.(p, 'bail');
        this.a.log(tr('common.usedBailOrderToLeave', { pName: p.name }), 'good');
      }
      this.a.update();
      return false;
    }
    if (choice === 'pay' && p.money >= JAIL_FINE) {
      p.money -= JAIL_FINE;
      p.inJail = false;
      this.a.log(tr('engine.paidBailToLeaveRegulatory', { who: this._tag(p), money: formatMoney(JAIL_FINE) }), 'good');
      this.a.update();
      return false;
    }
    this.a.phase('jailRoll', p);
    await this.a.waitRoll(p);
    const d1 = this.g.rollDie();
    const d2 = this.g.rollDie();
    await this.a.animateDice(d1, d2);
    this.a.log(tr('engine.rolledInCustody', { who: this._tag(p), d1, d2 }));
    if (d1 === d2) {
      p.inJail = false;
      p.jailTurns = 0;
      this.a.log(tr('engine.doublesClearedTheReviewAnd', { who: this._tag(p) }), 'good');
      const { from } = this.g.moveSteps(p, d1 + d2);
      await this.a.animateMove(p, from, d1 + d2);
      this.a.update();
      await this._resolveLanding(p, d1 + d2, 0);
      this.a.update();
      return true;
    }
    p.jailTurns++;
    if (p.jailTurns >= 3) {
      this.a.log(tr('engine.failed3TimesForcedTo', { who: this._tag(p), money: formatMoney(JAIL_FINE) }), 'bad');
      const from = p.position;
      const r = this.g.forcePay(p, JAIL_FINE, null);
      this._logForcePay(p, r);
      p.inJail = false;
      p.jailTurns = 0;
      if (r.bankrupt) { this.a.log(tr('engine.couldnTPayBailAnd', { who: this._tag(p) }), 'bad'); return true; }
      this.g.moveSteps(p, d1 + d2);
      await this.a.animateMove(p, from, d1 + d2);
      this.a.update();
      await this._resolveLanding(p, d1 + d2, 0);
      this.a.update();
      return true;
    }
    this.a.log(tr('engine.didnTRollDoublesStays', { who: this._tag(p), pJailTurns: p.jailTurns }), 'bad');
    return true;
  }

  async _resolveLanding(p, diceSum, depth) {
    if (p.bankrupt) return;
    const i = p.position;
    const t = this._tiles()[i];
    this.a.log(tr('engine.landedOn', { who: this._tag(p), tName: t.name }));
    switch (t.type) {
      case 'go': break;
      case 'parking': {
        this.a.log(tr('engine.rechargingAtTheResortOpening'));
        const loot = this.g.drawItemPack(p, PARKING_DRAW_N);
        if (loot.length) {
          this.a.log(tr('common.resortSupply', { gFormatDrawLoot: this.g.formatDrawLoot(loot) }), 'card');
          await this.a.showHoloNotice?.({
            kind: 'notice', icon: '🏝️', title: tr('engine.resortSupplyPack'),
            text: this.g.formatDrawLoot(loot), auto: true, duration: 3600,
          });
        } else {
          this.a.log(tr('engine.supplyPackFullNothingHappened'));
        }
        await this.a.pause(400);
        break;
      }
      case 'jail':
        this.a.log(tr('common.justVisitingRegulatoryCustody'));
        await this.a.pause(400);
        break;
      case 'lottery': {
        this.a.log(tr('engine.boughtALotteryTicket', { who: this._tag(p), money: formatMoney(LOTTERY_COST) }));
        const r = this.g.forcePay(p, LOTTERY_COST, null);
        this._logForcePay(p, r);
        if (r.bankrupt) { this.a.log(tr('engine.couldnTEvenAffordThe', { who: this._tag(p) }), 'bad'); break; }
        if (this.g.rng() < LOTTERY_WIN_CHANCE) {
          p.money += LOTTERY_JACKPOT;
          this.a.log(tr('engine.hitTheJackpot', { who: this._tag(p), money: formatMoney(LOTTERY_JACKPOT) }), 'good');
        } else {
          this.a.log(tr('common.betterLuckNextTime'));
        }
        break;
      }
      case 'hospital': {
        const worth = this.g.netWorth(p);
        const fee = Math.max(HOSPITAL_FEE, HOSPITAL_FEE + Math.floor(worth * 0.03));
        this.a.log(tr('engine.visitedGeneralHospitalInclWealth', { who: this._tag(p), money: formatMoney(fee) }));
        const r = this.g.forcePay(p, fee, null);
        this._logForcePay(p, r);
        if (r.bankrupt) this.a.log(tr('engine.couldnTPayHospitalFees', { who: this._tag(p) }), 'bad');
        break;
      }
      case 'tax': {
        this.a.log(tr('engine.paid', { who: this._tag(p), tName: t.name, money: formatMoney(t.amount) }));
        const r = this.g.forcePay(p, t.amount, null);
        this._logForcePay(p, r);
        if (r.bankrupt) this.a.log(tr('engine.wentBankruptFromTaxes', { who: this._tag(p) }), 'bad');
        break;
      }
      case 'gotojail': {
        this.a.log(tr('engine.violatedMarketRulesAndWas', { who: this._tag(p) }), 'bad');
        this.g.sendToJail(p);
        await this.a.animateTeleport(p, i, JAIL_INDEX);
        break;
      }
      case 'chance':
      case 'chest': {
        if (depth >= MAX_CARD_CHAIN) { this.a.log(tr('engine.allCalmNothingHappened')); break; }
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
    if (r.soldHouses > 0) this.a.log(tr('engine.hadToSellBuildingS', { who: this._tag(p), rSoldHouses: r.soldHouses }), 'bad');
    if (r.mortgaged > 0) this.a.log(tr('engine.mortgagedPropertyIes', { who: this._tag(p), rMortgaged: r.mortgaged }), 'bad');
    if (r.borrowed > 0) this.a.log(tr('engine.tookAnEmergencyBankLoan', { who: this._tag(p), money: formatMoney(r.borrowed) }), 'bad');
  }

  async _resolveProperty(p, i, diceSum) {
    const tiles = this._tiles();
    const groups = this._groups();
    const t = tiles[i];
    const ownerId = this.g.owner[i];
    if (ownerId === p.id) {
      this.a.log(tr('common.ownPropertyStoppingByFor'));
      await this.a.pause(300);
      return;
    }
    if (ownerId < 0) {
      if (p.money < t.price) {
        this.a.log(tr('engine.lacksFundsToBuy', { who: this._tag(p), tName: t.name, money: formatMoney(t.price) }), 'bad');
        if (this._mode().enableAuction) await this._runAuction(i, p);
        return;
      }
      const buy = await this.a.promptBuy(p, i);
      if (buy) {
        this.g.buyProperty(p, i);
        if (this._mode().enableStamina) {
          p.stamina = Math.max(0, (p.stamina || 0) - STAMINA_BUY_LAND);
        }
        this.a.log(tr('engine.boughtFor', { who: this._tag(p), tName: t.name, money: formatMoney(t.price) }), 'good');
        if (t.type === 'property' && t.color) {
          const boost = this.g.industryRentBoost(t.color, p.id);
          const ind = groups[t.color];
          if (ind && boost > 1) {
            this.a.log(tr('engine.rentMultiplierMarketHeatOwner', { indIcon: ind.icon, indName: ind.name, boost: boost.toFixed(2) }), 'card');
          }
        }
        // 买地开业礼：概率抽补给
        if (this.g.rng() < BUY_LAND_DRAW_CHANCE) {
          const loot = this.g.drawItemPack(p, 1);
          if (loot.length) this.a.log(tr('common.openingGift', { gFormatDrawLoot: this.g.formatDrawLoot(loot) }), 'card');
        }
        this.a.update();
        this.a.onEvent?.(p, 'buy', { tileIdx: i });
      } else {
        this.a.log(tr('engine.passedOnBuying', { who: this._tag(p), tName: t.name }));
        this.a.onEvent?.(p, 'skip', { tileIdx: i });
        if (this._mode().enableAuction) await this._runAuction(i, p);
      }
      return;
    }
    const owner = this.g.players[ownerId];
    if (this.g.isMortgaged(i)) {
      this.a.log(tr('common.isMortgagedToTheBank', { tName: t.name }));
      await this.a.pause(300);
      return;
    }
    let rent = this.g.calcRent(i, diceSum);
    this.a.log(tr('engine.belongsToRentDue', { tName: t.name, who: this._tag(owner), money: formatMoney(rent) }));
    if (rent > 0 && p.hedgeRent) {
      rent = Math.ceil(rent / 2);
      p.hedgeRent = false;
      this.a.log(tr('engine.triggeredRentHedgeRentHalved', { who: this._tag(p), money: formatMoney(rent) }), 'good');
    }
    if (rent > 0 && (p.items.rentFree || 0) > 0) {
      const use = await this.a.promptItemUse(p, 'rentFree', { rent });
      if (use) {
        this.g.useItem(p, 'rentFree');
        this.a.log(tr('engine.usedRentShieldWaivedRent', { who: this._tag(p), money: formatMoney(rent) }), 'good');
        return;
      }
    }
    const r = this.g.forcePay(p, rent, owner);
    this._logForcePay(p, r);
    this.a.update();
    if (r.bankrupt) {
      this.a.log(tr('engine.paidAllRemainingToAnd', { who: this._tag(p), money: formatMoney(r.paid), who2: this._tag(owner) }), 'bad');
      await this.a.showHoloNotice?.({
        kind: 'notice',
        icon: '💸',
        title: tr('engine.rentPaidBannerTitle', { tileName: t.name }),
        text: tr('engine.rentBankruptBannerText', {
          who: this._tag(p),
          owner: this._tag(owner),
          paid: formatMoney(r.paid),
        }),
        auto: true,
        duration: 3400,
      });
    } else {
      this.a.log(tr('engine.paidTo', { who: this._tag(p), money: formatMoney(r.paid), who2: this._tag(owner) }));
      if (r.paid >= ttc(150)) this.a.onEvent?.(p, 'rent', { rent: r.paid });
      if (r.paid > 0) {
        await this.a.showHoloNotice?.({
          kind: 'notice',
          icon: '🏠',
          title: tr('engine.rentPaidBannerTitle', { tileName: t.name }),
          text: tr('engine.rentPaidBannerText', {
            who: this._tag(p),
            owner: this._tag(owner),
            paid: formatMoney(r.paid),
            balance: formatMoney(p.money),
          }),
          auto: true,
          duration: 3200,
        });
      }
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

    this.a.log(tr('engine.auctionForStartingBid', { tName: t.name, money: formatMoney(currentBid) }), 'card');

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
          this.a.log(tr('engine.bidsFor', { who: this._tag(bidder), money: formatMoney(offered), tName: t.name }));
        } else {
          active.delete(bidder.id);
        }
      }
      if (!anyBidThisRound || active.size <= 1) break;
    }

    if (highestBidder && highestBid > 0) {
      this.g.buyProperty(highestBidder, tileIdx, highestBid);
      this.a.log(tr('engine.wonTheAuctionForAt', { who: this._tag(highestBidder), tName: t.name, money: formatMoney(highestBid) }), 'good');
      this.a.update();
      this.a.onEvent?.(highestBidder, 'buy', { tileIdx });
    } else {
      this.a.log(tr('engine.noBidsForRemainsUnowned', { tName: t.name }), 'muted');
    }
  }

  async _applyCard(p, card, diceSum, depth) {
    const a = card.action;
    this.a.log(tr('common.card', { cardText: card.text }), 'card');
    switch (a.kind) {
      case 'money':
        if (a.amount >= 0) p.money += a.amount;
        else {
          const r = this.g.forcePay(p, -a.amount, null);
          this._logForcePay(p, r);
          if (r.bankrupt) this.a.log(tr('engine.wentBankruptTryingToPay', { who: this._tag(p) }), 'bad');
        }
        break;
      case 'moneyEach':
        for (const other of this.g.players) {
          if (other.id === p.id || other.bankrupt) continue;
          if (a.amount >= 0) {
            const r = this.g.forcePay(other, a.amount, p);
            if (r.bankrupt) this.a.log(tr('engine.wasBankruptedByThisCard', { who: this._tag(other) }), 'bad');
          } else {
            const r = this.g.forcePay(p, -a.amount, other);
            if (r.bankrupt) { this.a.log(tr('engine.wentBankruptPayingOthers', { who: this._tag(p) }), 'bad'); break; }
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
        this.a.log(tr('common.shiftedTo', { indIcon: ind.icon, indName: ind.name, stIcon: st.icon, stName: st.name }), 'card');
        break;
      }
      case 'news': {
        const n = this.g.applyRandomNews(a.mode);
        if (n) {
          const ind = this._groups()[n.key];
          const txt = tr('engine.newsMultiplier', { indIcon: ind.icon, indName: ind.name, v: a.mode === 'up' ? tr('engine.newsMultiplier.bullish') : tr('engine.newsMultiplier.bearish'), nFrom: n.from.toFixed(2), nTo: n.to.toFixed(2) });
          this.a.log(tr('engine.marketNews', { txt }), 'card');
          await this.a.showHoloNotice?.({
            kind: 'notice', icon: '📰', title: tr('engine.marketNews2'), text: txt, auto: true, duration: 3600,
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
        this.a.log(tr('common.upkeepForBuildingSLandmark', { houses, hotels, money: formatMoney(cost) }));
        if (cost > 0) {
          const r = this.g.forcePay(p, cost, null);
          this._logForcePay(p, r);
          if (r.bankrupt) this.a.log(tr('engine.wentBankruptFromRepairCosts', { who: this._tag(p) }), 'bad');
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
          if (a.collectGo && r.passedGo) this.a.log(tr('common.passedGoAndCollected', { money: formatMoney(GO_SALARY) }), 'good');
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
          if (r.passedGo) this.a.log(tr('common.passedGoAndCollected', { money: formatMoney(GO_SALARY) }), 'good');
          this.a.update();
          await this._resolveLanding(p, diceSum, depth + 1);
        }
        break;
      }
    }
  }
}
