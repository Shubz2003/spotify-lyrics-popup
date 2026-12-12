// Runs on open.spotify.com. Reads the now-playing bar and reports it to the
// background worker. It only reports on change (track, play/pause, seek), and
// the overlay interpolates the playback position itself.
(() => {
  const $ = (s) => document.querySelector(s);

  const toMs = (str) => {
    if (!str) return null;
    const parts = str.trim().split(":").map(Number);
    if (parts.some(Number.isNaN)) return null;
    return parts.reduce((acc, v) => acc * 60 + v, 0) * 1000;
  };

  function readTrack() {
    // Prefer the media session (language-independent), fall back to the DOM.
    let title, artists = [];
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    if (md && md.title && md.artist) {
      title = md.title.trim();
      artists = md.artist.split(/,\s*|\s*&\s*/).map((a) => a.trim()).filter(Boolean);
    }
    if (!title || !artists.length) {
      title = $('[data-testid="context-item-info-title"]')?.textContent?.trim();
      artists = [...document.querySelectorAll('[data-testid="context-item-info-artist"]')]
        .map((a) => a.textContent.trim())
        .filter(Boolean);
    }
    if (!title || !artists.length) return null;
    return {
      key: `${title}|${artists[0]}`,
      title,
      artists,
      durationMs: toMs($('[data-testid="playback-duration"]')?.textContent),
    };
  }

  function send(now) {
    try {
      chrome.runtime.sendMessage({ type: "now", now });
    } catch {
      // Extension was reloaded; this content script is orphaned.
      clearInterval(timer);
    }
  }

  const st = { key: null, playing: false, posMs: 0, anchor: 0 };
  let lastText = null;
  let lastChange = 0;
  let candKey = null;
  let candSince = 0;

  function tick() {
    const track = readTrack();
    const nowT = Date.now();

    if (!track) {
      if (st.key) {
        st.key = null;
        send(null);
      }
      return;
    }

    // Debounce a new track for a moment so the duration/position are fresh.
    if (track.key !== st.key) {
      if (track.key !== candKey) {
        candKey = track.key;
        candSince = nowT;
        return;
      }
      if (nowT - candSince < 700) return;
    }

    const text = $('[data-testid="playback-position"]')?.textContent?.trim() ?? null;
    const textChanged = text !== lastText;
    if (textChanged) {
      lastText = text;
      lastChange = nowT;
    }

    // Play/pause: use the button label when it's English, else fall back to
    // "did the position counter move recently".
    const label = $('[data-testid="control-button-playpause"]')?.getAttribute("aria-label") ?? "";
    const ms = navigator.mediaSession && navigator.mediaSession.playbackState;
    let playing;
    if (ms === "playing") playing = true;
    else if (ms === "paused") playing = false;
    else if (/^pause/i.test(label)) playing = true;
    else if (/^play/i.test(label)) playing = false;
    else playing = nowT - lastChange < 1600;

    const parsed = toMs(text) ?? 0;
    const expected = st.playing ? st.posMs + (nowT - st.anchor) : st.posMs;

    let pos = null;
    if (track.key !== st.key || playing !== st.playing) {
      pos = parsed + (playing ? 500 : 0); // displayed seconds are floored
    } else if (textChanged) {
      // The counter just ticked, so this is a precise moment to (re)sync.
      const actual = parsed + (playing ? 125 : 0);
      if (Math.abs(actual - expected) > (playing ? 400 : 1)) pos = actual;
    }
    if (pos === null) return;

    st.key = track.key;
    st.playing = playing;
    st.posMs = pos;
    st.anchor = nowT;

    send({
      key: track.key,
      title: track.title,
      artists: track.artists,
      durationMs: track.durationMs,
      playing,
      posMs: pos,
      anchor: nowT,
    });
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "toggle") $('[data-testid="control-button-playpause"]')?.click();
  });

  // Keepalive so the overlay app knows the browser is still reporting.
  setInterval(() => {
    if (!st.key) return;
    try {
      chrome.runtime.sendMessage({ type: "ping" });
    } catch {}
  }, 5000);

  const timer = setInterval(() => {
    try {
      tick();
    } catch {
      /* Spotify DOM mid-render; try again next tick */
    }
  }, 250);
})();
