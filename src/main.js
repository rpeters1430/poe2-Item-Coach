/**
 * PoE2 Gear Coach Overlay — Main Process (src/main.js)
 *
 * Responsibilities:
 *   1. Create a transparent, always-on-top overlay window for the popup result.
 *   2. Create a normal settings/config window (loaded on demand).
 *   3. Watch the clipboard for PoE2 item text (triggered by Ctrl+C in-game).
 *   4. Register a global hotkey (Ctrl+Shift+G) as a manual trigger fallback.
 *   5. Send clipboard text to the overlay renderer via IPC.
 *   6. Manage a system tray icon with a menu to open settings and quit.
 */

const {
  app,
  BrowserWindow,
  globalShortcut,
  clipboard,
  ipcMain,
  Tray,
  Menu,
  screen,
  nativeImage,
  shell,
  net,
  session,
} = require("electron");
const path = require("path");
const { spawn, execFile } = require("child_process");
const PobCode = require("./pob-code.js");
const BuildFolder = require("./build-folder.js");
const { DEFAULT_LEAGUE, normalizeLeague, tradeLeague } = require("./leagues.js");

const IS_WAYLAND = process.platform === "linux" && Boolean(process.env.WAYLAND_DISPLAY);

// The overlay needs X11/XWayland (see scripts/start.js). Packaged builds can be
// launched without the switch, so restart once with it. Check argv, because
// Electron fills in commandLine's "ozone-platform" with its own choice.
if (IS_WAYLAND && app.isPackaged && process.env.DISPLAY && !process.argv.some(a => a.startsWith("--ozone-platform="))) {
  // Not app.relaunch(): its helper runs from the AppImage mount, which is gone after exit.
  spawn(process.env.APPIMAGE || process.execPath, [...process.argv.slice(1), "--ozone-platform=x11"], {
    detached: true,
    stdio: "ignore",
  }).unref();
  process.exit(0);
}

// A second launch controls the running copy. `--show` / `--hide` let a desktop
// shortcut replace the global hotkeys, which X11 cannot grab from a Wayland game.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on("second-instance", (_event, argv) => {
  if (argv.includes("--show")) showFromClipboard();
  else if (argv.includes("--hide")) hideOverlay();
  else createSettingsWindow();
});

// ─── State ───────────────────────────────────────────────────────────────────

let overlayWindow = null;   // Transparent popup shown near cursor
let settingsWindow = null;  // Full settings / build-import UI
let tray = null;
let clipboardPoller = null;
let waylandWatcher = null;          // `wl-paste --watch` child process
let waylandClipboardFailed = false; // true once wl-paste proves unusable here
let lastClipboardText = "";
let isPaused = false;
let isProgrammaticMove = false;
let userDraggedOverlay = false;

// How often we check the clipboard (ms). Lower = more responsive, higher = less CPU.
const CLIPBOARD_POLL_MS = 400;

// ─── IPC Handlers ─────────────────────────────────────────────────────────────

// Hide when clicked outside (the renderer sends this message)
ipcMain.on("overlay:dismiss", () => hideOverlay());

// Settings button inside the overlay opens the settings window
ipcMain.on("overlay:open-settings", () => createSettingsWindow());

// Renderer requests the current saved session/profile data
ipcMain.handle("session:load", () => loadSession());

// Lists .build files from the game's own BuildPlanner folder
ipcMain.handle("builds:list", () => BuildFolder.listBuilds({
  platform: process.platform,
  home: app.getPath("home"),
  documents: app.getPath("documents"),
}));

// Dynamic window resizing
ipcMain.on("overlay:resize", (event, { width, height }) => {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    const bounds = overlayWindow.getBounds();
    markProgrammaticMove();
    overlayWindow.setBounds({
      x: bounds.x,
      y: bounds.y,
      width: Math.round(width),
      height: Math.round(height)
    });
  }
});

// Toggle click-through (HUD mode)
ipcMain.on("overlay:set-click-through", (event, enabled) => {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setIgnoreMouseEvents(enabled, { forward: true });
  }
});

// Save session from the settings window
ipcMain.on("session:save", (_event, data) => {
  // The settings page does not know about overlay placement; keep it.
  const { overlayPos, overlayAnchor } = loadSession() || {};
  saveSession({ overlayPos, overlayAnchor, ...data });
});

// ─── App lifecycle ────────────────────────────────────────────────────────────

app.whenReady().then(() => {
  createOverlayWindow();
  createTray();
  startClipboardWatcher();
  registerHotkeys();

  // Apply startup settings from session
  try {
    const session = loadSession();
    if (session && typeof session.startWithWindows === "boolean") {
      app.setLoginItemSettings({ openAtLogin: session.startWithWindows, openAsHidden: true });
    }
  } catch (err) {
    console.error("Failed to load startup setting from session:", err);
  }

  app.on("activate", () => {
    // macOS: re-open settings window on dock click
    if (BrowserWindow.getAllWindows().length === 0) createSettingsWindow();
  });
});

app.on("window-all-closed", () => {
  // Keep running in tray on all platforms (including macOS)
  // Only quit when explicitly triggered from the tray menu.
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  stopClipboardWatcher();
});

// ─── Overlay window ───────────────────────────────────────────────────────────

function createOverlayWindow() {
  overlayWindow = new BrowserWindow({
    width: 700,
    height: 720,
    // Start off-screen; we move it near the cursor when an item is detected.
    x: -9999,
    y: -9999,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: false,
    focusable: false,       // Don't steal focus from the game
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  overlayWindow.loadFile(path.join(__dirname, "overlay.html"));
  overlayWindow.setAlwaysOnTop(true, "screen-saver", 1);
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  overlayWindow.on("moved", () => {
    if (!isProgrammaticMove && overlayWindow && !overlayWindow.isDestroyed()) {
      userDraggedOverlay = true;
      try {
        const bounds = overlayWindow.getBounds();
        if (bounds.x > -9000 && bounds.y > -9000) {
          const session = loadSession() || {};
          session.overlayPos = { x: bounds.x, y: bounds.y };
          saveSession(session);
        }
      } catch (err) {
        console.error("Failed to save dragged overlay position:", err);
      }
    }
  });

  overlayWindow.on("closed", () => {
    overlayWindow = null;
  });

  overlayWindow.on("blur", () => {
    // Only auto-hide if the overlay is focusable (it normally isn't)
  });
}

// Window moves we trigger ourselves must not be saved as a user drag.
let programmaticMoveTimer = null;
function markProgrammaticMove() {
  isProgrammaticMove = true;
  clearTimeout(programmaticMoveTimer);
  programmaticMoveTimer = setTimeout(() => { isProgrammaticMove = false; }, 150);
}

// XWayland only sees the cursor over X11 windows, so "near cursor" is
// unreliable on Wayland and a fixed edge is the safer default.
function getOverlayAnchor(session) {
  return session?.overlayAnchor || (IS_WAYLAND ? "left" : "cursor");
}

function showOverlay(itemText) {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    createOverlayWindow();
  }

  const session = loadSession();
  let wx, wy;
  let useSaved = false;

  if (session && session.overlayPos) {
    const { x, y } = session.overlayPos;
    // Check if the saved position fits on any active display
    const display = screen.getDisplayMatching({ x, y, width: 700, height: 720 });
    if (display) {
      wx = x;
      wy = y;
      useSaved = true;
      userDraggedOverlay = true;
    }
  }

  const cursor = screen.getCursorScreenPoint();
  const display = useSaved
    ? (screen.getDisplayMatching({ x: wx, y: wy, width: 700, height: 720 }) || screen.getDisplayNearestPoint(cursor))
    : screen.getDisplayNearestPoint(cursor);
  const { width: sw, height: sh, x: sx, y: sy } = display.workArea;
  const [ow, oh] = [700, 720];

  if (!useSaved) {
    // Prefer to show to the right and below cursor; flip if near screen edge.
    wx = cursor.x + 24;
    wy = cursor.y + 24;
    if (wx + ow > sx + sw) wx = cursor.x - ow - 8;
    if (wy + oh > sy + sh) wy = cursor.y - oh - 8;

    const anchor = getOverlayAnchor(session);
    if (anchor !== "cursor") {
      wx = anchor === "left" ? sx + 24 : anchor === "right" ? sx + sw - ow - 24 : sx + (sw - ow) / 2;
      wy = sy + (sh - oh) / 2;
    }
  }

  // Clamping: Keep the window fully visible on the current display work area
  if (wx < sx) wx = sx;
  if (wx + ow > sx + sw) wx = sx + sw - ow;
  if (wy < sy) wy = sy;
  if (wy + oh > sy + sh) wy = sy + sh - oh;

  markProgrammaticMove();
  overlayWindow.setPosition(Math.round(wx), Math.round(wy));

  overlayWindow.webContents.send("item:detected", { itemText, session });
  
  overlayWindow.setSkipTaskbar(true);
  overlayWindow.setAlwaysOnTop(true, "screen-saver", 1);
  overlayWindow.showInactive(); // Show without stealing focus
  overlayWindow.moveTop();

  if (!globalShortcut.isRegistered("Escape")) {
    globalShortcut.register("Escape", () => hideOverlay());
  }
}

function hideOverlay() {
  if (globalShortcut.isRegistered("Escape")) {
    globalShortcut.unregister("Escape");
  }
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
    overlayWindow.hide();
  }
}

// ─── Settings window ──────────────────────────────────────────────────────────

function createSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: "PoE2 Gear Coach — Settings & Build Import",
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  settingsWindow.loadFile(path.join(__dirname, "settings.html"));
  settingsWindow.once("ready-to-show", () => settingsWindow.show());
  settingsWindow.on("closed", () => { settingsWindow = null; });
}

// ─── Clipboard watcher ────────────────────────────────────────────────────────

/**
 * PoE2 copies item text to the clipboard when you press Ctrl+C on a hovered item.
 * Rare/magic items usually include "Item Class:". Normal items can be more minimal
 * and may start at "Rarity: Normal", so the detector accepts either form.
 * We poll every CLIPBOARD_POLL_MS and fire when we see a new PoE2 item.
 */
const CLIPBOARD_RETRY_MS = 80; // short retry after a transient Windows clipboard lock

async function readClipboardText() {
  const res = clipboard.readText();
  return typeof res?.then === "function" ? await res : (res || "");
}

function handleClipboardText(text) {
  if (isPaused) return;
  lastClipboardText = text;
  if (isPoe2Item(text)) {
    showOverlay(text);
  } else {
    hideOverlay();
  }
}

/**
 * Wayland only shares the clipboard with XWayland apps while an X11 window has
 * focus, so Electron reads an empty clipboard when the game runs natively on
 * Wayland. `wl-paste` uses the data-control protocol and has no such limit.
 */
