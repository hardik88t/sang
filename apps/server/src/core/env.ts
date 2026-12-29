import type { RoomObject } from '../rooms/RoomObject.ts';
import type { UserChannel } from '../users/UserChannel.ts';

/** What this Worker is given. Everything marked `?` may be missing, and then that feature is off. */
export interface Env {
  DB: D1Database;
  ROOMS: DurableObjectNamespace<RoomObject>;
  USERS: DurableObjectNamespace<UserChannel>;
  ASSETS: Fetcher;
  VERSION: string;
  /** Signs addresses and tokens. Made by the first deploy. */
  SITE_SECRET?: string;
  /** Google Drive's API key. */
  DRIVE_KEY?: string;
  /** The Android app: its newest version and what the site says about it. */
  APP?: R2Bucket;
  /** Films kept in this Cloudflare account. */
  FILMS?: R2Bucket;
  /** "yes" on a developer's own machine and in tests: sign in by name only. */
  DEV_SIGN_IN?: string;
}

declare global {
  namespace Cloudflare {
    // What `import { env } from 'cloudflare:workers'` gives in tests.
    interface Env extends SangEnv {}
  }
}
type SangEnv = Env;
