// Runs in every frame of every page except Spotify. Tells the background worker
// whether a real video (visible, unmuted, playing) is playing here, so the lyrics
// popup can get out of the way.
(() => {
  let last = false;

  const playing = () =>
    [...document.querySelectorAll("video")].some(
      (v) => !v.paused && !v.ended && v.readyState > 2 && !v.muted && v.volume > 0 && v.videoWidth > 0 && v.offsetWidth >= 150
    );

  const report = (p) => {
    if (p === last) return;
    last = p;
    try {
      chrome.runtime.sendMessage({ type: "video", playing: p });
    } catch {
      clearInterval(timer); // extension was reloaded
    }
  };

  const timer = setInterval(() => report(playing()), 1000);
  addEventListener("pagehide", () => report(false));
})();
