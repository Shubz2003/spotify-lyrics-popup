const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("api", {
  onState: (cb) => ipcRenderer.on("state", (_e, s) => cb(s)),
  onConfig: (cb) => ipcRenderer.on("config", (_e, c) => cb(c)),
  ready: () => ipcRenderer.send("ready"),
  interactive: (on) => ipcRenderer.send("interactive", on),
  winOp: (m) => ipcRenderer.send("win-op", m),
  adjust: (m) => ipcRenderer.send("adjust", m),
  playPause: () => ipcRenderer.send("play-pause"),
});
