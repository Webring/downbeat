# Downbeat Player

**English** · [Русский](README.ru.md)

A practice player and musicality toolkit for hustle dancers (**Downbeat Player** + **Downbeat Deck**). Play your local music library directly from macOS/Windows via Downbeat Deck, or stream through **Yandex Music**, **Spotify**, and direct audio URLs. Includes a section repeater (`.repmus`) and a browser-side rhythm & phrase trainer.

**Live demo:** https://webring.github.io/hustle-music/

> Downbeat Player is an independent project and is not affiliated with Yandex or Spotify. Audio and playback rights stay on the respective streaming platforms.

## Features

- **Player** — one or several BPM ranges (double sliders), shuffle, "Pick tracks", a 90-second pass mode and single-track repeat. Ranges are stored in the URL, e.g. `#bpm=92-118,91-119`, so a setup can be shared as a link.
- **"Bring the action" signal** — plays when the track changes automatically (the track ended or the 90 seconds ran out). Manual skips are instant and silent. A default sound is bundled; you can pick your own file (kept in IndexedDB).
- **Tracks** — the whole database with search, sorting, an "All / Likes / Dislikes" filter, click-to-play and a link to the track in Yandex Music.
- **My tracks** — add Yandex links in `/album/…/track/…` format, Spotify track links (`open.spotify.com/track/…` or `spotify:track:…`), or direct audio URLs. BPM is required; title, artist and tags are optional (Spotify links auto-fill title and cover via public oEmbed). Edit and delete your entries. An existing catalog track gets your BPM and tags without appearing twice.
- **Spotify Embed (iframe)** — plays Spotify tracks through Spotify's official iFrame API with no Client ID, OAuth or 5-user limit. Supports seeking, real track position, 90-second mode and "Bring the action". Includes an in-browser iframe check (HTTPS, DRM, `open.spotify.com` reachability, and automatic 30-second preview detection). Full tracks require a Spotify Premium login in the same browser with third-party cookies allowed.
- **Tags** — edit tags on any track, search and filter the list, and select multiple tags for a practice queue. Tracks must match every selected tag. Queues can use all tracks, Yandex, audio URLs, or your own entries.
- **JSON** — the library and tags persist in localStorage. Download a compact, single-line JSON file and import it to merge with the current library; matching IDs are updated.
- **Audio authentication** — Bearer, Basic and API key headers. Credentials stay in the current tab's sessionStorage and are excluded from JSON; enter them again after importing elsewhere. The audio server must allow CORS for the app origin and selected headers. Audio is downloaded into memory before playback.
- **Fade-out** — direct audio URLs fade out over the last 1–30 seconds, before the track ends or the 90-second limit. These tracks also support seeking. Fades use Web Audio; the app cannot control the Yandex widget's volume.
- **Likes and dislikes** — a like just marks a track. A disliked track never enters the player but stays in the list. Stored in the browser.
- **Repeater** (`#repeater`) — set A–B boundaries in your own audio file, name the section and add it to the list. Play loops that section. Selecting its name loads the range without playback. The pencil lets you rename, update the range or delete a section. The browser remembers the last track and its sections. Export a project before switching tracks to keep a copy.
- **.repmus projects** — download and reopen a project through the repeater’s file picker. An uncompressed ZIP contains the original audio and `markup.json` (v1, named ranges in seconds, current A–B and signal setting). The repeater supports local files only because the Yandex widget cannot seek.
- **Rhythm trainer** (`#trainer`) — load a local audio file to estimate the BPM and the start of a 32-beat phrase, follow four rows of eight counts and find changes in sound at phrase boundaries (◆). Select a phrase to hear the preceding eight counts or hide the count and tap “Вот раз!” on each phrase start. Feedback uses the estimated grid. Adjust the BPM and first beat manually for uneven intros or extra bars. Tempo changes can cause drift. Files stay local and are released on reload.
- **Widget display** — the Yandex widget can be a floating window, embedded in the player card, a small "Yandex Music" button, or fully hidden (palette menu → "Yandex widget").
- **Clear error messages** — the app detects an insecure (http) page, an unreachable Yandex Music, a track that will not start, 30-second previews (no login or Plus subscription) and unavailable tracks, and tells you what to do.
- **Themes** — light, dark or system, plus five muted accents. The UI is responsive and works on phones.

## Quick start

Requires Node.js 22.18+.

