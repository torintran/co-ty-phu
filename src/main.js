// Entry: assemble the 3D world and UI, then start an offline match (here) or an online one (src/net/online.js).
// Both modes use the same presenter (src/adapter/presenter.js) and the same match adapter (src/match/).
import { World, PLAYER_COLORS_CSS, preloadTextures, preloadCardTextures } from './three/world.js';
import { UI } from './ui/ui.js';
import { handUI } from './ui/handUI.js';
import { GameState } from './core/state.js';
import { cryptoShuffle } from './core/rng.js';
import { setActiveCurrency } from './data/currency.js';
import { Engine } from './core/engine.js';
import { DeepSeekClient } from './llm/deepseek.js';
import { AIBrain, PERSONAS } from './llm/ai.js';
import { soundManager } from './audio.js';
import { tr, onLangChange, applyStaticI18n } from './i18n/index.js';
import { getSettings, onSettingsChange, GRAPHICS_PRESETS } from './settings/store.js';
import { PerfOverlay } from './ui/perfOverlay.js';
import { BrowserPresenter } from './adapter/presenter.js';
import { createMatchAdapter } from './match/matchAdapter.js';

const SAVE_KEY = 'df_save_v1';

/** Phím tắt toàn cục không được kích hoạt khi người chơi đang gõ chữ */
function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/** Space on a focused button (a hand card, a panel button) presses that button, not "roll". */
function isOtherButton(el) {
  const b = el?.closest?.('button, [role="button"]');
  return !!b && b.id !== 'btn-roll';
}

// ---------- Startup ----------
applyStaticI18n();

const canvas = document.getElementById('scene');
// Non-blocking background preloads so Start Screen is interactive immediately
Promise.resolve(preloadCardTextures()).catch(() => null);
import('./ui/chromaKey.js').then(m => m.getArtFrames()).catch(() => null);
await preloadTextures();
const world = new World(canvas);
world.setGraphics(GRAPHICS_PRESETS[getSettings().graphics] || GRAPHICS_PRESETS.high);
onSettingsChange((s, path) => {
  if (path === 'graphics') {
    world.setGraphics(GRAPHICS_PRESETS[s.graphics] || GRAPHICS_PRESETS.high);
  }
});
world.start();

const perfOverlay = new PerfOverlay(document.getElementById('perf-overlay'));
perfOverlay.bindWorld(world);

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

// Global audio: click sound, start BGM on first interaction
addEventListener('click', (e) => { if (e.target.closest?.('button')) soundManager.play('click'); });
addEventListener('pointerdown', () => soundManager.startBgm(), { once: true });
addEventListener('keydown', () => soundManager.startBgm(), { once: true });

// Navigation & browser Back button guard (prevents accidental exit from SPA)
let inActiveMatch = false;
let backHandler = null;
const registerBackHandler = (fn) => { backHandler = fn; };
const pushNav = (screen) => {
  try {
    if (history.state?.screen !== screen) history.pushState({ screen }, '');
  } catch { /* restricted history */ }
};
try { history.replaceState({ screen: 'start' }, ''); } catch { /* */ }

addEventListener('popstate', () => {
  if (!backHandler) return;
  if (inActiveMatch) {
    // Keep the user inside the game page while showing the exit confirmation
    try { history.pushState({ screen: 'match-guard' }, ''); } catch { /* */ }
  }
  backHandler();
});

addEventListener('beforeunload', (e) => {
  if (!inActiveMatch) return;
  e.preventDefault();
  e.returnValue = '';
});

let onlineKeysBound = false;
let skipUrlRoom = false;

while (true) {
  inActiveMatch = false;
  registerBackHandler(null);
  perfOverlay.setContext({ inGame: false, online: false });
  soundManager.setBgmTrack('menu');

  const setup = await ui.showStart({
    skipUrlRoom,
    onOpenSettings: () => ui.openSettings({ client, inGame: false, isOnline: false }),
  });
  skipUrlRoom = true;

  if (setup.online) {
    // ---------- Online Mode ----------
    const { startOnline } = await import('./net/online.js');
    if (!onlineKeysBound) {
      onlineKeysBound = true;
      addEventListener('keydown', (e) => {
        if (!inActiveMatch) return;
        if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
        if (ui.pickOpen) return;
        if (e.code === 'Escape' && ui.modalOpen) {
          document.querySelector('#modal-box [data-close]')?.click();
          return;
        }
        if (e.code === 'Space' && !isOtherButton(e.target) && !ui.modalOpen && !document.getElementById('btn-roll').disabled) {
          e.preventDefault();
          document.getElementById('btn-roll').click();
        }
        if (e.code === 'KeyF') document.getElementById('btn-camera')?.click();
        if (e.code === 'KeyM') ui.toast(soundManager.toggle() ? tr('main.soundOn') : tr('main.soundOff'));
      });
    }
    const res = await startOnline(world, ui, {
      perfOverlay,
      autoRejoin: !!setup.autoRejoin,
      onOpenSettings: (o) => ui.openSettings({ client, ...o }),
      onNavChange: (scr) => {
        inActiveMatch = scr === 'online-game';
        soundManager.setBgmTrack(inActiveMatch ? 'game' : 'menu');
        pushNav(scr);
      },
      registerBackHandler,
      onReturnToMenu: () => {
        inActiveMatch = false;
        location.href = location.pathname;
      },
    });
    if (res?.returned) continue;
    break;
  } else {
    // ---------- Local Mode ----------
    let game, resumeFrom = null;
    if (setup.continue) {
      try {
        const save = JSON.parse(localStorage.getItem(SAVE_KEY));
        game = GameState.deserialize(save.state);
        resumeFrom = save.nextPlayer ?? null;
        ui.toast(tr('main.saveRestoredSTurn', { v: game.players[resumeFrom]?.name ?? '?' }));
      } catch (e) {
        console.error('Corrupt save, starting new game', e);
        localStorage.removeItem(SAVE_KEY);
        game = null;
      }
    }
    if (!game) {
      const configs = setup.configs;
      const personas = cryptoShuffle(PERSONAS);
      let pi = 0;
      for (const c of configs) if (c.isAI) c.persona = personas[pi++ % personas.length].id;
      game = new GameState(configs, { mapId: setup.mapId, mode: setup.mode });
    }
    inActiveMatch = true;
    pushNav('local-game');
    perfOverlay.setContext({ inGame: true, online: false });
    soundManager.setBgmTrack('game');
    startLocalGame(game, resumeFrom);
    break;
  }
}

