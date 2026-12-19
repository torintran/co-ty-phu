# Feature → file map

Find the feature, open only the files in its row. Line counts and the full method list of every file are
in [SYMBOLS.md](SYMBOLS.md) (regenerate with `npm run docs:symbols`). Layer rules: [../AGENTS.md](../AGENTS.md).
How the parts talk: [../ARCHITECTURE.md](../ARCHITECTURE.md).

## Rules and game flow

Both modes run the same code for everything in this table. The only mode-specific parts are the screen
(offline: the presenter calls the UI directly; online: the server sends presentation calls to the same
presenter in each browser) and who answers a person's prompt (a modal on this screen, or that player's browser).

| Feature | Rules (shared) | Player actions / AI (shared) | Screen (shared presenter) | Test |
|---|---|---|---|---|
| Turn order, first-turn roll, rolling, GO salary, doubles | `src/core/state.js`, `src/core/rng.js`, `src/core/engine.js` | `src/match/matchAdapter.js` (decisions), `src/match/aiSeat.js` | `src/adapter/presenter.js` (`waitRoll`, `onTurnOrder*`) | `test/simulate.mjs`, `test/match.mjs`, `test/net-sim.mjs` |
| Landing on a tile, rent | `src/core/rules/property.js`, `engine.js` (`_resolveLanding`) | — | `presenter.js` | `test/rules.mjs` |
| Buying, building, mortgage | `src/core/rules/property.js` | `src/core/actions.js` (`build`, `sellHouse`, `mortgage`) | `src/ui/prompts.js`, `src/ui/panels/build.js`, `panels/bank.js` | `test/match.mjs` |
| Auctions | `engine.js` (`_runAuction`) | `matchAdapter.js` (`askAuction`) | `ui/prompts.js` (`promptAuction`) | `test/simulate.mjs` |
| Jail | `src/core/state.js` (`sendToJail`), `engine.js` (`_handleJail`) | `aiSeat.js` (`promptJail`) | `ui/prompts.js` | `test/rules.mjs` |
| Chance / Risk cards | data: `src/data/cards.js`, map packs; `engine.js` (`_applyCard`) | — | `presenter.js` (`showCard`) | `test/rules.mjs` |
| Item (hand) cards | data: `ITEMS` in `src/data/tiles.js`; rules: `src/core/rules/items.js` | `src/core/actions.js` (`playCard`), AI targets in `aiSeat.js` (`resolveAiAction`) | target pickers: `src/adapter/cardPlay.js`; `src/ui/handUI.js` | `test/rules.mjs`, `test/visual-cards.mjs` |
| Industry cycles, news | `src/core/rules/industry.js` | `actions.js` (`playCard` intel) | `presenter.js` | `test/simulate.mjs` |
| Stock market | `src/core/rules/stocks.js` | `actions.js` (`buyStock`, `sellStock`, `openShort`, `coverShort`) | `src/ui/stockMarket.js`, `src/ui/panels/markets.js` | `test/match.mjs` |
| Equity investment, private share sale | `src/core/rules/company.js` | `actions.js` (`invest`, `privatePlacement`; the other human agrees via `consent`) | `src/ui/investMarket.js`, `panels/company.js` | `test/rules.mjs` |
| Companies, IPO, dividends | `src/core/rules/company.js` | `actions.js` (`foundCompany`, `upgradeCompany`, `ipo`, `pledge`, `unpledge`) | `src/ui/panels/company.js` | `test/match.mjs` |
| Bank loans, pledges | `src/core/rules/bank.js`, `engine.js` (`_endTurnWithBank`) | `actions.js` (`borrow`, `repay`) | `src/ui/panels/bank.js` | `test/rules.mjs` |
| Black market, paid draws | `src/core/rules/items.js` | `actions.js` (`listHandCard`, `listPending`, `buyCard`, `unlistCard`, `draw`) | `src/ui/panels/blackMarket.js` | `test/rules.mjs` |
| Living costs, stamina | `src/core/rules/living.js`, constants in `src/data/tiles.js` | — | `presenter.js` (rent meter), `ui/hud.js` (stamina bars) | `test/simulate.mjs` |
| AI decisions | `src/llm/ai.js` (`AIBrain`), `src/llm/deepseek.js` | `src/match/aiSeat.js` (same AI offline and online) | `presenter.js` (`botThinking`, `say`) | `test/match.mjs` |
| Calendar, weekend market close | `src/core/gameClock.js`, `rules/industry.js` (`syncCalendar`) | `matchAdapter.js` (`phase('roundEnd')`) | `ui/hud.js` (`bindGameClock`) | `test/rules.mjs` |
| Save / continue (offline) | `GameState.serialize/deserialize` in `state.js` | — | `src/main.js` (`SAVE_KEY`) | `test/saveload.mjs` |
| Trading land between players | `src/core/state.js` (`canTrade`, `executeTrade`) | `server/trade.mjs` (no screen offers it at the moment) | — | — |
| Money units and currency | `src/data/currency.js` | — | — | — |

