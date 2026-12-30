# The switch from today's Sang

Steps 1 to 8 were done on 2026-12-30. Left are the app's update, and what is under **Last**.

Today's Sang (`main`, the Worker `sang`) has the main address, a database and the bucket `sang-films`. This one has the
beta address. After the switch the main address shows this Sang, as a Worker of its own, `sang-stable`. It and the beta
share one database (the one made for the beta, `sang-beta`) and one bucket (`sang-films`, where today's films stay as they
are). `sang` and its database are left whole, so that going back is moving the address back.

## Who has what

| | Before | After |
| --- | --- | --- |
| Main address | `sang` | `sang-stable` |
| Database | each its own | beta and stable: `sang-beta` |
| Bucket for films | `sang-films`, and `sang-beta-films` (empty) | both: `sang-films` |
| Timer, work on films (`FilmJob`, the converter) | `sang-beta` | `sang-stable` alone. The beta's `JOBS` points there |
| Rooms and open pages (`ROOMS`, `USERS`) | each its own | each its own |
| The Android app | shows the beta | shows the main address |

One setting decides: `SHARED` in `apps/server/scripts/config.ts`. While it's `false` the beta is put live as it always was,
and stable can be put up but has no address and no timer. An address is never taken by a deploy, only by the step
`address-to-stable`.

What follows from rooms of their own: **the same room at the two addresses is two rooms**. People who watch together
have to use the same address. A film that is being copied tells only the pages open at the main address how far it is.

## Before

- `gh api -X PUT repos/<owner>/<repo>/actions/workflows/deploy.yml/disable`, or **Actions, Deploy Worker, Disable workflow**.
  Each merge to `main` would otherwise put today's Sang live again, which takes the address back and turns its clean-up on.
- Google lets the `DRIVE_KEY` be used from the main address. Stable takes the beta's keys from Infisical, unless its own
  environment `stable` has one.
- The old data was turned over on a copy, and the numbers were looked at.
- Nobody is watching, and today's Sang is copying no film: `SELECT count(*) FROM copies WHERE state NOT IN ('ready', 'failed')`
  gives 0. The beta is making none either: `SELECT count(*) FROM film_jobs WHERE ended_at IS NULL`.
- A bookmark of both databases, to go back to: `npx wrangler d1 time-travel info <database>`.

## The steps

Those marked **run** are the workflow **Stable** on the base branch: `gh api -X POST
repos/<owner>/<repo>/actions/workflows/stable.yml/dispatches -f ref=<base branch> -f 'inputs[step]=…'`.

| | Step | Check | Way back |
| --- | --- | --- | --- |
| 1 | **run** `deploy`. `sang-stable` is there, unseen | the run is green and says it has no address | nothing uses it |
| 2 | **run** `timer-off`. Today's clean-up stops | Cloudflare shows no timer for `sang` | **run** `timer-on` |
| 3 | `SHARED = true`, pushed to the base branch. The beta now uses `sang-films`, and no timer runs | the beta is live, and its films play | `SHARED = false`, then **run** `timer-on` |
| 4 | **run** `deploy`. Stable gets the timer | Cloudflare shows a timer for `sang-stable` only | as 3, then **run** `deploy` |
| 5 | Turn the data over, for the first time | the numbers, and on the beta address: an old account signs in with its old password, an old film plays, an old room and playlist open | restore the beta's database to its bookmark |
| 6 | **run** `address-to-stable` | it looks by itself, and gives the address back when the new Sang doesn't answer there | **run** `address-back` |
| 7 | Turn the data over once more | the numbers again | |
| 8 | Look at the main address: signing in, a film from the bucket, an old room link, an old shared link, an installed page | | **run** `address-back` |
| 9 | Build the Android app: **run** the workflow **Android** | its job `live` is green | |

A second time only adds what is new and changes what is newer, so step 5 can be done at ease and step 7 brings only what
people did in between.

**The pause** is from step 6 to the end of 7. Nothing has to be switched off for it: once the address has moved, nobody
reaches today's Sang, so its data stands still. Moving takes seconds, and turning over a database of this size too:
count on two minutes. Whoever opens Sang in between sees the new sign-in page and may be told that their password is wrong.
A page that was still open works again after a reload.

Nothing may be deleted by hand in the new Sang between 5 and 8: the films are the same files.

## What people notice

- They sign in once more, with the same name and password.
- Films saved on a device with today's Sang are gone, and so is the space they took: the new one keeps them in another way.
  The page does that by itself the first time it opens (`apps/web/src/sw/shell.ts`).
- Chat and the queue of today's rooms stay behind. Rooms, who is in them, and their links come along.
- `/r/…` and `/l/…` go on working: a room keeps its link, a playlist its share link. `/saved`, `/settings`, `/libraries` and `/login` lead to the new pages.
  Invites and sign-in links made before the switch don't work; make new ones.
- **The Android app**: an installed one gets the next version by itself, from the beta address as always, and that version
  shows the main address. They sign in again, and films downloaded in the app have to be downloaded again: whose they
  are was written down for the old address. Until a phone has that version, its rooms are the beta's.

## Going back later

**run** `address-back` works at any time as long as `sang` and its database are there. What people did in the new Sang
since the switch isn't in today's. Its timer stays off as long as `SHARED` is `true`: its clean-up would delete every film
that was kept since. Films deleted in the new Sang are gone from today's too.

## Last, once nobody wants to go back

Each of these can't be undone, and needs the owner's yes:

1. The empty bucket `sang-beta-films`.
2. The Worker `sang` (its rooms' chats go with it), then its database, after a last export.
3. `main` gets the rebuild, and the workflows name `main`.
4. `SHARED`, the steps in `switch.ts`, `LIVE` and `bring/` go from the code. Compare the bucket with the database by hand
   first; then stable may have `SWEEPS`, and it deletes what no film knows.
