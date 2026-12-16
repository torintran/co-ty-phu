# Architecture

How the pieces fit together. For "which file do I open for feature X", see [docs/MODULES.md](docs/MODULES.md).

## Big picture

```mermaid
flowchart TB
  subgraph Browser
    main["src/main.js<br/>BrowserAdapter (offline game)"]
    online["src/net/online.js<br/>online client"]
    ui["src/ui/ — UI class + panels"]
    world["src/three/ — World class (3D)"]
  end
  subgraph Shared["Shared core (no DOM, runs in Node too)"]
    state["src/core/state.js — GameState + rules/*"]
    engine["src/core/engine.js — turn engine"]
    ai["src/llm/ — AIBrain (+ optional DeepSeek)"]
    data["src/data/, src/maps/ — tiles, cards, items, map packs"]
    i18n["src/i18n/ — locales/*.js + tr()"]
  end
  subgraph Server["server/ (Node, one port)"]
    http["static.mjs — dist/ + /health"]
    proto["protocol.mjs — WebSocket messages"]
    room["room.mjs — Room: match loop"]
  end
  main --> engine --> state --> data
  main --> ui & world
  online --> ui & world
  online <-->|"JSON over WebSocket"| proto --> room --> state
  room --> ai
  engine --> ai
```

## Two ways to play, one rules core

**Offline (single browser, humans + AIs on one screen).** `src/main.js` creates `GameState`, `World`, `UI`
and an `Engine`. The engine runs the game and never touches the DOM: every visible effect goes through an
*adapter* object (`BrowserAdapter` in `main.js`). The same `Engine` runs headless in `test/simulate.mjs`
with a `HeadlessAdapter` that decides for every player, which is how 300 games are checked in seconds.

Adapter contract used by `src/core/engine.js` (all methods may be async):

| Call | Purpose |
|---|---|
| `log(html, cls)`, `update()`, `phase(...)`, `onEvent(...)`, `pause(ms)` | log line, refresh views, phase banner, generic event, pacing |
| `animateDice`, `animateMove`, `animateTeleport` | 3D animations (World) |
| `waitRoll`, `waitEndTurn` | wait for the human to roll / end the turn (AI decides instantly) |
| `promptBuy`, `askAuction`, `promptJail`, `promptItemUse`, `promptBankPledge` | decisions (modal for humans, AIBrain for AIs) |
| `showCard`, `showHoloNotice`, `onItemCast` | card and item effects |
| `onRoundEnd`, `gameOver` | end of round / game |

**Online (2–8+ browsers).** The server is authoritative. `server/room.mjs` owns the `GameState` and drives
the exact same **`Engine.run()`** turn-by-turn loop via `makeNetAdapter(room)` — including roll-for-first-turn
(`_determineTurnOrder`), strict `activeSeat` turn locking, per-turn AFK countdown timers, auctions, custody,
and industry news. Because both Offline and Online share `Engine`, rule changes in `src/core/` automatically
apply identically to both modes. `test/net-sim.mjs` covers the full online turn-based path.

Message flow (all JSON, field `t` is the type):

- Client → server: lobby (`listRooms`, `create`, `join`, `setConfig`, `ready`, `setToken`, `setName`, `kick`,
  `addAI`, `removeAI`, `start`), in game (`firstTurnRoll`, `roll`, `op`, `resp`, `endTurn`, `trade`,
  `tradeResp`, `chat`, `ping`). Handled in `server/protocol.mjs` (enforcing `activeSeat === seat` for in-turn
  actions); in-turn `op`s in `server/ops.mjs`; trades in `server/trade.mjs`.
- Server → client: `begin`, `state` (full snapshot from `server/serialize.mjs` with `turnOrder`, `activeSeat`,
  `turnPhase`, `turnTimer`), `firstTurnStart`, `firstTurnRoll`, `firstTurnTie`, `firstTurnDone`, `turnStart`,
  `turnTimer`, `newRound`, `log`, `say`, `chat`, `dice`, `move`, `tele`, `card`, `itemCast`, `holoNotice`,
  `ask` (a prompt for the active seat), `wait`, `phase`, `tradeResult`, `marketRefresh`, `over`, `error`.
  Handled in the `switch` inside `startOnline()` in `src/net/online.js`, which rebuilds a read-only mirror
  `GameState` from each `state` snapshot (`revive`) and replays animations in order.

## Layer rules

See the table in [AGENTS.md](AGENTS.md). The one that matters most: **`src/core/` must not import the DOM,
three.js or `ws`**, because the simulation and the server import it in Node.

## The mixin pattern

The four biggest classes are assembled from feature files:

| Class | Main file (constructor + core) | Feature files |
|---|---|---|
| `GameState` | `src/core/state.js` | `src/core/rules/*.js` |
| `World` | `src/three/world.js` | `src/three/world/*.js` |
| `UI` | `src/ui/ui.js` | `src/ui/{startScreen,hud,pickers,chatLog,modal,prompts}.js`, `src/ui/panels/*.js` |
| `BrowserAdapter` | `src/main.js` | `src/adapter/*.js` |

Each feature file exports `class SomethingMixin { ...methods }`. The main file ends with
`applyMixins(Class, MixinA, MixinB, ...)` (`src/util/mixin.js`), which copies the methods (getters
included) onto the class prototype and throws if two files define the same name. Public imports did not
change: other code still imports `World` from `src/three/world.js`, `GameState` from `src/core/state.js`, etc.

Shared non-method helpers sit next to the mixins: `src/three/world/{layout,materials,canvas,tileArt,
buildings,diceFaces}.js`, `src/core/rules/shared.js`, `src/ui/helpers.js`.

## Text and languages

Text lives in `src/i18n/locales/<code>.js` (one file per language, Vietnamese is the default and the
reference). Code calls `tr('key', vars)` / `trList('key')` from `src/i18n/index.js`; map and card data expose
text through getters (`bi(key)`, `makeCard(() => tr(...))`), so switching language mid-game re-renders
everything. Details and how to add a language: [docs/I18N.md](docs/I18N.md).

## Assets

`public/textures/` holds the baked textures (PBR materials, tile art, card art, HUD art). 3D models are
loaded with `src/three/assetLoader.js` (`loadNormalizedGLB`: caches, scales to a target height, and falls
back silently to the procedural mesh when a file is missing).

## Deployment

`Dockerfile` builds `dist/` and runs `node server/server.mjs` on port 8081 (HTTP + WebSocket on one
port, health check at `/health`). Kubernetes manifests are in `k8s/`, guide in `docs/DEPLOY-K8S.md`.
