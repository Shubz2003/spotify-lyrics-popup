# Spotify Lyrics Popup

Live, time-synced lyrics for whatever you're playing on **Spotify Web Player** — shown in a small floating card on any browser tab, or (optionally, Windows) as a transparent always-on-top card over **every app on your PC**.

- Works with **Brave, Chrome, Edge** and other Chromium browsers
- Synced lyrics from [LRCLIB](https://lrclib.net) — free, **no API key, no Spotify login**
- Drag it anywhere, resize it, change text size and opacity
- Play / pause button on the card
- Hides itself while a video with sound is playing in another tab
- One click on **×** closes it everywhere; click the extension icon to bring it back

> Not affiliated with or endorsed by Spotify. "Spotify" is a trademark of Spotify AB. Lyrics come from LRCLIB's community database.

## How it works

```
open.spotify.com tab ──(song + position)──▶ extension ──▶ lyrics card on every other tab
                                                │
                                                └──(localhost)──▶ optional Windows desktop overlay
```

The extension reads the now-playing bar of the Spotify Web Player, looks up synced lyrics on LRCLIB, and shows them. The optional desktop app receives the same data from the extension over `127.0.0.1` and draws it on top of all your windows.

**Requirement:** you must play music in the **Spotify Web Player** (`open.spotify.com`) in your browser. The Spotify desktop/mobile apps can't be read by a browser extension.

---

## 1. Install the browser extension

1. Download this repo: click **Code → Download ZIP** and unzip it, or run
   `git clone https://github.com/Shubz2003/spotify-lyrics-popup.git`
2. Open your browser's extensions page:
   - Brave: `brave://extensions`
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and select the **repo's root folder** (the one containing `manifest.json` — *not* the `overlay-app` folder).
5. (Recommended) Pin it: click the puzzle-piece icon in the toolbar → pin **Spotify Lyrics Popup**.

### Use it

1. Open **https://open.spotify.com**, sign in, play a song. Keep that tab open (it can be in the background).
2. Switch to any other tab (reload it once if it was open before you installed the extension). A lyrics card appears in the bottom-right corner.

| Card control | What it does |
|---|---|
| Green round button | Play / pause |
| Drag the top bar | Move the card |
| **▾** | Compact view (current line only) |
| **×** | Close everywhere until you click the extension icon again |

Click the **extension icon** to open its menu: on/off switch, lyric timing offset (±3 s if lyrics run early/late), background opacity, and a reset-position button. Opening the menu also brings back a card you closed with ×.

---

## 2. (Optional, Windows) Desktop overlay — lyrics over every app

A small [Electron](https://www.electronjs.org/) app draws a transparent, always-on-top lyrics card over everything on your screen (games in windowed mode, video calls, documents...). Mouse clicks pass through it except when you hover the card.

**Requirements:** Windows 10/11 and [Node.js](https://nodejs.org) 18 or newer.

```bat
cd overlay-app
npm install
```

Then start it by double-clicking **`overlay-app/start-overlay.vbs`** (no console window), or run `npm start`.

A green dot appears in the system tray (the `^` arrow by the clock). Keep Spotify Web Player open in your browser; the card appears at the bottom-centre of your screen when a song plays.

- **Hover the card** to drag it anywhere, resize it from the bottom-right corner, and use **A− / A+** (text size), **◔ / ●** (opacity), **✕** (close), and the play/pause button.
- **Tray icon (right-click):** show a sample card to position it when nothing is playing, reset position/size, start with Windows, quit.
- When the desktop overlay is running, the extension automatically hides its in-page card so you don't see two.
- Position, size, text size and opacity are remembered.

### Troubleshooting

- **Nothing shows up on other tabs** — reload those tabs once after installing; make sure a song is actually playing in `open.spotify.com`; click the extension icon and read the status line at the top ("Detected: … Lyrics: ok").
- **The card froze on the previous song** — the Spotify tab lost its connection to the extension (this happens if the extension was reloaded while the tab was open). Reload the Spotify tab. Recent versions re-attach automatically.
- **"No lyrics found"** — the song isn't in LRCLIB's database (more common for very new or niche tracks).
- **Lyrics are a bit early/late** — use the timing slider in the extension menu.
- **Spotify page is blank** — try disabling the extension to check; Brave Shields can also break the Spotify player (lion icon → Shields down for open.spotify.com).
- **`npm install` finished but the overlay won't start (Electron binary missing)** — run `node node_modules/electron/install.js` inside `overlay-app`. If it still produces no `node_modules/electron/dist/electron.exe`, delete `node_modules` and run `npm install` again.
- **Card doesn't appear in a fullscreen game** — exclusive-fullscreen games draw over everything; use windowed or borderless mode.
- **Port 38457 in use** — the desktop overlay listens on `127.0.0.1:38457`; quit whatever else uses it.

## Privacy

- No accounts, no analytics, no tracking.
- The only network request the extension makes is to **lrclib.net**, sending the **song title, artist and duration** to look up lyrics. Results are cached locally in the extension's storage.
- The desktop overlay only listens on `127.0.0.1` and only accepts data from the browser extension (requests from web pages are rejected).
- The extension runs on all sites so it can show the card on any page; it only reads the now-playing bar on `open.spotify.com` and whether a `<video>` is playing on other pages (nothing else is read or sent anywhere).

## Project layout

```
manifest.json     Extension manifest (Manifest V3)
spotify.js        Reads now-playing info from open.spotify.com
background.js     Fetches lyrics (LRCLIB), shares state, talks to the desktop app
overlay.js        The in-page lyrics card (Shadow DOM)
video.js          Detects playing videos so the card can step aside
popup.html/js     Extension menu
overlay-app/      Optional Windows desktop overlay (Electron)
```

## Contributing

Issues and pull requests are welcome. Spotify's web UI changes occasionally; if song detection breaks, the selectors in `spotify.js` (`data-testid` values) are the first place to look.

## License

[MIT](LICENSE). Lyrics are provided by [LRCLIB](https://lrclib.net) and remain the property of their respective rights holders.
