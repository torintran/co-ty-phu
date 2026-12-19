# Architecture

How the pieces fit together. For "which file do I open for feature X", see [docs/MODULES.md](docs/MODULES.md).

## Big picture

```mermaid
flowchart TB
  subgraph Shared["Shared by both modes (no DOM in core/match; runs in Node too)"]
    engine["src/core/engine.js — turn engine"]
    state["src/core/state.js + rules/* — GameState"]
    actions["src/core/actions.js — every player action"]
    match["src/match/matchAdapter.js — the adapter the engine talks to"]
    ai["src/match/aiSeat.js + src/llm/ — the AI"]
  end
  subgraph Browser
    presenter["src/adapter/presenter.js — BrowserPresenter (screen + prompts)"]
    ui["src/ui/ — UI panels"]
    world["src/three/ — World (3D)"]
    main["src/main.js — offline bootstrap"]
    online["src/net/online.js — online client"]
  end
  subgraph Server["server/ (Node, one port)"]
    room["room.mjs — net view + net input"]
    proto["protocol.mjs / ops.mjs"]
  end
  engine --> match
  match --> ai
  match --> actions --> state
  engine --> state
  main -- "offline: view + input" --> presenter
  presenter --> ui & world
  room -- "online: view + input" --> match
  room <-->|"JSON over WebSocket: state, fx, ask, op"| online --> presenter
```

## One game, two transports

The `Engine` never touches the DOM or the network. It calls one adapter, `createMatchAdapter()` in
`src/match/matchAdapter.js`, in both modes. The match adapter:

- sends **decisions** (`waitRoll`, `waitEndTurn`, `promptBuy`, `promptJail`, `promptItemUse`,
  `promptBankPledge`, `askAuction`, plus `consent` for deals between players) to the computer
  (`src/match/aiSeat.js`) or to a person (`human.decide(kind, player, args)`);
- runs **player actions** (`match.act(player, { op, ... })`): checks it is that player's turn and phase, asks
  the other player's consent where needed, applies `performAction()` from `src/core/actions.js`, and shows the
  result with `view.presentAction()`;
- keeps the **calendar** (a round = a day; the stock market is closed at weekends);
- forwards **everything else** (log, dice, moves, cards, banners …) to `view` unchanged.

What changes between modes is only `view` and `human`:

| | `view` (presentation) | `human` (a person's decisions) | player actions from panels |
|---|---|---|---|
| Offline (`src/main.js`) | `BrowserPresenter` | `BrowserPresenter` (modal on this screen) | `match.act` directly |
| Online (`server/room.mjs`) | `makeNetView`: each call → `{t:'fx'}` to every browser, which calls the same method on its `BrowserPresenter`; the server waits as long as the animation (`PACE`) | `makeNetHuman`: `{t:'ask'}` to that player's browser, answered by the same `BrowserPresenter` method | browser sends `{t:'op', action}` → `server/ops.mjs` → `match.act` → `{t:'opResult'}` |

Because of this, a rule, an action, an AI change or a new presentation hook is written once and works in both
modes. `test/match.mjs` runs the engine through the match adapter headless; `test/simulate.mjs` stress-tests
the rules with a minimal adapter; `test/net-sim.mjs` runs a real server with WebSocket clients.

### Online messages (all JSON, field `t` is the type)

- Client → server: lobby (`listRooms`, `create`, `join`, `setConfig`, `ready`, `setToken`, `setName`, `kick`,
  `addAI`, `removeAI`, `start`), in game `resp` (answer to an `ask`), `op` (`{ id, action }`), `chat`, `ping`.
- Server → client: `begin`, `state` (snapshot from `GameState.netSnapshot()`, applied in place on the browser's
  mirror with `GameState.applySnapshot()`), `fx` (`{ m, a }`: a presentation call, arguments encoded by
  `src/match/wire.js`), `log`, `say`, `ask` (`{ reqId, kind, a }`), `askDone` (the server stopped waiting),
  `wait` (another player is deciding), `turnTimer`, `opResult`, `chat`, `error`.

The server is authoritative: the browser never changes game state itself; it shows snapshots and sends
decisions and actions.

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
| `BrowserPresenter` | `src/adapter/presenter.js` | `src/adapter/cardPlay.js` |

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
