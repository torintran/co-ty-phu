// Entry: assemble 3D world, UI, DeepSeek AI & game engine; browser presentation adapter
import { World, PLAYER_COLORS, PLAYER_COLORS_CSS, preloadTextures, preloadCardTextures } from './three/world.js';
import { UI } from './ui/ui.js';
import { handUI } from './ui/handUI.js';
import { GameState, TILES, INDUSTRIES, formatMoney, ttc, MONEY_SCALE, GO_SALARY } from './core/state.js';
import { ITEMS } from './data/tiles.js';
import { setActiveCurrency } from './data/currency.js';
import { Engine } from './core/engine.js';
import { GameClock } from './core/gameClock.js';
import { DeepSeekClient } from './llm/deepseek.js';
import { AIBrain, PERSONAS } from './llm/ai.js';
import { soundManager } from './audio.js';
import { L, getLang, toggleLang, onLangChange, applyStaticI18n } from './i18n/index.js';

const delay = (ms) => new Promise(r => setTimeout(r, ms));
const ownable = (t) => ['property', 'railroad', 'utility'].includes(t.type);
const SAVE_KEY = 'df_save_v1';

/** Phím tắt toàn cục không được kích hoạt khi người chơi đang gõ chữ */
function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

class BrowserAdapter {
  constructor(world, ui, game, brain, clock = null) {
    this.world = world;
    this.ui = ui;
    this.g = game;
    this.brain = brain;
    this.clock = clock;
    this.activeId = -1;
    this._panelTarget = null;     // 当前可操作面板的人类玩家
    this._snap = new Map();       // 破产/坐牢状态快照（触发吐槽）
    this._tradeOffers = new Set(); // AI 主动求购冷却
    this._jailRoll = false;        // 监禁掷骰（不渲染道具栏）
    // 渲染签名缓存：仅变化时重建 3D 对象（防 GPU 泄漏与窗户闪烁）
    this._hsig = new Array(40).fill(-1);
    this._osig = new Array(40).fill(-2);
    this._csig = new Map();
    this._isig = '';
    this._turnInfoFn = null;
  }

  _setTurn(fn) {
    this._turnInfoFn = fn;
    this.ui.setTurnInfo(fn());
  }

  refreshTurnInfo() {
    if (this._turnInfoFn) this.ui.setTurnInfo(this._turnInfoFn());
  }

  log(html, cls) { this.ui.log(html, cls); }
  pause(ms) { return delay(ms); }

  // ---------- State Sync ----------
  update() {
    const tiles = this.g.tiles || TILES;
    for (let i = 0; i < tiles.length; i++) {
      const o = this.g.owner[i];
      if (o !== this._osig[i]) { this.world.setOwner(i, o >= 0 ? PLAYER_COLORS[o] : null); this._osig[i] = o; }
      const h = this.g.houses[i];
      if (h !== this._hsig[i]) {
        if (this._hsig[i] >= 0 && h > this._hsig[i]) soundManager.play('build');
        this.world.setHouses(i, h);
        this._hsig[i] = h;
      }
    }
    const deltas = {};
    for (const p of this.g.players) {
      const cs = p.company ? `${p.company.industry}:${p.company.level}` : '';
      if (this._csig.get(p.id) !== cs) { this.world.setCompany(p.id, p.company, p.name); this._csig.set(p.id, cs); }
      const prev = this._snap.get(p.id) || { bankrupt: false, inJail: false, money: p.money };
      if (!prev.bankrupt && p.bankrupt) {
        this.world.removeToken(p.id);
        this.world.setCompany(p.id, null, p.name);
        this._say(p, 'bankrupt');
      } else if (!prev.inJail && p.inJail && !p.bankrupt) {
        this._say(p, 'jail');
      }
      const dm = p.money - prev.money;
      if (dm !== 0) deltas[p.id] = dm;
      this._snap.set(p.id, { bankrupt: p.bankrupt, inJail: p.inJail, money: p.money });
    }
    const isig = JSON.stringify(this.g.industry);
    if (this._isig && this._isig !== isig) soundManager.play('news');
    this._isig = isig;
    this.ui.renderPlayers(this.g, this.activeId, deltas);
    this.ui.renderIndustries(this.g);
    // 3D 生活区：按各玩家本回合 homeZone 刷新驻点
    this.world.syncLivingZones?.(this.g.players, PLAYER_COLORS);
  }

  // ---------- AI 闲聊 ----------
  _say(p, kind) {
    if (!p.isAI) return;
    // 大人数局节流，防止聊天刷屏
    if (this.g.players.length > 8 && Math.random() > 0.3 && kind !== 'bankrupt' && kind !== 'win') return;
    this.brain.banter(p, kind).then(text => {
      if (text) this.ui.chatAdd({ from: p.name, color: PLAYER_COLORS_CSS[p.id], text });
    });
  }

  onEvent(p, kind) {
    soundManager.play({ buy: 'buy', rent: 'pay', doubles: 'coin', skip: 'click', jail: 'jail', bankrupt: 'bankrupt' }[kind] || 'click');
    this._say(p, kind);
  }

