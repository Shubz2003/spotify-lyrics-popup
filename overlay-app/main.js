// Transparent, always-on-top lyrics card for Windows.
//
// Standalone: it reads what's playing from Windows' media controls (Spotify desktop app or the
// Spotify web player in a Chromium browser), fetches synced lyrics from LRCLIB, and draws them.
// Optional: if the companion browser extension is running it pushes richer data to
// http://127.0.0.1:38457/state (exact web-player position, video detection) and takes priority.
//
// Hover the card to drag / resize / restyle it; everywhere else mouse clicks pass through.
const { app, BrowserWindow, Tray, Menu, screen, nativeImage, ipcMain } = require("electron");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const smtc = require("./smtc");
const { getLyrics } = require("./lyrics");

const PORT = 38457;
const DEF = { w: 400, h: 162, font: 15, opacity: 0.85, offset: 0, x: null, y: null, initialized: false };
const MIN = { w: 220, h: 90, font: 9, opacity: 0.1 };
const MAX = { font: 44 };
const EXT_FRESH_MS = 12000;
const CACHE_MAX = 80;

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let tray = null;
let state = null;
let preview = false;
let op = null; // current drag / resize gesture
let settings = { ...DEF };

// --- data sources ---
let extState = null; // last push from the browser extension
let extAt = 0;
let local = { now: null, lyrics: null, app: null }; // from Windows media controls
let est = null; // position estimator for players that don't report a timeline
let localShownAt = 0; // tray click -> bring a closed card back
let lyricsInflight = null;
let cache = {};

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
const cacheFile = () => path.join(app.getPath("userData"), "lyrics-cache.json");
const loadSettings = () => {
  try { settings = { ...DEF, ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")) }; } catch {}
  try { cache = JSON.parse(fs.readFileSync(cacheFile(), "utf8")); } catch { cache = {}; }
};
const saveSettings = () => {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings)); } catch {}
};
const saveCache = () => {
  try { fs.writeFileSync(cacheFile(), JSON.stringify(cache)); } catch {}
};

// ---------------- window ----------------
function applyBounds() {
  const primary = screen.getPrimaryDisplay().workArea;
  const w = clamp(settings.w, MIN.w, primary.width);
  const h = clamp(settings.h, MIN.h, primary.height);
  let x = settings.x, y = settings.y;
  if (x !== null && y !== null) {
    // Make sure the card is still reachable on a connected display.
    const wa = screen.getDisplayMatching({ x, y, width: w, height: h }).workArea;
    const ox = Math.min(x + w, wa.x + wa.width) - Math.max(x, wa.x);
    const oy = Math.min(y + h, wa.y + wa.height) - Math.max(y, wa.y);
    if (ox < 80 || oy < 40) x = y = null;
  }
  if (x === null || y === null) {
    x = Math.round(primary.x + (primary.width - w) / 2);
    y = Math.round(primary.y + primary.height - h - 24);
  }
  settings.w = w;
  settings.h = h;
  win.setBounds({ x, y, width: w, height: h });
}

function sendConfig() {
  win?.webContents.send("config", { font: settings.font, opacity: settings.opacity, preview });
}

