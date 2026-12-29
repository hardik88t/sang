# Putting it live

A push to the rebuild's base branch runs the checks and, when all pass, `.github/workflows/deploy-beta.yml`.

1. `apps/server/scripts/config.ts` writes `apps/server/wrangler.deploy.jsonc` from `wrangler.jsonc`: the address, the
   database's id and the version. That file is never committed.
2. The database is made if it isn't there, and gets its new migrations.
3. The Worker goes live. Durable Objects start again: pages come back by themselves within a second or two.
4. `/api/health` is asked until the new version answers. If it doesn't, the version before is put back.

The beta has its own Worker, database, rooms and bucket. It shares nothing with the Sang on `main`, whose nightly job
deletes every film in its bucket that its own database doesn't know. The one thing the beta asks there is whether a name and
password are right, at someone's first sign-in: the deploy looks up the Worker behind `SANG_WORKER_DOMAIN` and binds it as
`LIVE`.

## What the repository needs

| Secret | What |
| --- | --- |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | the account to put it in |
| `SANG_WORKER_DOMAIN` | today's address; the beta takes `sang-beta` in front of the same domain |

## What the Worker needs

Set with `wrangler secret put <NAME> --name sang-beta`, once. The rest works without them.

| Secret | What |
| --- | --- |
| `SITE_SECRET` | signs addresses; the first deploy makes one |
| `DRIVE_KEY` | Google Drive's API key: films and folders from Drive |
| `SETUP_CODE` | lets the first account in, only where today's accounts can't sign in (docs/sign-in.md) |

## Going back

`npx wrangler rollback --name sang-beta` puts the version before live. Migrations only ever add, so the older code still runs.
