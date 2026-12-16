// Entry: assemble 3D world, UI, DeepSeek AI & game engine; browser presentation adapter
import { World, PLAYER_COLORS, PLAYER_COLORS_CSS, preloadTextures, preloadCardTextures } from './three/world.js';
import { UI } from './ui/ui.js';
import { handUI } from './ui/handUI.js';
import { GameState, TILES, formatMoney, ttc } from './core/state.js';
import { setActiveCurrency } from './data/currency.js';
import { Engine } from './core/engine.js';
import { GameClock } from './core/gameClock.js';
import { DeepSeekClient } from './llm/deepseek.js';
import { AIBrain, PERSONAS } from './llm/ai.js';
import { soundManager } from './audio.js';
import { L, toggleLang, onLangChange, applyStaticI18n } from './i18n/index.js';
import { applyMixins } from './util/mixin.js';
import { AiTurnEndMixin } from './adapter/aiTurnEnd.js';
import { CardsTradeMixin } from './adapter/cardsAndTrade.js';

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

// AI end-of-turn plans and card/trade flows live in src/adapter/ (see docs/MODULES.md).
applyMixins(BrowserAdapter, AiTurnEndMixin, CardsTradeMixin);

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
