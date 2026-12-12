const enabled = document.getElementById("enabled");
const offset = document.getElementById("offset");
const label = document.getElementById("offsetLabel");

const show = (ms) => (label.textContent = `${ms > 0 ? "+" : ""}${(ms / 1000).toFixed(1)}s`);

chrome.storage.local.get(["enabled", "offset"], (v) => {
  enabled.checked = v.enabled !== false;
  offset.value = v.offset || 0;
  show(Number(offset.value));
});

enabled.addEventListener("change", () => chrome.storage.local.set({ enabled: enabled.checked }));
offset.addEventListener("input", () => {
  show(Number(offset.value));
  chrome.storage.local.set({ offset: Number(offset.value) });
});
document.getElementById("reset").addEventListener("click", () => chrome.storage.local.remove("pos"));

chrome.storage.local.get(["now", "lyrics"], ({ now, lyrics }) => {
  const el = document.getElementById("status");
  if (!now) {
    el.textContent = "Spotify not detected. Reload your open.spotify.com tab, then play a song.";
    return;
  }
  const l = lyrics && lyrics.key === now.key ? lyrics.status : "…";
  el.textContent = `Detected: ${now.title} — ${now.artists.join(", ")} (${now.playing ? "playing" : "paused"}). Lyrics: ${l}`;
});

const bg = document.getElementById("bg");
const bgLabel = document.getElementById("bgLabel");
chrome.storage.local.get("bg", (v) => {
  bg.value = v.bg ?? 35;
  bgLabel.textContent = bg.value + "%";
});
bg.addEventListener("input", () => {
  bgLabel.textContent = bg.value + "%";
  chrome.storage.local.set({ bg: Number(bg.value) });
});

const pages = document.getElementById("pages");
chrome.storage.local.get("pages", (v) => (pages.checked = v.pages !== false));
pages.addEventListener("change", () => chrome.storage.local.set({ pages: pages.checked }));

// Clicking the extension icon brings the card back (after it was closed with ×).
chrome.storage.local.set({ dismissed: false, shownAt: Date.now() });
