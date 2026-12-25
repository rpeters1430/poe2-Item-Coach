# PoE2 Gear Coach — Overlay

A transparent, always-on-top overlay for Path of Exile 2 that watches your clipboard and pops up a gear evaluation whenever you press **Ctrl+C** on an item in-game.

## How it works

PoE2 already copies item text to your clipboard when you press Ctrl+C on a hovered tooltip. This app watches the clipboard 400ms at a time. When it sees text that looks like a PoE2 item (`Item Class: …`), an AI judges it against your character, equipped gear and guide, and a popup near your cursor tells you what to do with it.

```
You hover item in PoE2
  → Press Ctrl+C (game copies item text)
    → Overlay detects new clipboard text
      → Popup appears near cursor with the computed changes
        → AI verdict fills in: equip, sidegrade, keep, save for later or skip
          → Press Esc or click ✕ to dismiss
```

Lower-risk approach: no game memory reading, no OCR, no input automation, and no game-file modification. It only reacts to clipboard item text that you copy yourself. Use at your own discretion.

## Side-by-Side Equipped Comparison

When comparing a copied item, the overlay automatically expands into a side-by-side view (when you have your current gear saved). It displays:
1. The **Equipped Item** on the left.
2. The **Copied Item** in the middle.
3. The **Evaluation & Stat Deltas** on the right, showing exactly what you gain or lose between the two items (`+` / `-` stat deltas), next to the AI's verdict.

![Item Comparison Tooltip](docs/item_comparison.jpg)

---

## Quick start

> [!WARNING]
> **Windows SmartScreen warning?**  
> Click "More info" → "Run anyway". This happens because the installer is not yet code-signed.  
> The app only reads your clipboard — it does not write files outside its own userData folder.

There are two ways to get this running on a machine — pick whichever fits:

### Option A — Just run the app (no Node.js, no git, no repo)

Grab the latest installer from the repo's **[Releases](../../releases)** page and run it:

- `PoE2 Gear Coach Setup <version>.exe` — installs normally, adds a Start Menu entry.
- `PoE2 Gear Coach <version>.exe` — portable, no install; just run it from anywhere (e.g. a USB drive).

That's it — skip to [First-time setup](#first-time-setup) below. Use this option on any machine where you only want to *use* the tool, not develop it.

### Option B — Run from source (for development)

**Prerequisite:** Node.js 18+ — https://nodejs.org

```bash
# 1. One-time setup (installs deps, approves install scripts, verifies syntax)
npm run setup

# 2. Launch the overlay
npm start
```