  phase(name, p) {
    if (name === 'jailRoll') this._jailRoll = true;
    if (name === 'roundEnd') {
      // 全员各操作完一轮 → 自然日 +1（5 交易日 + 周末）
      const info = this.clock?.onRoundComplete?.() ?? null;
      if (info && this.clock) {
        this.g.syncCalendar?.(this.clock);
        const open = info.marketOpen;
        if (open) {
          this.log(
            L(
              `📅 <b>T+${info.tPlus}</b> · ${info.weekday} · <span class="good">Sàn mở cửa</span> · Hoàn thành vòng trước`,
              `📅 <b>T+${info.tPlus}</b> · ${info.weekday} · <span class="good">Market Open</span> · Round complete`,
            ),
            'turn',
          );
          this.ui.toast(L(`📅 T+${info.tPlus} ${info.weekday} · Mở cửa`, `📅 T+${info.tPlus} ${info.weekday} · Open`), 1600);
        } else {
          this.log(
            L(
              `📅 Ngày ${this.clock.dayIndex} · ${info.weekday} · <span class="bad">Sàn đóng cửa</span> (cuối tuần không giao dịch)`,
              `📅 Day ${this.clock.dayIndex} · ${info.weekday} · <span class="bad">Market Closed</span> (weekend)`,
            ),
            'turn',
          );
          this.ui.toast(L(`📅 ${info.weekday} · Đóng cửa`, `📅 ${info.weekday} · Closed`), 1600);
        }
        try {
          const raw = localStorage.getItem(SAVE_KEY);
          if (raw) {
            const s = JSON.parse(raw);
            s.clock = this.clock.serialize();
            s.state = this.g.serialize();
            localStorage.setItem(SAVE_KEY, JSON.stringify(s));
          }
        } catch { /* */ }
      }
      this.update();
      return;
    }
    if (name === 'turnStart') {
      this._jailRoll = false;
      // 预拍资金快照，保证后续营收/分红 delta 能正确显示
      if (p && !p.bankrupt) {
        const snap = this._snap.get(p.id) || {};
        snap.money = p.money;
        this._snap.set(p.id, snap);
      }
      this.clock?.onTurnStart?.();
      this.g.syncCalendar?.(this.clock);
      // 回合开始存档点（刷新/关页面后可续玩）
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify({
          v: 1,
          at: Date.now(),
          nextPlayer: p.id,
          state: this.g.serialize(),
          clock: this.clock?.serialize?.(),
        }));
      } catch {}
      this.activeId = p.id;
      this.world.setFollow(p.id);
      const tPlus = this.clock ? `T+${this.clock.tPlus} · ` : '';
      this._setTurn(() => L(`🎯 ${tPlus}Lượt của ${p.name}`, `🎯 ${tPlus}${p.name}'s Turn`));
      this.ui.setButtons({});
      this.ui.el.itemBar.innerHTML = '';
      this._panelTarget = null;
      this.update();
      this.ui.toast(L(`Đến lượt ${p.name}`, `${p.name}'s turn`));
    }
  }

  /** 引擎在整轮结束时也会调（与 phase roundEnd 二选一兜底） */
  onRoundEnd() {
    if (!this.clock) return;
    // phase('roundEnd') 已推进时不要重复
  }

  async animateDice(d1, d2) { await this.world.animateDice(d1, d2); }
  async animateMove(p, from, steps) { await this.world.moveToken(p.id, from, steps); }
  async animateTeleport(p, from, to) {
    await this.world.teleportToken(p.id, from, to, { playerName: p.name });
  }

  // ---------- 掷骰 ----------
  async waitRoll(p) {
    if (p.isAI) {
      this._setTurn(() => L(`🤖 ${p.name} đang suy nghĩ…`, `🤖 ${p.name} is thinking…`));
      await delay(400);
      if (p.money < ttc(10)) return { type: 'skip', opSeconds: 0 };
      const landingScores = {};
      for (let k = 1; k <= 6; k++) landingScores[k] = this._scoreLanding(p, (p.position + k) % 40);
      const d = await this.brain.decideRoll(p, landingScores);
      if (d.type === 'remote' && (p.items.remote || 0) > 0) {
        return { type: 'remote', total: d.total || 4, opSeconds: 0 };
      }
      return { type: 'roll', boost: !!d.boost && (p.items.boost || 0) > 0, opSeconds: 0 };
    }
    const livingRentOn = this.g.mode?.enableLivingRent !== false;
    const stopRent = livingRentOn ? this.ui.startRentMeter({ waived: this.g.hasHousing(p) }) : () => 0;
    if (this._jailRoll) {
      this._setTurn(() => L(`${p.name}: Tung xúc xắc đôi để ra ngoài`, `${p.name}: Roll doubles to leave custody`));
      this.ui.setButtons({ roll: true, stock: this.g.mode?.enableStocks !== false });
      await this.ui.waitButton('roll');
      this.ui.setButtons({ stock: this.g.mode?.enableStocks !== false });
      const opSeconds = stopRent();
      return { type: 'roll', opSeconds };
    }
    this._setTurn(() => livingRentOn
      ? L(
        `${p.name}: Tung xúc xắc · Nhấn bài bên dưới để dùng thẻ · ⏱️Tiền thuê theo giây ⚡${p.stamina || 100}${p.money < ttc(100) ? ' · ⚠️Thiếu tiền!' : ''}`,
        `${p.name}: Roll dice · Click hand cards below · ⏱️Live rent ⚡${p.stamina || 100}${p.money < ttc(100) ? ' · ⚠️Low cash!' : ''}`,
      )
      : L(
        `${p.name}: Tung xúc xắc · Nhấn bài bên dưới để dùng thẻ${p.money < ttc(100) ? ' · ⚠️Thiếu tiền!' : ''}`,
        `${p.name}: Roll dice · Click hand cards below${p.money < ttc(100) ? ' · ⚠️Low cash!' : ''}`,
      ));
    this.ui.setButtons({ roll: true, build: true, bank: true, trade: true, company: true, stock: true });
    if (p.money < ttc(100)) this.ui.toast(L('⚠️ Tiền mặt sắp cạn! Phí tung xúc xắc tăng dần mỗi vòng, hãy thu thuê hoặc vay ngân hàng', '⚠️ Low cash! Roll fee increases each round — collect rent or borrow'), 3000);
    this._panelTarget = p;
    this._rollBoost = false;

    const action = await new Promise((resolve) => {
      let settled = false;
      const finish = (act) => {
        if (settled) return;
        settled = true;
        const opSeconds = stopRent();
        this.world.clearHandCards();
        this.ui.el.itemBar.innerHTML = '';
        this.ui.el.btnRoll.onclick = null;
        resolve({ ...act, opSeconds });
      };

      const bindHand = () => {
        this.world.setHandCards(p.items, 'roll', async (item) => {
          if (item === 'remote') {
            const n = await this.ui.askNumber(L('🎯 Xúc xắc điều khiển: Chọn số điểm', '🎯 Loaded Dice: Pick Roll'), 1, 6);
            if (n != null) finish({ type: 'remote', total: n });
          } else if (item === 'boost') {
            this._rollBoost = !this._rollBoost;
            this.ui.toast(this._rollBoost
              ? L('🚀 Đã kích hoạt Thẻ Tăng tốc: lượt này +3 bước', '🚀 Turbo Boost active: +3 steps this roll')
              : L('Đã hủy Thẻ Tăng tốc', 'Turbo Boost cancelled'));
            bindHand();
          }
        });
      };
      bindHand();

      this.ui.el.btnRoll.onclick = () => finish({
        type: 'roll',
        boost: this._rollBoost,
      });
      this.ui.el.itemBar.innerHTML = '';
    });

    this.ui.setButtons({ stock: true });
    return action;
  }

  async promptBankPledge(p, opts) {
    if (p.isAI) {
      // AI：现金很低时接受
      return p.money < ttc(250) && this.g.rng() < 0.65;
    }
    return this.ui.promptBankPledge(p, opts);
  }

  _scoreLanding(p, idx) {
    const tiles = this.g.tiles || TILES;
    const t = tiles[idx];
    if (!ownable(t)) {
      return { tax: -1.5, gotojail: -4, chance: 0.3, chest: 0.2 }[t.type] ?? 0;
    }
    const o = this.g.owner[idx];
    if (o === -1) {
      if (p.money < t.price) return 0;
      let s = 2;
      if (t.type === 'property' && this.g.groupTiles(t.color).every(i => i === idx || this.g.owner[i] === p.id)) s += 3;
      return s;
    }
    if (o === p.id) return 0.5;
    return -Math.min(4, this.g.calcRent(idx) / 100);
  }

  async waitEndTurn(p) {
    if (p.isAI) {
      this._setTurn(() => L(`🤖 ${p.name} đang hoạch định chiến lược…`, `🤖 ${p.name} planning turn…`));
      await this._aiExecuteTurnEnd(p);
      this.update();
      await delay(400);
      return;
    }
    this._setTurn(() => L(
      `${p.name}: Xây dựng / Chứng khoán / Góp vốn / Rút bài · Nhấn bài để dùng · hoặc Kết thúc lượt`,
      `${p.name}: Build / Stocks / Invest / Draw · Click cards to play · or End Turn`,
    ));
    this._panelTarget = p;
    this._stockTradeable = true;
    this.ui.el.itemBar.innerHTML = '';

    const syncDrawBtn = () => {
      const can = this.g.canPaidDraw(p);
      const left = Math.max(0, 3 - (p.paidDrawsUsed || 0));
      this.ui.setButtons({
        end: true, build: true, bank: true, trade: true, company: true, stock: true, draw: can,
      });
      this.ui.setDrawLabel(can ? `🃏 ${L('Rút bài', 'Draw')}(${left})` : `🃏 ${L('Rút bài', 'Draw')}`);
    };
    const refreshHand = () => {
      this.world.setHandCards(p.items, 'endTurn', async (item) => {
        await this.useCard(p, item);
        refreshHand();
        syncDrawBtn();
      });
    };
    refreshHand();
    syncDrawBtn();

    const onDraw = () => {
      if (!this.g.canPaidDraw(p)) {
        this.ui.toast(L('Không thể rút bài (thiếu tiền hoặc hết lượt rút)', 'Cannot draw (insufficient cash or limit reached)'));
        return;
      }
      const r = this.g.takeDraw(p, 'paid');
      if (!r) { this.ui.toast(L('Rút bài thất bại', 'Draw failed')); return; }
      this.log(L(`🃏 ${p.name} trả phí rút gói thẻ (${formatMoney(r.cost)}): ${this.g.formatDrawLoot(r.got)}`, `🃏 ${p.name} paid draw (${formatMoney(r.cost)}): ${this.g.formatDrawLoot(r.got)}`), 'card');
      this.ui.toast(L(`Nhận được ${this.g.formatDrawLoot(r.got)}`, `Drew ${this.g.formatDrawLoot(r.got)}`));
      this.update();
      refreshHand();
      syncDrawBtn();
    };
    if (this.ui.el.btnDraw) this.ui.el.btnDraw.onclick = onDraw;

    await this.ui.waitButton('end');
    if (this.ui.el.btnDraw) this.ui.el.btnDraw.onclick = null;
    this.world.clearHandCards();
    this._stockTradeable = false;
    this.ui.setButtons({ stock: true });
    this._panelTarget = null;
  }

  // ---------- 面板入口（人类） ----------
  openPanel(kind) {
    // 股市：任意时刻可看；仅回合末（可操作）时可买卖
    if (kind === 'stock') {
      // 任意时刻可看全场行情；仅本方回合末可买卖
      if (this.ui.modalOpen) return;
      const viewer = (this._panelTarget && !this._panelTarget.isAI)
        ? this._panelTarget
        : (this.g.alivePlayers().find(p => !p.isAI) || this.g.players[0]);
      const tradeable = !!(this._stockTradeable && this._panelTarget && !this._panelTarget.isAI);
      this.ui.openStock(this.g, viewer, () => this.update(), { tradeable, readOnly: !tradeable });
      return;
    }
    const p = this._panelTarget;
    if (!p || p.isAI || this.ui.modalOpen) return;
    if (kind === 'build') this.ui.openBuild(this.g, p, () => this.update());
    if (kind === 'bank') this.ui.openBank(this.g, p, () => this.update());
    if (kind === 'company') this.ui.openCompany(this.g, p, () => this.update());
    if (kind === 'trade') this.ui.openInvest(this.g, p, () => this.update());
    if (kind === 'blackMarket') this.ui.openBlackMarket?.(this.g, p, () => this.update());
  }

  /**
   * 执行 DeepSeek / 本地启发式回合末计划
   * @param {object} p
   */
  async _aiExecuteTurnEnd(p) {
    const g = this.g;
    const plan = await this.brain.planTurnEnd(p);
    if (plan.say) {
      this.ui.chatAdd?.({ from: p.name, color: PLAYER_COLORS_CSS[p.id], text: plan.say });
    }
    for (const a of plan.actions || []) {
      try {
        await this._aiApplyAction(p, a);
      } catch (e) {
        console.warn('[ai action]', a, e);
      }
    }
  }

  /** @param {object} p @param {object} a */
  async _aiApplyAction(p, a) {
    if (!a?.op) return;
    const g = this.g;
    const tiles = g.tiles || TILES;
    const groups = g.groups || INDUSTRIES;
    const op = a.op;
    const n = Math.max(1, Math.min(20, Number(a.n) || 1));

    if (op === 'borrow') {
      const amt = Math.max(ttc(50), Number(a.amount) || ttc(300));
      if (g.borrow?.(p, amt)) this.log(L(`${p.name} vay ngân hàng ${formatMoney(amt)}`, `${p.name} borrowed ${formatMoney(amt)} from bank`), 'card');
      return;
    }
    if (op === 'repay') {
      const amt = Math.max(0, Number(a.amount) || p.debt);
      const r = g.repay?.(p, amt);
      if (r > 0) this.log(L(`${p.name} trả nợ ngân hàng ${formatMoney(r)}`, `${p.name} repaid ${formatMoney(r)} debt`));
      return;
    }
    if (op === 'build') {
      const i = Number(a.tileIdx);
      if (g.canBuild(p, i) && g.buyHouse(p, i)) {
        this.log(L(`${p.name} dùng Giấy phép Xây dựng, xây thêm 1 cấp tại ${tiles[i].name}`, `${p.name} built 1 level on ${tiles[i].name}`), 'good');
      }
      return;
    }
    if (op === 'foundCompany') {
      const ind = a.ind;
      if (g.canFoundCompany(p) && groups[ind] && g.foundCompany(p, ind)) {
        this.log(L(`${p.name} dùng Giấy phép Công ty, thành lập công ty ${groups[ind].icon}${groups[ind].name}!`, `${p.name} founded a ${groups[ind].icon}${groups[ind].name} company!`), 'good');
      }
      return;
    }
    if (op === 'upgradeCompany') {
      if (g.canUpgradeCompany(p) && g.upgradeCompany(p)) {
        this.log(L(`${p.name} nâng cấp công ty lên Lv${p.company.level}`, `${p.name} upgraded company to Lv${p.company.level}`), 'good');
      }
      return;
    }
    if (op === 'ipo') {
      const r = g.doIPO?.(p);
      if (r) this.log(L(`${p.name} niêm yết IPO công ty, huy động ${formatMoney(r.raised)}`, `${p.name} launched IPO, raised ${formatMoney(r.raised)}`), 'good');
      return;
    }
    if (op === 'buyStock') {
      const r = g.buyStock(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📈', name: a.ind };
        this.log(L(`${p.name} mua ${r.n} lô cổ phiếu ${grp.icon}${grp.name} (${formatMoney(r.cost)})`, `${p.name} bought ${r.n} lots of ${grp.icon}${grp.name} (${formatMoney(r.cost)})`), 'good');
      }
      return;
    }
    if (op === 'sellStock') {
      const r = g.sellStock(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📈', name: a.ind };
        this.log(L(`${p.name} bán ${r.n} lô cổ phiếu ${grp.icon}${grp.name} (+${formatMoney(r.gain)})`, `${p.name} sold ${r.n} lots of ${grp.icon}${grp.name} (+${formatMoney(r.gain)})`), 'card');
      }
      return;
    }
    if (op === 'openShort') {
      const r = g.openShort?.(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📉', name: a.ind };
        this.log(L(`${p.name} bán khống ${r.n} lô ${grp.icon}${grp.name} (+${formatMoney(r.gain)})`, `${p.name} shorted ${r.n} lots of ${grp.icon}${grp.name} (+${formatMoney(r.gain)})`), 'bad');
      }
      return;
    }
    if (op === 'coverShort') {
      const r = g.coverShort?.(p, a.ind, n);
      if (r) {
        const grp = groups[a.ind] || { icon: '📈', name: a.ind };
        this.log(L(`${p.name} đóng khống ${r.n} lô ${grp.icon}${grp.name} (-${formatMoney(r.cost)})`, `${p.name} covered ${r.n} lots of ${grp.icon}${grp.name} (-${formatMoney(r.cost)})`), 'good');
      }
      return;
    }
    if (op === 'invest') {
      const f = g.players[Number(a.founderId)];
      if (!f?.company) return;
      const fromFloat = a.fromFloat !== false;
      const r = g.investCompany?.(p, f, n, fromFloat) || g.investCompany?.(p, f, n, !fromFloat);
      if (r) this.log(L(`${p.name} góp vốn ${r.n || n} cổ phần công ty ${f.name} (${formatMoney(r.cost)})`, `${p.name} invested in ${r.n || n} shares of ${f.name}'s company (${formatMoney(r.cost)})`), 'good');
      return;
    }
    if (op === 'paidDraw') {
      if (g.canPaidDraw?.(p) && g.countItems(p) < 6) {
        const r = g.takeDraw(p, 'paid');
        if (r) this.log(L(`🃏 ${p.name} trả phí rút gói thẻ: ${g.formatDrawLoot(r.got)}`, `🃏 ${p.name} paid draw: ${g.formatDrawLoot(r.got)}`), 'card');
      }
      return;
    }
    if (op === 'playCard') {
      await this._aiPlayCardFromPlan(p, a);
    }
  }

  async _aiPlayCardFromPlan(p, a) {
    const g = this.g;
    const tiles = g.tiles || TILES;
    const groups = g.groups || INDUSTRIES;
    const item = a.item;
    if (!item || (p.items[item] || 0) <= 0) return;
    const opponents = g.players.filter((o) => o.id !== p.id && !o.bankrupt);

    if (item === 'equalize') {
      if (!g.useItem(p, 'equalize')) return;
      const v = g.playEqualize();
      this.ui.showItemCast?.(p, 'equalize');
      this.log(L(`💳 ${p.name} dùng Thẻ Bình quân Tiền, tiền mặt cả bàn thành ${formatMoney(v)}`, `💳 ${p.name} played Wealth Equalizer — all cash set to ${formatMoney(v)}`), 'card');
      return;
    }
    if (item === 'rob') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => y.money - x.money)[0];
      if (!t || !g.useItem(p, 'rob')) return;
      const amt = g.playRob(p, t);
      this.ui.showItemCast?.(p, 'rob');
      this.log(L(`🥷 ${p.name} chiếm đoạt ${formatMoney(amt)} từ ${t.name}!`, `🥷 ${p.name} stole ${formatMoney(amt)} from ${t.name}!`), 'bad');
      return;
    }
    if (item === 'hibernate') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => g.netWorth(y) - g.netWorth(x))[0];
      if (!t || !g.useItem(p, 'hibernate')) return;
      g.playHibernate(t);
      this.ui.showItemCast?.(p, 'hibernate');
      this.log(L(`😴 ${p.name} khiến ${t.name} ngủ đông 1 lượt`, `😴 ${p.name} put ${t.name} into hibernation`), 'card');
      return;
    }
    if (item === 'demolish') {
      let tile = Number(a.tileIdx);
      if (!(tile >= 0) || g.houses[tile] <= 0) {
        tile = -1;
        let best = 0;
        for (const o of opponents) {
          for (const i of g.playerProperties(o.id)) {
            if (g.houses[i] > 0 && g.calcRent(i) > best) { best = g.calcRent(i); tile = i; }
          }
        }
      }
      if (tile < 0 || !g.useItem(p, 'demolish')) return;
      g.houses[tile]--;
      this.ui.showItemCast?.(p, 'demolish');
      const owner = g.players[g.owner[tile]];
      this.log(L(`${p.name} dùng 💥 Thẻ Phá dỡ, hạ 1 cấp công trình ${tiles[tile].name} của ${owner?.name}!`, `${p.name} used 💥 Demolish on ${owner?.name}'s ${tiles[tile].name}!`), 'bad');
      return;
    }
    if (item === 'reverse') {
      if (!g.useItem(p, 'reverse')) return;
      g.playReverse(p);
      this.ui.showItemCast?.(p, 'reverse');
      this.log(L(`${p.name} kích hoạt 🔄 Thẻ Đảo chiều`, `${p.name} activated 🔄 Reverse Card`), 'card');
      return;
    }
    if (item === 'swap') {
      const o = g.players[Number(a.targetId)];
      const my = Number(a.myTile);
      const their = Number(a.theirTile);
      if (!o || !g.useItem(p, 'swap')) return;
      if (g.playSwap(p, o, my, their)) {
        this.ui.showItemCast?.(p, 'swap');
        this.log(L(`🔀 ${p.name} hoán đổi ${tiles[my].name} lấy ${tiles[their].name} của ${o.name}`, `🔀 ${p.name} swapped ${tiles[my].name} for ${o.name}'s ${tiles[their].name}`), 'good');
      }
      return;
    }
    if (item === 'intel') {
      const keys = g.stockIndustries();
      const ind = keys.includes(a.ind) ? a.ind : keys[0];
      const mode = a.mode === 'down' ? 'down' : 'up';
      if (!g.useItem(p, 'intel')) return;
      const news = g.applyNews(ind, mode);
      if (news) {
        this.ui.showItemCast?.(p, 'intel');
        const grp = groups[ind] || { icon: '📰', name: ind };
        this.log(L(
          `📰 ${p.name} tung ${mode === 'up' ? 'tin tốt' : 'tin xấu'}: ${grp.icon}${grp.name}`,
          `📰 ${p.name} published ${mode === 'up' ? 'bullish' : 'bearish'} news on ${grp.icon}${grp.name}`,
        ), 'card');
      }
      return;
    }
    if (item === 'bail') {
      if (!p.inJail || !g.useItem(p, 'bail')) return;
      g.playBail(p);
      this.ui.showItemCast?.(p, 'bail');
      this.log(L(`${p.name} dùng 🔓 Lệnh Bảo lãnh, lập tức được thả!`, `${p.name} used 🔓 Bail Order to leave custody!`), 'good');
      return;
    }
    if (item === 'subsidy') {
      if (!g.useItem(p, 'subsidy')) return;
      g.playSubsidy(p);
      this.ui.showItemCast?.(p, 'subsidy');
      this.log(L(`${p.name} nhận 🎁 Trợ cấp Ngân sách +${formatMoney(ttc(200))}`, `${p.name} claimed 🎁 State Subsidy +${formatMoney(ttc(200))}`), 'good');
      return;
    }
    if (item === 'debtCut') {
      if (!g.useItem(p, 'debtCut')) return;
      const cut = g.playDebtCut(p);
      this.ui.showItemCast?.(p, 'debtCut');
      if (cut > 0) this.log(L(`${p.name} dùng ✂️ Miễn giảm Nợ, xóa ${formatMoney(cut)}`, `${p.name} used ✂️ Debt Relief, cutting ${formatMoney(cut)}`), 'card');
      return;
    }
    if (item === 'audit') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => y.money - x.money)[0];
      if (!t || !g.useItem(p, 'audit')) return;
      g.playAudit(p, t);
      this.ui.showItemCast?.(p, 'audit');
      this.log(L(`${p.name} tung 🧾 Bão Kiểm toán vào ${t.name}`, `${p.name} launched 🧾 Tax Audit on ${t.name}`), 'bad');
      return;
    }
    if (item === 'poach') {
      const tWithItems = opponents.filter(o => Object.values(o.items || {}).some(v => v > 0));
      const t = g.players[Number(a.targetId)] || tWithItems.sort((x, y) => g.netWorth(y) - g.netWorth(x))[0];
      if (!t || !g.useItem(p, 'poach')) return;
      const stolen = g.playPoach(p, t);
      if (stolen) {
        this.ui.showItemCast?.(p, 'poach');
        const meta = ITEMS[stolen] || { icon: '🃏', name: stolen };
        this.log(L(`${p.name} 🧲 chiêu mộ từ ${t.name}, lấy được ${meta.icon}${meta.name}`, `${p.name} 🧲 poached ${meta.icon}${meta.name} from ${t.name}`), 'card');
      }
      return;
    }
    if (item === 'hedge') {
      if (!g.useItem(p, 'hedge')) return;
      g.playHedge(p);
      this.ui.showItemCast?.(p, 'hedge');
      this.log(L(`${p.name} kích hoạt ☂️ Bảo hiểm Phòng vệ: lần thuê kế giảm 50%`, `${p.name} activated ☂️ Rent Hedge: next rent halved`), 'card');
      return;
    }
    if (item === 'rush') {
      if (!g.useItem(p, 'rush')) return;
      g.playRush(p);
      this.ui.showItemCast?.(p, 'rush');
      this.log(L(`${p.name} kích hoạt ⚡ Thẻ Thi công Nhanh`, `${p.name} activated ⚡ Fast-Track Build`), 'card');
      return;
    }
    if (item === 'warp') {
      const ownProps = g.playerProperties(p.id);
      const tile = Number(a.tileIdx);
      const target = ownProps.includes(tile) ? tile : ownProps[Math.floor(g.rng() * ownProps.length)];
      if (target == null || !g.useItem(p, 'warp')) return;
      g.playWarp(p, target);
      this.ui.showItemCast?.(p, 'warp');
      this.log(L(`${p.name} 🌀 dịch chuyển đến ${tiles[target].name}`, `${p.name} 🌀 warped to ${tiles[target].name}`), 'card');
      return;
    }
    if (item === 'doubleGo') {
      if (!g.useItem(p, 'doubleGo')) return;
      g.playDoubleGo(p);
      this.ui.showItemCast?.(p, 'doubleGo');
      this.log(L(`${p.name} kích hoạt 🏦 Tài trợ Nhân đôi`, `${p.name} activated 🏦 Double GO Bonus`), 'card');
      return;
    }
    if (item === 'freeze') {
      const t = g.players[Number(a.targetId)] || opponents.sort((x, y) => g.netWorth(y) - g.netWorth(x))[0];
      if (!t || !g.useItem(p, 'freeze')) return;
      g.playFreeze(p, t);
      this.ui.showItemCast?.(p, 'freeze');
      this.log(L(`${p.name} ban 🛑 Lệnh Đình chỉ lên ${t.name}`, `${p.name} issued 🛑 Build Freeze on ${t.name}`), 'bad');
      return;
    }
    if (item === 'equalizeDebt') {
      if (!g.useItem(p, 'equalizeDebt')) return;
      const avg = g.playEqualizeDebt();
      this.ui.showItemCast?.(p, 'equalizeDebt');
      this.log(L(`💸 ${p.name} dùng Thẻ Bình quân Nợ, nợ cả bàn thành ${formatMoney(avg)}`, `💸 ${p.name} played Debt Equalizer — all debt set to ${formatMoney(avg)}`), 'card');
      return;
    }
  }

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

  async _aiTryTrade(p) {
    const tiles = this.g.tiles || TILES;
    for (const human of this.g.players) {
      if (human.isAI || human.bankrupt) continue;
      for (const i of this.g.playerProperties(human.id)) {
        const t = tiles[i];
        if (t.type !== 'property') continue;
        if (this.g.houses[i] > 0 || this.g.isMortgaged(i)) continue;
        const completes = this.g.groupTiles(t.color).every(j => j === i || this.g.owner[j] === p.id);
        if (!completes) continue;
        const key = `${p.id}-${i}`;
        if (this._tradeOffers.has(key)) continue;
        const offer = Math.round(t.price * 1.3);
        if (p.money < offer + ttc(120)) continue;
        this._tradeOffers.add(key);
        this.log(L(`${p.name} muốn mua lại ${t.name} của ${human.name}…`, `${p.name} wants to buy ${human.name}'s ${t.name}…`));
        this._say(p, 'chatGeneric');
        const c = await this.ui.promptIncomingTrade({ buyerName: p.name, sellerName: human.name, tileIdx: i, price: offer, responder: 'seller', game: this.g });
        if (c === 'accept' && this.g.canTrade(p, human, i, offer)) {
          this.g.executeTrade(p, human, i, offer);
          this.log(L(`🤝 ${human.name} đồng ý bán, ${p.name} mua ${t.name} với giá ${formatMoney(offer)}!`, `🤝 ${human.name} agreed — ${p.name} bought ${t.name} for ${formatMoney(offer)}!`), 'good');
        } else {
          this.log(L(`${human.name} từ chối lời đề nghị của ${p.name}`, `${human.name} rejected ${p.name}'s offer`));
        }
        this.update();
        return;
      }
    }
  }

  // ---------- Decisions ----------
  async promptBuy(p, tileIdx) {
    if (!p.isAI) return this.ui.promptBuy(p, tileIdx, this.g);
    const r = await this.brain.decideBuy(p, tileIdx);
    if (r.say) this.ui.chatAdd({ from: p.name, color: PLAYER_COLORS_CSS[p.id], text: r.say });
    return r.buy;
  }

  /** Party Mode Auction bid prompt for human players */
  async askAuction(tileIdx, minBid, bidder) {
    if (!bidder || bidder.isAI) return 0;
    return this.ui.promptAuction(bidder, tileIdx, minBid, this.g);
  }

  promptJail(p, opts) {
    if (!p.isAI) return this.ui.promptJail(p, opts);
    return (async () => {
      await delay(400);
      return this.brain.decideJail(p, opts);
    })();
  }

  promptItemUse(p, item, ctx) {
    if (!p.isAI) return this.ui.promptItemUse(p, item, ctx);
    return this.brain.decideItemUse(p, item, ctx);
  }

  showCard(p, card, deck) {
    soundManager.play('card');
    return this.ui.showCard(card, deck, p.isAI);
  }

  /** 系统通知全息卡（不依赖聊天弹幕） */
  showHoloNotice(opts) {
    return this.ui.showHoloNotice(opts);
  }

  /** 引擎回调：全场可见出牌 */
  onItemCast(p, item) {
    this.ui.showItemCast?.(p, item);
  }

  async gameOver(winner) {
    this.activeId = -1;
    try { localStorage.removeItem(SAVE_KEY); } catch {}
    this.update();
    soundManager.play('win');
    this.ui.setButtons({});
    this.ui.el.itemBar.innerHTML = '';
    this._setTurn(() => L('Trận đấu kết thúc', 'Game Over'));
    this.world.setFollow(null);
    this.log(L(`🏆 ${winner.name} đăng quang Đế Chế Kinh Doanh!`, `🏆 ${winner.name} wins the Tycoon Empire!`), 'turn');
    if (winner.isAI) this._say(winner, 'win');
    await this.ui.showGameOver(winner, this.g);
    location.reload();
  }
}

