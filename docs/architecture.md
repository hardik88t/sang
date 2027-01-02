# Architecture

Where things are in Sang, and why. Change it in the same pull request as the thing it describes.

## Decisions

| Question | Answer |
| --- | --- |
| Base branch | `claude/project-thread-jhenbk` in `hardik88t/sang`. A clean tree: the old code is not in it (read it on `main`). Branch from it, and open pull requests **into it, never into `main`**: a merge to `main` deploys the live site. |
| Live beta | A push to the base branch tests and deploys the beta address (own Worker, D1, R2, Durable Objects; nothing shared with the live site). |
| A computer at home | Not needed for anything. The Node server that ran on one lives on in today's Sang, and so do its guests without an account. |
| Language | TypeScript 7 strict everywhere, `noUncheckedIndexedAccess`. No plain JS. The Android app is Kotlin. |
| Tools | pnpm 10 workspace, Vite 8, React 19, TanStack Router + Query, Tailwind 4, Base UI, Hono 5, Drizzle on D1, zod (`zod/mini` in shared code), Vitest 5, `@cloudflare/vitest-plugin` for the Worker, Playwright, Biome for lint and format. |
| Packages | Consumed as TypeScript source (`exports` point at `src/index.ts`), no build step. No React, DOM or Workers types in `packages/*` unless the list below says so. |
| File size | 400 lines at most, checked on GitHub. |
| Addresses kept | `/r/:id`, `/invite` (the word is after the `#` now), `/l/:key`, `/signin`, `/playlist/:id`, `/video/:id`, `/share`. |

## Folders

```
packages/         what doesn't need a page or a server around it, and is tested without either
  kit/            store, backoff, ids, clock: small helpers everybody uses
  protocol/       every route and every room message, one file per area (zod/mini)
  room/           RoomCore: who is here, resuming, parts, rules, wake-ups. In the Durable Object, alone in a page, in tests
  room-client/    RoomClient: connects, resumes, sends again what got lost
  sync/           playback and the queue: the room's side and the page's
  call/           the call: the room's part, CallSession, PeerLink; the sound under src/web (DOM)
  moments/        chat, reactions, effects, marks; the stage under src/web (DOM)
  library/        names, episodes, links: what the Library knows by itself
  device-films/   which bytes of which film to load next, and what goes when a device is full
  film-jobs/      copying and converting: every rule of it, without Cloudflare
  safe-url/       which links people add may be opened by our machines
  words/          what Sang says, in English and Gujarati
  bridge/         what the page and the Android app say to each other; the page's side under src/web
apps/
  web/src/
    app/          entry, router, providers, the api client, the one room a tab is in
    ui/           tokens, buttons, sheets, menus, toasts, what a page shows while it loads
    shell/        bars, navigation, the frame of the small player
    screens/      home, rooms, library, playlist, video, you, settings, admin: how they look
    features/     what they do, a folder each. room/ puts the watch screen together from the others
    sw/           the service worker
  server/src/
    index.ts core/ rooms/ db/   the Worker, routes, rooms, tables
    auth/ access/ admin/ limits/ users/   who gets in, and who may do what
    bring/        the Sang before this one, asked at the first sign-in
    library/ films/   videos, playlists, and where a film plays from
    phone/        the app's download, and the note a release is signed with
    kept/         films kept in Sang: docs/kept-films.md
  converter/      the ffmpeg container
android/          the app: docs/android.md
e2e/              what people do, in real browsers
tools/            checks of the repository itself
```

## The room

`RoomCore` (`packages/room/src/core.ts`) is the host. It knows who is here and hands everything else to **parts**: playback,
the queue, chat, reactions, the call. The contract is `packages/room/src/types.ts`; read it, it is short. In use:

```ts
export const makePlayback: MakePart = (ctx) => {
  let state = START;
  return {
    name: 'playback',                 // never changes: its key in storage
    accepts: playbackAccepts,         // packages/protocol/src/room/playback.ts
    restore: (saved) => { state = (saved as State | undefined) ?? START; },
    snapshot: () => state,
    greet: () => [{ t: 'pb.state', ...state }],
    message(member, message) { ...; ctx.changed(); ctx.send('all', ...); },
    broughtBy: (film) => (state.film?.key === film ? [state.by.account] : []),
  };
};
```

- **A new one** goes into `apps/server/src/rooms/parts.ts`. Its messages get a file under `packages/protocol/src/room/`, and
  types with a prefix of their own, as `pb.` `q.` `call.` `chat.` `react.` and `room.` are.
