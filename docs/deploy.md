# Putting it live

A push to the rebuild's base branch starts `.github/workflows/deploy-beta.yml`: the checks, each on a machine of its own, and
beside them the deploy. That gets everything ready and then waits (`apps/server/scripts/checked.ts`): nothing changes, neither
the database nor the Worker, before every check in `checks.yml` has passed. Only when the pull request had passed them all on
exactly the same files does it go on at once. The checks still run then, to be sure: when one fails after all, look why.

1. `apps/server/scripts/config.ts` writes `apps/server/wrangler.deploy.jsonc` from `wrangler.jsonc`: the address, the
   database's id and the version. That file is never committed.
2. The database is made if it isn't there, and gets its new migrations. The two buckets are made by hand, once, because
   GitHub's key for Cloudflare may not: `npx wrangler r2 bucket create sang-beta-films --location apac`, and the same for
   `sang-beta-app`. Without them a deploy stops before anything goes live.
3. The converter's image is looked up in Cloudflare's registry, under a name made of what's in it. When it isn't there,
   because `apps/converter` changed or a new month began, it is built, which takes about two minutes more. If that fails,
   the Worker goes live without it, with a warning: films are then kept as they come.
4. The Worker goes live. Durable Objects start again: pages come back by themselves within a second or two.
5. `/api/health` is asked until the new version answers, for five minutes at most: some days Cloudflare takes minutes to
   bring it to all its machines. If it doesn't come, or is broken for a minute, the version before is put back.

## Stable

The workflow **Stable** (`.github/workflows/stable.yml`), run by hand on the base branch, puts the version the beta runs live
as `sang-stable`, which the main address shows. `docs/switch.md` says how it got there, and the way back.

Both use one database and one bucket, so what one does, the other has at once:

- **A migration only adds.** The beta's deploy changes the database while stable still runs the version before.
  `apps/server/scripts/migrations.test.ts` refuses one that takes away, renames or changes rows. That comes later, once
  stable no longer reads the old, in a migration that says so.
- **Only stable has the timer**, and neither deletes files it doesn't know (`SWEEPS` in `config.ts`).
- The beta's film jobs run in stable too: after a change to what a job is asked, put stable live soon.

**Going back in time.** Cloudflare keeps the database as it was at any minute of the last 30 days, always and at no cost:
`npx wrangler d1 time-travel restore sang-beta --timestamp=<time>`. The time of a deploy is in its run on GitHub. It
puts the whole database back, for both addresses, so what people did since is lost. It first says how to undo itself.
Files that were erased from the bucket don't come back.

## What the repository needs

| Secret | What |
| --- | --- |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | the account to put it in |
| `SANG_WORKER_DOMAIN` | today's address; the beta takes `sang-beta` in front of the same domain |

## What the Worker needs

It works without them. Each deploy reads them from Infisical and sets them along with the code
(`apps/server/scripts/keys.ts`), so a new or changed key goes there and is live with the next deploy.

| Secret | What |
| --- | --- |
| `SITE_SECRET` | signs addresses; the first deploy makes one, and it isn't in Infisical |
| `DRIVE_KEY` | Google Drive's API key: films and folders from Drive |
| `SETUP_CODE` | lets the first account in, only where today's accounts can't sign in (docs/sign-in.md) |

In Infisical, Sang has a project of its own with an environment for each Sang, `beta` and `stable`. The identity that
reads it has no password: it accepts GitHub's own proof that a run belongs to this repository and to the base branch,
and may only read. `INFISICAL_PROJECT` and `INFISICAL_IDENTITY` say which they are: kept as the repository's secrets, so
that the log doesn't show them. Without them, or when Infisical doesn't answer, the Worker keeps the keys it has.

A deploy sets only the names listed in `keys.ts`. Add a new key's name there.

## Going back

`npx wrangler rollback --name sang-beta` puts the version before live. Migrations only ever add, so the older code still runs.
Cloudflare doesn't go back past a deploy that brought a new Durable Object class (`migrations` in `wrangler.jsonc`): after one
of those, put the older code live again with a new deploy.
