// Transparent, always-on-top lyrics card. The browser extension POSTs the current
// song + lyrics to http://127.0.0.1:38457/state. Hover the card to drag / resize / restyle it;
// everywhere else, mouse clicks pass straight through it.
const { app, BrowserWindow, Tray, Menu, screen, nativeImage, ipcMain } = require("electron");
const http = require("http");
const fs = require("fs");
const { spawn } = require("child_process");
const path = require("path");

const PORT = 38457;
const DEF = { w: 400, h: 162, font: 15, opacity: 0.85, x: null, y: null };
const MIN = { w: 220, h: 90, font: 9, opacity: 0.1 };
const MAX = { font: 44 };

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let tray = null;
let state = null;
let preview = false;
let op = null; // current drag / resize gesture
let settings = { ...DEF };

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
const loadSettings = () => {
  try { settings = { ...DEF, ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")) }; } catch {}
};
const saveSettings = () => {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings)); } catch {}
};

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

// --- messages from the card ---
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
      // Always set the original size explicitly: setPosition alone drifts the size under fractional DPI scaling.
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

// Play/pause = the Windows media key. Brave routes it to the tab that is playing audio (Spotify).
// A single long-lived PowerShell avoids paying its start-up time on every click.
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
function sendPlayPauseKey() {
  ensureKeyShell();
  keyShell.stdin.write("[W.K]::keybd_event(0xB3,0,0,[UIntPtr]::Zero); [W.K]::keybd_event(0xB3,0,2,[UIntPtr]::Zero)\n");
}
ipcMain.on("play-pause", sendPlayPauseKey);
app.on("before-quit", () => keyShell?.kill());

ipcMain.on("adjust", (_e, m) => {
  if (m.font) settings.font = clamp(settings.font + m.font, MIN.font, MAX.font);
  if (m.opacity) settings.opacity = clamp(Math.round((settings.opacity + m.opacity) * 100) / 100, MIN.opacity, 1);
  saveSettings();
  sendConfig();
});

// --- tray ---
function trayIcon() {
  const s = 32, buf = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5), i = (y * s + x) * 4;
      if (d < 14) { buf[i] = 0x60; buf[i + 1] = 0xd7; buf[i + 2] = 0x1e; buf[i + 3] = 255; } // BGRA #1ed760
    }
  return nativeImage.createFromBitmap(buf, { width: s, height: s });
}

function buildMenu() {
  const openAtLogin = app.getLoginItemSettings({ path: process.execPath, args: [app.getAppPath()] }).openAtLogin;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Spotify Lyrics Overlay", enabled: false },
    { label: "Hover the card to drag, resize and restyle it", enabled: false },
    { type: "separator" },
    {
      label: "Show sample card (to place / resize it)", type: "checkbox", checked: preview,
      click: (item) => { preview = item.checked; sendConfig(); },
    },
    {
      label: "Reset position, size and look",
      click: () => { settings = { ...DEF }; saveSettings(); applyBounds(); sendConfig(); },
    },
    {
      label: "Start with Windows", type: "checkbox", checked: openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, path: process.execPath, args: [app.getAppPath()] }),
    },
    { type: "separator" },
    { label: "Quit", click: () => app.exit(0) },
  ]));
}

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
          state = JSON.parse(body);
          win?.webContents.send("state", state);
          res.writeHead(204);
        } catch { res.writeHead(400); }
        res.end();
      });
      return;
    }
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("Spotify Lyrics Overlay is running");
  }).on("error", () => app.exit(1)).listen(PORT, "127.0.0.1");
}

app.whenReady().then(() => {
  loadSettings();
  createWindow();
  tray = new Tray(trayIcon());
  tray.setToolTip("Spotify Lyrics Overlay");
  buildMenu();
  startServer();
  ensureKeyShell(); // warm up so the first play/pause click is instant
});

app.on("window-all-closed", () => {}); // keep running in the tray