- **Everything that lasts is in `snapshot()`.** The object sleeps between any two events. `new TestRoom({ sleepy: true })`
  puts it to sleep after every step: run your tests both ways (`describe.each([false, true])`).
- **Who is who.** `hello { resume? }` gets `welcome { id, resume, people, room, now }` and, in the same frame, every part's
  `greet`. `id` stays for the visit; `resume` is secret. A connection that breaks keeps its seat for 30 s (8 s when the page
  went away): the parts hear `away`, then `back` or `leave(…, 'gone' | 'left')`. `CLOSE` names the codes.
- **Everything said in one step arrives as one frame**, after the state was stored.
- **Slow work** goes through `ctx.ask`, whose questions are in `packages/protocol/src/room/asks.ts` and answers in
  `apps/server/src/rooms/asks.ts`. When the answer comes, look again whether the room still wants it. A room put to sleep
  while it waited never hears the answer: ask again in `restore` if you still need it.
- **Time.** `ctx.now()`, and `nextWake()`/`wake()` instead of timers.
- **Solo** is the same room inside the page: `localRoom` in `@sang/room-client/local`. Give it `saved` and `save` and it goes
  on where it was after a reload.

### Playback

`packages/sync` holds both sides of staying together, without a browser. The room (`src/room`, the part `playback`, with the
queue) decides which film is on, where it is and whether it moves. A page (`src/page`) says when it is ready and keeps its
player on the room's line.

- A film moves while someone pressed play, nobody asked to hold on, and every device that plays it is ready. `turn` counts
  films, `cue` counts places to be ready at: a new film or a jump is a new cue, and what is said about an older one is void.