// ---------- Startup ----------
applyStaticI18n();
const langBtn = document.getElementById('btn-lang-global');
if (langBtn) {
  langBtn.onclick = () => toggleLang();
}

const canvas = document.getElementById('scene');
await Promise.all([
  preloadTextures(),
  preloadCardTextures(),
  import('./ui/chromaKey.js').then(m => m.getArtFrames()).catch(() => null),
]);
const world = new World(canvas);
world.start();
const ui = new UI();
ui.bindWorld(world);
const client = new DeepSeekClient();

let activeAdapter = null;
onLangChange(() => {
  applyStaticI18n();
  ui.refreshLanguage();
  handUI.refresh();
  activeAdapter?.refreshTurnInfo?.();
  world?.refreshLanguage?.();
});

// Global audio: click sound, M mute toggle, start BGM on first interaction
addEventListener('click', (e) => { if (e.target.closest?.('button')) soundManager.play('click'); });
addEventListener('pointerdown', () => soundManager.startBgm(), { once: true });

const setup = await ui.showStart();

if (setup.online) {
  // ---------- Online Mode ----------
  const { startOnline } = await import('./net/online.js');
  addEventListener('keydown', (e) => {
    if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space' && !ui.modalOpen && !document.getElementById('btn-roll').disabled) {
      e.preventDefault();
      document.getElementById('btn-roll').click();
    }
    if (e.code === 'KeyF') document.getElementById('btn-camera')?.click();
    if (e.code === 'KeyM') ui.toast(soundManager.toggle() ? L('🔊 Đã bật âm thanh', '🔊 Sound ON') : L('🔇 Đã tắt âm thanh', '🔇 Sound OFF'));
  });
  await startOnline(world, ui);
} else {
  // ---------- Local Mode ----------
  let game, resumeFrom = null;
  if (setup.continue) {
    try {
      const save = JSON.parse(localStorage.getItem(SAVE_KEY));
      game = GameState.deserialize(save.state);
      resumeFrom = save.nextPlayer ?? null;
      ui.toast(L(`🕒 Đã khôi phục bản lưu, đến lượt ${game.players[resumeFrom]?.name ?? '?'}`, `🕒 Save restored — ${game.players[resumeFrom]?.name ?? '?'}'s turn`));
    } catch (e) {
      console.error('Corrupt save, starting new game', e);
      localStorage.removeItem(SAVE_KEY);
      game = null;
    }
  }
  let clockData = null;
  if (!game) {
    const configs = setup.configs;
    const personas = [...PERSONAS].sort(() => Math.random() - 0.5);
    let pi = 0;
    for (const c of configs) if (c.isAI) c.persona = personas[pi++ % personas.length].id;
    game = new GameState(configs, { mapId: setup.mapId, mode: setup.mode });
  } else {
    try {
      const save = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
      clockData = save.clock || null;
    } catch { /* */ }
  }
  startLocalGame(game, resumeFrom, clockData);
}