## Maps, modes, text

| Feature | Files |
|---|---|
| Map packs (Vietnam, Japan, Europe, Business) | `src/maps/vietnam.js`, `src/maps/world/*.js`, `src/maps/classic-biz.js`, registered in `src/maps/registry.js`, schema in `src/maps/schema.js` |
| Game modes (Party / Tycoon) | `GAME_MODES` in `src/maps/schema.js`, read via `getGameMode()` in `registry.js` |
| Default 40-tile board, constants | `src/data/tiles.js` |
| Languages | text: `src/i18n/locales/<code>.js`; engine: `src/i18n/index.js`; static HTML labels use `data-i18n` in `index.html`; guide: [I18N.md](I18N.md); check: `test/i18n.mjs` |

## 3D view (`World`, `src/three/`)

| Feature | Files |
|---|---|
| Renderer, scene, resize, loading a map, language refresh | `src/three/world.js` |
| Board tiles, owner plates, houses | `src/three/world/board.js`, `layout.js` (positions) |
| Tile card face (band, icon, name, price; drawn on a canvas, no image files) | `src/three/world/tileArt.js` (`makeTileTopTexture`, `TILE_LAYOUT`, `TILE_TYPE_HEX`) |
| 3D props on special tiles (GO, jail, chance, tax, stations, utilities...) | `src/three/world/tileProps.js` (`buildTileProp`), placed by `_placeTileProp` in `board.js` |
| Building meshes per level | `src/three/world/buildings.js` |
| Player tokens and movement | `src/three/world/tokens.js` (placement, moves, animation), `src/three/world/tokenModels.js` (pedestal, procedural pieces, `TOKEN_GLB` table), `src/three/assetLoader.js` |
| Dice | `src/three/world/dice.js`, `diceFaces.js` |
| Camera modes, walk/look | `src/three/world/camera.js` |
| Company HQ and logos | `src/three/world/company.js` |
| Jail effects | `src/three/world/jail.js` |
| Living districts | `src/three/world/livingZones.js` |
| Floating chat text | `src/three/world/danmaku.js` |
| Textures, materials, preloading | `src/three/world/materials.js`, files in `public/textures/` |
| Player colours, token names | `src/three/world/layout.js` |

## DOM UI (`UI`, `src/ui/`)

| Feature | Files |
|---|---|
| Start screen (map, mode, players, online) | `src/ui/startScreen.js` |
| HUD: players, money, turn, buttons, card bar, timer | `src/ui/hud.js` |
| Buy / auction / jail / item / card prompts | `src/ui/prompts.js` |
| Choose a player, tile, industry, number, dice face | `src/ui/pickers.js` |
| Modal dialogs, confirm, game over | `src/ui/modal.js` |
| Game log and chat | `src/ui/chatLog.js` |
| Panels: bank, build, company, settings, black market | `src/ui/panels/*.js` |
| Settings store (sound, graphics, display, profile) | `src/settings/store.js` |
| FPS / Ping overlay & reusable character picker | `src/ui/perfOverlay.js`, `src/ui/tokenPicker.js` |
| Hand cards (CSS fan) | `src/ui/handUI.js` |
| Styles | `src/style.css` |

