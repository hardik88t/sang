# @sang/sync

Keeps a room's film together. Plain TypeScript with no page, server or timer of its own, so every rule can be tested on a made-up clock.

| File | Runs in | What it does |
| --- | --- | --- |
| `types.ts` | both | What the room and its devices say to each other |
| `read.ts` | room | Lets in only messages that make sense |
| `playback.ts` | room | What's on, where it is, who it waits for |
| `queue.ts` | room | The queue and what played before |
| `clock.ts` | device | The room's time, whatever the device's own clock says |
| `follower.ts` | device | Keeps a player in time: a little faster or slower when close, a jump when not |
| `ready.ts` | device | Tells the room when this device can play |
| `client.ts` | device | The room as this device sees it, with its own presses shown at once |
| `engine.ts` | device | Joins a player to all of that |
| `alone.ts` | page | Watching alone, by the room's own rules |

How it works:

- **One clock.** Devices ask the room for its time and trust the quickest answer. A place in the film is `pos` at room time `at`, so network delay doesn't put anyone behind.
- **Ready, then start.** A new film or a jump waits until every device says it's ready. Then all of them start at the same room time, a moment ahead.
- **Turn and cue.** `turn` goes up with each film and `cue` with each film or jump. A press or a "ready" meant for something older is dropped.
- **Who is waited for.** A device that says it's loading, until someone presses Play anyway. One that says nothing is waited for 10 seconds.
- **Every rule takes the time as an input.** The room asks `nextWake()` when to call `wake()`, so it can sleep in between.

`pnpm --filter @sang/sync test` plays whole rooms with wrong clocks, slow networks, stalls and cut connections (`test/world.ts`). It says nothing about real players or real phones.
