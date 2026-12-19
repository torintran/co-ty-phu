// BrowserPresenter: everything the player sees and clicks during a match, for BOTH modes.
//
// Offline, src/main.js hands it to createMatchAdapter() as the view and as the human input.
// Online, src/net/online.js feeds it the server's messages: each presentation call the server's engine
// makes arrives as `fx` and is replayed here, and each decision for this browser's player arrives as
// `ask` and is answered by the same method the offline game uses. Player actions (build, bank, cards …)
// go out through `dispatch`, which runs them locally offline and sends them to the server online.
//
// Rules never run here: the presenter reads the game state and draws it.
import { PLAYER_COLORS, PLAYER_COLORS_CSS, ownerInfo } from '../three/world.js';
import { HAND_CAP, PAID_DRAW_COST, TILES, formatMoney, ttc } from '../core/state.js';
import { GameClock } from '../core/gameClock.js';
import { soundManager } from '../audio.js';
import { tr } from '../i18n/index.js';
import { applyMixins } from '../util/mixin.js';
import { CardPlayMixin } from './cardPlay.js';

const delay = (ms) => new Promise(r => setTimeout(r, ms));

/** What another player is doing while we wait for them (decision kind → text key). */
const WAIT_LABELS = {
  waitFirstTurnRoll: 'online.rollingFirstTurn',
  waitRoll: 'online.rollingDice',
  waitEndTurn: 'online.endingTurn',
  promptBuy: 'online.decidingToBuy',
  askAuction: 'online.biddingAuction',
  promptJail: 'online.leavingCustody',
  promptItemUse: 'online.decidingCardUse',
  consent: 'online.reviewingTrade',
};

export class BrowserPresenter {
  /**
   * @param {object} world World (3D)
   * @param {object} ui UI (DOM)
   * @param {object} game GameState (online: the mirror, updated in place from server snapshots)
   * @param {object} [opts]
   * @param {(p: object) => boolean} [opts.isLocal] players whose prompts this screen shows
   * @param {() => object|null} [opts.viewer] whose hand/stocks the read-only panels show between turns
   * @param {(action: object) => Promise<{ok:boolean,error?:string}>} [opts.dispatch] runs a player action
   * @param {(p: object) => void} [opts.onTurnStart] called at every turn start (offline: autosave)
   */
  constructor(world, ui, game, opts = {}) {
    this.world = world;
    this.ui = ui;
    this.g = game;
    this.isLocal = opts.isLocal || ((p) => !!p && !p.isAI);
    this.viewer = opts.viewer || (() => this.g.alivePlayers().find(p => !p.isAI) || this.g.players[0]);
    this.dispatch = opts.dispatch || (async () => ({ ok: false }));
    this.onTurnStartHook = opts.onTurnStart || null;
    this.onRoundEndHook = opts.onRoundEnd || null;
    this.onGameOverHook = opts.onGameOver || null;
    this.toastAllTurns = opts.toastAllTurns !== false;
    this.activeId = -1;
    this._panelTarget = null;     // local player whose panels are usable right now
    this._jailRoll = false;
    this._stockTradeable = false;
    this._cancelInput = null;
    // Render signatures: rebuild 3D objects only when something changed (no GPU leaks, no flicker).
    this._hsig = new Array(64).fill(-1);
    this._osig = new Array(64).fill(null);
    this._csig = new Map();
    this._isig = '';
    this._money = new Map();
    this._gone = new Set();
    this._turnInfoFn = null;
    // Calendar shown in the HUD. The rules' calendar lives in the match adapter; this one only displays
    // the day the game state reports and lets the hour hand run.
    this.clock = new GameClock({ dayNumber: game.calendarMeta?.dayNumber ?? 0, speed: 1 });
    this.clock.start();
    ui.bindGameClock(this.clock);
    ui.setActionHandler((action) => this.dispatch(action));
  }