function createWindow() {
  win = new BrowserWindow({
    width: DEF.w, height: DEF.h,
    transparent: true, frame: false, hasShadow: false, resizable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile("index.html");
  applyBounds();
  win.once("ready-to-show", () => win.showInactive());
}

// ---------------- state sent to the card ----------------
const extFresh = () => !!(extState && extState.now && Date.now() - extAt < EXT_FRESH_MS);

function emit() {
  let s;
  if (extFresh()) {
    s = { ...extState, shownAt: Math.max(extState.shownAt || 0, localShownAt) };
  } else {
    const l = local.lyrics && local.now && local.lyrics.key === local.now.key ? local.lyrics : null;
    s = { enabled: true, offset: settings.offset || 0, video: false, now: local.now, lyrics: l, shownAt: localShownAt };
  }
  s.ts = Date.now();
  state = s;
  win?.webContents.send("state", s);
}

// ---------------- Windows media controls ----------------
function choose(sessions) {
  const ok = sessions.filter(
    (s) => s.title && s.type !== "Video" && (s.status === "Playing" || s.status === "Paused")
  );
  const rank = (s) => (s.status === "Playing" ? 2 : 0) + (/spotify/i.test(s.app) ? 1 : 0);
  ok.sort((a, b) => rank(b) - rank(a));
  return ok[0] || null;
}

function onSessions(sessions) {
  const pick = choose(sessions);
  if (!pick) {
    local.now = null;
    local.app = null;
    est = null;
    return emit();
  }

  const artists = (pick.artist || "").split(/\s*[,;&]\s*/).filter(Boolean);
  if (!artists.length) artists.push(pick.artist || "");
  const key = `${pick.title}|${artists[0]}`;
  const playing = pick.status === "Playing";
  const t = Date.now();

  let posMs;
  if (pick.end > 0) {
    // The player reports a timeline: position at its last update + time elapsed since.
    posMs = pick.pos + (playing ? Math.max(0, pick.now - pick.updated) : 0);
    est = null;
  } else {
    // No timeline: count time ourselves from the start of the track.
    if (!est || est.key !== key) est = { key, posMs: 0, anchor: t, playing };
    else {
      if (est.playing) est.posMs += t - est.anchor;
      est.anchor = t;
      est.playing = playing;
    }
    posMs = est.posMs;
  }

  local.app = pick.app;
  local.now = { key, title: pick.title, artists, playing, posMs, anchor: t, durationMs: pick.end || null };

  const L = local.lyrics;
  if (!L || L.key !== key || (L.status === "error" && t - (L.at || 0) > 15000)) ensureLyrics(local.now);
  emit();
}

async function ensureLyrics(now) {
  if (lyricsInflight === now.key) return;
  lyricsInflight = now.key;
  local.lyrics = { key: now.key, status: "loading" };
  let res = cache[now.key];
  if (!res) {
    res = await getLyrics({ title: now.title, artists: now.artists, durationMs: now.durationMs });
    if (res.status !== "error") {
      cache[now.key] = res;
      const keys = Object.keys(cache);
      for (const k of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete cache[k];
      saveCache();
    }
  }
  lyricsInflight = null;
  // Publish unless the song already changed.
  if (!local.now || local.now.key === now.key) local.lyrics = { key: now.key, ...res, at: Date.now() };
  emit();
}

// ---------------- messages from the card ----------------
ipcMain.on("ready", () => { sendConfig(); if (state) win.webContents.send("state", state); });

// The window ignores the mouse (click-through) unless the pointer is over the visible card.
ipcMain.on("interactive", (_e, on) => {
  if (!win) return;
  if (on) win.setIgnoreMouseEvents(false);
  else if (!op) win.setIgnoreMouseEvents(true, { forward: true });
});

ipcMain.on("win-op", (_e, m) => {
  if (!win) return;
  if (m.op === "drag-start" || m.op === "resize-start") {
    // getBounds() can be a pixel off under fractional DPI scaling, so use our own saved size.
    op = { type: m.op === "drag-start" ? "drag" : "resize", sx: m.x, sy: m.y, b: { ...win.getBounds(), width: settings.w, height: settings.h } };
  } else if (m.op === "move" && op) {
    const dx = m.x - op.sx, dy = m.y - op.sy;
    if (op.type === "drag") {
      win.setBounds({ x: Math.round(op.b.x + dx), y: Math.round(op.b.y + dy), width: op.b.width, height: op.b.height });
    } else {
      const wa = screen.getDisplayMatching(op.b).workArea;
      op.size = {
        width: Math.round(clamp(op.b.width + dx, MIN.w, wa.width)),
        height: Math.round(clamp(op.b.height + dy, MIN.h, wa.height)),
      };
      win.setBounds({ x: op.b.x, y: op.b.y, ...op.size });
    }
  } else if (m.op === "end" && op) {
    const size = op.size || { width: op.b.width, height: op.b.height };
    const b = win.getBounds();
    op = null;
    Object.assign(settings, { x: b.x, y: b.y, w: size.width, h: size.height });
    saveSettings();
  }
});

// Play/pause: toggle the media session we're showing; fall back to the system media key.
let keyShell = null;
function ensureKeyShell() {
  if (keyShell && !keyShell.killed) return;
  keyShell = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "-"], {
    windowsHide: true, stdio: ["pipe", "ignore", "ignore"],
  });
  keyShell.on("exit", () => { keyShell = null; });
  keyShell.stdin.on("error", () => {});
  keyShell.stdin.write(
    "Add-Type -Namespace W -Name K -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte vk, byte sc, uint flags, UIntPtr extra);'\n"
  );
}
ipcMain.on("play-pause", () => {
  if (local.app && smtc.toggle(local.app)) return;
  ensureKeyShell();
  keyShell.stdin.write("[W.K]::keybd_event(0xB3,0,0,[UIntPtr]::Zero); [W.K]::keybd_event(0xB3,0,2,[UIntPtr]::Zero)\n");
});

ipcMain.on("adjust", (_e, m) => {
  if (m.font) settings.font = clamp(settings.font + m.font, MIN.font, MAX.font);
  if (m.opacity) settings.opacity = clamp(Math.round((settings.opacity + m.opacity) * 100) / 100, MIN.opacity, 1);
  saveSettings();
  sendConfig();
});

// ---------------- tray ----------------
function trayIcon() {
  const s = 32, buf = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5), i = (y * s + x) * 4;
      if (d < 14) { buf[i] = 0x60; buf[i + 1] = 0xd7; buf[i + 2] = 0x1e; buf[i + 3] = 255; } // BGRA #1ed760
    }
  return nativeImage.createFromBitmap(buf, { width: s, height: s });
}

