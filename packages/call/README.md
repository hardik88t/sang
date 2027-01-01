# @sang/call

The room's call: voice and small pictures, straight between the devices.
No React, and nothing here knows about films, the page's look or accounts.

| Import | For | What |
| --- | --- | --- |
| `@sang/call/web` | the page | `CallSession`: join, mic, camera, hold to talk, and small stores to draw from |
| `@sang/call/part` | the room | `makeCall`: who has a seat, whose mic is off, and who hears whom through the room (`seats.ts`: functions on plain data) |

The messages are in `packages/protocol/src/room/call.ts`.

What it relies on:

- **A person keeps their id** when their connection to the room breaks and comes back.
  The room holds the seat meanwhile, so the call goes on unheard of.
- **`call.off` goes out before the new seats**, and signals in the order they came.
- Of each pair the one with the lower id makes every offer (`link.ts`). A mic or
  camera going on or off never sets anything up again.
- **A mic stays open from the first time it's on until they leave** (`device.ts`). Off, it rests: the browser gives
  silence, nothing is sent, and nothing is worked on. Opening or closing one makes a phone change how it plays
  everything, and the film falls silent for a second or two. That's left at the first time only, and at leaving. The
  price: the phone shows that a mic is in use, and on its speaker it keeps its call sound, while they are muted.
- Android switches a phone to its call sound when the browser does anything to the
  mic, so Clear Voice does its own (`sound.ts`, `clear-voice.ts`).

**With no way between two devices** (two mobile networks, a VPN) their voices go through the
room (`through-room.ts`): Opus over the room's own connection, about 2.7 kB a second while
someone speaks and nothing while they don't, 0.2 to 0.3 s behind. Each device asks for
whom it can't reach, after 4 s of trying or at once when a way that worked is lost, and
stops when there is a way again. No pictures go this way. The room passes on only what
comes from someone in the call whose mic is on, and keeps none of it. A browser that can't
(Firefox on Android, Safari before 26) goes on trying to connect, as without this.

**Where each decoded picture costs a device too much** (`costly`, see docs/android.md) it asks the others for VP9
instead of VP8. Chromium decodes VP8 in the phone's chip, and small VP9 pictures by itself: on a phone where a friend's
camera halved how often the page is drawn, VP9 cost nothing one could measure. Who can't make it goes on as before.

`pnpm test` runs without a browser. `pnpm --filter @sang/call test:browser` has real Chromium pages
call each other, over a road that can be cut or made to lose packets (`browser/wire.ts`);
set `SANG_CHROMIUM` to use a browser Playwright didn't install itself. Not covered by
either: real phones, Bluetooth, Safari, real mobile networks.
