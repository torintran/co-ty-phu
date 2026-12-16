# AGENTS.md — start here (for AI assistants and new contributors)

Cờ Tỷ Phú 3D is a browser Monopoly-style game: three.js 0.182 + Vite 7 on the client, a Node WebSocket
server (`ws`) for online play, and one shared, DOM-free rules core used by both.

**Read only what your change needs.** Use the feature map in [`docs/MODULES.md`](docs/MODULES.md) to find
the 1–3 files for a feature, and [`ARCHITECTURE.md`](ARCHITECTURE.md) for how the layers talk to each other.
No file in `src/` or `server/` is meant to need reading in full before changing another one.

## Layers (dependencies only point downwards)

| Layer | Folder | Knows about | Never imports |
|---|---|---|---|
| Data | `src/data/`, `src/maps/` | i18n | anything else |
| Rules core | `src/core/` | data, maps, i18n | DOM, three.js, `ws` |
| AI | `src/llm/` | core | DOM, three.js |
| 3D view | `src/three/` | data, i18n, `audio.js`, and `ui/handUI.js` + `ui/chromaKey.js` (hand cards, jail art) | core rules, DOM panels |
| DOM UI | `src/ui/` | data, maps, three (via `World`), i18n; reads the `GameState` object it is given | `ws` |
| Offline game | `src/main.js`, `src/adapter/` | everything client-side | `ws` |
| Online client | `src/net/online.js` | client-side modules | — |
| Server | `server/*.mjs` | core, llm, maps, i18n | DOM, three.js |

## Big classes are split with mixins

`World` (3D), `UI` (DOM), `GameState` (rules) and `BrowserAdapter` (offline game) keep only their constructor
and a few core methods in their main file. Every other method lives in a feature file that exports a plain
class, and the main file copies those methods in with `applyMixins()` from `src/util/mixin.js`.

- Inside a mixin, `this` is the full object, so methods can call each other across files.
- A method name may exist in only one mixin; `applyMixins` throws at load time on a duplicate.
- To add a feature: create `src/ui/panels/<name>.js` (or the matching folder), export `class XMixin`, and
  add it to the `applyMixins(...)` line at the bottom of the main file.
- `static` methods are not copied, so keep them in the main class file.

## Commands

```bash
npm ci                 # install
npm run dev            # Vite dev server (offline game in the browser)
npm run build          # production bundle → dist/
npm run server         # online server on :8081 (serves dist/ + WebSocket)
npm run test:rules     # rule regression tests (fast, no browser)
npm run test:i18n      # every language has every key, same placeholders
npm run sim            # 300 headless games, checks invariants (no browser)
npm run net-sim        # real server + 2 WebSocket clients + 2 AIs
npm run smoke          # browser smoke test (needs Playwright + Chromium)
```

Before you push: `npm run build && npm run test:rules && npm run test:i18n && npm run sim && npm run net-sim`.

## Conventions

- Player-visible text is never hard-coded: add a key to every file in `src/i18n/locales/` and call
  `tr('key', vars)`. See [docs/I18N.md](docs/I18N.md) (adding a language = adding one file).
- Money is stored in internal units; convert with `ttc()` and show with `formatMoney()` (`src/data/currency.js`).
- Rules live in `src/core/` and must stay runnable in Node (the simulation and the server both use them).
  Presentation goes through the adapter (see ARCHITECTURE.md), never directly from the rules.
- Map content is data: a new country is one file in `src/maps/world/` plus one `registerMap` line.
- 3D assets in `public/` must have a licence that allows redistribution; record each one in
  `public/CREDITS.md` (when present) and `NOTICE`.
- Commits use conventional-commit style (`feat:`, `fix:`, `refactor:`, `docs:`).
