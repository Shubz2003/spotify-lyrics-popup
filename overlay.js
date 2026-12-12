// Floating lyrics popup, injected on every page. 
(() => {
  if (window.top !== window) return;

  const S = { enabled: true, offset: 0, compact: false, bg: 35, video: false, now: null, lyrics: null, pos: null };
  let host = null;
  let el = {};
  let timer = null;
  let timerWin = window;

  function startTimer(w = window) {
    stopTimer();
    timerWin = w;
    timer = w.setInterval(safeRender, 100); // pip window isn't throttled like a background tab
  }
  function stopTimer() {
    if (timer === null) return;
    try { timerWin.clearInterval(timer); } catch { /* window already gone */ }
    timer = null;
  }
  let sig = "";

  const CSS = `
    :host { all: initial; }
    .card {
      width: 320px; box-sizing: border-box; color: #fff;
      font: 13px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: rgba(18, 18, 18, var(--a, .35));
      -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
      border: 1px solid rgba(255, 255, 255, .08); border-radius: 14px;
      box-shadow: 0 10px 30px rgba(0, 0, 0, .45); overflow: hidden;
      user-select: none;
    }
    .head {
      display: flex; align-items: center; gap: 6px; padding: 8px 8px 8px 12px;
      cursor: grab; font-size: 11px; color: rgba(255, 255, 255, .6);
    }
    .head:active { cursor: grabbing; }
    .pp { display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 50%;
          background: #1ed760; color: #121212; flex: none; }
    .pp:hover { background: #3be477; color: #121212; }
    .pp svg { width: 11px; height: 11px; fill: currentColor; }
    .pp .i-play { display: none; }
    .paused .pp .i-play { display: block; }
    .paused .pp .i-pause { display: none; }
    .paused .pp { background: rgba(255, 255, 255, .85); }
    .title { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    button {
      all: unset; cursor: pointer; width: 20px; height: 20px; text-align: center;
      line-height: 20px; border-radius: 5px; color: rgba(255, 255, 255, .6); font-size: 14px;
    }
    button:hover { background: rgba(255, 255, 255, .12); color: #fff; }
    .card { text-shadow: 0 1px 4px rgba(0, 0, 0, .85); }
    .body { padding: 2px 14px 14px; text-align: center; }
    .l { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-height: 1.35em; }
    .prev, .next { font-size: 12px; color: rgba(255, 255, 255, .38); }
    .cur { font-size: 17px; font-weight: 700; margin: 5px 0; white-space: normal; color: #fff; }
    .paused .cur { color: rgba(255, 255, 255, .7); }
    .compact .prev, .compact .next { display: none; }
    .anim .cur { animation: in .25s ease-out; }
    @keyframes in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
    .msg { padding: 8px 0; color: rgba(255, 255, 255, .55); }
    .plain {
      max-height: 150px; overflow-y: auto; white-space: pre-wrap; text-align: center;
      color: rgba(255, 255, 255, .85); user-select: text;
    }
    .hide { display: none !important; }
    @media (prefers-reduced-motion: reduce) { .anim .cur { animation: none; } }
  `;

  function mount() {
    if (host) return;
    host = document.createElement("spotify-lyrics-popup");
    host.style.cssText = "position:fixed;z-index:2147483647;width:320px;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${CSS}</style>
      <div class="card">
        <div class="head">
          <button class="pp" title="Play / pause"><svg class="i-play" viewBox="0 0 16 16"><path d="M4 2.5v11l9.5-5.5z"/></svg><svg class="i-pause" viewBox="0 0 16 16"><path d="M3.5 2h3.5v12H3.5zM9 2h3.5v12H9z"/></svg></button>
          <span class="title"></span>
          <button class="cmp" title="Compact / expand">▾</button>
          <button class="x" title="Close (click the extension icon to bring it back)">×</button>
        </div>
        <div class="body">
          <div class="lines">
            <div class="l prev"></div><div class="l cur"></div><div class="l next"></div>
          </div>
          <div class="msg hide"></div>
          <div class="plain hide"></div>
        </div>
      </div>`;
    const q = (s) => root.querySelector(s);
    el = {
      card: q(".card"), head: q(".head"), title: q(".title"),
      lines: q(".lines"), prev: q(".prev"), cur: q(".cur"), next: q(".next"),
      msg: q(".msg"), plain: q(".plain"),
    };
    q(".pp").addEventListener("click", () => {
      try { chrome.runtime.sendMessage({ type: "toggle" }); } catch { /* extension was reloaded */ }
    });
    q(".x").addEventListener("click", () => {
      S.dismissed = true; // closes it in every tab; clicking the extension icon brings it back
      chrome.storage.local.set({ dismissed: true });
      refresh();
    });
    q(".cmp").addEventListener("click", () => {
      S.compact = !S.compact;
      chrome.storage.local.set({ compact: S.compact });
      sig = "";
    });
    enableDrag();
    (document.documentElement || document.body).appendChild(host);
    applyPos();
    addEventListener("resize", applyPos);
  }

  function unmount() {
    stopTimer();
    removeEventListener("resize", applyPos);
    host?.remove();
    host = null;
    sig = "";
  }

  function applyPos() {
    if (!host) return;
    const w = 320, h = host.offsetHeight || 120;
    if (S.pos) {
      const x = Math.min(Math.max(0, S.pos.x), Math.max(0, innerWidth - w));
      const y = Math.min(Math.max(0, S.pos.y), Math.max(0, innerHeight - h));
      host.style.left = x + "px";
      host.style.top = y + "px";
      host.style.right = host.style.bottom = "auto";
    } else {
      host.style.left = host.style.top = "auto";
      host.style.right = "24px";
      host.style.bottom = "24px";
    }
  }

  function enableDrag() {
    let drag = null;
    el.head.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      const r = host.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      el.head.setPointerCapture(e.pointerId);
    });
    el.head.addEventListener("pointermove", (e) => {
      if (!drag) return;
      S.pos = { x: e.clientX - drag.dx, y: e.clientY - drag.dy };
      applyPos();
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      if (S.pos) chrome.storage.local.set({ pos: S.pos });
    };
    el.head.addEventListener("pointerup", end);
    el.head.addEventListener("pointercancel", end);
  }

  function refresh() {
    const show = S.enabled !== false && S.pages !== false && !S.dismissed && !S.appUp && !S.video && S.now;
    if (!show) {
      unmount();
      return;
    }
    mount();
    el.card.style.setProperty("--a", String((S.bg ?? 35) / 100));
    el.title.textContent = `${S.now.title} — ${S.now.artists.join(", ")}`;
    sig = "";
    render();
    if (timer === null) startTimer();
  }

  function safeRender() {
    // After the extension is reloaded, orphaned scripts lose access to chrome.*
    if (!chrome.runtime?.id) {
      unmount();
      return;
    }
    render();
  }

  function setMessage(text) {
    el.lines.classList.add("hide");
    el.plain.classList.add("hide");
    el.msg.classList.remove("hide");
    el.msg.textContent = text;
  }

  function render() {
    if (!host || !S.now) return;
    const n = S.now;
    const L = S.lyrics && S.lyrics.key === n.key ? S.lyrics : null;
    el.card.classList.toggle("paused", !n.playing);
    el.card.classList.toggle("compact", !!S.compact);

    if (!L || L.status === "loading") return void (sig !== "load" && ((sig = "load"), setMessage("Searching lyrics…")));
    if (L.status === "none") return void (sig !== "none" && ((sig = "none"), setMessage("No lyrics found for this song")));
    if (L.status === "instrumental") return void (sig !== "inst" && ((sig = "inst"), setMessage("♪ Instrumental ♪")));
    if (L.status === "error") return void (sig !== "err" && ((sig = "err"), setMessage("Couldn't reach the lyrics service")));

    if (L.status === "plain") {
      if (sig !== "plain") {
        sig = "plain";
        el.msg.classList.add("hide");
        el.lines.classList.add("hide");
        el.plain.classList.remove("hide");
        el.plain.textContent = L.plain;
      }
      return;
    }

    // Synced lyrics
    const pos = (n.playing ? n.posMs + (Date.now() - n.anchor) : n.posMs) + (S.offset || 0);
    const lines = L.lines;
    let i = -1;
    for (let k = 0; k < lines.length && lines[k].t <= pos; k++) i = k;

    const s = `${n.key}#${i}#${S.compact}`;
    if (s === sig) return;
    const newTrack = !sig.startsWith(n.key + "#");
    sig = s;

    el.msg.classList.add("hide");
    el.plain.classList.add("hide");
    el.lines.classList.remove("hide");
    const text = (k) => (k >= 0 && k < lines.length ? lines[k].text : "");
    el.prev.textContent = text(i - 1);
    el.cur.textContent = i < 0 ? "♪" : text(i) || "♪";
    el.next.textContent = text(i + 1);

    if (!newTrack) {
      el.card.classList.remove("anim");
      void el.card.offsetWidth; // restart animation
      el.card.classList.add("anim");
    }
  }

  function absorb(values) {
    for (const k of ["enabled", "offset", "compact", "bg", "pages", "dismissed", "appUp", "video", "now", "lyrics", "pos"]) {
      if (k in values) S[k] = values[k] ?? (k === "enabled" ? true : k === "offset" ? 0 : k === "video" || k === "appUp" || k === "dismissed" ? false : null);
    }
  }

  chrome.storage.local.get(["enabled", "offset", "compact", "bg", "pages", "dismissed", "appUp", "video", "now", "lyrics", "pos"], (v) => {
    absorb(v);
    refresh();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const v = {};
    for (const k in changes) v[k] = changes[k].newValue;
    const onlyPos = Object.keys(v).length === 1 && "pos" in v;
    absorb(v);
    if (onlyPos) applyPos();
    else refresh();
  });
})();
