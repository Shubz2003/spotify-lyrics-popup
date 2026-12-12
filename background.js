// Stores the now-playing state, fetches lyrics from LRCLIB (https://lrclib.net),
// and publishes both via chrome.storage.local so overlays on every tab can react.
const API = "https://lrclib.net/api";
const CACHE_MAX = 80;

let inflightKey = null;

// --- Push state to the optional Windows overlay app (overlay-app/) ---
const APP_URL = "http://127.0.0.1:38457/state";
const RELEVANT = ["enabled", "dismissed", "shownAt", "offset", "video", "now", "lyrics"];
let pushTimer = null;

function schedulePush() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(push, 80);
}

async function push() {
  const v = await chrome.storage.local.get(RELEVANT);
  const lyrics = v.now && v.lyrics && v.lyrics.key === v.now.key ? v.lyrics : null;
  let up = false;
  try {
    const r = await fetch(APP_URL, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({
        enabled: v.enabled !== false && !v.dismissed,
        shownAt: v.shownAt || 0,
        offset: v.offset || 0,
        video: !!v.video,
        now: v.now || null,
        lyrics,
        ts: Date.now(),
      }),
    });
    up = r.ok || r.status === 204;
  } catch {
    /* overlay app isn't running */
  }
  // Tell page overlays whether the desktop app is handling the display.
  const { appUp } = await chrome.storage.local.get("appUp");
  if (appUp !== up) await chrome.storage.local.set({ appUp: up });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && RELEVANT.some((k) => k in changes)) schedulePush();
});

let queue = Promise.resolve();

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === "now") handleNow(msg.now, sender.tab?.id);
  if (msg?.type === "ping") push();
  if (msg?.type === "toggle") togglePlayback();
  if (msg?.type === "video") {
    const id = `${sender.tab?.id}:${sender.frameId}`;
    queue = queue.then(() => setVideo(id, msg.playing)).catch(() => {});
  }
});

// Tracks which frames currently play a video; `video` is true if any do.
async function setVideo(id, playing, dropTab) {
  const { videoFrames = {} } = await chrome.storage.local.get("videoFrames");
  if (dropTab !== undefined) {
    for (const k of Object.keys(videoFrames)) if (k.startsWith(`${dropTab}:`)) delete videoFrames[k];
  } else if (playing) videoFrames[id] = 1;
  else delete videoFrames[id];
  await chrome.storage.local.set({ videoFrames, video: Object.keys(videoFrames).length > 0 });
}

// Don't carry stale state over a browser restart.
chrome.runtime.onStartup.addListener(() =>
  chrome.storage.local.set({ now: null, videoFrames: {}, video: false })
);

chrome.tabs.onRemoved.addListener(async (tabId) => {
  queue = queue.then(() => setVideo(null, false, tabId)).catch(() => {});
  const { now } = await chrome.storage.local.get("now");
  if (now && now.tabId === tabId) await chrome.storage.local.set({ now: null });
});

// After the extension is reloaded/updated, tabs that were already open keep scripts that can no longer
// reach it (that is why the card stops following the song). Re-inject into those tabs so no refresh is needed.
chrome.runtime.onInstalled.addListener(async () => {
  let tabs = [];
  try { tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }); } catch { return; }
  for (const tab of tabs) {
    try {
      if (tab.url?.startsWith("https://open.spotify.com/")) {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["spotify.js"] });
      } else {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["overlay.js"] });
        await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["video.js"] });
      }
    } catch {
      /* restricted page (Web Store, PDF viewer, ...) */
    }
  }
});

async function togglePlayback() {
  const { now } = await chrome.storage.local.get("now");
  if (now?.tabId != null) chrome.tabs.sendMessage(now.tabId, { type: "toggle" }).catch(() => {});
}

async function handleNow(now, tabId) {
  if (!now) {
    await chrome.storage.local.set({ now: null });
    return;
  }
  await chrome.storage.local.set({ now: { ...now, tabId } });

  const { lyrics } = await chrome.storage.local.get("lyrics");
  if (lyrics?.key === now.key && lyrics.status !== "loading") return;
  if (inflightKey === now.key) return;

  inflightKey = now.key;
  try {
    const { cache = {} } = await chrome.storage.local.get("cache");
    let result = cache[now.key];

    if (!result) {
      await chrome.storage.local.set({ lyrics: { key: now.key, status: "loading" } });
      result = await getLyrics(now);
      if (result.status !== "error") {
        cache[now.key] = result;
        const keys = Object.keys(cache);
        for (const k of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete cache[k];
        await chrome.storage.local.set({ cache });
      }
    }
    // Only publish if this is still the current song.
    if (inflightKey === now.key) {
      await chrome.storage.local.set({ lyrics: { key: now.key, ...result } });
    }
  } finally {
    if (inflightKey === now.key) inflightKey = null;
  }
}

const clean = (s) =>
  s
    .replace(/\s*[\(\[].*?[\)\]]/g, "")
    .replace(/\s+-\s+.*$/, "")
    .trim();

async function getJSON(path, params) {
  const r = await fetch(`${API}/${path}?${new URLSearchParams(params)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`LRCLIB ${r.status}`);
  return r.json();
}

async function getLyrics({ title, artists, durationMs }) {
  const artist = artists[0];
  const dur = durationMs ? Math.round(durationMs / 1000) : null;
  try {
    let hit = await getJSON("get", {
      track_name: title,
      artist_name: artist,
      ...(dur ? { duration: dur } : {}),
    });

    if (!hit) {
      const lists = await Promise.all([
        getJSON("search", { track_name: clean(title), artist_name: artist }),
        getJSON("search", { q: `${clean(title)} ${artist}` }),
      ]);
      const all = lists.flat().filter(Boolean);
      const close = dur ? all.filter((r) => Math.abs(r.duration - dur) <= 5) : all;
      const pool = close.length ? close : all;
      hit = pool.find((r) => r.syncedLyrics) || pool.find((r) => r.plainLyrics) || pool[0] || null;
    }

    if (!hit) return { status: "none" };
    if (hit.instrumental) return { status: "instrumental" };
    if (hit.syncedLyrics) {
      const lines = parseLRC(hit.syncedLyrics);
      if (lines.length) return { status: "ok", lines };
    }
    if (hit.plainLyrics) return { status: "plain", plain: hit.plainLyrics };
    return { status: "none" };
  } catch (e) {
    return { status: "error" };
  }
}

function parseLRC(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!stamps.length) continue;
    const line = raw.replace(/\[[^\]]*\]/g, "").replace(/<[^>]*>/g, "").trim();
    for (const m of stamps) {
      out.push({ t: Math.round((Number(m[1]) * 60 + Number(m[2].replace(":", "."))) * 1000), text: line });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
