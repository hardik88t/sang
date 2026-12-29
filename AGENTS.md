# Sang: notes for coding agents

Sang is a watch party: a small Node server (`server.js`) streams films from
the owner's folders and keeps every browser in a room on the same second.
The page is plain HTML/CSS/JS in `public/` (no build step). This repository
is **public and open source**: read "Privacy" before every commit.

## Layout

| Path | What |
| --- | --- |
| `server.js` | HTTP + WebSocket server: library, media, links, rooms, admin API |
| `room.js` | The room engine (sync, chat, calls, voice). Shared with the hosted version, so keep it free of Node-only APIs |
| `gate.js` | Who may come in: this PC, the tailnet, the internet; the one password |
| `settings.js` | Switches and library folders (`settings.json`), changed only through the admin API |
| `env.js`, `.env.schema` | Setup through Varlock; see the `varlock` skill |
| `ctl.js`, `bin/sang` | Talk to the running server from the PC; `sang` is what the Omarchy plugin runs |
| `public/` | The page, service worker (`sw.js`), saved-film store |
| `worker/` | The hosted Sang on Cloudflare: accounts, Library, rooms; `src/copies.js` and `src/copier.js` copy films into R2 |
| `converter/` | The container that turns a copied MKV into an MP4 (ffmpeg) |
| `plugins/omarchy` | Git submodule: [hardik88t/sang-omarchy](https://github.com/hardik88t/sang-omarchy) |
| `test/` | `node --test`; every test starts its own server on a free port |

## Rules

- **The server decides.** Anything a switch turns off, anything about who may
  do what, is enforced in `server.js`/`room.js`/`gate.js`, not just hidden in
  the page. Add a test in `test/` for each rule.
- **Folders are chosen on the PC.** No route or message may list, browse or
  read a path that isn't inside a library folder. A new folder by path comes
  only from the PC itself (loopback) or the admin API. Media is served only
  for video extensions; keep `..` and unknown folders at 404.
- **The Library** is media items (Drive videos, YouTube videos, plain video
  links, PC films) and **playlists**, which hold videos only. A playlist is
  either someone's own list, or follows one source (a Drive folder, a YouTube
  playlist, a zip link on the hosted Sang, a PC folder): the servers refuse adding to, reordering or taking out
  of that kind. Code,
  API and database call a playlist a *library*, its old name; the pages never
  do. A link played in a room, or a video watched, becomes an item of whoever
  did it, once (`keepWatched`; on the PC each device keeps its own list).
  Leaving a playlist never deletes the item. Anyone but internet visitors may
  manage playlists; a room plays only from its own (`canSelect`). Tests point
  `SANG_DRIVE_API` and `SANG_YOUTUBE_API` at a stand-in, never the real ones.
- **A video's name** is its owner's: only they rename it, an empty name brings back the
  one it came with, and the solo player shows it (`nameOf`). **Watched marks** made by
  hand are each person's own and never enter the history (`updated_at` 0 in
  `watch_progress`; `watched.json` on the PC). Picking many videos is
  `components/library/useSelect.tsx` (`e2e/select.spec.ts`).