const loginArgs = () => (app.isPackaged ? {} : { path: process.execPath, args: [app.getAppPath()] });

function showCard() {
  localShownAt = Date.now();
  emit();
}

function buildMenu() {
  const openAtLogin = app.getLoginItemSettings(loginArgs()).openAtLogin;
  const timing = [-1000, -500, 0, 500, 1000];
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Spotify Lyrics Overlay", enabled: false },
    { label: "Hover the card to drag, resize and restyle it", enabled: false },
    { type: "separator" },
    { label: "Show lyrics card", click: showCard },
    {
      label: "Show sample card (to place / resize it)", type: "checkbox", checked: preview,
      click: (item) => { preview = item.checked; sendConfig(); },
    },
    {
      label: "Lyrics timing",
      submenu: timing.map((v) => ({
        label: v === 0 ? "In sync (default)" : `${v > 0 ? "Later" : "Earlier"} by ${Math.abs(v) / 1000}s`,
        type: "radio", checked: (settings.offset || 0) === v,
        click: () => { settings.offset = v; saveSettings(); emit(); },
      })),
    },
    {
      label: "Reset position, size and look",
      click: () => { Object.assign(settings, { w: DEF.w, h: DEF.h, font: DEF.font, opacity: DEF.opacity, x: null, y: null }); saveSettings(); applyBounds(); sendConfig(); },
    },
    {
      label: "Start with Windows", type: "checkbox", checked: openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, ...loginArgs() }),
    },
    { type: "separator" },
    { label: "Quit", click: () => app.exit(0) },
  ]));
}

// ---------------- local server for the optional browser extension ----------------
function startServer() {
  http.createServer((req, res) => {
    const origin = req.headers.origin || "";
    // Only the browser extension may talk to us, not ordinary web pages.
    if (origin && !origin.startsWith("chrome-extension://")) { res.writeHead(403); return res.end(); }
    if (req.method === "POST" && req.url === "/state") {
      let body = "";
      req.on("data", (c) => { body += c; if (body.length > 2e6) req.destroy(); });
      req.on("end", () => {
        try {
          extState = JSON.parse(body);
          extAt = Date.now();
          emit();
          res.writeHead(204);
        } catch { res.writeHead(400); }
        res.end();
      });
      return;
    }
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("Spotify Lyrics Overlay is running");
  }).on("error", () => { /* port busy: run without the extension link */ }).listen(PORT, "127.0.0.1");
}

app.whenReady().then(() => {
  loadSettings();
  // First run of the installed app: start with Windows (can be turned off in the tray menu).
  if (!settings.initialized) {
    settings.initialized = true;
    saveSettings();
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true });
  }
  createWindow();
  tray = new Tray(trayIcon());
  tray.setToolTip("Spotify Lyrics Overlay (click to show the card)");
  tray.on("click", showCard);
  buildMenu();
  startServer();
  smtc.start(app.getPath("userData"), onSessions);
  setInterval(emit, 1000); // keep the card's freshness clock ticking even if nothing changes
});

app.on("before-quit", () => { smtc.stop(); keyShell?.kill(); });
app.on("window-all-closed", () => {}); // keep running in the tray
