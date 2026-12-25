# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An Electron desktop overlay for Path of Exile 2. It polls the clipboard, and when it detects PoE2 item text (`Item Class: ...`, copied via in-game Ctrl+C), it parses the item, has an AI judge it against the user's imported build, and pops up a transparent, always-on-top tooltip near the cursor with buy/replace advice. No memory reading, OCR, or input automation — clipboard text only.

## Commands

```bash
npm run setup          # first-time: install deps + syntax check (safe to re-run)
npm start               # launch the Electron app from source
npm run check            # node --check syntax validation across core src/*.js files
npm test                 # check + every test:* suite below
npm run test:parser
npm run test:pob-code
npm run test:mobalytics
npm run test:monk
npm run test:ai-judge
npm run test:clipboard
npm run fetch-mods       # refreshes PoE2DB modifier data — review the diff carefully
npm run build-win        # electron-builder → dist/ (also build-mac, build-linux)
```

There is no linter/formatter configured — run `npm run check` before committing instead. Tests are standalone Node scripts in `scripts/test-*.js` (not a test framework); each exits nonzero on failure. To run just one, execute it directly: `node scripts/test-parser.js`. Add new regression cases near the feature they cover, with descriptive names (e.g. `Rare belt (no Item Class)`).

Node.js 18+ required; CI builds releases with Node 20.

## Architecture

**Process split (Electron):**
- `src/main.js` — main process. Owns all windows, the system tray, the clipboard-polling watcher (`CLIPBOARD_POLL_MS`, default 400ms), the global hotkey (`Ctrl+Shift+G` manual trigger), and every `ipcMain` handler: session persistence, pobb.in/Mobalytics import, poe.ninja price fetch, PoE2 trade API search, and the AI requests (`ai:judge`, `ai:plan`). This is the largest file and the integration point for anything touching the OS, network, or filesystem.
- `src/preload.js` — the *only* bridge between renderer and main. Exposes a narrow `window.poe2Coach.*` API via `contextBridge`. Renderers (`overlay.html`, `settings.html`) must never `require()` Electron/Node directly — always go through `poe2Coach`.
- `src/overlay-renderer.js` — renders the popup tooltip: item vs. equipped-gear comparison, stat deltas, computed swap facts, and the AI verdict.
- `src/app.js` — the settings/build-import UI logic : profile editing, `.build` file import, Mobalytics/PoB import UI, AI Coach settings.

**Domain modules (pure, DOM-independent, safe to `require()` from Node tests):**
- `src/parser.js` — parses raw PoE2 clipboard item text into a structured item object (item class, rarity, requirements, properties, mods, socket bonuses). This is the entry point for any change to item-text recognition.
- `src/ai-judge.js` — the recommendation system. **Code states facts, the AI decides, code checks the answer.** Builds the evidence for an item or the whole character, holds the prompts and answer schemas, and drops claims that are not in the evidence. Do not add scores, weights or per-build rules here or in the renderers; if advice is wrong, give the AI better facts. Player data, guide and user preferences stay separate fields in the evidence.
- `src/ai-providers.js` — sends a question to Gemini, OpenAI or Claude with an enforced JSON schema. Knows nothing about the game.
- `src/coach-data.js` — reads the saved session into character, guide and item facts. Shared by `ai-judge.js` and the MCP server.
- `src/guide-progress.js` — literal comparison with the guide stage, and weapon DPS.
- `src/pob-code.js` — detects/decodes Path of Building export codes and pobb.in URLs (base64 + zlib/gzip inflate of the XML payload).
- `src/poe2-mod-data.js` — static PoE2 modifier reference data, refreshed via `npm run fetch-mods` (scrapes PoE2DB — review before committing).

**Data flow for the core loop:** clipboard text → `main.js` watcher → IPC `item:detected` → `overlay-renderer.js` parses and shows the item → IPC `ai:judge` → `ai-judge.js` builds evidence from the saved session → provider → checked verdict and facts → overlay. Answers are cached in memory by question and model, and a newer item cancels the previous overlay request. The settings page uses `ai:judge` for Compare Items and `ai:plan` for the health report. Without a key, or with `autoJudge` off, only the facts are shown.

**Session/profile persistence:** `saveSession`/`loadSession` in `main.js` read/write a JSON profile in Electron `userData` (build stages, imported `.build` files, Mobalytics/PoB data, player level/attributes). AI settings (`ai-settings.json`, including API keys) are stored separately in `userData` and are never written into session exports or `.build` files — preserve that separation in any change touching settings persistence.

## Conventions

Plain CommonJS JavaScript, no bundler/TypeScript. Two-space indent, double-quoted strings, semicolons, `const`/`let`. `camelCase` for variables/functions, `UPPER_SNAKE_CASE` for constants, kebab-case filenames (e.g. `guide-progress.js`). Keep main-process, preload, and renderer responsibilities separate — don't reach across the `contextBridge` boundary.

Never commit `.env`, `session.json`, `ai-settings.json`, or `dist/`. Do not paste real API keys into source, `.build` files, or exported reports — `SECURITY.md` and `AGENTS.md` cover the full policy.

Commit subjects: short, imperative, optionally Conventional-Commit-prefixed (`feat:`, `ci:`), referencing an issue/PR number when relevant. PRs should describe user-visible behavior, list verification commands run, and include screenshots for overlay/settings UI changes.
