# Architecture

The agreement everybody who works on Sang builds to. Change it in the same pull request as the thing it describes.

## Decisions

| Question | Answer |
| --- | --- |
| Base branch | `claude/project-thread-jhenbk` in `hardik88t/sang`. A clean tree: the old code is not in it (read it on `main`). |
| Your work | Branch from the base, push to your own branch, open a pull request **into the base branch, never into `main`** (a merge to `main` deploys the live site). Small pull requests, early and often. I merge. |
| Live beta | A push to the base branch tests and deploys the beta address (own Worker, D1, R2, Durable Objects; nothing shared with the live site). |
| The PC's Node server | Not in the rebuild (no PC in the design). It lives on in today's Sang. No name-only guests: everyone has an account. |
| Language | TypeScript 7 strict everywhere, `noUncheckedIndexedAccess`. No plain JS. |
| Tools | pnpm 10 workspace, Vite 8, React 19, TanStack Router + Query, Tailwind 4, Base UI, Hono 5, Drizzle on D1, zod (`zod/mini` in shared code), Vitest 5, `@cloudflare/vitest-plugin` for the Worker, Playwright, Biome for lint and format. |
| Packages | Consumed as TypeScript source (`exports` point at `src/index.ts`), no build step. No React, DOM or Workers types in `packages/*` unless the table says so. |
| File size | 400 lines at most, checked in CI. |
| Addresses kept | `/r/:id`, `/invite` (the word is after the `#` now), `/l/:key`, `/signin`, `/playlist/:id`, `/video/:id`, `/share`. |

## Folders and owners

```
packages/
  kit/            lead      store, backoff, ids, clock: small helpers everybody uses
  protocol/       lead      HTTP contract + room messages (zod/mini). One file per area; you own your area's file
  room/           lead      RoomCore: members, resume, parts, rules, wake-ups. Runs in the Durable Object, in solo, in tests
  room-client/    lead      RoomClient: connect, resume, reconnect, outbox with acks, members store
  sync/           playback  clock, playback part, queue part, follower, client side
  call/           calls     call part (server), CallSession, PeerLink, sound (DOM allowed under src/web)
  moments/        calls     chat part, reactions part, effects, marks, stage (DOM allowed under src/web)
  library/ device-films/              library
  film-jobs/      storage   copying, converting: every rule of it, without Cloudflare
  safe-url/       sign-in   which links people add may be opened by our machines
  bridge/         android   the typed bridge: messages, capabilities, web side
apps/
  web/src/
    app/          lead      entry, router, providers, api client, session of the room
    ui/           design    tokens, primitives, sheets, menus, toasts, page states
    shell/        design    bars, navigation, mini player's frame
    screens/      design    home, rooms, library, playlist, video, you, settings, not found
    features/
      room/       lead      the watch screen: puts the areas' pieces together
      playback/ queue/ cast/ alone/      playback
      call/ chat/ reactions/ lights/ companion/ together/      calls
      library/ downloads/                library (data, stores and logic; the look comes from ui/)
      kept/                              storage
      phone/                             android   the page's side of the app
      auth/ admin/ account/              sign-in
    sw/           library   service worker
  server/src/
    index.ts core/ rooms/ db/            lead (db/schema/<area>.ts belongs to the area)
    auth/ admin/ access/ limits/         sign-in
    bring/                               sign-in   the Sang before this one, asked at the first sign-in
    library/ films/                      library
    phone/                               android   the app's download, and the note a release is signed with
    kept/                                storage   films kept in Sang: docs/kept-films.md
  converter/      storage   the ffmpeg container
android/          android
e2e/ tools/ .github/   tests (deploy workflow: lead)
docs/             lead, each area its own file
```

You may read anything and propose changes anywhere, but change another owner's folder only through them or in a pull request they are told of.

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

- **Add yours** to `apps/server/src/rooms/parts.ts`. Its messages go in your file under `packages/protocol/src/room/`, its
  types with your prefix: `pb.` `q.` playback, `call.` `chat.` `react.` room experience, `room.` the room itself.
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
- Nobody waits for ever: after `TIMES` (`src/room/waiting.ts`) the room goes on without a device, which catches up.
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
  queue, `player.duck` and `player.strain` are for the call.
- `useFilm(…)` draws it: spread its `slots` into `RoomFrame`, and put `queue`, `over` and `sheets` in their places.
  `features/room/useRoomFilm.tsx` adds what a room has.
- `features/queue/bring.ts` puts a link, a video or a playlist into a room. An address can bring one along:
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
- **Pages** know of the films here through `features/downloads/device.ts`, which is small: `useFilmsHere()`, `useHere()` and
  `filmHere(key)` for what's here, `device.keep/pause/remove` for what people do. What does the work (`films.ts`) comes by
  itself, once the page is up. `hereOf(film)` is the one word for how a film stands, `menu.ts` the lines of ⋮ for it.
- **On a shared device** a film belongs to the accounts that watched or downloaded it. Pages show `mine(films, name)`, and of
  the others only the space they take. What a film is to one person (their name for it, their place, their sound tracks) is
  in `own`, by account, and goes when they delete it though others keep the film. Signing out leaves their films there, or
  takes them along: it asks. Deleting the account always takes them.
- **A film's site can change** while it's the same file, as when Sang's own copy takes over. What's here goes on from there:
  the version, which Sang gives, says whether it's the same, and a site's tag (`etag`) counts only on that site.
- **The app**: `src/sw` keeps each build as a whole. The server's page opens when it comes within 400 ms, so a new Sang is
  there right after a deploy; else the kept one does. "A new version is ready" is for a tab that's of an older build than
  the one kept. The service worker is built after the app (`vite/serviceWorker.ts`), since it has to know every file's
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

Drizzle on D1. `apps/server/src/db/schema/<area>.ts` belongs to its area. `pnpm db:generate` writes the next migration;
never edit one that is in the base branch. If two branches both added one, take the base's folder and generate yours again.
A deploy migrates before the new code runs, so a migration must not break the code that is still live.

## Design

Tokens are CSS variables in `apps/web/src/ui/tokens.css`, exposed to Tailwind. The circles, rings, effects and emoji bar keep today's colours and curves exactly; everything else follows the design thread.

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