```bash
cd app
npm install
npm run dev          # http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | dev server |
| `npm run build` | static build into `app/dist` — host it anywhere |
| `npm run build:html` | the whole app as a single `index.html` in the project root (~0.9 MB) |
| `npm run lint` | lint |
| `npm test` | run unit tests (library, Spotify helpers, auth, fade, rhythm analysis, .repmus) |

Things to know:

- The Yandex widget requires **http(s)**. The rhythm trainer works offline when you open the standalone `index.html` produced by `npm run build:html`.
- The widget only plays on a **secure context**: `localhost` or `https`. Over plain `http://<ip>` it answers `STOPPED`. For testing on other devices, serve the dev server over https (see below).
- Full tracks need a browser logged in to Yandex Music with a **Plus** subscription. Without it you get 30-second previews. If the browser blocks third-party cookies, the widget may not recognise your account.

### Dev server settings

Optional, in `app/.env.local` (not committed):

```
DEV_HOSTS=myhost.local   # extra host names the dev server answers to
DEV_POLL=1               # poll files for changes (network drives, WSL)
```

If `app/.cert/key.pem` and `app/.cert/cert.pem` exist, the dev server starts over https and listens on `0.0.0.0`, so a phone on the same network can open it. Create the certificates yourself (for example with [mkcert](https://github.com/FiloSottile/mkcert)); they are git-ignored.

## Deployment

`.github/workflows/deploy.yml` runs on every push and pull request: install, lint, test, build. A push to `main` additionally publishes `app/dist` to **GitHub Pages**.

To enable it in your own fork: *Settings → Pages → Build and deployment → Source: GitHub Actions*. The build uses relative asset paths (`base: "./"`), so it works under any sub-path.

## Track database

`app/src/data/tracks.json` contains tracks with their Yandex Music IDs and BPM. It is rebuilt by a script from a list of tracks with known tempo:

```bash
# tracks-bpm.json: [{ "name": "Artist - Title.mp3", "bpm": 118 }, ...]
node scripts/build-ym-db.mjs --source=tracks-bpm.json            # build
node scripts/build-ym-db.mjs --source=https://example.com/x.json # list by URL
node scripts/build-ym-db.mjs --source=... --limit=40             # trial run
node scripts/build-ym-db.mjs --source=... --refresh              # ignore the search cache
```

The script searches each track in Yandex Music and compares artist and title. Remixes, live versions and covers only match the same kind of version (their tempo differs). Tracks that are missing or cannot be matched confidently go to `scripts/ym-unmatched.json` with the best guess, for manual review. Search responses are cached in `scripts/.cache`.

## Limitations of the Yandex widget

Control goes through `postMessage` in the `display=bandlink-wiki` mode. This is an **undocumented partner integration**; Yandex may change or close it. For production use, agree on access with Yandex Music.

The protocol offers a track queue, pause, resume, next, previous and status events (`PLAYING`, `PAUSED`, `ENDED`, …). There is **no seek, no volume and no playback position**, so Yandex playback time is counted by the app, Yandex tracks have no fade-outs, and volume is set in the widget itself or by the system. These limitations do not apply to direct audio URLs.

## Project layout

| Path | Purpose |
|---|---|
| `app/src/lib/ym-widget.ts` | Yandex Music widget protocol (postMessage) |
| `app/src/lib/ym-status.ts` | detection of Yandex Music problems |
| `app/src/lib/player.ts` | player engine: queue, 90-second mode, signal, widget commands |
| `app/src/lib/tracks.ts` | catalog, custom library, tags and JSON |
| `app/src/lib/track-data.ts` | library schema and validation |
| `app/src/lib/audio-source.ts` | authenticated audio loading |
| `app/src/lib/signal.ts` | "Bring the action": default or custom sound |
| `app/src/lib/repeater.ts` | repeater for your own files |
| `app/src/lib/marks.ts` | likes and dislikes |
| `app/src/lib/settings.ts` | settings in localStorage and the URL |
| `app/src/components/ym-widget-frame.tsx` | the widget iframe (one for the whole app) and its display modes |
| `app/src/components/ym-notice.tsx` | error and hint messages |
| `app/src/pages/` | "Player", "Tracks" and "Repeater" pages |
| `scripts/build-ym-db.mjs` | track database builder |

Stack: Vite, React, TypeScript, Tailwind CSS 4, shadcn/ui (Base UI).
