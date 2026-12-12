// Lyrics lookup on LRCLIB (https://lrclib.net): free, no API key.
const API = "https://lrclib.net/api";
const UA = "SpotifyLyricsOverlay/1.0 (https://github.com/Shubz2003/spotify-lyrics-popup)";

const clean = (s) =>
  s
    .replace(/\s*[\(\[].*?[\)\]]/g, "")
    .replace(/\s+-\s+.*$/, "")
    .trim();

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

async function getJSON(path, params) {
  const r = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`LRCLIB ${r.status}`);
  return r.json();
}

// Fuzzy search results must really be the same song, so we don't show lyrics of a different one.
function sameSong(r, title, artists) {
  const t1 = norm(clean(title)), t2 = norm(clean(r.trackName));
  const titleOk = t1 && t2 && (t1 === t2 || t1.includes(t2) || t2.includes(t1));
  const a2 = norm(r.artistName);
  const artistOk = artists.some((a) => {
    const a1 = norm(a);
    return a1 && a2 && (a1 === a2 || a1.includes(a2) || a2.includes(a1));
  });
  return titleOk && artistOk;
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
      const all = lists.flat().filter(Boolean).filter((r) => sameSong(r, title, artists));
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
  } catch {
    return { status: "error" };
  }
}

module.exports = { getLyrics, parseLRC };
