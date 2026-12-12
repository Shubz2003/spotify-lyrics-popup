# Spotify Lyrics Popup

Live, time-synced lyrics for **Spotify** in a small card that you can drag anywhere.

It's a **browser extension** (Brave / Chrome / Edge) plus an optional **tiny script** that makes the card **transparent and always on top of every app on your PC** (Windows).

- **Spotify only** — the Spotify web player (`open.spotify.com`) or the Spotify desktop app. YouTube and everything else are ignored.
- Synced lyrics from [LRCLIB](https://lrclib.net) — no API key, no login
- Drag it anywhere, resize it, change text size and opacity
- Play / pause button on the card
- **×** closes it everywhere until you bring it back (extension icon or tray icon)
- No installer, no `.exe`, no Node.js — the Windows part is one plain PowerShell script that ships with Windows

> Not affiliated with or endorsed by Spotify. "Spotify" is a trademark of Spotify AB. Lyrics come from LRCLIB's community database.

---

## Setup

### 1. Load the extension (all platforms)

1. Get this repo: `git clone https://github.com/Shubz2003/spotify-lyrics-popup.git` (or **Code → Download ZIP** and unzip).
2. Open `brave://extensions` (Chrome: `chrome://extensions`, Edge: `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the **repo's root folder** (the one containing `manifest.json`).
4. Open Spotify (`open.spotify.com`) and play a song. A lyrics card appears in the bottom-right of the page.

That alone already works on any web page. For the card to float **over all your apps** (not just the browser), add step 2.

### 2. Windows: card over every app (optional)

Double-click **`windows-overlay\Start-Lyrics-Overlay.vbs`**.

That's it. A transparent card appears at the bottom-centre of your screen, over whatever you're doing, and a small green dot shows up in the system tray (the `^` arrow by the clock). The extension detects the script automatically and hides its own in-page card, so you only ever see one card.

To start it automatically with Windows: right-click the tray dot → **Start with Windows**.

> **Downloaded the ZIP?** Windows may block scripts from a downloaded ZIP. Right-click the `.zip` → **Properties** → tick **Unblock** → OK, *then* unzip. (Cloning with git has no such issue.) If you see a security prompt when you run the script, choose **Open / Run**. The script is a plain text file — read it first if you like.

If nothing appears, double-click **`Start-Lyrics-Overlay-Debug.bat`** instead; it shows any error in a console window.

Needs Windows 10/11 with the built-in Windows PowerShell 5.1 (already installed). macOS / Linux: use the extension's in-page card.

---

## Using the card

| Do this | To |
|---|---|
| **Hover** the card | Show the controls |
| **Drag** the card (anywhere on it) | Move it — the position is remembered |
| Drag the **bottom-right corner** | Resize it |
| **A−  A+** | Smaller / larger text |
| **◔  ●** | More see-through / more solid |
| Green **round button** | Play / pause |
| **✕** | Close the card |

When you're not hovering the card, mouse clicks go straight through it to the app underneath.

**Bring a closed card back:** click the **extension icon** in the browser toolbar, or left-click the **tray icon**.

### Tray menu (right-click the green dot)

- **Show lyrics card** — bring the card back (left-click does the same)
- **Show sample card** — demo card so you can place and resize it when nothing is playing
- **Lyrics timing** — shift lyrics earlier/later by 0.5 s or 1 s
- **Reset position, size and look**
- **Start with Windows**
- **Quit**

### Extension menu (click the extension icon)

Shows what was detected, lets you switch the popup on/off, adjust lyric timing and background opacity, and reset the in-page card position. The card also hides itself while a video with sound plays in another tab.

---

## How it works

- The extension reads the now-playing info from the Spotify web player, fetches synced lyrics from LRCLIB, and shows them in the page.
- If the Windows script is running, the extension also sends it the current song over `127.0.0.1:38457`; the script draws the transparent always-on-top card. The script additionally reads the **Spotify desktop app** through Windows' media controls, so it works without the extension too.
- Only Spotify is used. Media from other apps or sites (e.g. YouTube) is deliberately ignored.

---

## Troubleshooting

- **Nothing appears** — play a song first. Tray menu → **Show sample card** checks the script is alive. For the web player, make sure the extension is loaded and the Spotify tab was reloaded once after loading it.
- **"No lyrics found"** — the song isn't in LRCLIB yet (more common for brand-new or niche tracks).
- **Lyrics slightly early/late** — tray menu → **Lyrics timing** (or the extension menu's timing slider).
- **Card hidden behind a game** — exclusive-fullscreen games draw over everything; use windowed/borderless mode.
- **Card is somewhere weird** — tray menu → **Reset position, size and look**.
- **Two cards** — shouldn't happen (the in-page card hides when the script runs). If it does, reload the browser tab.
- **Errors** — the script writes problems to `%APPDATA%\SpotifyLyricsOverlay\error.log`.

## Privacy

- No accounts, no analytics, no tracking.
- The only network request is to **lrclib.net**, sending the **song title, artist and duration** to look up lyrics. Results are cached locally.
- The script listens only on `127.0.0.1` and only accepts data from the browser extension (requests from web pages are rejected).
- The extension runs on all sites to show its card; it only reads the now-playing bar on `open.spotify.com` and whether a `<video>` is playing elsewhere.
- Settings are stored in `%APPDATA%\SpotifyLyricsOverlay\settings.json`.

## Project layout

```
manifest.json, spotify.js, background.js, overlay.js, video.js, popup.*   Browser extension (Manifest V3)
windows-overlay/Lyrics-Overlay.ps1            Transparent always-on-top card (PowerShell + WPF)
windows-overlay/Start-Lyrics-Overlay.vbs      Double-click to start it silently
windows-overlay/Start-Lyrics-Overlay-Debug.bat   Same, with a visible console for troubleshooting
```

## Contributing

Issues and pull requests are welcome.

## License

[MIT](LICENSE). Lyrics are provided by [LRCLIB](https://lrclib.net) and remain the property of their respective rights holders.