## Online

| Feature | Files |
|---|---|
| Client: lobby, connect | `src/net/lobby.js` (`connectAndLobby`) |
| Client: match (snapshot → mirror, `fx` → presenter, `ask` → prompt, reconnect) | `src/net/online.js` (`startOnline`) |
| Engine calls over the wire (players and Maps as ids) | `src/match/wire.js` |
| Server entry (HTTP + WebSocket on one port) | `server/server.mjs`, `server/static.mjs`, `server/config.mjs` |
| Lobby and message handling | `server/protocol.mjs`, `server/rooms.mjs` |
| Match loop: network view (`fx`, pacing) and network input (`ask`) for the shared match adapter | `server/room.mjs` (`makeNetView`, `makeNetHuman`) |
| Player actions sent by a browser | `server/ops.mjs` → `match.act` → `src/core/actions.js` |
| State snapshot sent to clients | `server/serialize.mjs` (`GameState.netSnapshot`), applied by `GameState.applySnapshot` |

## Recipes

- **Add a country map:** copy `src/maps/world/japan.js` to a new file, change ids, names, prices and
  currency, then add one `registerMap(...)` line in `src/maps/registry.js`. `validateMapPack` checks the 40
  tiles and group references at start-up. Run `npm run sim`.
- **Add a UI panel:** create `src/ui/panels/<name>.js` exporting `class <Name>PanelMixin`, add it to the
  `applyMixins(UI, ...)` line at the end of `src/ui/ui.js`, add a button in `index.html` / `ui/hud.js`.
- **Add an item card:** add an entry to `ITEMS` (and `ITEM_DRAW_WEIGHTS`) in `src/data/tiles.js`, its
  effect in `src/core/rules/items.js`, a `case` in `playCard` in `src/core/actions.js`, its target picker in
  `src/adapter/cardPlay.js` (if it needs one) and the AI's target choice in `src/match/aiSeat.js`. Offline,
  online and the AI then all use it.
- **Add a player action (a new button):** add a `case` to `performAction` in `src/core/actions.js`, and call
  `this.act({ op: '<name>', ... })` from the panel. Nothing else: offline runs it locally, online sends it to
  the server, which runs the same function.
- **Add something the engine shows (a banner, an animation):** call `this.a.<name>(...)` in the engine and add
  a method `<name>` to `src/adapter/presenter.js`. The match adapter forwards unknown calls to the presenter,
  and the server forwards them to every browser, so it works online with no protocol change. If the server
  should wait for it, add its duration to `PACE` in `server/room.mjs`.
- **Change a landing or card rule:** change it in `src/core/engine.js` (shared by both offline and online via
  `Engine.run()`), then run `npm run test:rules && npm run sim && npm run net-sim`.
- **Add or swap a 3D token model:** put a `.glb` in `public/models/tokens/`, add a row for its kind
  (0..7, order in `BUILDERS`) to `TOKEN_GLB` in `src/three/world/tokenModels.js` (fit, size, idle/move
  clip names), and record its source and licence in `public/CREDITS.md` and `NOTICE`. Without a GLB the
  procedural piece is used.
- **Change how a tile card looks:** edit `makeTileTopTexture` in `src/three/world/tileArt.js`; positions
  of icon, name and price are in `TILE_LAYOUT` (props use `iconY` too). Check with English and
  Vietnamese names, since long names switch to two lines.
- **Add a 3D prop for a tile type:** write a builder in `src/three/world/tileProps.js` (prop stands on
  y = 0, faces +Z, about 0.5 wide) and add its case to `buildTileProp`. Parts are merged per material
  by `bakeProp`, so use as many small meshes as you like.