- `pb.state` holds a place (`pos` at the room's time `at`), not a stream of times. It goes out only when it changed.
- A start is said before it happens (`lead` in `src/room/waiting.ts`), by as much as the slowest device needs: its way to the
  room, longer while a film fills its line, and the time from "play" until its picture moves, which each device measures.
- Nobody waits for ever: after `TIMES` (`src/room/waiting.ts`) the room goes on without a device, which catches up.
- `doing.mine` is how the film goes on a device (`Doing`): how much of it is saved there, whether it loads or runs behind, a
  weak line, out of sight. `features/room/doing.ts` works it out, and waits a little before each sign, so none flickers. The
  room's part `doing` passes it on (`doing.all`) and decides nothing: who is waited for is `pb.ready`'s.
- `connectPlayback(room, client, timers)` joins the page's side to a `RoomClient`; `createEngine` drives a `Driver`, the few
  things a player must be able to do.
- Other parts: `ctx.part<PlaybackRoom>('playback').onNow()` tells the film and the place. The server: `renew(news)` when the
  film plays from somewhere else now. How far people got is kept by the room, through `progress.save`.

In the page, `RoomClient` (`packages/room-client`) connects and comes back by itself. `send` is now or never (play, seek);
`deliver` arrives once, also after a break (a chat line). Features listen with `client.on('pb.state', …)` before `join()`.

`apps/web/src/features/playback` is the player. It lives outside React, one for each room, and the page only shows it:

- `startPlayback(client, { native, source })` before `join()` gives `player`, `look` (what someone does on their own screen:
  zoom, lock, the open settings) and `picture` (where the film is in its box). `stop()` ends it.
- `player` takes commands and has stores: `room` (what is on, the queue), `movie` (what is shown here, and why not), `clock`,
  `volume`, `captions`, `sounds`. `player.do({ do: 'toggle' })` moves everyone, `player.ask({ do: 'add', … })` changes the
  queue, `player.duck`, `player.strain` and `player.costly` are for the call.
- `useFilm(…)` draws it: spread its `slots` into `RoomFrame`, and put `queue`, `over` and `sheets` in their places.
  `features/room/useRoomFilm.tsx` adds what a room has.
- The queue (`src/room/queue.ts` in `packages/sync`) is one list with a place in it: `put` starts a new one, `add` goes to its
  end, `jump` only moves the place. At most 200: then what was on first goes.
- `features/queue/carry.ts` takes what is on from one player to another. `features/queue/bring.ts` puts a link, a video or a
  playlist into a room. An address can bring one along:
  `/r/ROOM?add=KEY`, `/r/ROOM?playlist=ID`.
- **Watching alone** (`features/alone`, `/watch/KEY?list=ID`) is a `localRoom` with the same player and the same frame.
  `watchAlone(me)` makes it, `currentAlone` (`app/room.ts`) holds it, `AloneHost` shows it over any page. A tab has a room or
  a film alone, never both: starting one ends the other. The page asks first when that would take someone out of a room.
  It goes on at the same second after a reload (`kept.ts`), and after the computer slept (`livingTimers`, `packages/kit`).
  A slow answer about a film never replaces one picked later. "Watch together" takes the film, its second and the queue along.
- **Films a browser can't play by itself.** It plays an MKV with AC-3 or DTS sound mute, an HEVC picture black, and says nothing.
  So a film the server marks `ready: 'check'`, or one that plays without its picture or sound, is looked into (`player/inside`).
  What can be helped is handed to the `<video>` in pieces (`player/pieces`): the picture as it is, the sound made into AAC on the
  device, all from one reading of the file. What can't be helped is said. The picture is never encoded again on a device.
  Many sites let a player in, but no page read their files. Then the film plays as it is, and Sang says what seems to be missing.
- A film comes from a `FilmSource` (`source.ts`: the server). A made-up player and room for tests: `@sang/sync/testing`.

## On the device

- **Films** that play from a file are saved whole while they play, unless someone paused that. `packages/device-films` has
  the rules, with the network, the disk and the clock handed in: what to load next (`plan.ts`), one film (`loader.ts`), all
  of them and the downloads (`shelf.ts`). One request per film when nothing goes wrong. Every answer is checked before a
  byte of it is kept.
- **Who does it**: a worker (`features/downloads/worker`), one for all tabs, whoever holds the lock `sang:films`. Pages
  talk to it over one channel (`wire.ts`). Films lie in the browser's private files, a folder each, in pieces of 8 MB: `7` is
  whole and never changes again, `7.part` is being filled. The list is in IndexedDB (`sang-films`). In the Android app the
  app does it instead (`phone.ts`), and the page only keeps whose they are.
- **The player** asks `deviceFilms.source(film, room)` and gets `/film/KEY/VERSION`, or null: then it plays from the film's
  own address, as in browsers that keep nothing. The service worker answers that address: whole pieces from the files, the
  rest by way of a page's worker, and what neither has from the film's site. So a film never stops because saving did.
- **Without Sang's answer** (`orKept.ts`) a film that is here plays as it was opened last: at once when there's no
  connection, after three seconds when the server only says nothing and all of the film is here.
- **Pages** know of the films here through `features/downloads/device.ts`, which is small: `useFilmsHere()`, `useHere()` and
  `filmHere(key)` for what's here, `device.keep/pause/remove` for what people do. What does the work (`films.ts`) comes by
  itself, once the page is up. `hereOf(film)` is the one word for how a film stands, `menu.ts` the lines of ⋮ for it.
- **When there's no space** (`lowSpace.ts`): a film that can't come whole, or under 1 GB left where the device says so (the
  Android app), brings one line with "Free up space", for eight seconds and once a day at most. The film goes on. Its sheet
  clears what was only watched with one press, and downloads when they are picked. `space.ts` says what may go: not what is
  on, nor what another account has too. In a browser what was only watched is gone by then: `shelf.ts` takes it by itself.
- **On a shared device** a film belongs to the accounts that watched or downloaded it. Pages show `mine(films, name)`, and of
  the others only the space they take. What a film is to one person (their name for it, their place, their sound tracks) is
  in `own`, by account, and goes when they delete it though others keep the film. Signing out leaves their films there, or
  takes them along: it asks. Deleting the account always takes them.
- **A film's site can change** while it's the same file, as when Sang's own copy takes over. What's here goes on from there:
  the version, which Sang gives, says whether it's the same, and a site's tag (`etag`) counts only on that site.
- **The app**: `src/sw` keeps each build as a whole. The server's page opens when it comes within a second, so a new Sang is
  there right after a deploy; else the kept one does. "A new version is ready" is for a tab that's of an older build than
  the one kept; the way to another page brings the new one by itself, unless a film, a room or something being sent would be
  lost. The service worker is built after the app (`vite/serviceWorker.ts`), since it has to know every file's
  name. The last answers of the server are kept for a slow connection, and who is signed in also for none.
  `forgetEverything()` (`app/whoIsHere.ts`) clears them. There is no service worker in `pnpm dev`. The first time, the whole app comes only once
  a film that starts can play to its end (`comesFirst` in `ui/quiet.ts`): on a slow line it held the film up for seconds.
  What plays films a browser can't play by itself is over a megabyte. It comes with the first film that's kept here, and again
  with every new build. Where it can't be had, the film plays as it is and says why something of it is missing (`Unfetched`).

## HTTP

`packages/protocol/src/http/<area>.ts` lists the routes as data:

```ts
change: route('PATCH', '/api/rooms/:id', { in: z.object({ … }), out: RoomDetails })
```

The server makes them work with `implement(app, routes.rooms.change, async ({ db, viewer, input }) => …)`; the page calls
`api(routes.rooms.change, { id, name })`. Reading, the origin check, the session, limits, errors and headers happen once, in
`apps/server/src/core/implement.ts`. **Only what `out` names leaves the server**, whatever a handler returns.

- No `/api/` strings anywhere else. `auth` is `user` unless it says otherwise; `limit` says what a call counts against.
- To say no: `refuse('gone', 'text for people')` or `gone('room')`. The page looks at `code`, never at the text.
- A change answers with what changed, never with a whole list. Lists are paged.
- **Only the server checks.** The page's scripts have the routes without their `in` and `out` (`apps/web/vite/contract.ts`),
  which is 10 kB on every page. A plain number the page needs from the room's messages goes in `room/numbers.ts`.
- **Access**: `apps/server/src/access` decides who may do what. Nobody else looks at `visibility` or `owner_id`.
- **Signed addresses** (`core/sign.ts`): films, the converter, a TV, the Android downloader. A film's says who may see it and
  is checked at each request: it ends with the sign-in, with the share, and for a guest with their way into the room.
- **Outside a room**: `notify(env, userId, event)` on the server, `userEvents` in the page (`/ws/me`).

## Database

Drizzle on D1, a file per area in `apps/server/src/db/schema`. `pnpm db:generate` writes the next migration;
never edit one that is in the base branch. If two branches both added one, take the base's folder and generate yours again.
A deploy migrates before the new code runs, so a migration must not break the code that is still live.

## Design

Tokens are CSS variables in `apps/web/src/ui/tokens.css`, exposed to Tailwind. The circles, rings, effects and emoji bar keep today's colours and curves exactly; everything else is in `docs/design.md`.

## On all of someone's devices

Their emojis (which are on, the whole list, its order) and their marks in films are in their account. Emojis are used at once from
the device and sent a moment later (`features/reactions/sync.ts`); `emojis.changed` tells the others. The first device that had its own
gives them to the account. Any other that had its own takes the account's, and offers its old ones in the setup until they're
changed there. How the bar looks and where it stands is each device's own.

## Languages

Sang speaks English and Gujarati: the first of the device's languages that it knows, or the one picked in Settings. `early.js`
decides before the first drawing and `main.tsx` waits for the words, so nobody sees a flash of the other language. Gujarati
is fetched only by who reads it. A page keeps its language until it's opened again.

The English stands in the code and is the key to the Gujarati in `packages/words/src/gu`:

- **The page** says `t('Close {name}?', { name })`, or `mix(…)` with something drawn in a hole. Outside a function, where the
  words aren't there yet, a text is a `Phrase`, and goes through `t` where it's drawn.
- **The server, the rooms and the packages** speak English, since one room holds people of several languages. Their texts have
  the type `Said`, and each page shows them through `heard(…)`.

A text without Gujarati doesn't compile, one that skips `t` is a mistake for the linter, and `gujarati.spec.ts` in the gallery
looks for English left on a page. The Android app's own few texts are in `res/values-gu`, and the page tells it which language it
is in.

A third language is a folder beside `gu`, its name in `LANGUAGES`, `early.js` and `speak`, and a font in `theme.css`.

## Tests

| What | Where | Runs in |
| --- | --- | --- |
| Rules of a room, the page's logic | `packages/*/test`, `apps/web/test` | Node: `pnpm test` |
| The Worker: routes, sockets, sleep, D1 | `apps/server/test` | the Workers runtime: `pnpm test:server` |
| The converter, on short made-up films | `apps/converter/test` | Node with the real ffmpeg: `pnpm test:converter` |
| The call, over a road that is cut or loses packets | `packages/call/browser` | real browsers: `pnpm --filter @sang/call test:browser` |
| What people do, on phone and laptop sizes | `e2e/` | real browsers |

Time never passes in a test: `FakeTimers`, `TestRoom.advance`. `Visitor` in `apps/server/test/helpers.ts` is one person's
browser. A route nobody tests is found by `http.test.ts`, which walks through the contract.
