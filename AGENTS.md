# Sang

Watch films together, in time, with the people you like. A web app and an Android app on one Cloudflare Worker.
Read `docs/architecture.md` before you write code: it says where things are and why.

## Commands

```
pnpm install
pnpm dev           the whole app on http://localhost:5173, sign in with any name
pnpm check         everything below, as the checks on GitHub do
pnpm lint          Biome, and the rules in tools/checks/files.ts
pnpm typecheck
pnpm test          rooms, sync, page logic (Node, under a second)
pnpm test:server   routes, sockets, database (Workers runtime)
pnpm test:converter  films made by the real ffmpeg, which has to be installed
pnpm test:browser  what people do, on phone and laptop sizes, after pnpm build: e2e/README.md
pnpm behaviours    which promises of the old Sang a test holds. GitHub's check wants all of them
pnpm db:generate   the next migration, after a change in apps/server/src/db/schema. It only adds: docs/deploy.md
```

After a failure run only what failed until it passes, then everything once.

## This repository is public

Never commit: API keys, passwords, a real `*.ts.net` name, machine or user names, home paths, real film titles, Cloudflare
account or zone ids, logs or media. Made-up people and films in tests and pictures. `pnpm lint` looks for the usual ones.

## Rules

- **The room experience is hand-made.** The video circles, rings, effects, emoji bar, lights and their timing look and feel
  exactly as they do, unless a change is plainly better. Say in the pull request what changed and why.
- **One way to do a thing.** Delete what a change replaces. No aliases, no "legacy", no switches nobody turns.
- **The server decides.** The page may guess ahead, never overrule. Everything from outside is checked at the edge (zod).
- **State that lasts lives in one place** and is written before anyone is told.
- **Nothing waits for nothing.** No sleeps in code or tests; ask for the event.
- **Errors reach people as a sentence** that says what they can do. An outage never looks like an empty list.
- **Every text is in English and in Gujarati.** `t('Play')` in a page, the type `Said` for what the server or a room says;
  the Gujarati goes in `packages/words/src/gu`. `docs/architecture.md`, Languages.
- Comments say why, in plain English. Names are words. A file has 400 lines at most.
- Accessibility is part of done: a name for every control, 44 px to touch, visible focus, `prefers-reduced-motion`.

## Fast checks

From a push to the beta address in two minutes, and in under one when the pull request passed on exactly the same files: so
bring the base branch into yours before its last check, and merge when that is over. A slow test is split or made faster,
never skipped, weakened or tried again until it passes. `.github/workflows/checks.yml` says how the checks are dealt out,
`docs/deploy.md` what a deploy waits for.

## Going live

A push to the base branch of the rebuild tests it and puts it on the beta address. `docs/deploy.md` has the details.
