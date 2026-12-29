import type { Limit, Viewer } from '@sang/protocol';
import type { Env } from '../core/env.ts';

// Owner: the sign-in thread. Until theirs is in, nothing is counted.

/** Throws `slow_down` when this person or address did this too often. */
export async function checkLimit(_env: Env, _limit: Limit, _request: Request, _viewer: Viewer | null): Promise<void> {}