- **Zip links (hosted Sang)** are listed from their end with Range requests
  (`worker/src/zips.js`); adding one copies the whole zip into R2 (a copy of
  kind `zip`, at most `SANG_ZIP_GB`), then the copier unpacks it: each video gets
  a copy of its own, kept while a playlist follows the zip, and the zip's copy is
  deleted once all are made (kept if one couldn't be). A video inside is a link to
  a made-up `zip.sang.invalid` address that Sang answers itself, only for those
  who may see the zip (`canSeeZipFilm`; so is the address of its copy), and is copied only like any link
  (`test/worker-zips.test.js`).
- **A queue is the room's and temporary; a playlist is kept.** Say *queue* in the
  pages, never *Up Next*. Watching solo runs `room.js` in the browser
  (`apps/web/src/lib/soloRoom.ts`), and asks `POST /api/play` what to load, which
  opens only what a room would.
- **The room waits for a stall, not a hiccup.** A player tells the room it's loading
  only through `apps/web/src/lib/filmStall.ts` once it has played: with film loaded it
  gets a second to recover, and Sang's own small jumps don't count
  (`e2e/hiccup.spec.ts`).
- **Every film download has a watchdog** (`filmstore.js`): whoever fetches a piece holds
  its lock and the player waits for it, so a connection gone silent must be given up. On a
  device with no space left, `apps/web/public/sw.js` reads one long request instead of 1 MB
  at a time (`e2e/silent.spec.ts`).
- **Only for you:** muting someone in a call, the ear button and the audio track
  stay on that device and are never sent to the room.
- **Room size** is counted in `room.js` at hello: the smaller of the room's own
  limit and the site's `maxPeople`, by person, with a dropped person's place held.
- **A room's rules** (`rules`: calls, chat, how many on a call) only narrow the
  site's switches: read what a room may do from `features(settings, room.rules)` in
  `room.js`, never from the switches alone (`test/room-rules.test.js`).
- **Pull to reload** is off unless a page is listed in `apps/web/src/lib/reload.ts`:
  list one only if a reload there loses nothing.
- **Storage is the last resort (hosted Sang).** A film is copied to R2 only when
  a player can't play its link, or when someone asks; a Drive video plays from
  Google and is copied only when someone asks, and so does a stream in pieces
  (.m3u8), which the converter reads from its site. YouTube is never copied. Opening, listing or queueing never copies, nothing is copied
  twice, and no banner or question suggests it (`test/worker-copies.test.js`).
- **Private, unlisted, public (hosted Sang).** `worker/src/access.js` says who
  may open or list a room, playlist or media item. Every new route or query
  that returns one goes through `canOpen` or `listedFor`, with a test in
  `test/worker-visibility.test.js` for another person *and* for the admin. The
  PC's Sang has no accounts, so the levels don't exist there. A room also opens
  for the people its owner added (`room_people`): read rooms with `findRoom(env,
  id, user)`, which says so in `added`.
- **On a TV (hosted Sang)** the TV fetches the film itself, by a link from
  `worker/src/cast.js` that asks again on every request whether its owner may play
  that film (`test/worker-cast.test.js`). The device that sent it stays the one in
  the room, not a companion: `apps/web/src/lib/castFollow.ts` holds the TV to the
  room's second. `e2e/cast.spec.ts` has a stand-in TV.
- **Setup goes in `.env.schema`** (with a description, type and default),
  never as a bare `process.env.X` nobody can discover. Day-to-day switches go
  in `settings.js`'s `SCHEMA`, and show up in `bin/sang`, the plugin and the
  README.
- **Versions are dates, and name themselves.** The version is the day it went
  live, in India's time, with a counter from the second one that day:
  `2026.12.23`, then `2026.12.23.2`. The deploy reads the live site's
  `/version.json` and names the next one (`worker/version.mjs`), and the
  account menu shows it under Sign out. Never type a version in by hand, and
  don't put one back in a `package.json`. When you put something live, say
  which version it became.
- **Fast checks.** A merge is tested and live in about a minute, and stays so. The
  tests have 75 seconds in a pull request, or it fails; a deploy over two minutes
  says so in its run. Make a slow test cheaper, never weaker: a shorter film, less
  sound to make again (that's the slow part), no fixed waits, and a file of its own
  for a long one, since files run at the same time. Don't raise the limit or skip a
  test. It goes live only once every job the deploy names passed, or the pull request
  passed on exactly the same files (`test/deploy.test.js`), so bring main into your
  branch before the last check: then a merge doesn't wait. The converter's image is
  made again only when `converter/` changes, and once a month
  (`worker/converter-image.mjs`); that deploy takes longer.
- **Writing:** UI text and comments are short and plain: say what happens,
  not how clever it is.
- Tests must not touch the real `~/.config/sang/settings.json` or state:
  pass `SANG_SETTINGS_FILE` and a temp `XDG_STATE_HOME`, as the existing
  tests do.
- Bump `CACHE` in `public/sw.js` when you change files it caches.

## Privacy (public repo)

Never commit: API keys, passwords, a real `*.ts.net` name, machine or user
names, home paths, real film titles, Cloudflare account or zone ids, logs or
media. Real values live in the git-ignored `.env` and `~/.config/sang/`.
Screenshots use made-up data (`docs/demo.js`, or the plugin's
`docs/demo-sang`). Run the `sang-privacy-check` skill before pushing.

## Commands

```sh
pnpm install && pnpm build && pnpm test   # all tests
PORT=8095 SANG_SETTINGS_FILE=/tmp/s.json XDG_STATE_HOME=/tmp/st node server.js   # a throwaway server
npx varlock load                   # what setup Sang will use (secrets hidden)
bin/sang help                      # the PC's controls
```

Skills in `.claude/skills/`: `sang-dev` (run and check a change),
`sang-privacy-check` (before every push), `sang-release`, `varlock`.