`npm run setup` is safe to re-run any time — it's the single command to bring a fresh clone up to a working `npm start`. If you'd rather run the steps yourself (or `npm run setup` isn't available yet on a very old clone), see [UPDATE.md](file:///C:/Users/James/Desktop/poe2-Item-Coach/UPDATE.md).

The app starts in the system tray. A tray icon appears (bottom-right on Windows).

### Linux (Steam / Proton)

Tested on Fedora 45 with KDE Plasma on Wayland. Run from source as above, or build an AppImage with `npm run build-linux`.

1. Install the clipboard helper if you don't have it: `sudo dnf install wl-clipboard`. A native Wayland game's clipboard is invisible to the overlay without it.
2. Start the overlay with `npm start`, then start PoE2 from Steam. The order doesn't matter, and PoE2 needs no extra launch options.
3. Open settings by right-clicking the tray icon, or by running `npm start` a second time.

On Wayland the popup opens on the left of the screen, because the overlay can't see the cursor over a native Wayland game. Use **Overlay position** in the tray menu to move it. "Near cursor" works if the game runs through XWayland.

If PoE2 runs with `PROTON_ENABLE_WAYLAND=1` (often set for HDR), `Esc` and `Ctrl+Shift+G` may not reach the overlay while the game has focus. Click ✕ to close it, or bind these commands in System Settings → Keyboard → Shortcuts:

```bash
npm --prefix /path/to/poe2-Item-Coach start -- --hide   # close the popup
npm --prefix /path/to/poe2-Item-Coach start -- --show   # show it for the current clipboard item
```

**Getting a build code on Linux:** Path of Building for PoE2 runs through the community Flatpak `flatpak install flathub community.pathofbuilding.PathOfBuilding`. Open "Path of Building PoE 2", import your character under Import/Export Build, generate a code, and paste it into Settings → pobb.in / PoB.

gamescope isn't supported: it runs the game in its own nested display, which the overlay can't draw over.

### Create a GitHub repo from this zip

After extracting the zip:

```bash
cd poe2-Item-Coach
git init
git add .
git commit -m "Initial PoE2 Gear Coach overlay"
git branch -M main
git remote add origin <your-github-repo-url>
git push -u origin main
```

Do not commit real API keys. Use the Settings screen to save keys locally on each computer.

### First-time setup

1. **Double-click the tray icon** (or right-click → "Settings / Build Import").
2. Import your `.build` files and a Mobalytics guide URL/text so creator instructions and progression stages are preserved.
3. Set your **Player level**, **Str/Dex/Int**.
4. Select the right **Build stage** for where you are in the game.
5. Paste your current gear set in the Build Health Report section if you want copied items compared against what you are wearing.
6. Click **💾 Save to Overlay**.
7. Close the settings window.

Now go play. Press **Ctrl+C** on any item in PoE2 — the overlay pops up.

---

## Hotkeys

| Key | Action |
|-----|--------|
| `Ctrl+C` in-game | Auto-triggers overlay on any PoE2 item |
| `Ctrl+Shift+G` | Manual trigger — re-evaluate current clipboard |
| `Esc` | Dismiss the overlay |

---

## Building a distributable .exe / .dmg

```bash
# Windows
npm run build-win

# macOS
npm run build-mac

# Linux
npm run build-linux
```

Output goes to `dist/`. You can share the installer with friends.

---

## Project layout

```
poe2-Item-Coach/
├── package.json              ← Electron + electron-builder config
├── .gitignore                ← Keeps node_modules, dist, and secrets out of git
├── .env.example              ← Example only; do not commit real keys
├── SECURITY.md               ← Security notes and sharing guidance
├── CHANGELOG.md              ← Version notes
└── src/
    ├── main.js               ← Main process: clipboard watcher, windows, tray
    ├── preload.js            ← Secure IPC bridge (contextBridge)
    ├── overlay.html          ← Transparent popup shown in-game
    ├── overlay-renderer.js   ← Popup: shows the facts and the AI's verdict
    ├── ai-judge.js           ← What the AI is told, and how its answer is checked
    ├── ai-providers.js       ← Gemini, OpenAI and Claude requests
    ├── settings.html         ← Full settings / build import UI
    ├── app.js                ← Original browser app logic (unchanged)
    ├── styles.css            ← Original browser app styles (unchanged)
    ├── assets/
    │   ├── tray-icon.png     ← Tray icon
│   └── icon.ico          ← Windows installer icon
    └── sample-builds/        ← Ice Shot Deadeye sample .build files
```

---

## Tuning the clipboard poll rate

In `src/main.js`, change `CLIPBOARD_POLL_MS`:

```js
const CLIPBOARD_POLL_MS = 400; // ms — lower = more responsive, higher = less CPU
```

200ms is about as low as you'd want; 600ms is fine if you want to be gentle on CPU.

---

## Notes on GGG ToS

This tool **only reads the clipboard** after you copy an item yourself. It does not read game memory, inject into the process, automate clicks/keypresses, or modify game files. That is intentionally a lower-risk design, but no third-party tool can honestly promise zero policy risk. Use at your own discretion.

### Client Language Support

Please note that this tool currently **only supports the English Path of Exile 2 client**. The item parser and detection logic key off English headers (such as `Item Class:`, `Armour:`, `Requires:`, etc.). Non-English clients will not trigger the overlay.

---

## What's next

- [x] Add a tray icon image (`src/assets/tray-icon.png`)
- [ ] Auto-detect which character slot you have open based on the item text
- [x] Compare copied items against saved equipped gear by slot
- [x] Add **Set as equipped** from the overlay for fast gear replacement
- [ ] Direct `.build` zip import without manual extraction
- [ ] PoB/PoB2 pastebin import
- [x] AI recommendations using Gemini, OpenAI or Claude
- [x] Repo-ready GitHub files and basic syntax check

---

## AI Coach

The AI makes every recommendation: what to do with a copied item, and the whole health report (the state of your build, whether each equipped item should stay equipped, and what to do next). There are no fixed point tables.

- **The app computes facts**: weapon damage per second, what each possible swap does to your resistances, life and attributes, unmet requirements, and differences from your guide.
- **The AI decides** from those facts and your data: skills, supports, passives, stats, all equipped items, the guide stage and your preferences.
- **The app checks the answer**: a gain or loss that is not in your data is hidden, and an item you cannot wear is never shown as "Equip".

Without an API key you still see the facts, but no verdict. Better data gives better advice, so import your character and, if you follow one, your guide.

**Cost:** each new item you copy is one request on your API account. The same item is not asked twice while nothing has changed. To ask only when you press **Ask AI**, turn off "Judge every item I copy".

**Privacy:** your character, gear, guide notes and the copied item are sent to the provider you choose.

Supported providers: Gemini, OpenAI and Claude.

Setup:

1. Open **Settings / Build Import**.
2. Open the **AI Coach** tab.
3. Enable AI Coach.
4. Choose provider and model.
5. Paste your API key.
6. Click **Save AI settings** or **Test connection**.

Security notes:

- API keys are stored locally in Electron `userData` as `ai-settings.json`.
- API keys are not written to exported health reports.
- API keys are not included in `.build` files or saved gear text.
- Leave the API key field blank to keep an existing saved key.
- Use **Clear saved API key** to remove it.

### Use your own AI CLI

Claude Code, Antigravity (`agy`), Codex and other MCP clients can read your build and give advice, using the account you already have with them.

1. Open **Settings → AI Coach → Use your own AI CLI** and copy the command for your CLI.
2. Run it once in a terminal.
3. Start the CLI and ask, for example, "What should I upgrade next?" or, after copying an item in game, "Is this item good for me?"

Claude Code also gets the commands `/mcp__poe2-coach__coach` and `/mcp__poe2-coach__check-item`.

| Tool | What the AI can read |
|---|---|
| `get_character` | Level, stats, guide and data warnings |
| `get_guide_progress` | Gear, skills, supports and passives compared with the guide stage |
| `get_equipped_items` | Full text of your equipped items |
| `get_guide_stage` | What the guide wants at the current, next or a named stage |
| `check_item` | An item (by default the last one you copied) against the guide and your equipped item |

The connection is read-only and opens no network port. It reads `session.json` and `last-item.json`, never `ai-settings.json`. What the CLI reads is sent to that CLI's AI provider. The app does not have to be open, except to record newly copied items. Advice is as current as your last character import.

If you move or update the app, remove the old connection first (for example `claude mcp remove poe2-coach --scope user`), then run the new command.

From a source checkout, `node src/mcp-server.js` starts the server directly.

## Development Notes

When working with this repository, keep these files out of git:

```bash
node_modules/
dist/
.env
ai-settings.json
session.json
last-item.json
```

To run a basic syntax check:

```bash
npm run check
```

## AI Model Defaults

AI Coach uses provider-specific model presets so you do not have to type model IDs manually.

Default presets:
- Gemini: `gemini-3.8-flash`
- OpenAI: `gpt-6.1-terra`
- Claude: `claude-haiku-5-5`

Saved settings that still use an older default model move to its replacement.

The settings screen also keeps a Custom model option for accounts/endpoints that support a different exact model ID. API keys remain stored locally in Electron `userData` and are not written into project files or exported reports. If a chosen model ID is not available on your API account, the Test connection button will show the provider error so you can switch to Custom or another preset.

## PoB / pobb.in Import

The settings window accepts a `pobb.in` URL, a short pobb.in build id, or a complete raw Path of Building export code. Raw codes are decompressed locally and are not uploaded. The imported character snapshot is combined with the Mobalytics creator guidance rather than replacing it.

No guide is needed. If none is selected, the app builds a profile from the character's weapon, main skill, class and level, and selects it in the **Build** list. A guide adds what a character export cannot: target gear and gems for later stages.

- Player level, when visible
- Life / ES / eHP
- Visible resistance summary
- DPS / hit chance
- Visible gear names
- Visible gem names
- The encoded PoB export code, stored locally for future decoding work
- Active skills grouped with their supports when the raw export exposes them
- PoB notes and passive node ids

The app will also attempt to decode the full PoB export XML from the pobb.in raw endpoint to load exact equipped item stats, affixes, and attributes. If the preview stats are unavailable, it will fall back to using the raw export data.

## Build-aware coaching

The coach keeps three sources separate: Mobalytics supplies creator intent and future stages, PoB supplies the current character state, and Personal coaching priorities contain user corrections or preferences. AI advice receives a compact view of all three sources and labels important advice by provenance instead of presenting generic fallback advice as something the build creator said.

## Updating without reinstalling every time

After the first `npm install`, routine updates should not require reinstalling dependencies. Keep your `node_modules` folder and update/pull only the changed source files.

```powershell
npm run check
npm start
```

Do not run `npm audit fix --force` for normal updates. It can upgrade Electron/electron-builder across major versions. See [UPDATE.md](file:///C:/Users/James/Desktop/poe2-Item-Coach/UPDATE.md) for the safer workflow.

### Build file import tip

If Windows only lets you pick one `.build` file, use **Choose build folder** instead. Extract the Mobalytics/build zip, choose the folder that contains the `.build` files, and the app will import all `.build` files in that folder.
