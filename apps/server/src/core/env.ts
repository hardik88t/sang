import type { FilmJob } from '../kept/FilmJob.ts';
import type { RoomObject } from '../rooms/RoomObject.ts';
import type { UserChannel } from '../users/UserChannel.ts';

/** What this Worker is given. Everything marked `?` may be missing, and then that feature is off. */
export interface Env {
  DB: D1Database;
  ROOMS: DurableObjectNamespace<RoomObject>;
  USERS: DurableObjectNamespace<UserChannel>;
  JOBS: DurableObjectNamespace<FilmJob>;
  ASSETS: Fetcher;
  VERSION: string;
  /** Counted by Cloudflare: limits/index.ts. */
  LIMIT_SIGN_IN: RateLimit;
  LIMIT_DOOR: RateLimit;
  LIMIT_WRITE: RateLimit;
  LIMIT_LOOKUP: RateLimit;
  LIMIT_RELAY: RateLimit;
  /** Signs addresses and tokens. Made by the first deploy. */
  SITE_SECRET?: string;
  /** Lets the first account in, on a Sang that has no `LIVE`. */
  SETUP_CODE?: string;
  /** The Sang before this one, and its address: who had an account there has one here. bring/live.ts */
  LIVE?: Fetcher;
  LIVE_SITE?: string;
  /** Google Drive's API key. */
  DRIVE_KEY?: string;
  /** The bucket with the Android app: its newest versions, and what the site says about them. */
  APP: R2Bucket;
  /** The repository's number and the branch whose release job may bring a new version: phone/release.ts. */
  RELEASES_FROM: string;
  /** The bucket for films kept in Sang. */
  FILMS?: R2Bucket;
  /** "yes" when every file in `FILMS` is this database's, so that cleaning up may delete the ones it doesn't know. */
  SWEEPS?: string;
  /** "yes" when the converter's container runs beside `JOBS`. Written by scripts/config.ts. */
  CONVERTER?: string;
  /** "yes" on a developer's own machine and in tests: sign in by name only. */
  DEV_SIGN_IN?: string;
}

declare global {
  namespace Cloudflare {
    // What `import { env } from 'cloudflare:workers'` gives in tests.
    interface Env extends SangEnv {}
    // What `ctx.exports` has: everything index.ts exports.
    interface GlobalProps {
      mainModule: typeof import('../index.ts');
    }
  }
}
type SangEnv = Env;