/** Local game bootstrap (new match / continue save) */
function startLocalGame(game, resumeFrom, clockData = null) {
  if (game.map?.currency) {
    setActiveCurrency(game.map.currency);
  }
  if (game.map && world.loadMap) {
    world.loadMap(game.map);
  }
  world.setLivingZonesVisible?.(!!game.mode?.enableLivingRent);
  world.setPlayerCount(game.players.length);
  for (const p of game.players) {
    if (!p.bankrupt) world.createToken(p.id, p.position ?? 0);
  }
  ui.enterGame();
  ui.applyGameMode(game.mode);

  const clock = clockData ? GameClock.deserialize(clockData) : new GameClock({ dayNumber: 0, speed: 1 });
  clock.start();
  game.syncCalendar?.(clock);
  ui.bindGameClock(clock);

  const brain = new AIBrain(client, game);
  const adapter = new BrowserAdapter(world, ui, game, brain, clock);
  activeAdapter = adapter;
  adapter.update();

  world.onPick((tileIdx, x, y) => ui.showTileInfo(tileIdx, game, x, y));

  document.getElementById('btn-build').onclick = () => adapter.openPanel('build');
  document.getElementById('btn-bank').onclick = () => adapter.openPanel('bank');
  document.getElementById('btn-trade').onclick = () => adapter.openPanel('trade');
  document.getElementById('btn-company').onclick = () => adapter.openPanel('company');
  document.getElementById('btn-stock').onclick = () => adapter.openPanel('stock');
  document.getElementById('btn-market').onclick = () => adapter.openPanel('blackMarket');
  if (ui.el.btnDraw) ui.el.btnDraw.disabled = true;
  document.getElementById('btn-camera').onclick = () => {
    const mode = world.cycleCameraMode();
    ui.setCameraLabel(mode);
    const tips = {
      follow: L('📷 Theo dõi người chơi hiện tại', '📷 Following active player'),
      free: L('📷 Góc nhìn tự do (cận cảnh xúc xắc không cướp camera)', '📷 Free camera (dice close-up will not hijack view)'),
      orbit: L('🎥 Quay toàn cảnh · Tự động xoay quanh bàn cờ', '🎥 Orbit view · Auto-orbiting board'),
    };
    ui.toast(tips[mode] || tips.follow, 1600);
  };
  document.getElementById('btn-settings').onclick = () => {
    ui.openSettings(client, () => {
      ui.chatAdd({
        sys: true,
        text: client.enabled
          ? L('🤖 AI đã kết nối với DeepSeek', '🤖 AI connected to DeepSeek')
          : L('🤖 AI đang dùng chiến thuật nội bộ (chưa có Key)', '🤖 AI using built-in strategy (no Key)'),
      });
    });
  };

  addEventListener('keydown', (e) => {
    // Không bắt phím tắt khi đang gõ chat / tên người chơi
    if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Escape' && ui.modalOpen) {
      // Đóng hộp thoại có nút đóng (không tự chọn thay người chơi ở hộp thoại bắt buộc)
      document.querySelector('#modal-box [data-close]')?.click();
      return;
    }
    if (e.code === 'Space' && !document.getElementById('btn-roll').disabled && !ui.modalOpen) {
      e.preventDefault();
      document.getElementById('btn-roll').click();
    }
    if (e.code === 'KeyF') {
      const mode = world.cycleCameraMode();
      ui.setCameraLabel(mode);
    }
    if (e.code === 'KeyM') ui.toast(soundManager.toggle() ? L('🔊 Đã bật âm thanh', '🔊 Sound ON') : L('🔇 Đã tắt âm thanh', '🔇 Sound OFF'));
  });

  ui.onChatSend = (text) => {
    const me = game.alivePlayers().find(p => !p.isAI) || game.alivePlayers()[0];
    ui.chatAdd({ from: me.name, color: PLAYER_COLORS_CSS[me.id], text });
    const ais = game.alivePlayers().filter(p => p.isAI);
    if (!ais.length) { ui.chatAdd({ sys: true, text: L('Không có đối thủ AI trên bàn…', 'No AI opponents on the board…') }); return; }
    const target = ais.find(p => text.includes(p.name)) || ais[Math.floor(Math.random() * ais.length)];
    brain.chatReply(target, me.name, text).then(reply => {
      ui.chatAdd({ from: target.name, color: PLAYER_COLORS_CSS[target.id], text: reply });
    });
  };

  ui.log(
    resumeFrom != null
      ? L(`🕒 Đã khôi phục bản lưu (Lượt ${game.turn}), tiếp tục ván đấu!`, `🕒 Save restored (Turn ${game.turn}), resuming match!`)
      : L('Chào mừng đến với Cờ Tỷ Phú 3D! Nhấn vào ô đất để xem chi tiết; trong lượt có thể dùng thẻ / xây dựng / vay vốn / góp vốn / lập công ty.', 'Welcome to Tycoon Empire 3D! Click tiles for details; use cards, build, borrow, invest, or found companies on your turn.'),
  );
  ui.chatAdd({
    sys: true,
    text: client.enabled
      ? L('🤖 AI đã kết nối DeepSeek — bạn có thể trò chuyện với đối thủ bất cứ lúc nào', '🤖 DeepSeek AI is active — chat with opponents anytime')
      : L('🤖 AI dùng chiến thuật nội bộ; nhấn «⚙️ AI» để cấu hình DeepSeek Key mở khóa trò chuyện thực', '🤖 Built-in AI active; click "⚙️ AI" to add a DeepSeek Key for real LLM chat'),
  });

  const engine = new Engine(game, adapter);
  engine.run(resumeFrom).catch(err => {
    console.error('[engine]', err);
    ui.toast(L('Lỗi engine game: ', 'Game engine error: ') + err.message, 6000);
  });

  window.__df = { game, world, engine, adapter, ui, client, brain };
}