function readWaylandClipboard() {
  return new Promise((resolve, reject) => {
    execFile("wl-paste", ["--no-newline", "--type", "text"], { timeout: 2000, maxBuffer: 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

async function readCurrentClipboard() {
  if (IS_WAYLAND && !waylandClipboardFailed) {
    try { return await readWaylandClipboard(); } catch { /* fall back to X11 */ }
  }
  return readClipboardText();
}

function startWaylandWatcher() {
  // Each clipboard change is written to stdout followed by a NUL delimiter.
  // If we were killed, the write fails and the watcher stops itself.
  const child = spawn("wl-paste", ["--no-newline", "--type", "text", "--watch", "sh", "-c", "trap '' PIPE; cat; printf '\\0' || kill $PPID"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  waylandWatcher = child;
  const startedAt = Date.now();
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    if (child !== waylandWatcher) return;
    const parts = (buffer + chunk).split("\0");
    buffer = parts.pop().slice(0, 1024 * 1024);
    for (const text of parts) {
      // The first event reports what was already copied before we started.
      if (Date.now() - startedAt < 500) lastClipboardText = text;
      else if (text !== lastClipboardText || !overlayWindow?.isVisible()) handleClipboardText(text);
    }
  });
  const fallBack = (reason) => {
    if (child !== waylandWatcher) return; // stopped on purpose
    waylandWatcher = null;
    waylandClipboardFailed = true;
    console.warn(`wl-paste watcher unavailable (${reason}); items copied from a native Wayland game may not be detected. Install wl-clipboard.`);
    scheduleClipboardPoll();
  };
  child.on("error", err => fallBack(err.message));
  child.on("exit", code => fallBack(`exit code ${code}`));
}

function stopWaylandWatcher() {
  const child = waylandWatcher;
  waylandWatcher = null;
  child?.kill();
}

function scheduleClipboardPoll(delayMs = CLIPBOARD_POLL_MS) {
  clipboardPoller = setTimeout(async () => {
    try {
      if (isPaused) return;
      const text = await readClipboardText();
      if (isPaused) return;
      if (text !== lastClipboardText) handleClipboardText(text);
      if (!isPaused) {
        scheduleClipboardPoll(CLIPBOARD_POLL_MS); // normal cadence on success
      }
    } catch (_err) {
      if (!isPaused) {
        scheduleClipboardPoll(CLIPBOARD_RETRY_MS); // short retry on Windows clipboard lock
      }
    }
  }, delayMs);
}

async function startClipboardWatcher() {
  isPaused = false;
  try {
    lastClipboardText = await readClipboardText();
  } catch {
    lastClipboardText = "";
  }
  if (clipboardPoller) {
    clearTimeout(clipboardPoller);
    clipboardPoller = null;
  }
  stopWaylandWatcher();
  if (IS_WAYLAND && !waylandClipboardFailed) startWaylandWatcher();
  else scheduleClipboardPoll();
  updateTrayMenu();
}

function stopClipboardWatcher() {
  isPaused = true;
  stopWaylandWatcher();
  if (clipboardPoller) {
    clearTimeout(clipboardPoller);
    clipboardPoller = null;
  }
  updateTrayMenu();
}

/**
 * Quick check: does this clipboard text look like a PoE2 item tooltip?
 * Rare/magic/unique items often begin with Item Class, but normal gear may only
 * expose Rarity + name + requirements/item level. Keep this broad enough to
 * pop up for white/normal gear, but strict enough to ignore ordinary text.
 */
function isPoe2Item(text) {
  if (!text || text.length < 12) return false;
  const trimmed = String(text).trimStart();
  const hasRarity = /^Rarity:\s*(Normal|Magic|Rare|Unique|Currency|Gem|Augment|Socketable|Relic)/im.test(trimmed);
  const hasItemClass = /^Item Class:/im.test(trimmed);
  const hasItemSignals = /(^|\n)(Requires:|Item Level:|Quality:|Armour:|Evasion:|Energy Shield:|Physical Damage:|Elemental Damage:|Critical Hit Chance:|Waystone Tier:|Reward:|Charm Slots:|Can be inserted)/im.test(trimmed);
  const hasSeparator = trimmed.includes("--------");

  if (hasItemClass && (hasSeparator || hasRarity || hasItemSignals)) return true;
  if (hasRarity && (hasSeparator || hasItemSignals)) return true;
  return false;
}

// ─── Global hotkeys ───────────────────────────────────────────────────────────

async function showFromClipboard() {
  try {
    const text = await readCurrentClipboard();
    if (isPoe2Item(text)) showOverlay(text);
  } catch (_err) {}
}

function registerHotkeys() {
  // Ctrl+Shift+G — manual trigger: re-evaluate whatever is currently in the clipboard
  globalShortcut.register("CommandOrControl+Shift+G", showFromClipboard);
}

// ─── Session persistence ──────────────────────────────────────────────────────
// We use a simple JSON file next to the app for session data so it survives restarts.

const fs = require("fs");
const SESSION_PATH = path.join(app.getPath("userData"), "session.json");

function saveSession(data) {
  try {
    fs.writeFileSync(SESSION_PATH, JSON.stringify(data, null, 2), "utf8");
    if (data && typeof data.startWithWindows === "boolean") {
      app.setLoginItemSettings({ openAtLogin: data.startWithWindows, openAsHidden: true });
      updateTrayMenu();
    }
  } catch (err) {
    console.error("Could not save session:", err.message);
  }
}

function loadSession() {
  try {
    if (fs.existsSync(SESSION_PATH)) {
      const data = JSON.parse(fs.readFileSync(SESSION_PATH, "utf8"));
      if (data?.league) data.league = normalizeLeague(data.league); // retired leagues → current
      return data;
    }
  } catch (_err) {
    // Corrupt or missing — start fresh
  }
  return null;
}


// ─── poe.ninja price cache ────────────────────────────────────────────────────
// Prices are fetched once and cached in userData for 2 hours to avoid hammering the API.

const PRICES_CACHE_PATH = path.join(app.getPath("userData"), "prices.json");
let _pricesMemCache = null;
let _pricesMemFetched = 0;

const VALID_NINJA_TYPES = new Set([
  "UniqueWeapons", "UniqueArmours", "UniqueAccessories", "UniqueFlasks", "UniqueJewels",
  "UniqueCharms", "UniqueTablets",
]);

ipcMain.handle("prices:get", async (_event, { type, league } = {}) => {
  const safeType = VALID_NINJA_TYPES.has(type) ? type : "UniqueWeapons";
  const session = loadSession() || {};
  const safeLeague = tradeLeague(league || session.league).replace(/^poe2\//, "");
  return fetchNinjaPrices(safeType, safeLeague);
});

// Values arrive in `core.primary` currency; `core.rates` converts to the others.
function parseNinjaPrices(json) {
  const { primary, rates = {} } = json?.core || {};
  const convert = (value, currency) => {
    const rate = currency === primary ? 1 : rates[currency];
    return Number.isFinite(value) && rate ? Number((value * rate).toFixed(2)) : null;
  };
  const priceMap = {};
  for (const entry of (json?.lines || [])) {
    if (!entry.name || !Number.isFinite(entry.primaryValue)) continue;
    const key = entry.name.toLowerCase();
    const price = {
      name: entry.name,
      exalted: convert(entry.primaryValue, "exalted"),
      chaos: convert(entry.primaryValue, "chaos"),
      divine: convert(entry.primaryValue, "divine"),
      variant: entry.variant || null,
    };
    // Variants share a name; quote the cheapest.
    if (!priceMap[key] || price.divine < priceMap[key].divine) priceMap[key] = price;
  }
  return priceMap;
}

async function fetchNinjaPrices(type, league) {
  const cacheKey = `${type}:${league}`;
  const now = Date.now();
  const TWO_HOURS = 2 * 60 * 60 * 1000;

  // In-memory cache
  if (_pricesMemCache?.[cacheKey] && now - _pricesMemFetched < TWO_HOURS) {
    return { ok: true, prices: _pricesMemCache[cacheKey], cached: true };
  }

  // Disk cache
  if (!_pricesMemCache) {
    try {
      if (fs.existsSync(PRICES_CACHE_PATH)) {
        const disk = JSON.parse(fs.readFileSync(PRICES_CACHE_PATH, "utf8"));
        if (disk?.fetched && now - disk.fetched < TWO_HOURS) {
          _pricesMemCache  = disk.data || {};
          _pricesMemFetched = disk.fetched;
          if (_pricesMemCache[cacheKey]) {
            return { ok: true, prices: _pricesMemCache[cacheKey], cached: true };
          }
        }
      }
    } catch { /* stale or missing cache */ }
    _pricesMemCache = {};
  }

  try {
    const url = `https://poe.ninja/poe2/api/economy/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
    const json = JSON.parse(await httpsTextRequest(url, {
      method: "GET",
      headers: { "user-agent": "PoE2GearCoach/2.0 overlay personal use", "accept": "application/json" },
    }));

    const priceMap = parseNinjaPrices(json);

    _pricesMemCache[cacheKey] = priceMap;
    _pricesMemFetched = now;
    try {
      fs.writeFileSync(PRICES_CACHE_PATH, JSON.stringify({ fetched: now, data: _pricesMemCache }, null, 2), "utf8");
    } catch (err) {
      console.warn("Could not write prices cache to disk (non-fatal):", err.message);
    }

    return { ok: true, prices: priceMap };
  } catch (err) {
    return { ok: false, error: String(err?.message || err), prices: _pricesMemCache[cacheKey] || {} };
  }
}

// ─── PoE2 Trade API ──────────────────────────────────────────────────────────
// Fetches live listings from the official trade site and returns price data.
// Unique items fall back to poe.ninja (already cached). Rare items hit the
// trade API: we fetch the stat-ID registry once (24 h disk cache), match mod
// lines against it, then POST a search and fetch the first 5 listings.
//
// Cloudflare protection: pathofexile.com uses Cloudflare. Node's https module
// gets blocked due to TLS fingerprinting. We use two mitigations:
//   1. Electron's net module — uses Chromium's networking stack (correct TLS)
//   2. Session warm-up — load the trade site in a hidden BrowserWindow once per
//      session so Cloudflare issues a cf_clearance cookie; net.request with
//      useSessionCookies:true then carries it on every API call.

let _tradeSessionWarmed = false;

async function warmTradeSession() {
  if (_tradeSessionWarmed) return;
  await new Promise((resolve) => {
    const win = new BrowserWindow({
      show: false, width: 1, height: 1,
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    const done = () => { _tradeSessionWarmed = true; if (!win.isDestroyed()) win.destroy(); resolve(); };
    win.webContents.once("did-finish-load", done);
    win.webContents.once("did-fail-load", done);
    setTimeout(done, 18000); // give up after 18 s
    win.loadURL("https://www.pathofexile.com/trade2/search/poe2/Standard").catch(done);
  });
}

// net.request() uses Chromium networking (proper TLS + session cookies),
// unlike Node's https which Cloudflare rejects on TLS fingerprint alone.
// net.fetch() (Electron 22+) uses Chromium's networking stack with session cookies
// and avoids the forbidden-header / ERR_INVALID_ARGUMENT issues that plagued net.request().
async function netRequest(urlString, { method = "GET", headers = {}, body = null, timeoutMs = 30000 } = {}) {
  const payload = body ? (typeof body === "string" ? body : JSON.stringify(body)) : null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  let raw;
  try {
    res = await net.fetch(urlString, {
      method,
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36",
        "accept": "application/json, */*",
        "accept-language": "en-US,en;q=0.9",
        ...(payload ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      ...(payload ? { body: payload } : {}),
      credentials: "include",
      signal: controller.signal,
    });
    raw = await res.text();
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") throw new Error(`Request timed out after ${timeoutMs}ms`);
    throw err;
  }
  clearTimeout(timer);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${raw.slice(0, 200)}`);
  }
  if (raw.trimStart().startsWith("<")) {
    throw new Error("Cloudflare challenge — session not yet warm");
  }
  return raw;
}

const TRADE_STATS_PATH = path.join(app.getPath("userData"), "trade-stats.json");
let _tradeStatsCache = null;

function normalizeStatText(text) {
  return text
    .replace(/[\d]+\.?[\d]*/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function findStatId(userInput, statsMap) {
  const cleanInput = userInput.toLowerCase().trim();
  if (!cleanInput) return null;

  // 1. Exact match on normalized text
  const normInput = cleanInput.replace(/[\d]+/g, "#");
  if (statsMap.has(normInput)) {
    return statsMap.get(normInput);
  }

  // 2. Check if the normalized user input is a substring of any GGG stat
  for (const [key, id] of statsMap.entries()) {
    if (key.includes(normInput) || normInput.includes(key)) {
      return id;
    }
  }

  // 3. Match by checking if all alphabetic words from user input are present in the GGG stat
  const words = cleanInput.replace(/[^a-z]/g, " ").split(/\s+/).filter(w => w.length > 1);
  if (words.length > 0) {
    for (const [key, id] of statsMap.entries()) {
      if (words.every(w => key.includes(w))) {
        return id;
      }
    }
  }

  // 4. Fallback: match if any word is present
  if (words.length > 0) {
    for (const [key, id] of statsMap.entries()) {
      if (words.some(w => key.includes(w))) {
        return id;
      }
    }
  }

  return null;
}

// Cache version — bump to force-expire old stats caches that may have wrong IDs
const TRADE_STATS_VER = 3;

async function getTradeStats(forceRefresh = false) {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  if (!forceRefresh && _tradeStatsCache && now - _tradeStatsCache.fetched < DAY) {
    return _tradeStatsCache.map;
  }
  if (!forceRefresh) {
    try {
      if (fs.existsSync(TRADE_STATS_PATH)) {
        const disk = JSON.parse(fs.readFileSync(TRADE_STATS_PATH, "utf8"));
        if (disk?.v === TRADE_STATS_VER && disk?.fetched && now - disk.fetched < DAY) {
          _tradeStatsCache = { map: new Map(Object.entries(disk.map)), fetched: disk.fetched };
          return _tradeStatsCache.map;
        }
      }
    } catch { /* stale or missing — fall through to fetch */ }
  }

  const raw = await netRequest("https://www.pathofexile.com/api/trade2/data/stats", {
    headers: { "Referer": "https://www.pathofexile.com/trade2/search/poe2/Standard" },
  });
  const data = JSON.parse(raw);
  const map = new Map();
  // Index Pseudo stats first so they win over Explicit when both match.
  // Pseudo stats aggregate all sources of a mod (e.g. total fire resistance across all affixes)
  // which is what trade searches should use. Explicit stays as fallback for specific mods.
  for (const label of ["Pseudo", "Explicit"]) {
    const cat = (data.result || []).find(c => c.label === label);
    if (!cat) continue;
    for (const entry of (cat.entries || [])) {
      if (entry.text && entry.id && !map.has(normalizeStatText(entry.text))) {
        map.set(normalizeStatText(entry.text), entry.id);
      }
    }
  }
  _tradeStatsCache = { map, fetched: now };
  try { fs.writeFileSync(TRADE_STATS_PATH, JSON.stringify({ v: TRADE_STATS_VER, fetched: now, map: Object.fromEntries(map) }), "utf8"); } catch (err) { console.warn("Could not write trade stats cache:", err.message); }
  return map;
}

function buildTradeFilters(modLines, statsMap) {
  const filters = [];
  for (const line of modLines) {
    // Items show "+30 to maximum Life"; the trade site lists "# to maximum Life".
    const key = normalizeStatText(line);
    const statId = statsMap.get(key) || statsMap.get(key.replace(/^\+/, ""));
    if (!statId) continue;
    const firstNum = parseFloat(line.match(/[\d]+\.?[\d]*/)?.[0]);
    // Omit value entirely if no number found; don't send empty {} which some API versions reject
    const filter = { id: statId, disabled: false };
    if (Number.isFinite(firstNum)) filter.value = { min: Math.floor(firstNum * 0.9) };
    filters.push(filter);
  }
  return filters;
}

function resolveTradeLeague(arg) {
  return tradeLeague(arg || loadSession()?.league || DEFAULT_LEAGUE);
}

const SLOT_TO_NINJA_TYPE = {
  weapon: "UniqueWeapons", offhand: "UniqueArmours", quiver: "UniqueArmours",
  helmet: "UniqueArmours", body: "UniqueArmours", gloves: "UniqueArmours", boots: "UniqueArmours",
  ring: "UniqueAccessories", amulet: "UniqueAccessories", belt: "UniqueAccessories",
  flask: "UniqueFlasks", charm: "UniqueCharms", jewel: "UniqueJewels", tablet: "UniqueTablets",
};

const SLOT_TO_TRADE_CATEGORY = {
  weapon: "weapon", offhand: "armour.shield", quiver: "weapon.quiver",
  helmet: "armour.helmet", body: "armour.chest", gloves: "armour.gloves", boots: "armour.boots",
  ring: "accessory.ring", amulet: "accessory.amulet", belt: "accessory.belt",
  soul_core: "socketable.soul_core", rune: "socketable.rune", jewel: "jewel",
  tablet: "map.tablet", waystone: "map.waystone", ultimatum: "ultimatum",
};

ipcMain.handle("trade:price-check", async (_event, { rarity, name, slot, mods, league: leagueArg } = {}) => {
  if (typeof rarity !== "string" || typeof name !== "string" || (slot !== undefined && typeof slot !== "string")) {
    return { ok: false, error: "Invalid parameters." };
  }
  if (!Array.isArray(mods) || mods.some(m => typeof m !== "string")) {
    return { ok: false, error: "Mods must be an array of strings." };
  }
  const rarityL = (rarity || "").toLowerCase();
  const league  = resolveTradeLeague(leagueArg);
  const baseUrl = `https://www.pathofexile.com/trade2/search/${league}`;

  // Warm up Cloudflare session on first use (idempotent — no-op after first call)
  try { await warmTradeSession(); } catch { /* non-fatal */ }

  try {
    // Unique items: reuse poe.ninja cache
    if (rarityL === "unique") {
      const ninjaType = SLOT_TO_NINJA_TYPE[slot?.toLowerCase()] || "UniqueArmours";
      const pr = await fetchNinjaPrices(ninjaType, league.replace(/^poe2\//, ""));
      if (pr.ok && pr.prices) {
        const key   = (name || "").toLowerCase();
        const entry = pr.prices[key]
          || Object.values(pr.prices).find(v => v.name?.toLowerCase() === key);
        if (entry) {
          return { ok: true, rarity: "unique", name: entry.name, price: entry.exalted, divine: entry.divine, tradeUrl: baseUrl };
        }
      }
      return { ok: false, rarity: "unique", name, error: "Not found in poe.ninja", tradeUrl: baseUrl };
    }

    // Rare / Magic: live trade search
    let statsMap;
    try { statsMap = await getTradeStats(); }
    catch (err) { return { ok: false, rarity: rarityL, error: `Could not load trade stats: ${err.message}`, tradeUrl: baseUrl }; }

    const filters = buildTradeFilters(mods || [], statsMap);
    if (!filters.length) {
      return { ok: false, rarity: rarityL, error: "No mods matched trade stat IDs — open trade site to search manually.", tradeUrl: baseUrl };
    }

    const category   = SLOT_TO_TRADE_CATEGORY[slot?.toLowerCase()] || null;
    const searchBody = {
      query: {
        status: { option: "online" },
        stats: [{ type: "and", filters: filters.slice(0, 3) }],
        ...(category ? { filters: { type_filters: { filters: { category: { option: category } } } } } : {}),
      },
      sort: { price: "asc" },
    };

    let searchData;
    try {
      const raw = await netRequest(`https://www.pathofexile.com/api/trade2/search/${league}`, {
        method: "POST",
        headers: { "Origin": "https://www.pathofexile.com", "Referer": baseUrl },
        body: searchBody,
      });
      searchData = JSON.parse(raw);
      // Surface any API-level error embedded in a 200 response
      if (searchData?.error) throw new Error(searchData.error.message || JSON.stringify(searchData.error));
    } catch (err) {
      const msg = String(err.message || "");
      // "Invalid id" means our stat IDs are stale — wipe cache so next click re-fetches
      if (/invalid.id/i.test(msg) || /invalid.stat/i.test(msg)) {
        _tradeStatsCache = null;
        try { fs.unlinkSync(TRADE_STATS_PATH); } catch {}
        return { ok: false, rarity: rarityL, error: "Stat IDs were stale — cache cleared. Click Trade Value again to retry.", tradeUrl: baseUrl };
      }
      return { ok: false, rarity: rarityL, error: `Trade search failed: ${msg}`, tradeUrl: baseUrl };
    }

    const { id: queryId, result: ids, total } = searchData;
    const queryUrl = queryId ? `${baseUrl}/${queryId}` : baseUrl;

    if (!ids?.length) {
      return { ok: true, rarity: rarityL, listings: [], total: total || 0, tradeUrl: queryUrl };
    }

    // Fetch first 5 listing prices
    let listings = [];
    try {
      const fetchRaw = await netRequest(
        `https://www.pathofexile.com/api/trade2/fetch/${ids.slice(0, 5).join(",")}?query=${queryId}&realm=pc`,
        { headers: { "Referer": queryUrl } }
      );
      listings = (JSON.parse(fetchRaw).result || []).map(r => {
        const p = r.listing?.price;
        if (!p) return null;
        return { price: `${p.amount} ${p.currency}`, account: r.listing?.account?.name || "?", indexed: r.listing?.indexed };
      }).filter(Boolean);
    } catch { /* non-fatal: return whatever we have */ }

    return { ok: true, rarity: rarityL, listings, total: total || 0, tradeUrl: queryUrl };

  } catch (err) {
    return { ok: false, error: err.message, tradeUrl: baseUrl };
  }
});

ipcMain.handle("trade:open", async (_event, url) => {
  const safe = String(url || "");
  if (/^https:\/\/www\.pathofexile\.com\/trade2\//.test(safe)) {
    shell.openExternal(safe);
  }
});

ipcMain.handle("trade:custom-search", async (_event, { slot, maxLevel, stats, rarity, league: leagueArg } = {}) => {
  const league  = resolveTradeLeague(leagueArg);
  const baseUrl = `https://www.pathofexile.com/trade2/search/${league}`;

  try { await warmTradeSession(); } catch {}

  try {
    const statsMap = await getTradeStats();
    const filters = [];
    const matchedStats = [];
    const unmatchedStats = [];

    for (const s of (stats || [])) {
      if (!s.text) continue;
      const statId = findStatId(s.text, statsMap);
      if (statId) {
        const filter = { id: statId, disabled: false };
        if (s.min != null && !isNaN(parseFloat(s.min))) {
          filter.value = { min: parseFloat(s.min) };
        }
        filters.push(filter);
        matchedStats.push(s.text);
      } else {
        unmatchedStats.push(s.text);
      }
    }

    const category = SLOT_TO_TRADE_CATEGORY[slot?.toLowerCase()] || null;
    const typeFilters = {};
    if (category) typeFilters.category = { option: category };
    const VALID_RARITIES = ["normal", "magic", "rare", "unique", "nonunique"];
    if (rarity && VALID_RARITIES.includes(rarity)) typeFilters.rarity = { option: rarity };

    const query = {
      status: { option: "online" },
      stats: filters.length > 0 ? [{ type: "and", filters }] : [],
    };

    query.filters = {};
    if (Object.keys(typeFilters).length > 0) {
      query.filters.type_filters = { filters: typeFilters };
    }
    if (maxLevel != null && !isNaN(parseInt(maxLevel))) {
      query.filters.req_filters = { filters: { lvl: { max: parseInt(maxLevel) } } };
    }
    if (Object.keys(query.filters).length === 0) delete query.filters;

    const raw = await netRequest(`https://www.pathofexile.com/api/trade2/search/${league}`, {
      method: "POST",
      headers: { "Origin": "https://www.pathofexile.com", "Referer": baseUrl },
      body: { query, sort: { price: "asc" } },
    });

    const searchData = JSON.parse(raw);
    if (searchData?.error) throw new Error(searchData.error.message || JSON.stringify(searchData.error));

    const { id: queryId } = searchData;
    const queryUrl = queryId ? `${baseUrl}/${queryId}` : baseUrl;

    return { ok: true, tradeUrl: queryUrl, matchedStats, unmatchedStats };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ─── Mobalytics guide & community build import ───────────────────────────────
ipcMain.handle("mobalytics:import", async (_event, input) => importMobalyticsGuide(input));

function parseMobalyticsInput(input) {
  const str = String(input || "").trim();
  const uuidRegex = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

  // Check if it's a URL first
  if (str.startsWith("http://") || str.startsWith("https://")) {
    let url;
    try {
      url = new URL(str);
    } catch {
      return null;
    }

    const host = url.hostname.toLowerCase();
    if (!(host === "mobalytics.gg" || host.endsWith(".mobalytics.gg"))) {
      return null;
    }

    const profileMatch = url.pathname.match(/\/poe-2\/profile\/([^/]+)\/builds\/([^/?#]+)/i);
    if (profileMatch) {
      const buildId = profileMatch[2];
      if (uuidRegex.test(buildId)) {
        return { type: "id", id: buildId, username: profileMatch[1], url: str };
      }
      return { type: "slug", slug: buildId, username: profileMatch[1], url: str };
    }

    const buildsMatch = url.pathname.match(/\/poe-2\/builds\/([^/?#]+)/i);
    if (buildsMatch) {
      const slugOrId = buildsMatch[1];
      if (uuidRegex.test(slugOrId)) {
        return { type: "id", id: slugOrId, url: str };
      }
      return { type: "slug", slug: slugOrId, url: str };
    }

    return null;
  }

  // Bare UUID input
  if (uuidRegex.test(str)) {
    const uuidMatch = str.match(uuidRegex);
    return {
      type: "id",
      id: uuidMatch[0],
      url: `https://mobalytics.gg/poe-2/builds/${uuidMatch[0]}`
    };
  }

  return null;
}

function extractLexicalText(val) {
  if (!val) return "";
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return extractLexicalText(JSON.parse(trimmed));
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  }
  if (Array.isArray(val)) {
    return val.map(extractLexicalText).filter(Boolean).join(" ");
  }
  if (typeof val === "object") {
    if (typeof val.text === "string") {
      return val.text.trim();
    }
    if (Array.isArray(val.children)) {
      return val.children.map(extractLexicalText).filter(Boolean).join(" ");
    }
    const parts = [];
    for (const k of ["title", "subTitle", "description", "content", "root", "value", "strengths", "weaknesses"]) {
      if (val[k]) {
        const text = extractLexicalText(val[k]);
        if (text) parts.push(text);
      }
    }
    return parts.join("\n");
  }
  return "";
}

async function mobalyticsGraphQL(operationName, query, variables, referer) {
  const endpoint = "https://mobalytics.gg/api/poe-2/v1/graphql/query";
  const body = JSON.stringify({ operationName, query, variables });
  const response = await net.fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      "Origin": "https://mobalytics.gg",
      "Referer": referer || "https://mobalytics.gg/poe-2",
      "Accept": "*/*"
    },
    body
  });
  if (!response.ok) {
    throw new Error(`Mobalytics API returned HTTP ${response.status}`);
  }
  const json = await response.json();
  if (json.errors && json.errors.length) {
    const msg = json.errors.map(e => e.message).join("; ");
    throw new Error(`Mobalytics GraphQL error: ${msg}`);
  }
  return json.data;
}

const MOBALYTICS_DOC_BY_ID_QUERY = `
query Poe2UgDocById($input: Poe2UserGeneratedDocumentInputById!) {
  game: poe2 {
    documents {
      userGeneratedDocumentById(input: $input) {
        error
        errorMessage
        data {
          id
          category
          slugifiedName
          type
          author {
            name
            user {
              username
              displayName
            }
          }
          data {
            name
            pobCode
            lootFilter
            buildVariants {
              values {
                id
              }
            }
          }
          content: contentV2 {
            __typename
            ... on NgfDocumentCmWidgetRichTextSimplifiedV2 {
              data {
                title
                content {
                  value
                }
              }
            }
            ... on NgfDocumentCmWidgetStrengthsAndWeaknessesV1 {
              data {
                strengths {
                  value
                }
                weaknesses {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetEquipmentV1 {
              data {
                title
                description {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetSkillGemsV1 {
              data {
                title
                description {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetPassiveTreeV1 {
              data {
                title
                description {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetAtlasTreeV1 {
              data {
                title
                description {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetBuildPlannerExportV1 {
              data {
                title
                description {
                  value
                }
              }
            }
          }
        }
      }
    }
  }
}
`;

const MOBALYTICS_DOC_BY_SLUG_QUERY = `
query Poe2UgDocBySlug($input: Poe2UserGeneratedDocumentInputBySlug!) {
  game: poe2 {
    documents {
      userGeneratedDocumentBySlug(input: $input) {
        error
        errorMessage
        data {
          id
          category
          slugifiedName
          type
          author {
            name
            user {
              username
              displayName
            }
          }
          data {
            name
            pobCode
            lootFilter
            buildVariants {
              values {
                id
              }
            }
          }
          content: contentV2 {
            __typename
            ... on NgfDocumentCmWidgetRichTextSimplifiedV2 {
              data {
                title
                content {
                  value
                }
              }
            }
            ... on NgfDocumentCmWidgetStrengthsAndWeaknessesV1 {
              data {
                strengths {
                  value
                }
                weaknesses {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetEquipmentV1 {
              data {
                title
                description {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetSkillGemsV1 {
              data {
                title
                description {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetPassiveTreeV1 {
              data {
                title
                description {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetAtlasTreeV1 {
              data {
                title
                description {
                  value
                }
              }
            }
            ... on Poe2DocumentUgWidgetBuildPlannerExportV1 {
              data {
                title
                description {
                  value
                }
              }
            }
          }
        }
      }
    }
  }
}
`;

const MOBALYTICS_VARIANT_EXPORT_QUERY = `
query Poe2UgDocumentWidgetBuildPlannerExportQuery($input: Poe2UserGeneratedDocumentInputById!, $variantId: String!) {
  poe2 {
    documents {
      userGeneratedDocumentById(input: $input) {
        error
        errorMessage
        data {
          exportToGame(variantId: $variantId)
        }
      }
    }
  }
}
`;

async function importMobalyticsGuide(input) {
  const parsedInput = parseMobalyticsInput(input);
  if (!parsedInput) {
    return { ok: false, error: "Paste a valid Mobalytics build URL (e.g. mobalytics.gg/poe-2/profile/.../builds/... or /builds/...)." };
  }

  try {
    let doc = null;
    let docId = parsedInput.id;

    if (parsedInput.type === "id") {
      const data = await mobalyticsGraphQL("Poe2UgDocById", MOBALYTICS_DOC_BY_ID_QUERY, { input: { id: parsedInput.id } }, parsedInput.url);
      const res = data?.game?.documents?.userGeneratedDocumentById;
      if (res?.error) {
        return { ok: false, error: `Mobalytics build error: ${res.errorMessage || res.error}` };
      }
      doc = res?.data;
    } else if (parsedInput.type === "slug") {
      let data = await mobalyticsGraphQL("Poe2UgDocBySlug", MOBALYTICS_DOC_BY_SLUG_QUERY, { input: { slug: parsedInput.slug, type: "builds" } }, parsedInput.url);
      let res = data?.game?.documents?.userGeneratedDocumentBySlug;
      if (res?.error === "NOT_FOUND" || !res?.data) {
        data = await mobalyticsGraphQL("Poe2UgDocBySlug", MOBALYTICS_DOC_BY_SLUG_QUERY, { input: { slug: parsedInput.slug, type: "guides" } }, parsedInput.url);
        res = data?.game?.documents?.userGeneratedDocumentBySlug;
      }
      if (res?.error) {
        return { ok: false, error: `Mobalytics guide error: ${res.errorMessage || res.error}` };
      }
      doc = res?.data;
      docId = doc?.id;
    }

    if (!doc) {
      return { ok: false, error: "No Mobalytics document found for this link." };
    }

    const name = doc.data?.name || doc.slugifiedName || "Mobalytics Build";
    const author = doc.author?.name || doc.author?.user?.displayName || doc.author?.user?.username || "Mobalytics";
    const variantIds = (doc.data?.buildVariants?.values || []).map(v => v.id).filter(Boolean);

    // Fetch variant .build exports
    const variants = [];
    for (const vid of variantIds) {
      try {
        const expData = await mobalyticsGraphQL("Poe2UgDocumentWidgetBuildPlannerExportQuery", MOBALYTICS_VARIANT_EXPORT_QUERY, {
          input: { id: docId },
          variantId: vid
        }, parsedInput.url);
        const rawJson = expData?.poe2?.documents?.userGeneratedDocumentById?.data?.exportToGame;
        if (rawJson) {
          const parsedVariant = JSON.parse(rawJson);
          variants.push(parsedVariant);
        }
      } catch (err) {
        console.warn(`Could not export variant ${vid}:`, err.message);
      }
    }

    // Extract creator notes and instructions from content widgets
    const notesParts = [];
    const creatorInstructions = [];
    for (const widget of doc.content || []) {
      if (!widget.data) continue;
      const title = widget.data.title ? String(widget.data.title).trim() : "";
      const text = extractLexicalText(widget.data);
      if (text) {
        if (title) notesParts.push(`### ${title}`);
        notesParts.push(text);

        const lines = text.split(/(?<=[.!?])\s+|\n+/);
        for (const line of lines) {
          const clean = line.trim();
          if (clean.length >= 18 && clean.length <= 400 &&
              /\b(prioriti[sz]e|look for|use|swap|switch|replace|respec|keep|avoid|upgrade|until|later|early|then|after|before|recommend|need|important|focus on)\b/i.test(clean)) {
            creatorInstructions.push(clean);
          }
        }
      }
    }

    // Generate formatted guide text
    const guideLines = [
      parsedInput.url,
      name,
      `By ${author}`,
      ""
    ];

    if (variants.length) {
      guideLines.push("Variants");
      for (const v of variants) {
        guideLines.push(v.name || "Build Stage");
      }
      guideLines.push("");

      const allSkills = new Set();
      for (const v of variants) {
        for (const s of v.skills || []) {
          const gemName = String(s.id || "").split("/").pop().replace(/^(SkillGem|SupportGem)/i, "").replace(/([a-z])([A-Z])/g, "$1 $2");
          if (gemName) allSkills.add(gemName);
        }
      }
      if (allSkills.size) {
        guideLines.push("Skills");
        for (const s of allSkills) guideLines.push(s);
        guideLines.push("");
      }
    }

    if (notesParts.length) {
      guideLines.push("Gear & Progression Notes");
      guideLines.push(notesParts.join("\n\n"));
    }

    const formattedText = guideLines.join("\n");

    return {
      ok: true,
      url: parsedInput.url,
      id: docId,
      name,
      author,
      variants,
      creatorInstructions: uniqueStrings(creatorInstructions).slice(0, 80),
      notes: notesParts.join("\n\n"),
      text: formattedText,
      pobCode: doc.data?.pobCode || "",
      lootFilter: doc.data?.lootFilter || null
    };

  } catch (err) {
    // Fallback: if GraphQL endpoint failed, try fetching public page text
    try {
      const html = await httpsTextRequest(parsedInput.url, {
        method: "GET",
        headers: { "user-agent": "PoE2GearCoach/2.1", "accept": "text/html,*/*" }
      });
      const plain = htmlToPlainText(html);
      const embedded = [];
      for (const match of String(html).matchAll(/"(?:title|description|text|content)"\s*:\s*"((?:\\.|[^"\\]){12,2000})"/gi)) {
        try {
          const value = JSON.parse(`"${match[1]}"`).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
          if (value.length >= 12) embedded.push(value);
        } catch (_err) { /* ignore */ }
      }
      const text = [parsedInput.url, plain, ...uniqueStrings(embedded)].filter(Boolean).join("\n").slice(0, 100000);
      if (text.length >= 80) {
        return { ok: true, url: parsedInput.url, text, variants: [] };
      }
    } catch (_fallbackErr) { /* ignore fallback error and report primary error */ }

    return { ok: false, error: `Could not fetch the Mobalytics build: ${cleanHttpError(err)}. Paste the page text with the URL instead.` };
  }
}

// ─── pobb.in import ─────────────────────────────────────────────────────────
// Fetching happens in the main process so the settings renderer is not blocked
// by browser CSP/CORS. We only parse public pobb.in page data and keep it local.
ipcMain.handle("pobb:import", async (_event, input) => importPobb(input));

async function importPobb(input) {
  const normalized = normalizePobbInput(input);
  if (!normalized) return { ok: false, error: "Paste a pobb.in URL, build id, or raw Path of Building export code." };

  if (normalized.type === "export") {
    const direct = parsePobbRaw(normalized.exportCode, "", "path-of-building");
    if (!direct.decodedPobOk) return { ok: false, error: "The Path of Building export code could not be decoded." };
    return { ok: true, importMode: "direct-export", ...direct };
  }

  const { url, rawUrl, id } = normalized;
  const userAgent = "PoE2GearCoach/0.27 personal overlay (contact: local-user)";
  let rawResult = null;
  let htmlError = null;

  // Prefer the public raw endpoint first. It avoids Cloudflare/worker HTML errors
  // and gives us the real PoB export code for equipped gear.
  if (id) {
    try {
      const raw = await httpsTextRequest(rawUrl || `${url}/raw`, {
        method: "GET",
        headers: { "user-agent": userAgent, "accept": "text/plain,*/*" }
      });
      rawResult = parsePobbRaw(raw, url);
    } catch (err) {
      rawResult = { rawError: cleanHttpError(err) };
    }
  }

  // Then try the normal preview page for final character stats/resistances.
  // If pobb.in returns a 1101/worker error, keep the raw import instead of failing.
  try {
    const html = await httpsTextRequest(url, {
      method: "GET",
      headers: { "user-agent": userAgent, "accept": "text/html,*/*" }
    });
    const htmlResult = parsePobbHtml(html, url);
    return { ok: true, url, importMode: rawResult?.decodedPobOk ? "raw+preview" : "preview", ...mergePobbResults(rawResult, htmlResult) };
  } catch (err) {
    htmlError = cleanHttpError(err);
  }

  if (rawResult?.decodedPobOk || rawResult?.exportCode) {
    return {
      ok: true,
      url,
      importMode: "raw-fallback",
      importWarning: `pobb.in preview page could not be read (${htmlError}). Used /${id}/raw instead. Visible final stats/resists may be missing until preview works again.`,
      ...rawResult
    };
  }

  return { ok: false, error: htmlError || rawResult?.rawError || "Could not import pobb.in build.", url };
}

function normalizePobbInput(input) {
  return PobCode.detectInput(input);
}

function cleanHttpError(err) {
  const msg = String(err?.message || err || "Unknown error").trim();
  if (/1101|Worker threw exception|Cloudflare/i.test(msg)) {
    return "pobb.in preview returned Cloudflare/worker error 1101";
  }
  return msg.replace(/\s+/g, " ").slice(0, 300);
}

function parsePobbRaw(raw, url, source = "pobb.in") {
  const exportCode = String(raw || "").trim();
  const decodedPob = exportCode ? decodePobExport(exportCode) : null;
  const decodedData = decodedPob?.xml ? parseDecodedPobExport(decodedPob.xml) : null;
  const stats = decodedPob?.xml ? extractPobStatsFromXml(decodedPob.xml) : {};
  const gear = decodedData?.gear?.map(({ slot, name }) => ({ slot, name })) || [];
  const skillGroups = decodedPob?.xml ? extractSkillGroupsFromPobXml(decodedPob.xml) : [];
  return {
    name: stats?.name || "Path of Building imported build",
    url: url || "",
    stats: stats || {},
    gear,
    gems: decodedPob?.xml ? extractGemsFromPobXml(decodedPob.xml) : [],
    skillGroups,
    keystones: [],
    passiveNodes: decodedPob?.xml ? extractPobPassiveNodes(decodedPob.xml) : [],
    notes: decodedPob?.xml ? extractPobNotes(decodedPob.xml) : "",
    exportCode,
    equippedGearText: decodedData?.equippedGearText || "",
    decodedItemCount: decodedData?.gear?.length || 0,
    decodedPobOk: Boolean(decodedData),
    rawTextPreview: source === "pobb.in" ? "Imported through pobb.in raw endpoint." : "Decoded locally from a Path of Building export code.",
    source
  };
}

function mergePobbResults(rawResult, htmlResult) {
  if (!rawResult) return htmlResult;
  if (!htmlResult) return rawResult;
  // Calculated values from the code win over text scraped from the page.
  const known = stats => Object.fromEntries(Object.entries(stats || {}).filter(([, value]) => value !== null && value !== undefined && value !== ""));
  const stats = { ...known(htmlResult.stats), ...known(rawResult.stats) };
  if (stats.pobHitChance !== undefined) delete stats.hitChance;
  return {
    ...htmlResult,
    stats,
    gear: rawResult.gear?.length ? rawResult.gear : htmlResult.gear,
    gems: htmlResult.gems?.length ? htmlResult.gems : (rawResult.gems || []),
    skillGroups: rawResult.skillGroups || htmlResult.skillGroups || [],
    keystones: htmlResult.keystones || rawResult.keystones || [],
    passiveNodes: rawResult.passiveNodes || htmlResult.passiveNodes || [],
    notes: rawResult.notes || htmlResult.notes || "",
    exportCode: rawResult.exportCode || htmlResult.exportCode || "",
    equippedGearText: rawResult.equippedGearText || htmlResult.equippedGearText || "",
    decodedItemCount: rawResult.decodedItemCount || htmlResult.decodedItemCount || 0,
    decodedPobOk: Boolean(rawResult.decodedPobOk || htmlResult.decodedPobOk),
    rawTextPreview: htmlResult.rawTextPreview || rawResult.rawTextPreview || "",
  };
}

function htmlToPlainText(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>|<\/div>|<\/h\d>|<\/li>|<\/tr>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function uniqueStrings(values) {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const text = String(value || "").trim();
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function parseNumberText(value) {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).replace(/,/g, "").trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function firstNumberAfter(label, text, fallbackText = "") {
  const source = String(text || "");
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(new RegExp(`${escaped}\\s*:\\s*([+-]?\\d[\\d,]*(?:\\.\\d+)?)`, "i"));
  if (match) return parseNumberText(match[1]);
  if (fallbackText) return firstNumberAfter(label, fallbackText, "");
  return null;
}

function normalizeMinusSigns(value) {
  return String(value || "").replace(/[−–—]/g, "-");
}

function parseResistancesFrom(text, fallbackText = "") {
  const source = normalizeMinusSigns(text);
  const patterns = [
    /Resistances:\s*([+-]?\d+)%\s*[\/|]\s*([+-]?\d+)%\s*[\/|]\s*([+-]?\d+)%\s*[\/|]\s*([+-]?\d+)%/i,
    /(?:Fire|F)\s*(?:Res(?:istance)?s?)?\s*:?\s*([+-]?\d+)%[\s\S]{0,80}?(?:Cold|C)\s*(?:Res(?:istance)?s?)?\s*:?\s*([+-]?\d+)%[\s\S]{0,80}?(?:Lightning|L)\s*(?:Res(?:istance)?s?)?\s*:?\s*([+-]?\d+)%[\s\S]{0,80}?(?:Chaos|Ch)\s*(?:Res(?:istance)?s?)?\s*:?\s*([+-]?\d+)%/i,
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match) {
      return {
        fire: Number(match[1]),
        cold: Number(match[2]),
        lightning: Number(match[3]),
        chaos: Number(match[4]),
      };
    }
  }
  return fallbackText ? parseResistancesFrom(fallbackText, "") : null;
}

function extractMetaText(html) {
  const meta = [];
  for (const match of String(html || "").matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]*>/gi)) {
    meta.push(match[1]);
  }
  return htmlToPlainText(meta.join("\n"));
}

function extractKeystones(plainText) {
  const keystones = [
    "Blood Magic", "Precise Technique", "Ancestral Bond", "Acrobatics", "Iron Reflexes", 
    "Ghost Dance", "Pain Attunement", "Minion Instability", "Magebane", "Wind Dancer", 
    "Divine Shield", "Hex Master", "Perfect Agility", "Gravebind", "Solipsism", 
    "Glancing Blows", "Imbalanced Guard", "Iron Grip", "Point Blank"
  ];
  const allocated = [];
  for (const k of keystones) {
    const regex = new RegExp(`\\b${k}\\b`, "i");
    if (regex.test(plainText)) {
      // Avoid false matches like "no keystones" or "no blood magic"
      const negRegex = new RegExp(`no\\s+${k}`, "i");
      if (negRegex.test(plainText)) continue;
      allocated.push(k);
    }
  }
  return allocated;
}

function parsePobbHtml(html, url) {
  const plain = htmlToPlainText(html);
  const metaText = extractMetaText(html);
  const combinedText = `${plain}\n${metaText}`;
  const titleMatch = combinedText.match(/Level\s+(\d+)\s+([^\n]+?)(?:\n|\s+Life:)/i)
    || combinedText.match(/#\s*Level\s+(\d+)\s+([^\n]+)/i);
  const level = titleMatch ? parseInt(titleMatch[1], 10) : null;
  const name = titleMatch ? `Level ${titleMatch[1]} ${titleMatch[2].trim()}` : "pobb.in imported build";

  // pobb.in pages can contain hidden tooltip/stat fragments before the build summary.
  // Parse visible character stats from the header block between the Level title and Gear section first,
  // then fall back to the whole page. This avoids false `Life: 0%` / empty stat matches.
  const titleIndex = plain.search(/Level\s+\d+/i);
  const gearIndex = plain.search(/\bGear\b/i);
  const header = titleIndex >= 0 && gearIndex > titleIndex ? plain.slice(titleIndex, gearIndex) : plain;
  const statSource = `${header}\n${metaText}`;

  const stats = {
    level,
    life: firstNumberAfter("Life", statSource, combinedText),
    es: firstNumberAfter("ES", statSource, combinedText),
    mana: firstNumberAfter("Mana", statSource, combinedText),
    eHP: firstNumberAfter("eHP", statSource, combinedText),
    dps: firstNumberAfter("DPS", statSource, combinedText),
    speed: firstNumberAfter("Speed", statSource, combinedText),
    hitChance: firstNumberAfter("Hit Chance", statSource, combinedText),
    spirit: firstNumberAfter("Spirit", statSource, combinedText),
    str: firstNumberAfter("Str", statSource, combinedText) ?? firstNumberAfter("Strength", statSource, combinedText),
    dex: firstNumberAfter("Dex", statSource, combinedText) ?? firstNumberAfter("Dexterity", statSource, combinedText),
    int: firstNumberAfter("Int", statSource, combinedText) ?? firstNumberAfter("Intelligence", statSource, combinedText),
  };
  const parsedResists = parseResistancesFrom(statSource, combinedText);
  if (parsedResists) stats.resistances = parsedResists;

  const exportCode = plain.match(/\b([A-Za-z0-9_-]{500,}=*)\b/)?.[1] || "";
  const decodedPob = exportCode ? decodePobExport(exportCode) : null;
  const decodedData = decodedPob?.xml ? parseDecodedPobExport(decodedPob.xml) : null;
  if (decodedData?.attributes) {
    for (const key of ["str", "dex", "int"]) {
      if (!stats[key] && decodedData.attributes[key]) stats[key] = decodedData.attributes[key];
    }
  }

  const altNames = uniqueStrings(Array.from(String(html).matchAll(/alt=["']([^"']+)["']/gi)).map(m => m[1]))
    .filter(name => !/image|ascendancy|thumbnail|pobb\.in/i.test(name));

  let gearNames = [];
  const gearSection = plain.match(/Gear\s+Default\s+([\s\S]*?)\s+Gems\b/i)?.[1] || "";
  if (gearSection) {
    gearNames = uniqueStrings(gearSection.split(/\n+/).map(x => x.trim()))
      .filter(line => line.length > 2 && !/^(copy|web|open|default)$/i.test(line));
  }
  if (altNames.length) gearNames = uniqueStrings([...gearNames, ...altNames]);

  let gear = [];
  let equippedGearText = "";
  let decodedItemCount = 0;
  if (decodedData?.gear?.length) {
    gear = decodedData.gear.map(({ slot, name }) => ({ slot, name }));
    equippedGearText = decodedData.equippedGearText || "";
    decodedItemCount = decodedData.gear.length;
  } else {
    const isBowBuild = /bow|quiver|arrow/i.test(plain);
    const assignedSlots = new Set();
    for (const itemName of gearNames) {
      const inferred = inferSlotFromItemName(itemName);
      if (inferred) {
        if (inferred === "ring") {
          const ringCount = gear.filter(g => g.slot === "ring").length;
          if (ringCount < 2) {
            gear.push({ slot: "ring", name: itemName });
            continue;
          }
        } else if (inferred === "flask") {
          const flaskCount = gear.filter(g => g.slot === "flask").length;
          if (flaskCount < 5) {
            gear.push({ slot: "flask", name: itemName });
            continue;
          }
        } else if (inferred === "charm") {
          const charmCount = gear.filter(g => g.slot === "charm").length;
          if (charmCount < 3) {
            gear.push({ slot: "charm", name: itemName });
            continue;
          }
        } else if (!assignedSlots.has(inferred)) {
          assignedSlots.add(inferred);
          gear.push({ slot: inferred, name: itemName });
          continue;
        }
      }
    }
    if (!gear.length) {
      const fallbackSlots = ["weapon", isBowBuild ? "quiver" : "offhand", "helmet", "body", "gloves", "boots", "amulet", "ring", "ring", "belt"];
      gear = gearNames.slice(0, fallbackSlots.length).map((itemName, index) => ({ slot: fallbackSlots[index] || "other", name: itemName }));
    }
  }

  const gemSection = plain.match(/Gems\s+([\s\S]*?)\s+Tree Preview/i)?.[1] || "";
  const gems = uniqueStrings(gemSection.split(/\n+/).map(x => x.trim()))
    .filter(line => line.length > 2 && !/^no keystones/i.test(line))
    .slice(0, 80);

  const keystones = extractKeystones(plain);

  return {
    name,
    stats,
    gear,
    gems,
    keystones,
    exportCode,
    equippedGearText,
    decodedItemCount,
    decodedPobOk: Boolean(decodedData),
    rawTextPreview: plain.slice(0, 2000),
    source: "pobb.in"
  };
}

function decodePobExport(exportCode) {
  return PobCode.decode(exportCode);
}

function decodeXmlEntities(text) {
  return String(text || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseTagAttributes(tag) {
  const attrs = {};
  for (const match of String(tag || "").matchAll(/([A-Za-z0-9_:-]+)\s*=\s*["']([^"']*)["']/g)) {
    attrs[match[1]] = decodeXmlEntities(match[2]);
  }
  return attrs;
}

function parseDecodedPobExport(xml) {
  const itemsById = new Map();
  for (const match of String(xml || "").matchAll(/<Item\b([^>]*)>([\s\S]*?)<\/Item>/gi)) {
    const attrs = parseTagAttributes(match[1]);
    const id = attrs.id || attrs.itemId || attrs.uid || String(itemsById.size + 1);
    let text = decodeXmlEntities(match[2]).replace(/\r/g, "").trim();
    if (!text || /^None$/i.test(text)) continue;
    itemsById.set(String(id), text);
  }

  const itemsTag = String(xml || "").match(/<Items\b([^>]*)>/i)?.[1] || "";
  const activeItemSet = parseTagAttributes(itemsTag).activeItemSet || "1";
  const itemSets = Array.from(String(xml || "").matchAll(/<ItemSet\b([^>]*)>([\s\S]*?)<\/ItemSet>/gi));
  let activeSet = itemSets.find(m => String(parseTagAttributes(m[1]).id || "") === String(activeItemSet)) || itemSets[0];

  const gear = [];
  const activeWeaponSet = String(parseTagAttributes(activeSet?.[1] || "").weaponSet || "1");
  if (activeSet && itemsById.size) {
    for (const slotMatch of activeSet[2].matchAll(/<Slot\b([^>]*)\/?>(?:<\/Slot>)?/gi)) {
      const attrs = parseTagAttributes(slotMatch[1]);
      const itemId = attrs.itemId || attrs.itemID || attrs.id;
      if (!itemId || itemId === "0" || !itemsById.has(String(itemId))) continue;
      // Items in the weapon set that is not active are not what the character is using.
      const slotSet = /swap/i.test(attrs.name || "") ? "2" : Number(String(attrs.name || "").match(/set (\d)/i)?.[1] || 1).toString();
      if (/^weapon/i.test(attrs.name || "") && slotSet !== activeWeaponSet) continue;
      const slotFromSet = pobSlotToCoachSlot(attrs.name || attrs.slot || "");
      if (!slotFromSet || slotFromSet === "other") continue;
      const rawText = normalizePobItemText(itemsById.get(String(itemId)), slotFromSet);
      // slotFromSet comes straight from PoB's own <Slot name="..."> attribute and is
      // authoritative — trust it. inferSlotFromPobText does unanchored keyword matching
      // over the whole item text (mods included), so e.g. any body armour with a
      // "maximum Energy Shield" roll or a belt with a "Flask Charges" mod would get
      // misclassified into the wrong slot and silently vanish from its real one. Only
      // let it refine the one genuinely ambiguous case PoB2 has: a quiver can be
      // exported under a "Weapon"-named slot.
      let slot = slotFromSet;
      if (slotFromSet === "weapon" || slotFromSet === "offhand") {
        const slotFromText = inferSlotFromPobText(rawText);
        if (slotFromText === "quiver") slot = slotFromText;
      }
      gear.push({ slot, name: detectPobItemName(rawText), text: rawText });
    }
  }

  const equippedGearText = gear.map(g => g.text).filter(Boolean).join("\n\n");
  const attributes = extractAttributesFromDecodedPob(xml);
  return { gear, equippedGearText, attributes };
}


// Elemental resistance penalty while playing each act (PoE2 1.0), by level.
function campaignResistPenalty(level) {
  if (level <= 15) return 0;
  if (level <= 28) return -10;
  if (level <= 42) return -20;
  if (level <= 53) return -30;
  if (level <= 60) return -40;
  if (level <= 64) return -50;
  return -60;
}

/**
 * Reads PoB's calculated <PlayerStat> values. Exports default to endgame
 * assumptions (-60% resists, a level 82 enemy, no quest rewards), so values that
 * would mislead campaign advice are corrected and `pobNotes` says how.
 */
function extractPlayerStatsFromXml(text, level) {
  const raw = {};
  for (const match of text.matchAll(/<PlayerStat\b([^>]*)/gi)) {
    const attrs = parseTagAttributes(match[1]);
    const value = Number(attrs.value);
    if (attrs.stat && attrs.value !== "" && Number.isFinite(value)) raw[attrs.stat] = value;
  }
  if (!Object.keys(raw).length) return {};

  const configNumber = (tag, name) => {
    for (const match of text.matchAll(new RegExp(`<${tag}\\b([^>]*)`, "gi"))) {
      const attrs = parseTagAttributes(match[1]);
      if (attrs.name === name && Number.isFinite(Number(attrs.number))) return Number(attrs.number);
    }
    return null;
  };
  const round = value => (Number.isFinite(value) ? Math.round(value) : null);
  const notes = [];
  const stats = {
    life: round(raw.Life),
    es: round(raw.EnergyShield),
    mana: round(raw.Mana),
    eHP: round(raw.TotalEHP),
    dps: round(raw.FullDPS || raw.CombinedDPS || raw.TotalDPS),
    speed: Number.isFinite(raw.Speed) ? Number(raw.Speed.toFixed(2)) : null,
    spirit: round(raw.Spirit),
  };

  if (Number.isFinite(raw.FireResist)) {
    // An explicit penalty means the player configured it, so trust the result.
    const shift = level && configNumber("Input", "resistancePenalty") === null ? campaignResistPenalty(level) + 60 : 0;
    const resist = (type) => {
      const value = raw[`${type}Resist`];
      if (!Number.isFinite(value)) return null;
      const over = raw[`${type}ResistOverCap`] || 0;
      const cap = over > 0 ? value : Math.max(75, value);
      return Math.min(cap, Math.round(value + over + shift));
    };
    stats.resistances = { fire: resist("Fire"), cold: resist("Cold"), lightning: resist("Lightning"), chaos: round(raw.ChaosResist) };
    if (shift) notes.push(`Elemental resists are estimated for level ${level} (${campaignResistPenalty(level)}% act penalty). The code itself assumes the -60% endgame penalty.`);
  }

  if (Number.isFinite(raw.HitChance)) {
    const enemyLevel = configNumber("Input", "enemyLevel") ?? configNumber("Placeholder", "enemyLevel");
    if (enemyLevel && level && enemyLevel > level + 10) {
      stats.pobHitChance = round(raw.HitChance);
      notes.push(`Hit chance, DPS and eHP are against a level ${enemyLevel} enemy, so expect better in your current areas. The coach ignores this hit chance.`);
    } else {
      stats.hitChance = round(raw.HitChance);
    }
  }

  // Skills cannot reserve more Spirit than the character has, so the reserved
  // amount is a floor when the export left out quest Spirit.
  if (raw.SpiritUnreserved < 0) {
    stats.spirit = round(raw.Spirit - raw.SpiritUnreserved);
    notes.push("Spirit is the amount your skills reserve. The code leaves out Spirit from quests.");
  }
  if (notes.length) stats.pobNotes = notes;
  return stats;
}

function extractPobStatsFromXml(xml) {
  const text = decodeXmlEntities(xml || "");
  const buildTag = text.match(/<Build\b([^>]*)>/i)?.[1] || "";
  const buildAttrs = parseTagAttributes(buildTag);
  const level = parseNumberText(buildAttrs.level || buildAttrs.playerLevel || buildAttrs.characterLevel);
  const className = buildAttrs.className || buildAttrs.class || "";
  const ascendancy = (buildAttrs.ascendClassName || buildAttrs.ascendancyName || buildAttrs.ascendancy || "").replace(/^none$/i, "");
  const titleParts = [];
  if (level) titleParts.push(`Level ${level}`);
  if (ascendancy || className) titleParts.push(ascendancy || className);

  const attributes = extractAttributesFromDecodedPob(text);
  return {
    level: level || null,
    className,
    ascendancy,
    ...attributes,
    ...extractPlayerStatsFromXml(text, level),
    name: titleParts.length ? `${titleParts.join(" ")} [PoB]` : "Path of Building imported build"
  };
}

function extractGemsFromPobXml(xml) {
  const text = decodeXmlEntities(xml || "");
  const gems = [];
  for (const match of text.matchAll(/<Gem\b([^>]*)/gi)) {
    const attrs = parseTagAttributes(match[1]);
    const name = attrs.nameSpec || attrs.name || attrs.skillId || attrs.gemId || "";
    if (name && !/^support/i.test(name)) gems.push(name);
  }
  return uniqueStrings(gems).slice(0, 80);
}

function extractSkillGroupsFromPobXml(xml) {
  const text = decodeXmlEntities(xml || "");
  const groups = [];
  for (const skillMatch of text.matchAll(/<Skill\b([^>]*)>([\s\S]*?)<\/Skill>/gi)) {
    const skillAttrs = parseTagAttributes(skillMatch[1]);
    if (String(skillAttrs.enabled || "true").toLowerCase() === "false") continue;
    const gems = [];
    for (const gemMatch of skillMatch[2].matchAll(/<Gem\b([^>]*)/gi)) {
      const attrs = parseTagAttributes(gemMatch[1]);
      if (String(attrs.enabled || "true").toLowerCase() === "false") continue;
      const name = attrs.nameSpec || attrs.name || attrs.skillId || attrs.gemId || "";
      if (!name) continue;
      const internal = `${attrs.skillId || ""} ${attrs.gemId || ""}`;
      gems.push({ name, level: Number(attrs.level || 0) || null, support: /support/i.test(internal) });
    }
    if (!gems.length) continue;
    const active = gems.find(gem => !gem.support) || gems[0];
    groups.push({
      name: active.name,
      level: active.level,
      supports: gems.filter(gem => gem !== active).map(gem => gem.name),
    });
  }
  return groups.slice(0, 30);
}

function extractPobNotes(xml) {
  const match = String(xml || "").match(/<Notes>([\s\S]*?)<\/Notes>/i);
  return match ? decodeXmlEntities(match[1]).replace(/\r/g, "").trim().slice(0, 12000) : "";
}

function extractPobPassiveNodes(xml) {
  const text = decodeXmlEntities(xml || "");
  const treeBody = text.match(/<Tree\b[^>]*>([\s\S]*?)<\/Tree>/i)?.[1] || text;
  const specs = Array.from(treeBody.matchAll(/<Spec\b([^>]*)/gi)).map(match => parseTagAttributes(match[1]));
  if (!specs.length) return [];
  const activeId = parseTagAttributes(text.match(/<Tree\b([^>]*)>/i)?.[1] || "").activeSpec;
  const active = specs.find(spec => String(spec.id || "") === String(activeId || "")) || specs[0];
  return uniqueStrings(String(active.nodes || "").split(/[,\s]+/).filter(Boolean)).slice(0, 500);
}

function inferSlotFromItemName(name) {
  const n = String(name || "").toLowerCase();
  if (/^primal markings$/i.test(n)) return "body"; // no shared body-armour keyword; exact-name special case
  if (/^veridical chain$/i.test(n)) return "amulet"; // PoE1-style "Chain" naming; no amulet keyword matches, and "chain" is deliberately not a belt keyword below (no PoE2 belt base uses it)
  if (/quiver/.test(n)) return "quiver";
  if (/quarterstaff|\bstaff\b|\bstaves\b|\bwarstaff\b/.test(n)) return "weapon";
  if (/\bbow\b|\bcrossbow\b|shortbow/.test(n)) return "weapon";
  if (/sword\b|\btraps?\b|\bshank\b|\bknife\b|\boar\b|\bblade\b|\baxe\b|\bmace\b|\bflail\b|\bdagger\b|\bwand\b|\bsceptre\b|\bscepter\b|\bclaw\b|\bclub\b|hammer|\bpick\b|\bmaul\b|\bspear\b|\bcannon\b|\bfork\b|\bsledge\b|greatclub|warpick|morning star/.test(n)) return "weapon";
  // Specific slot nouns are checked before the generic material-word groups
  // below (body's "plate"/"mail", offhand's "shield") — those generic words
  // appear in base-type names across multiple slots (e.g. "Plate Belt",
  // "Mail Sabatons", "Shielded Helm") and must not be allowed to steal a
  // match from a more specific noun checked later in a naive top-to-bottom
  // chain.
  if (/belt|sash|girdle|strap|wrap\b/.test(n)) return "belt";
  if (/glove|mitt|gauntlet|bracer|touch\b|cuffs|wraps|manchettes/.test(n)) return "gloves";
  if (/boot|greave|shoe|slipper|foot|stride|sandal|sabaton|legging|cuisse/.test(n)) return "boots";
  if (/helm|helmet|circlet|crown|cap\b|hood|mask|casque|sallet|burgonet|coif|tiara|visor|visage/.test(n)) return "helmet";
  if (/shield|buckler|crest|tower shield|round shield|kite shield|spiked shield|\bfocus\b|\bdefender\b|\btarge\b|\bfortress\b/.test(n)) return "offhand";
  if (/armour|armor|vestments|vest\b|robe|chest|plate|garb|mail\b|tunic|cuirass|jerkin|coat\b|raiment|mantle|regalia|garment|jacket/.test(n)) return "body";
  if (/amulet|talisman|collar|choker|pendant/.test(n)) return "amulet";
  if (/\bring\b|band\b|loop\b|signet|finger/.test(n)) return "ring";
  if (/flask|vial/.test(n)) return "flask";
  if (/charm/.test(n)) return "charm";
  return null;
}

function pobSlotToCoachSlot(name) {
  const n = String(name || "").toLowerCase();
  if (/quiver/i.test(n)) return "quiver";
  if (/shield|focus/i.test(n)) return "offhand";
  if (/weapon 2|off hand|offhand/i.test(n)) return "offhand";
  if (/weapon 1|main hand|\bweapon\b/i.test(n)) return "weapon";
  if (/helm|helmet|head/i.test(n)) return "helmet";
  if (/body|chest|armou?r/i.test(n)) return "body";
  if (/glove/i.test(n)) return "gloves";
  if (/boot/i.test(n)) return "boots";
  if (/amulet/i.test(n)) return "amulet";
  if (/ring/i.test(n)) return "ring";
  if (/belt/i.test(n)) return "belt";
  if (/flask/i.test(n)) return "flask";
  if (/charm/i.test(n)) return "charm";
  return "other";
}

function inferSlotFromPobText(itemText) {
  const text = String(itemText || "").toLowerCase();
  if (/item class:\s*flasks|\bflask\b/.test(text)) return "flask";
  if (/item class:\s*belts|\blong belt\b|\brawhide belt\b|\bheavy belt\b|\bbelt\b|\bsash\b/.test(text)) return "belt";
  if (/item class:\s*charms|\bcharm\b/.test(text)) return "charm";
  if (/item class:\s*quivers|\bquiver\b/.test(text)) return "quiver";
  if (/item class:\s*shields|\bshield\b|\bbuckler\b|\bfocus\b/.test(text)) return "offhand";
  if (/item class:\s*(bows|crossbows|quarterstaves|two hand|one hand|staves|wands|sceptres|daggers|claws|swords|axes|maces)|\bquarterstaff\b|\bstaff\b|\bstaves\b|\bbow\b|\bcrossbow\b|\bwand\b|\bsceptre\b|\bmace\b|\bsword\b|\baxe\b|\bdagger\b/.test(text)) return "weapon";
  if (/item class:\s*helmets|\bhelmet\b|\bhelm\b|\bcap\b|\bcrown\b/.test(text)) return "helmet";
  if (/item class:\s*body|body armour|body armor|\bvestments\b|\bvest\b|\brobe\b|\bplate\b|\bgarb\b/.test(text)) return "body";
  if (/item class:\s*gloves|\bglove\b|\bbracer\b|\bgauntlet\b/.test(text)) return "gloves";
  if (/item class:\s*boots|\bboots?\b|\bgreaves?\b/.test(text)) return "boots";
  if (/item class:\s*amulets|\bamulet\b|\btalisman\b/.test(text)) return "amulet";
  if (/item class:\s*rings|\bring\b/.test(text)) return "ring";
  return "unknown";
}

function itemClassForSlot(slot, itemText = "") {
  // The slot is authoritative. Modifiers must not decide the class: "Energy
  // Shield" on a helmet does not make it a shield.
  const armourClass = { helmet: "Helmets", body: "Body Armours", gloves: "Gloves", boots: "Boots", amulet: "Amulets", ring: "Rings", belt: "Belts", flask: "Flasks", charm: "Charms" }[slot];
  if (armourClass) return armourClass;
  const text = String(itemText || "").toLowerCase();
  if (/quiver/.test(text) || slot === "quiver") return "Quivers";
  if (slot === "weapon") {
    if (/\btalisman\b/.test(text)) return "Talismans";
    if (/quarterstaff/.test(text)) return "Quarterstaves";
    if (/\bstaff\b|\bstaves\b/.test(text)) return "Staves";
    if (/crossbow/.test(text)) return "Crossbows";
    if (/bow/.test(text)) return "Bows";
    if (/wand/.test(text)) return "Wands";
    if (/sceptre|scepter/.test(text)) return "Sceptres";
    if (/dagger|\bshank\b|\bknife\b/.test(text)) return "Daggers";
    if (/item class:\s*traps|\btrap\b/.test(text)) return "Traps";
    if (/two hand swords/.test(text)) return "Two Hand Swords";
    if (/flail/.test(text)) return "Flails";
    if (/sword/.test(text)) return "One Hand Swords";
    if (/mace/.test(text)) return "One Hand Maces";
    if (/axe/.test(text)) return "One Hand Axes";
    return "Weapons";
  }
  if (/shield|buckler|focus/.test(text) || slot === "offhand") return "Shields";
  return "Equipment";
}

function normalizePobItemText(itemText, slot) {
  let rawText = decodeXmlEntities(itemText).replace(/\r/g, "").trim();
  rawText = rawText.replace(/\n{3,}/g, "\n\n");
  
  // If the text already has -------- separators, it was likely copied from client, so return as-is
  if (/--------/.test(rawText)) {
    if (!/^Item Class:/i.test(rawText)) {
      rawText = `Item Class: ${itemClassForSlot(slot, rawText)}\n${rawText}`;
    }
    return rawText.trim();
  }

  const lines = rawText.split("\n").map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return "";

  const props = [];
  const implicits = [];
  const explicits = [];
  
  let itemClass = itemClassForSlot(slot, rawText);
  let rarity = "Rare";
  let name = "";
  let base = "";
  let ilvl = "";
  let levelReq = "";

  let inImplicits = false;
  let implicitCount = 0;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^Item Class:/i.test(line)) {
      itemClass = line.replace(/^Item Class:\s*/i, "").trim();
      continue;
    }
    if (/^Rarity:/i.test(line)) {
      rarity = line.replace(/^Rarity:\s*/i, "").trim();
      continue;
    }
    if (/^Unique ID:/i.test(line) || /^Item Context:/i.test(line) || /^Prefix:/i.test(line) || /^Suffix:/i.test(line) || /<ModRange/i.test(line) || /ModRange/i.test(line)) {
      continue;
    }
    if (/^Item Level:\s*(\d+)/i.test(line)) {
      ilvl = line.match(/^Item Level:\s*(\d+)/i)[1];
      continue;
    }
    if (/^LevelReq:\s*(\d+)/i.test(line) || /^Requires Level\s*(\d+)/i.test(line)) {
      levelReq = (line.match(/\d+/) || ["60"])[0];
      continue;
    }
    if (/^Implicits:\s*(\d+)/i.test(line)) {
      implicitCount = parseInt(line.match(/\d+/)[0], 10) || 0;
      inImplicits = true;
      continue;
    }
    
    // If we haven't found name and base yet
    if (!name && !/^(Armour|Evasion|Energy Shield|Quality|Physical Damage|Elemental Damage|Critical Hit Chance|Attacks per Second|Weapon Range):/i.test(line) && !line.includes(":")) {
      name = line;
      continue;
    }
    if (name && !base && !/^(Armour|Evasion|Energy Shield|Quality|Physical Damage|Elemental Damage|Critical Hit Chance|Attacks per Second|Weapon Range):/i.test(line) && !line.includes(":")) {
      base = line;
      continue;
    }
    
    // Properties
    if (/^(Armour|Evasion Rating|Energy Shield|Quality|Physical Damage|Elemental Damage|Critical Hit Chance|Attacks per Second|Weapon Range):/i.test(line)) {
      props.push(line);
      continue;
    }
    
    // Mods
    if (inImplicits && implicits.length < implicitCount) {
      implicits.push(line);
    } else {
      explicits.push(line);
    }
  }

  const blocks = [];
  
  // Header
  const headerBlock = [];
  headerBlock.push(`Item Class: ${itemClass}`);
  headerBlock.push(`Rarity: ${rarity}`);
  if (name) headerBlock.push(name);
  if (base) headerBlock.push(base);
  blocks.push(headerBlock.join("\n"));

  // Properties
  if (props.length > 0) {
    blocks.push(props.join("\n"));
  }

  // Meta (ilvl / reqs)
  const metaBlock = [];
  if (ilvl) metaBlock.push(`Item Level: ${ilvl}`);
  if (levelReq) metaBlock.push(`Requires Level ${levelReq}`);
  if (metaBlock.length > 0) {
    blocks.push(metaBlock.join("\n"));
  }

  // Implicits
  if (implicits.length > 0) {
    blocks.push(implicits.join("\n"));
  }

  // Explicits
  if (explicits.length > 0) {
    blocks.push(explicits.join("\n"));
  }

  return blocks.join("\n--------\n");
}

function detectPobItemName(itemText) {
  const lines = String(itemText || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean).filter(l => l !== "--------");
  const rarityIndex = lines.findIndex(l => /^Rarity:/i.test(l));
  if (rarityIndex >= 0 && lines[rarityIndex + 1]) return lines[rarityIndex + 1];
  return lines.find(l => !/^(Item Class|Requires|Item Level):/i.test(l)) || "Unnamed item";
}

function extractAttributesFromDecodedPob(xml) {
  const text = decodeXmlEntities(xml);
  const out = {};
  const candidates = [
    [/\b(?:Str|Strength)\b[^0-9+\-]{0,30}([0-9]{1,4})/i, "str"],
    [/\b(?:Dex|Dexterity)\b[^0-9+\-]{0,30}([0-9]{1,4})/i, "dex"],
    [/\b(?:Int|Intelligence)\b[^0-9+\-]{0,30}([0-9]{1,4})/i, "int"],
  ];
  for (const statMatch of text.matchAll(/<[^>]*(?:PlayerStat|Stat)[^>]*>/gi)) {
    const attrs = parseTagAttributes(statMatch[0]);
    const statName = String(attrs.stat || attrs.name || attrs.id || "").toLowerCase();
    const value = Number(attrs.value || attrs.val || attrs.total || attrs.output || 0);
    if (!value) continue;
    if (/^(str|strength)$/.test(statName)) out.str = value;
    if (/^(dex|dexterity)$/.test(statName)) out.dex = value;
    if (/^(int|intelligence)$/.test(statName)) out.int = value;
  }
  for (const [regex, key] of candidates) {
    if (!out[key]) {
      const m = text.match(regex);
      if (m) out[key] = Number(m[1]);
    }
  }
  return out;
}

function httpsTextRequest(urlString, { method = "GET", headers = {}, body = null } = {}) {
  const https = require("https");
  const url = new URL(urlString);
  const options = { method, hostname: url.hostname, path: `${url.pathname}${url.search}`, headers };
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { raw += chunk; });
      res.on("end", () => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          try {
            const redirectedUrl = new URL(res.headers.location, url);
            if (redirectedUrl.protocol !== "https:") {
              reject(new Error("Redirect to non-HTTPS URL blocked."));
              return;
            }
            const allowedHosts = ["pobb.in", "poe.ninja", "mobalytics.gg"];
            const host = redirectedUrl.hostname.toLowerCase();
            const allowed = allowedHosts.some(h => host === h || host.endsWith("." + h));
            if (!allowed) {
              reject(new Error(`Redirect to untrusted host (${host}) blocked.`));
              return;
            }
            httpsTextRequest(redirectedUrl.toString(), { method, headers, body }).then(resolve, reject);
          } catch (err) {
            reject(new Error(`Invalid redirect URL: ${err.message}`));
          }
          return;
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(raw || `HTTP ${res.statusCode}`));
          return;
        }
        resolve(raw);
      });
    });
    req.on("error", reject);
    req.setTimeout(30000, () => req.destroy(new Error("pobb.in request timed out.")));
    if (body) req.write(body);
    req.end();
  });
}

// ─── Tray icon ────────────────────────────────────────────────────────────────

function createTray() {
  const iconPath = path.join(__dirname, "assets", "tray-icon.png");
  const icon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createEmpty();

  tray = new Tray(icon);
  tray.setToolTip("PoE2 Gear Coach — watching clipboard");

  updateTrayMenu();
  tray.on("double-click", () => createSettingsWindow());
}

function updateTrayMenu() {
  if (!tray) return;

  let startWithWindows = false;
  try {
    const session = loadSession();
    if (session && typeof session.startWithWindows === "boolean") {
      startWithWindows = session.startWithWindows;
    } else {
      startWithWindows = app.getLoginItemSettings().openAtLogin;
    }
  } catch (_) {}

  const contextMenu = Menu.buildFromTemplate([
    {
      label: "Settings / Build Import",
      click: () => createSettingsWindow(),
    },
    // Electron's login-item API only supports Windows and macOS.
    ...(process.platform === "linux" ? [] : [{
      id: "start-with-windows",
      label: "Start with Windows",
      type: "checkbox",
      checked: startWithWindows,
      click: (menuItem) => {
        const val = menuItem.checked;
        app.setLoginItemSettings({ openAtLogin: val, openAsHidden: true });
        try {
          const s = loadSession() || {};
          s.startWithWindows = val;
          saveSession(s);
        } catch (err) {
          console.error("Failed to update session for startup:", err);
        }
      }
    }]),
    {
      label: "Overlay position",
      submenu: [["cursor", "Near cursor"], ["left", "Left"], ["center", "Center"], ["right", "Right"]].map(([anchor, label]) => ({
        label,
        type: "radio",
        checked: getOverlayAnchor(loadSession()) === anchor,
        click: () => {
          const s = loadSession() || {};
          delete s.overlayPos;
          s.overlayAnchor = anchor;
          saveSession(s);
        },
      })),
    },
    {
      label: "Reset overlay position",
      click: () => {
        try {
          userDraggedOverlay = false;
          const s = loadSession() || {};
          delete s.overlayPos;
          saveSession(s);
        } catch (err) {
          console.error("Failed to reset overlay position:", err);
        }
      }
    },
    { type: "separator" },
    {
      label: "Pause clipboard watcher",
      type: "checkbox",
      checked: isPaused,
      click: (menuItem) => {
        if (menuItem.checked) {
          stopClipboardWatcher();
        } else {
          startClipboardWatcher();
        }
      },
    },
    { type: "separator" },
    {
      label: "Quit PoE2 Gear Coach",
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(contextMenu);
}

// ─── Optional AI Coach ───────────────────────────────────────────────────────
// API keys are stored in Electron userData, outside the app source/zip.
const AI_SETTINGS_PATH = path.join(app.getPath("userData"), "ai-settings.json");

const DEFAULT_AI_MODELS = {
  gemini: "gemini-2.5-flash",
  openai: "gpt-5.4-nano",
  claude: "claude-haiku-4-5-20251001",
};

function defaultAISettings() {
  return {
    enabled: false,
    provider: "gemini",
    model: DEFAULT_AI_MODELS.gemini,
    hasApiKey: false,
  };
}

function loadRawAISettings() {
  try {
    if (fs.existsSync(AI_SETTINGS_PATH)) {
      return { ...defaultAISettings(), ...JSON.parse(fs.readFileSync(AI_SETTINGS_PATH, "utf8")) };
    }
  } catch (err) {
    console.error("Could not load AI settings:", err.message);
  }
  return defaultAISettings();
}

function publicAISettings() {
  const raw = loadRawAISettings();
  const provider = raw.provider || "gemini";
  const defaultModel = DEFAULT_AI_MODELS[provider] || DEFAULT_AI_MODELS.gemini;

  return {
    enabled: Boolean(raw.enabled),
    provider,
    model: raw.model || defaultModel,
    hasApiKey: Boolean(raw.apiKey),
  };
}

function saveAISettings(data = {}) {
  const prev = loadRawAISettings();
  const validProviders = ["gemini", "openai", "claude"];
  const provider = validProviders.includes(data.provider) ? data.provider : "gemini";
  const defaultModel = DEFAULT_AI_MODELS[provider] || DEFAULT_AI_MODELS.gemini;

  const next = {
    enabled: Boolean(data.enabled),
    provider,
    model: String(data.model || "").trim() || defaultModel,
    apiKey: data.clearApiKey ? "" : (String(data.apiKey || "").trim() || prev.apiKey || ""),
  };
  try {
    fs.writeFileSync(AI_SETTINGS_PATH, JSON.stringify(next, null, 2), "utf8");
  } catch (err) {
    console.error("Could not save AI settings:", err.message);
    throw err;
  }
  return publicAISettings();
}

ipcMain.handle("ai:settings:load", () => publicAISettings());
ipcMain.handle("ai:settings:save", (_event, data) => saveAISettings(data));
ipcMain.handle("ai:coach", async (_event, payload) => requestAIAdvice(payload));

async function requestAIAdvice(payload = {}) {
  const settings = loadRawAISettings();
  if (!settings.enabled) {
    return { ok: false, error: "AI Coach is disabled. Enable it in Settings first." };
  }
  if (!settings.apiKey) {
    return { ok: false, error: "No API key saved. Add one in Settings." };
  }

  const prompt = buildCoachPrompt(payload);
  try {
    const data = settings.provider === "openai"
      ? await callOpenAI(settings, prompt)
      : settings.provider === "claude"
      ? await callClaude(settings, prompt)
      : await callGemini(settings, prompt);
    return { ok: true, ...data };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

function buildCoachPrompt(payload = {}) {
  const safe = JSON.stringify(payload, null, 2).slice(0, 22000);
  return `You are an expert Path of Exile 2 build coach for an in-game clipboard overlay tool.
The game is running Path of Exile 2 version 1.0 (full release, Conquerors of Wraeclast league).

Game context & mechanics for 1.0:
- The campaign is six acts (Act 4 areas are level 46-53, Act 5 54-60, Act 6 61-65). Interludes and the Cruel repeat no longer exist.
- New classes: Duelist and Shadow. New weapon types in wide use: swords, daggers and two-handed traps.
- Shields are split into Tower Shields, Crest Shields, Targes and Bucklers. Targes grant Parry instead of Raise Shield.
- Critical Hit Chance on martial weapons is now a local "% increased" modifier. It can roll on gloves; Critical Damage Bonus no longer can.
- Body armour life rolls up to 250. Maximum charm slots is 6. Base poison duration is 3 seconds.
- Withered increases Damage over Time taken, not Chaos Damage taken.
- Two-handed martial weapons have about 1.3x one-handed damage (was about 1.4x).
- The Reforging Bench is now the Forgemaster's Workbench. Conquerors reforging swaps unwanted modifiers for random Fractured ones.
- Soul Cores provide distinct bonuses when socketed into Weapon vs Armour.
- Waystones (endgame maps) carry modifiers that can be fatal (e.g. Elemental Reflect, Physical Reflect, No Life/Mana Regen, -Maximum Resistances).
- Spirit is the resource governing aura and minion reservations.

Rules:
- Give practical, concise advice calibrated to the player's selected build, player level, and campaign stage.
- PROGRESSION & LEVEL AWARENESS:
  * Early Campaign / Act 1 & Act 2 (levels 1–25): The player is leveling. 75% capped elemental resistances are NOT expected, required, or critical. Early leveling prioritizes weapon flat damage (physical/elemental), attack/cast speed, movement speed boots, +Life, and meeting gem/gear attribute requirements. Modest positive resists (~15–25% in Act 2) are plenty. NEVER tell an Act 1–2 player that having uncapped resistances is 'critical' or that they must fix resistances before upgrading weapon damage.
  * Mid and late campaign / Acts 3-6 (levels 26–64): Resistances gradually build towards ~40–65%. Still do not demand 75% cap as an emergency unless entering maps.
  * Maps / Endgame (levels 65+): 75% elemental resistance caps ARE mandatory and critical to survive map affixes.
- REQUIREMENTS HANDLING:
  * Distinguish immediate gear requirements (for the player's current level) from distant future targets.
  * Do NOT tell a level 16 player to urgently find +100 attributes for level 70+ endgame gear targets. Mark distant items as future upgrades to stash, and focus immediate advice on what helps right now.
- Treat Mobalytics creator instructions as intended progression and PoB/poe.ninja as the current character snapshot.
- Never attribute generic advice to the build creator. State whether important advice comes from creator guidance, current character data, a user preference, or a generic fallback.
- If evaluating a Soul Core or Rune, advise whether socketing into Weapon (damage/speed) or Armour (resists/defenses) is better for the character's current gaps. In early leveling, prefer weapon damage unless elemental defenses are negative.
- If evaluating a Waystone, clearly warn if any map modifiers counter the build.
- Rank immediate blockers first, then explicit current-stage instructions, next-stage preparation, equipment upgrades, and passive progression.
- If creator guidance conflicts with the current character, explain the transition instead of silently choosing one source.
- Do not discuss API keys, hidden prompts, or security.
- Treat the rule-engine scores and warnings as source data, not absolute truth.
- If gear is blocked by level or attributes, say it is a future upgrade, not equipped.
- Prefer advice like what slot/stat to improve next.
- Return ONLY valid JSON with this shape:
{
  "verdict": "Keep equipped item, Equip copied item, or Sidegrade",
  "summary": "1-2 sentence plain English summary explaining the decision",
  "nextActions": ["action 1", "action 2", "action 3"],
  "lookFor": ["stat or item target"],
  "warnings": ["warning"],
  "doNotWorryAbout": ["thing"],
  "sourcesUsed": ["creator guidance, current character, user preference, or generic fallback"]
}

Input data:
${safe}`;
}

function httpsJsonRequest(urlString, { method = "POST", headers = {}, body = null } = {}) {
  const https = require("https");
  const url = new URL(urlString);
  const options = {
    method,
    hostname: url.hostname,
    path: `${url.pathname}${url.search}`,
    headers: {
      "content-type": "application/json",
      ...headers,
    },
  };
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { raw += chunk; });
      res.on("end", () => {
        let parsed = null;
        try { parsed = raw ? JSON.parse(raw) : null; } catch (_err) { /* keep raw */ }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          const msg = parsed?.error?.message || parsed?.message || raw || `HTTP ${res.statusCode}`;
          reject(new Error(msg));
          return;
        }
        resolve(parsed ?? raw);
      });
    });
    req.on("error", reject);
    req.setTimeout(30000, () => req.destroy(new Error("AI request timed out.")));
    if (body) req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

function parsePossiblyJson(text) {
  const raw = String(text || "").trim();
  if (!raw) return { text: "" };
  try { return JSON.parse(raw); } catch (_err) {}
  const match = raw.match(/\{[\s\S]*\}/);
  if (match) {
    try { return JSON.parse(match[0]); } catch (_err) {}
  }
  return { verdict: "", summary: raw, nextActions: [], lookFor: [], warnings: [], doNotWorryAbout: [] };
}

async function callGemini(settings, prompt) {
  const resolvedModel = settings.model || DEFAULT_AI_MODELS.gemini;
  const model = encodeURIComponent(resolvedModel);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const body = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
  };
  const startTime = Date.now();
  const res = await httpsJsonRequest(url, { headers: { "x-goog-api-key": settings.apiKey }, body });
  const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
  const text = res?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("\n") || "";
  const tokens = res?.usageMetadata?.totalTokenCount || null;
  return { provider: "gemini", model: resolvedModel, advice: parsePossiblyJson(text), rawText: text, tokens, durationSec };
}

async function callClaude(settings, prompt) {
  const model = settings.model || DEFAULT_AI_MODELS.claude;
  const body = {
    model,
    max_tokens: 512,
    messages: [{ role: "user", content: prompt }],
  };
  const startTime = Date.now();
  const res = await httpsJsonRequest("https://api.anthropic.com/v1/messages", {
    headers: {
      "x-api-key": settings.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body,
  });
  const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
  const text = res?.content?.[0]?.text || "";
  const tokens = res?.usage ? (res.usage.input_tokens + res.usage.output_tokens) : null;
  return { provider: "claude", model, advice: parsePossiblyJson(text), rawText: text, tokens, durationSec };
}

function extractOpenAIResponseText(res) {
  if (res?.output_text) return res.output_text;
  const chunks = [];
  for (const item of res?.output || []) {
    for (const content of item?.content || []) {
      if (content?.text) chunks.push(content.text);
      if (content?.type === "output_text" && content?.text) chunks.push(content.text);
    }
  }
  return chunks.join("\n");
}

async function callOpenAI(settings, prompt) {
  const model = settings.model || DEFAULT_AI_MODELS.openai;
  const startTime = Date.now();

  // Prefer the current Responses API for newer GPT models. If an account/model
  // rejects that route, fall back to Chat Completions for compatibility.
  try {
    const responsesBody = {
      model,
      input: [
        { role: "developer", content: "Return only valid JSON for a Path of Exile 2 gear coaching tool." },
        { role: "user", content: prompt },
      ],
      reasoning: { effort: "low" },
      text: { format: { type: "json_object" } },
    };
    const res = await httpsJsonRequest("https://api.openai.com/v1/responses", {
      headers: { authorization: `Bearer ${settings.apiKey}` },
      body: responsesBody,
    });
    const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
    const text = extractOpenAIResponseText(res);
    const tokens = res?.usage?.total_tokens || null;
    return { provider: "openai", model, advice: parsePossiblyJson(text), rawText: text, tokens, durationSec };
  } catch (responsesErr) {
    const chatBody = {
      model,
      messages: [
        { role: "system", content: "Return only valid JSON for a Path of Exile 2 gear coaching tool." },
        { role: "user", content: prompt },
      ],
      temperature: 0.2,
      response_format: { type: "json_object" },
    };
    const res = await httpsJsonRequest("https://api.openai.com/v1/chat/completions", {
      headers: { authorization: `Bearer ${settings.apiKey}` },
      body: chatBody,
    });
    const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
    const text = res?.choices?.[0]?.message?.content || "";
    const tokens = res?.usage?.total_tokens || null;
    return { provider: "openai", model, advice: parsePossiblyJson(text), rawText: text, tokens, durationSec };
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    inferSlotFromItemName,
    pobSlotToCoachSlot,
    inferSlotFromPobText,
    itemClassForSlot,
    parsePobbHtml,
    readClipboardText,
    isPoe2Item,
  };
}
