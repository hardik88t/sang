# Film copies: where this branch stands

Not finished and not live. Nothing exists on Cloudflare for it yet: no bucket,
no container.

## What it's for

A link plays directly whenever it can. Only when someone's player can't (a host
that blocks it, a one-time link, an MKV the browser can't read), or when three or
more people watch a Drive film, does Sang copy it to its own storage (R2) and
move the whole room to the copy. **Storage is the last resort:** opening,
browsing, queueing and playlists never copy, nothing is copied twice, and no
pop-up suggests it. No PC takes any part.

## Works, in tests

- Any link is tried first, whatever its file ending. The server holds the link
  open meanwhile (4 minutes at most) and lets go once it has played for everyone.
- Copying, moving the room to the copy, and going on with the same film after a
  drop or with a new link. Under ten minutes of film: cleaned up. More: kept,
  playable, and the owner is asked for a new link.
- MKV to one MP4, video untouched, every audio track kept (`converter/`).
- Drive: direct for one or two people, copied from three.
- A week for trusted people, 24 hours for others; the same film never twice.

Written, not tested: the 100 GB limit (from 50 GB the oldest copies of people not
trusted go, from 80 GB the oldest of trusted people too, pinned ones never, at 100
GB no new ones), the nightly sweep, the admin API (`/api/admin/storage`).

## Left

1. Make the page compile: `copySaid(copy)` in `apps/web/src/lib/media.ts` (none:
   "Save a copy"; copying: a percentage; converting; ready: "Until <date>" or
   "Kept"; part: "Up to <time>"; failed: "Try again"), and the `Archive` icon.
2. "Save a copy" and "Save to device" (`<copy>?save=1`) in a video's ⋮ menu.
3. Saving a film out of Downloads to the device's own files, without the internet:
   a `/save-film` route in `apps/web/public/sw.js` that streams the saved pieces
   (it takes the space twice until the one in Sang is deleted). Try a large film.
   `filmKey` there must learn `/copies/`.
4. Admin → Storage: every copy with size and age, the total on top, sort and
   filter, keep a week, 30 days or for good, delete, take out of other people's
   libraries, "Clean up now" (shows what would go, then asks); a Trusted switch per person.
5. Setup: `worker/wrangler.example.jsonc`, `worker/build.mjs`, `.env.schema`
   (bucket name, limit in GB), the deploy workflow, README.
6. Tests for the limits, trimming and the admin page; try the real container in
   Docker; pick a language from a copy in a browser. Merge `main` first: downloads
   changed there (`saver.ts`, `tidy.ts`, `filmstore.js`).

## Try it

`node --test test/worker-copies.test.js` (needs `ffmpeg`; it uses a stand-in for
the bucket and runs the converter as a plain process, `test/copies-kit.js`). The
MKV case is slow: run it alone if it times out.

## Before it goes live

Ask the owner once, for all of it: create the bucket and the container, and go
live. At Cloudflare's prices on December 22, 2026, 100 GB is $1.35 a month, and
$1.67 after the price rise (January 1, 2027 for new subscriptions, March 15 for
existing ones). Converting should fit in what the $5 Workers plan includes. The
deploy token may need rights to edit R2 and Containers (not checked).