/** Local game bootstrap (new match / continue save) */
function startLocalGame(game, resumeFrom) {
  if (game.map?.currency) {
    setActiveCurrency(game.map.currency);
  }
  if (game.map && world.loadMap) {
    world.loadMap(game.map);
  }
  world.setLivingZonesVisible?.(!!game.mode?.enableLivingRent);
  world.setPlayerCount(game.players.length);
  for (const p of game.players) {
    if (!p.bankrupt) world.createToken(p.id, p.position ?? 0, p.tokenKind);
  }
  ui.enterGame();
  ui.applyGameMode(game.mode);

  const brain = new AIBrain(client, game);
  let match = null;
  const save = (nextPlayer) => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, at: Date.now(), nextPlayer, state: game.serialize() }));
    } catch { /* storage full or disabled */ }
  };
  const presenter = new BrowserPresenter(world, ui, game, {
    isLocal: (p) => !p.isAI,
    // Offline the person at the screen acts for whichever human seat is playing.
    dispatch: (action) => match.act(game.players[match.state.activeId], action),
    onTurnStart: (p) => save(p.id),
    onRoundEnd: () => { if (presenter.activeId >= 0) save(presenter.activeId); },
    onGameOver: () => {
      try { localStorage.removeItem(SAVE_KEY); } catch { /* */ }
      location.reload();
    },
  });
  match = createMatchAdapter({ game, brain, view: presenter, human: presenter });
  activeAdapter = presenter;
  presenter.update();
  presenter.bindHud();

  const saveAndReturnToMenu = () => {
    save(presenter.activeId >= 0 ? presenter.activeId : 0);
    inActiveMatch = false;
    registerBackHandler(null);
    location.reload();
  };

  registerBackHandler(async () => {
    if (ui.modalOpen) {
      const closeBtn = document.querySelector('#modal-box [data-close]');
      if (closeBtn) { closeBtn.click(); return; }
    }
    const ok = await ui.confirmAction(
      tr('ui.settings.confirmReturnOffline'),
      tr('ui.settings.returnToMenu'),
      tr('common.cancel'),
    );
    if (ok) saveAndReturnToMenu();
  });

  world.onPick((tileIdx, x, y) => ui.showTileInfo(tileIdx, game, x, y));

  document.getElementById('btn-settings').onclick = () => {
    ui.openSettings({
      client,
      inGame: true,
      isOnline: false,
      onReturnToMenu: saveAndReturnToMenu,
      onSave: () => {
        ui.chatAdd({
          sys: true,
          text: client.enabled
            ? tr('main.aiConnectedToDeepseek')
            : tr('main.aiUsingBuiltInStrategy'),
        });
      },
    });
  };

  addEventListener('keydown', (e) => {
    // Không bắt phím tắt khi đang gõ chat / tên người chơi
    if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (ui.pickOpen) return; // a picker overlay handles its own keys (Esc cancels)
    if (e.code === 'Escape' && ui.modalOpen) {
      // Đóng hộp thoại có nút đóng (không tự chọn thay người chơi ở hộp thoại bắt buộc)
      document.querySelector('#modal-box [data-close]')?.click();
      return;
    }
    if (e.code === 'Space' && !isOtherButton(e.target) && !document.getElementById('btn-roll').disabled && !ui.modalOpen) {
      e.preventDefault();
      document.getElementById('btn-roll').click();
    }
    if (e.code === 'KeyF') {
      const mode = world.cycleCameraMode();
      ui.setCameraLabel(mode);
    }
    if (e.code === 'KeyM') ui.toast(soundManager.toggle() ? tr('main.soundOn') : tr('main.soundOff'));
  });

  ui.onChatSend = (text) => {
    const me = game.alivePlayers().find(p => !p.isAI) || game.alivePlayers()[0];
    ui.chatAdd({ from: me.name, color: PLAYER_COLORS_CSS[me.id], text });
    const ais = game.alivePlayers().filter(p => p.isAI);
    if (!ais.length) { ui.chatAdd({ sys: true, text: tr('main.noAiOpponentsOnThe') }); return; }
    const target = ais.find(p => text.includes(p.name)) || ais[Math.floor(Math.random() * ais.length)];
    brain.chatReply(target, me.name, text).then(reply => {
      ui.chatAdd({ from: target.name, color: PLAYER_COLORS_CSS[target.id], text: reply });
    });
  };

  ui.log(
    resumeFrom != null
      ? tr('main.saveRestoredTurnResumingMatch', { gameTurn: game.turn })
      : tr('main.welcomeToTycoonEmpire3d'),
  );
  ui.chatAdd({
    sys: true,
    text: client.enabled
      ? tr('main.deepseekAiIsActiveChat')
      : tr('main.builtInAiActiveClick'),
  });

  const engine = new Engine(game, match);
  engine.run(resumeFrom).catch(err => {
    console.error('[engine]', err);
    ui.toast(tr('main.gameEngineError') + err.message, 6000);
  });

  window.__df = { game, world, engine, match, presenter, adapter: presenter, ui, client, brain };
}
