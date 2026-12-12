# Spotify Lyrics Popup

Live, time-synced lyrics for whatever you're playing on **Spotify** — in a transparent, always-on-top card that floats over **every app on your PC**.

- **One download, nothing else to set up** (Windows 10/11) — no Node.js, no browser extension, no API key, no Spotify login
- Works with the **Spotify desktop app** *and* the **Spotify web player** (Brave, Chrome, Edge...)
- Synced lyrics from [LRCLIB](https://lrclib.net)
- Drag it anywhere, resize it, change text size and opacity — click-through everywhere else
- Play / pause button on the card
- Starts with Windows (you can turn that off)

> Not affiliated with or endorsed by Spotify. "Spotify" is a trademark of Spotify AB. Lyrics come from LRCLIB's community database.

---

## Install (Windows) — 3 steps

1. Download **`Spotify-Lyrics-Overlay-Setup-<version>.exe`** from the **[latest release](https://github.com/Shubz2003/spotify-lyrics-popup/releases/latest)**.
2. Run it. It installs for your user only (no admin rights) and starts right away.
   > **Windows may show "Windows protected your PC"** because the installer isn't code-signed yet (that costs money). Click **More info → Run anyway**. The full source is in this repo if you'd like to check or build it yourself.
3. Play a song in Spotify (desktop app or `open.spotify.com`). The lyrics card appears at the bottom-centre of your screen, over whatever app you're using. **That's it.**

A small green dot appears in the system tray (the `^` arrow by the clock) — that's the app. It starts automatically with Windows.

### Using the card

| Do this | To |
|---|---|
| **Hover** the card | Show the controls |
| **Drag** the card (anywhere on it) | Move it. Position is remembered |
| Drag the **bottom-right corner** | Resize it |
| **A−  A+** | Smaller / larger text |
| **◔  ●** | More see-through / more solid |
| Green **round button** | Play / pause (shows ▶ while paused) |
| **✕** | Close the card (bring it back by clicking the tray icon) |

Move the mouse away and clicks go straight through the card to the app underneath.

### Tray menu (right-click the green dot)

- **Show lyrics card** — bring the card back after closing it (left-click on the tray icon does the same)
- **Show sample card** — a demo card so you can place and resize it when nothing is playing
- **Lyrics timing** — shift lyrics earlier/later by 0.5 s or 1 s if they feel off
- **Reset position, size and look**
- **Start with Windows** — on by default
- **Quit**

To uninstall: *Settings → Apps → Installed apps → Spotify Lyrics Overlay*.

---

## How it works

Windows publishes what's playing (title, artist, play state, position) in its media controls — the same info behind the volume pop-up. Spotify's desktop app and Chromium browsers both publish to it. The app reads that, looks up synced lyrics on LRCLIB, and draws them. Nothing from Spotify's API is used, so there's no login.

Because it reads Windows' media controls, it shows lyrics for **whatever music is playing**. A browser reports the Spotify web player and e.g. YouTube the same way, so a music video on YouTube will also get lyrics if LRCLIB has a match (videos that the browser flags as video are ignored). For Spotify-only behaviour and video detection, add the optional extension below.

---

## Optional: browser extension

The extension is **not required** on Windows. Install it if you want any of these:

- the card **inside browser pages** (this is also the way to use the project on **macOS / Linux**),
- **exact** sync with the Spotify web player and **Spotify-only** detection,
- the card **hiding itself while a video with sound plays** in a tab.

1. Download this repo (**Code → Download ZIP**, unzip) or `git clone https://github.com/Shubz2003/spotify-lyrics-popup.git`.
2. Open `brave://extensions` (Chrome: `chrome://extensions`, Edge: `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the **repo's root folder** (the one with `manifest.json`).
4. Pin it from the puzzle-piece menu. Click its icon for settings (on/off, timing, opacity) — opening the menu also brings back a card you closed with **×**.

When the Windows app is running, the extension feeds it exact data and hides its own in-page card so you never see two. Without the Windows app, the extension shows its own card in the bottom-right of every page.

---

## Troubleshooting

- **Nothing appears** — make sure music is actually playing. Right-click the tray icon → **Show sample card** to check the app is alive. Check that Windows itself sees your player: playing media should appear in the volume pop-up (click the speaker icon).
- **"No lyrics found"** — the song isn't in LRCLIB yet (more common for brand-new or niche tracks).
- **Lyrics slightly early/late** — tray menu → **Lyrics timing**.
- **Card hidden behind a game** — exclusive-fullscreen games draw over everything; use windowed/borderless mode.
- **Card is somewhere weird** — tray menu → **Reset position, size and look**.
- **Port 38457 in use** — the optional extension link listens on `127.0.0.1:38457`; the app still works without it.
- **Extension card froze on the previous song** — reload the Spotify tab (the extension re-attaches by itself after reloads in recent versions).

## Privacy

- No accounts, no analytics, no tracking.
- The only network request is to **lrclib.net**, sending the **song title, artist and duration** to look up lyrics. Results are cached locally.
- The app only listens on `127.0.0.1` and only accepts data from the browser extension (requests from web pages are rejected).
- The extension runs on all sites to show its card; it only reads the now-playing bar on `open.spotify.com` and whether a `<video>` is playing elsewhere.

## Build from source

```bat
cd overlay-app
npm install
npm start          :: run it
npm run dist       :: build dist\Spotify-Lyrics-Overlay-Setup-<version>.exe
```

```
overlay-app/        Windows app (Electron): main.js, smtc.js (Windows media controls), lyrics.js (LRCLIB), index.html (the card)
manifest.json ...   Optional browser extension (Manifest V3): spotify.js, background.js, overlay.js, video.js, popup.*
```

If `npm run dist` fails with *"Cannot create symbolic link"* on Windows, enable **Developer Mode** (Settings → System → For developers) or run the terminal as administrator once.

## Contributing

Issues and pull requests are welcome.

## License

[MIT](LICENSE). Lyrics are provided by [LRCLIB](https://lrclib.net) and remain the property of their respective rights holders.
