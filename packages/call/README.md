# @sang/call

The room's call: voice and small pictures, straight between the devices.
No React, and nothing here knows about films, the page's look or accounts.

| Import | For | What |
| --- | --- | --- |
| `@sang/call/client` | the page | `CallSession`: join, mic, camera, hold to talk, and four small stores to draw from |
| `@sang/call/server` | the room | who has a seat and whose mic is off: functions on plain data, and `readCallMessage` |
| `@sang/call/wire` | both | the messages |

What it relies on:

- **A person keeps their id** when their connection to the room breaks and comes back.
  The room holds the seat meanwhile (`callAway`), so the call goes on unheard of.
- **`call.off` goes out before the new seats**, and signals in the order they came.
- Of each pair the one with the lower id makes every offer (`link.ts`). A mic or
  camera going on or off never sets anything up again.
- Android switches a phone to its call sound when the browser does anything to the
  mic, so Clear Voice does its own (`sound.ts`, `clear-voice.ts`).

`pnpm test` runs without a browser. `pnpm test:browser` has real Chromium pages call
each other, over a road that can be cut or made to lose packets (`browser/wire.ts`);
set `SANG_CHROMIUM` to use a browser Playwright didn't install itself. Not covered by
either: real phones, Bluetooth, Safari, real mobile networks.
