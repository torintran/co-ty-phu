// DOM UI entry point: the UI class core (constructor + language refresh).
// Each screen/panel lives in its own file under src/ui/ and src/ui/panels/ as a mixin (see docs/MODULES.md).
import { applyMixins } from '../util/mixin.js';
import { $ } from './helpers.js';
import { StartScreenMixin } from './startScreen.js';
import { HudMixin } from './hud.js';
import { PickersMixin } from './pickers.js';
import { ChatLogMixin } from './chatLog.js';
import { ModalMixin } from './modal.js';
import { PromptsMixin } from './prompts.js';
import { BankPanelMixin } from './panels/bank.js';
import { CompanyPanelMixin } from './panels/company.js';
import { BuildPanelMixin } from './panels/build.js';
import { SettingsPanelMixin } from './panels/settings.js';
import { BlackMarketPanelMixin } from './panels/blackMarket.js';
import { MarketPanelsMixin } from './panels/markets.js';

export class UI {
  constructor() {
    this.el = {
      players: $('#players'), actions: $('#actions'), turnInfo: $('#turn-info'),
      roundTimer: $('#round-timer-badge'),
      rentMeter: $('#rent-meter'), rentMeterText: $('#rent-meter-text'),
      btnRoll: $('#btn-roll'), btnBuild: $('#btn-build'), btnEnd: $('#btn-end'),
      btnBank: $('#btn-bank'), btnTrade: $('#btn-trade'), btnCompany: $('#btn-company'),
      btnStock: $('#btn-stock'), btnDraw: $('#btn-draw'),
      btnMarket: $('#btn-market'),
      btnCamera: $('#btn-camera'), btnSettings: $('#btn-settings'),
      itemBar: $('#item-bar'), industries: $('#industries'),
      log: $('#log'), logWrap: $('#log-wrap'), danmaku: $('#danmaku-layer'),
      chatDanmaku: $('#chat-danmaku-layer'),
      chatWrap: $('#chat-wrap'), chatLog: $('#chat-log'), chatInput: $('#chat-input'), chatSend: $('#chat-send'),
      modal: $('#modal'), modalBox: $('#modal-box'),
      toast: $('#toast'), tileInfo: $('#tile-info'),
      holoHud: $('#holo-hud'),
      startScreen: $('#start-screen'), playerSetup: $('#player-setup'),
      countLabel: $('#player-count-label'),
      gameClock: $('#game-clock'), gameClockText: $('#game-clock-text'),
      gameClockSpeed: $('#game-clock-speed'),
      topHudBar: $('#top-hud-bar'),
      firstTurnOverlay: $('#first-turn-overlay'),
      rightPanel: $('#right-panel'),
    };
    this._rentTimer = null;
    this._rentT0 = 0;
    this.el.chatSend.onclick = () => this._sendChat();
    this.el.chatInput.onkeydown = (e) => { if (e.key === 'Enter') this._sendChat(); };
  }

  refreshLanguage() {
    this._refreshStart?.();
    if (this._lastPlayersArgs) {
      this.renderPlayers(this._lastPlayersArgs.game, this._lastPlayersArgs.activeIdx);
    }
    if (this._lastIndustriesGame) {
      this.renderIndustries(this._lastIndustriesGame);
    }
    this._paintGameClock?.();
    if (this._cameraMode) {
      this.setCameraLabel(this._cameraMode);
    }
    this._stockUi?.refresh?.();
    this._investUi?.refresh?.();
  }

  // ---------- Player actions ----------
  /** Where panel buttons send player actions (set by the BrowserPresenter for the running match). */
  setActionHandler(fn) { this._actionHandler = fn || null; }

  /**
   * Run a player action ({ op, ... }, see src/core/actions.js) and toast the reason if it was refused.
   * Offline it runs at once; online it resolves when the server has answered.
   */
  async act(action) {
    if (!this._actionHandler) return { ok: false };
    let r;
    try {
      r = await this._actionHandler(action);
    } catch (e) {
      console.error('[act]', e);
      r = { ok: false };
    }
    if (r && !r.ok && r.error) this.toast(r.error);
    return r || { ok: false };
  }

  /** Redraw the open panel from the current game state (online: after each server snapshot). */
  refreshOpenPanel() {
    if (this._panelRender && this.modalOpen) this._panelRender();
    this._stockUi?.refresh?.();
    this._investUi?.refresh?.();
  }

  /** Close the action panels (the player's turn phase ended). The stock screen stays for viewing. */
  closePanels() {
    if (this._panelRender && this.modalOpen) this.closeModal();
    this._panelRender = null;
    this._investUi?.close?.();
    this._investUi = null;
  }

}

applyMixins(UI, StartScreenMixin, HudMixin, PickersMixin, ChatLogMixin, ModalMixin, PromptsMixin, BankPanelMixin, CompanyPanelMixin, BuildPanelMixin, SettingsPanelMixin, BlackMarketPanelMixin, MarketPanelsMixin);