  /** The match adapter's human input: forward a decision to the method of the same name. */
  decide(kind, p, args) {
    const fn = this[kind];
    return typeof fn === 'function' ? fn.apply(this, args) : Promise.resolve(undefined);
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
  toast(text, ms) { this.ui.toast(text, ms); }

  /** A remark in the chat from a computer-played seat. */
  say(p, text) {
    if (!p || !text) return;
    this.ui.chatAdd({ from: p.name, color: PLAYER_COLORS_CSS[p.id], text });
  }

  botThinking(p, kind) {
    if (!p) return;
    if (kind === 'firstTurn') this._setTurn(() => tr('main.firstTurnAiRolling', { pName: p.name }));
    else if (kind === 'endTurn') this._setTurn(() => tr('main.planningTurn', { pName: p.name }));
    else this._setTurn(() => tr('main.isThinking', { pName: p.name }));
  }

  /** Another player is deciding (online: shown while waiting for someone else's browser). */
  showWaiting(p, kind) {
    if (!p || this.isLocal(p)) return;
    this._setTurn(() => tr('online.waitingFor', { v: p.name, waitLabel: tr(WAIT_LABELS[kind] || 'online.acting') }));
  }

  // ---------- State → screen ----------
  update() {
    const g = this.g;
    const tiles = g.tiles || TILES;
    for (let i = 0; i < tiles.length; i++) {
      const o = g.owner[i];
      const op = o >= 0 ? g.players[o] : null;
      const os = op ? `${o}|${op.name}|${g.isMortgaged(i) ? 1 : 0}` : '';
      if (os !== this._osig[i]) { this.world.setOwner(i, ownerInfo(g, i)); this._osig[i] = os; }
      const h = g.houses[i] || 0;
      if (h !== this._hsig[i]) {
        if (this._hsig[i] >= 0 && h > this._hsig[i]) soundManager.play('build');
        this.world.setHouses(i, h);
        this._hsig[i] = h;
      }
    }
    const deltas = {};
    for (const p of g.players) {
      const cs = p.bankrupt ? '' : (p.company ? `${p.company.industry}:${p.company.level}` : '');
      if (this._csig.get(p.id) !== cs) { this.world.setCompany(p.id, p.bankrupt ? null : p.company, p.name); this._csig.set(p.id, cs); }
      if (p.bankrupt && !this._gone.has(p.id)) {
        this._gone.add(p.id);
        this.world.removeToken(p.id);
        soundManager.play('bankrupt');
      }
      const prev = this._money.get(p.id);
      if (prev != null && p.money !== prev) deltas[p.id] = p.money - prev;
      this._money.set(p.id, p.money);
    }
    const isig = JSON.stringify(g.industry);
    if (this._isig && this._isig !== isig) soundManager.play('news');
    this._isig = isig;
    const day = g.calendarMeta?.dayNumber ?? 0;
    if (day !== this.clock.dayNumber) {
      this.clock.dayNumber = day;
      this.clock.sessionHours = this.clock.isMarketOpen ? 9.5 : 10;
      this.clock._emit();
    }
    this.ui.renderPlayers(g, this.activeId, deltas);
    if (g.mode?.enableStamina) this.ui.renderStaminaBars?.(g);
    this.ui.renderIndustries(g);
    this.world.syncLivingZones?.(g.players, PLAYER_COLORS);
    // Redraw the 3D hand only when it changed (a card used or drawn, cash moved for the draw button).
    const hp = this._panelTarget;
    if (this._refreshHandUi && hp) {
      const sig = `${JSON.stringify(hp.items)}|${g.canPaidDraw(hp)}|${g.itemBlockReason ? Object.keys(hp.items).map(k => g.itemBlockReason(hp, k) || '').join() : ''}`;
      if (sig !== this._handSig) { this._handSig = sig; this._refreshHandUi(); }
    }
    this.ui.refreshOpenPanel?.();
  }

  onEvent(p, kind) {
    soundManager.play({ buy: 'buy', rent: 'pay', doubles: 'coin', skip: 'click', jail: 'jail', bankrupt: 'bankrupt' }[kind] || 'click');
  }

  /** A day passed (every player had a turn). */
  onCalendar(info) {
    this.ui.toast(info.marketOpen
      ? tr('main.tOpen', { infoTPlus: info.tPlus, infoWeekday: info.weekday })
      : tr('main.closed', { infoWeekday: info.weekday }), 1600);
    this.onRoundEndHook?.();
  }

  phase(name, p) {
    if (name === 'jailRoll' || name === 'waitRoll') this._jailRoll = name === 'jailRoll';
    if (name === 'roundEnd') { this.update(); return; }
    if (p && typeof p.id === 'number') this.activeId = p.id;
    if (name === 'turnStart' && p) {
      this._jailRoll = false;
      this.cancelInput();
      this.ui.hideFirstTurnOverlay?.();
      this._money.set(p.id, p.money);
      this.clock.onTurnStart();
      this.onTurnStartHook?.(p);
      this.world.setFollow(p.id);
      const tPlus = `T+${this.clock.tPlus} · `;
      this._setTurn(() => tr('main.sTurn', { tPlus, pName: p.name }));
      this.ui.setButtons({ stock: this.g.mode?.enableStocks !== false });
      this.ui.el.itemBar.innerHTML = '';
      this.world.clearHandCards();
      this._panelTarget = null;
      this._stockTradeable = false;
      this.ui.closePanels?.();
      this.update();
      if (this.toastAllTurns || this.isLocal(p)) {
        this.ui.toast(tr('main.sTurn2', { pName: p.name }));
      }
    } else if (p && !this.isLocal(p) && (name === 'waitRoll' || name === 'jailRoll' || name === 'endTurn')) {
      this.world.setFollow?.(p.id);
    }
  }

  // ---------- Animations ----------
  async animateDice(d1, d2, opts) { await this.world.animateDice(d1, d2, opts); }
  async animateMove(p, from, steps) { await this.world.moveToken(p.id, from, steps); }
  async animateTeleport(p, from, to) {
    await this.world.teleportToken(p.id, from, to, { playerName: p.name });
  }

  showCard(p, card, deck) {
    soundManager.play('card');
    return this.ui.showCard(card, deck, !this.isLocal(p));
  }

  showHoloNotice(opts) { return this.ui.showHoloNotice(opts); }

  /** Everyone sees the card played: player-list highlight and the centre-screen animation. */
  onItemCast(p, item) {
    if (!this.isLocal(p)) soundManager.play('card');
    return this.ui.showItemCast?.(p, item, { silent: this.isLocal(p) });
  }

  /** Show the outcome of a player action (build, bank, card …), whoever did it. */
  async presentAction(p, action, r) {
    if (!r?.ok) return;
    if (r.cast) {
      try { await this.ui.showItemCast?.(p, r.cast, { silent: this.isLocal(p) }); } catch { /* */ }
    }
    if (r.tele) await this.animateTeleport(p, r.tele.from, r.tele.to);
    if (r.log) this.log(r.log, r.cls);
    if (r.sound) soundManager.play(r.sound);
    if (r.toast && this.isLocal(p)) this.ui.toast(r.toast);
  }

  // ---------- Roll for the first turn ----------
  _renderFirstTurn(extra = {}) {
    this.ui.renderFirstTurnOverlay({
      title: this._ftRound > 1
        ? tr('main.firstTurnTieTitle', { round: this._ftRound })
        : tr('main.firstTurnTitle'),
      subtitle: this._ftSub || tr('main.firstTurnSub'),
      players: this.g.players,
      contenderIds: this._ftContenders,
      activeId: this.activeId,
      rolls: this._ftRolls || new Map(),
      ...extra,
    });
  }

  async onTurnOrderStart(contenders, round) {
    this._ftRound = round;
    this._ftContenders = new Set(contenders.map(p => p.id));
    this._ftRolls = new Map();
    this._ftSub = round > 1
      ? tr('main.firstTurnTieSub', { names: contenders.map(p => p.name).join(', ') })
      : tr('main.firstTurnSub');
    this.activeId = -1;
    this.ui.setButtons({});
    this.ui.el.itemBar.innerHTML = '';
    this._panelTarget = null;
    this._renderFirstTurn();
  }

  async onTurnOrderRoll(p, rec) {
    if (!this._ftRolls) this._ftRolls = new Map();
    this._ftRolls.set(p.id, rec);
    this._renderFirstTurn({ activeId: -1 });
    await delay(220);
  }

  async onTurnOrderTie(leaders, max) {
    const names = leaders.map(p => p.name).join(', ');
    this._ftSub = tr('main.firstTurnTieNotice', { max, names });
    this._renderFirstTurn({ activeId: -1 });
    this.ui.toast(tr('main.firstTurnTieNotice', { max, names }), 2000);
    await delay(900);
  }

  async onTurnOrderDone(finalOrder, lastRolls) {
    const winner = this.g.players[finalOrder[0]];
    const orderText = finalOrder.map((id, i) => `${i + 1}. ${this.g.players[id].name}`).join(' → ');
    soundManager.play('coin');
    this._setTurn(() => tr('main.firstTurnWinnerBanner', { winner: winner.name }));
    this.ui.renderFirstTurnOverlay({
      title: tr('main.firstTurnWinnerTitle', { winner: winner.name }),
      subtitle: tr('main.firstTurnOrderSub', { order: orderText }),
      players: this.g.players,
      activeId: -1,
      rolls: lastRolls,
      winnerId: winner.id,
      order: finalOrder,
    });
    this.ui.toast(tr('main.firstTurnWinnerToast', { winner: winner.name }), 2400);
    await delay(1500);
    this.ui.hideFirstTurnOverlay();
  }

  // ---------- Decisions of a person at this screen ----------
  /** Wait for a HUD button; `cancelInput()` (online: the server stopped waiting) resolves it early. */
  _waitButton(which) {
    return new Promise((resolve) => {
      const btn = which === 'roll' ? this.ui.el.btnRoll : this.ui.el.btnEnd;
      const h = () => { cleanup(); resolve(true); };
      const cleanup = () => { btn.removeEventListener('click', h); if (this._cancelInput === cancel) this._cancelInput = null; };
      const cancel = () => { cleanup(); resolve(false); };
      this._cancelInput = cancel;
      btn.addEventListener('click', h);
    });
  }

  /** Stop waiting for this screen's player (online: the server's timer ran out, or a new turn began). */
  cancelInput() {
    const c = this._cancelInput;
    this._cancelInput = null;
    if (c) c();
  }

  async waitFirstTurnRoll(p) {
    this.activeId = p.id;
    this.world.setFollow(p.id);
    this.ui.renderPlayers(this.g, p.id);
    this._renderFirstTurn({ activeId: p.id });
    this._setTurn(() => tr('main.firstTurnHumanPrompt', { pName: p.name }));
    this.ui.setButtons({ roll: true });
    await this._waitButton('roll');
    this.ui.setButtons({});
    return true;
  }

  async waitRoll(p) {
    this.activeId = p.id;
    const stocksOn = this.g.mode?.enableStocks !== false;
    const livingRentOn = this.g.mode?.enableLivingRent !== false;
    const stopRent = livingRentOn ? this.ui.startRentMeter({ waived: this.g.hasHousing(p) }) : () => 0;
    if (this._jailRoll) {
      this._setTurn(() => tr('main.rollDoublesToLeaveCustody', { pName: p.name }));
      this.ui.setButtons({ roll: true, stock: stocksOn });
      await this._waitButton('roll');
      this.ui.setButtons({ stock: stocksOn });
      return { type: 'roll', opSeconds: stopRent() };
    }
    this._setTurn(() => livingRentOn
      ? tr('main.rollDiceClickHandCards', { pName: p.name, v: p.stamina || 100, v2: p.money < ttc(100) ? tr('main.rollDiceClickHandCards.lowCash') : '' })
      : tr('main.rollDiceClickHandCards2', { pName: p.name, v: p.money < ttc(100) ? tr('main.rollDiceClickHandCards2.lowCash') : '' }));
    this.ui.setButtons({ roll: true, build: true, bank: true, trade: true, company: true, stock: stocksOn, market: true });
    if (p.money < ttc(100)) this.ui.toast(tr('main.lowCashRollFeeIncreases'), 3000);
    this._panelTarget = p;
    this._rollBoost = false;

    const action = await new Promise((resolve) => {
      let settled = false;
      const finish = (act) => {
        if (settled) return;
        settled = true;
        if (this._cancelInput === cancel) this._cancelInput = null;
        const opSeconds = stopRent();
        this._refreshHandUi = null;
        this.world.clearHandCards();
        this.ui.el.itemBar.innerHTML = '';
        this.ui.el.btnRoll.onclick = null;
        resolve({ ...act, opSeconds });
      };
      const cancel = () => finish({ type: 'roll' });
      this._cancelInput = cancel;

      const bindHand = () => {
        if (settled) return;
        this.world.setHandCards(p.items, 'roll', async (item) => {
          if (settled) return;
          if (item === 'remote') {
            const n = await this.ui.askDiceFace(tr('common.loadedDicePickRoll'));
            if (n != null) finish({ type: 'remote', total: n });
          } else if (item === 'boost') {
            // A toggle for the coming roll: the card is spent (and announced) only when the dice are rolled.
            this._rollBoost = !this._rollBoost;
            this.ui.toast(this._rollBoost
              ? tr('common.turboBoostActive3Steps')
              : tr('common.turboBoostCancelled'));
            bindHand();
          }
        }, { active: this._rollBoost ? ['boost'] : [] });
      };
      this._refreshHandUi = bindHand;
      this._handSig = null;
      bindHand();
      this.ui.el.btnRoll.onclick = () => finish({ type: 'roll', boost: this._rollBoost });
      this.ui.el.itemBar.innerHTML = '';
    });

    this._panelTarget = null;
    this.ui.closePanels?.();
    this.ui.setButtons({ stock: stocksOn });
    return action;
  }

  async waitEndTurn(p) {
    this.activeId = p.id;
    const stocksOn = this.g.mode?.enableStocks !== false;
    this._setTurn(() => tr('main.buildStocksInvestDrawClick', { pName: p.name }));
    this._panelTarget = p;
    this._stockTradeable = true;
    this.ui.el.itemBar.innerHTML = '';

    const syncDrawBtn = () => {
      const can = this.g.canPaidDraw(p);
      const count = this.g.countItems(p);
      const full = count >= HAND_CAP;
      const left = Math.max(0, 3 - (p.paidDrawsUsed || 0));
      this.ui.setButtons({
        end: true, build: true, bank: true, trade: true, company: true, stock: stocksOn, draw: can, market: true,
      });
      const costTxt = formatMoney(PAID_DRAW_COST);
      if (full) {
        this.ui.setDrawLabel(`🃏 ${tr('main.drawHandFull', { cur: count, max: HAND_CAP })}`);
      } else {
        this.ui.setDrawLabel(can ? `🃏 ${tr('common.draw')} · ${costTxt} (${left})` : `🃏 ${tr('common.draw')} · ${costTxt}`);
      }
      if (this.ui.el.btnDraw) {
        this.ui.el.btnDraw.title = full
          ? tr('main.handFullUseOrSell', { cur: count, max: HAND_CAP })
          : tr('hud.drawTitleCost', { cost: costTxt, left });
      }
    };
    const refreshHand = () => {
      this.world.setHandCards(p.items, 'endTurn', async (item) => {
        await this.useCard(p, item);
      }, { blockReason: (item) => this.cardBlockText(p, item) });
    };
    this._refreshHandUi = () => { refreshHand(); syncDrawBtn(); };
    this._handSig = null;
    this._refreshHandUi();

    if (this.ui.el.btnDraw) {
      this.ui.el.btnDraw.onclick = () => {
        const count = this.g.countItems(p);
        if (count >= HAND_CAP) { this.ui.toast(tr('main.handFullUseOrSell', { cur: count, max: HAND_CAP })); return; }
        if (!this.g.canPaidDraw(p)) { this.ui.toast(tr('main.cannotDrawInsufficientCashOr')); return; }
        this.ui.act({ op: 'draw' });
      };
    }

    await this._waitButton('end');
    this._refreshHandUi = null;
    if (this.ui.el.btnDraw) this.ui.el.btnDraw.onclick = null;
    this.world.clearHandCards();
    this._stockTradeable = false;
    this.ui.setButtons({ stock: stocksOn });
    this._panelTarget = null;
    this.ui.closePanels?.();
    return null;
  }

  promptBuy(p, tileIdx) { return this.ui.promptBuy(p, tileIdx, this.g); }
  askAuction(tileIdx, minBid, bidder) { return this.ui.promptAuction(bidder, tileIdx, minBid, this.g); }
  promptJail(p, opts) { return this.ui.promptJail(p, opts); }
  promptItemUse(p, item, ctx) { return this.ui.promptItemUse(p, item, ctx); }
  promptBankPledge(p, opts) { return this.ui.promptBankPledge(p, opts); }
  /** Another player asks this screen's player to agree to a deal (private share sale …). */
  consent(p, { text }) {
    return this.ui.confirmAction(text, tr('common.accept'), tr('common.decline'));
  }

  // ---------- Panels (HUD buttons) ----------
  /** Wire the HUD buttons to this match (both modes use the same buttons). */
  bindHud() {
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    on('btn-build', () => this.openPanel('build'));
    on('btn-bank', () => this.openPanel('bank'));
    on('btn-trade', () => this.openPanel('trade'));
    on('btn-company', () => this.openPanel('company'));
    on('btn-stock', () => this.openPanel('stock'));
    on('btn-market', () => this.openPanel('blackMarket'));
    on('btn-camera', () => {
      const mode = this.world.cycleCameraMode();
      this.ui.setCameraLabel(mode);
      const tips = {
        follow: tr('common.followingActivePlayer'),
        free: tr('common.freeCameraDiceCloseUp'),
        orbit: tr('common.orbitViewAutoOrbitingBoard'),
      };
      this.ui.toast(tips[mode] || tips.follow, 1600);
    });
    if (this.ui.el.btnDraw) this.ui.el.btnDraw.disabled = true;
    this.world.onPick((tileIdx, x, y) => this.ui.showTileInfo(tileIdx, this.g, x, y));
  }

  openPanel(kind) {
    if (this.ui.modalOpen) return;
    if (kind === 'stock') {
      // Anyone can look at the market at any time; only the local player at the end of their turn trades.
      const p = this._panelTarget;
      const tradeable = !!(this._stockTradeable && p);
      this.ui.openStock(this.g, tradeable ? p : this.viewer(), { tradeable, readOnly: !tradeable });
      return;
    }
    const p = this._panelTarget;
    if (!p) return;
    if (kind === 'build') this.ui.openBuild(this.g, p);
    if (kind === 'bank') this.ui.openBank(this.g, p);
    if (kind === 'company') this.ui.openCompany(this.g, p);
    if (kind === 'trade') this.ui.openInvest(this.g, p);
    if (kind === 'blackMarket') this.ui.openBlackMarket(this.g, p);
  }

  async gameOver(winner) {
    this.activeId = -1;
    this.cancelInput();
    this.update();
    soundManager.play('win');
    this.ui.setButtons({});
    this.ui.el.itemBar.innerHTML = '';
    this._setTurn(() => tr('common.gameOver'));
    this.world.setFollow(null);
    this.log(tr('main.winsTheTycoonEmpire', { winnerName: winner.name }), 'turn');
    await this.ui.showGameOver(winner, this.g);
    this.onGameOverHook?.(winner);
  }

  destroy() {
    this.cancelInput();
    this.clock.stop();
    this.ui.setActionHandler(null);
  }
}

applyMixins(BrowserPresenter, CardPlayMixin);
