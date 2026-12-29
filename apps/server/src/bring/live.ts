import { type Found, readThings } from './things.ts';

// The Sang before this one, asked two things: is this someone's name and password there, and what is
// theirs? It uses the same public addresses as that site's own page and only reads. What it leaves behind
// is what a sign-in does: a session, ended again, or a wrong try counted against the visitor who made it.
// It never asks for `/api/rooms`: reading that list also clears old rooms away there.

export interface LiveSang {
  signIn(username: string, password: string, address: string): Promise<LiveSession | NotLet>;
}
/** Someone signed in there. Whoever gets one ends it. */
export interface LiveSession {
  admin: boolean;
  read(): Promise<Found>;
  /** Never throws: there is nothing to be done about it here. */
  end(): Promise<void>;
}
/** `wrong`: it doesn't know this name with this password. `away`: it didn't answer as it should. */
export type NotLet = { why: 'wrong' | 'away' } | { why: 'wait'; ms: number };

const TIMEOUT = 15_000;

/** `site`: its address. `binding`: the way to reach it without going over the internet. */
export function liveSang(site: string, binding: Fetcher): LiveSang {
  const ask = (path: string, method: 'GET' | 'POST', headers: Record<string, string>, body?: unknown) =>
    binding.fetch(new URL(path, site).href, {
      method,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { 'content-type': 'application/json', origin: new URL(site).origin, ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  async function read(path: string, cookie: string): Promise<unknown> {
    const answer = await ask(path, 'GET', { cookie });
    if (answer.ok) return answer.json();
    await answer.body?.cancel();
    throw new Error(`The Sang before answered ${answer.status}`);
  }

  async function signIn(username: string, password: string, address: string): Promise<LiveSession | NotLet> {
    // The visitor's own address goes along, so that site's limits count them and not this Worker.
    const answer = await ask('/api/auth/login', 'POST', { 'cf-connecting-ip': address }, { username, password });
    await answer.body?.cancel();
    if (answer.status === 429) return { why: 'wait', ms: (Number(answer.headers.get('retry-after')) || 30) * 1000 };
    if (answer.status >= 500) return { why: 'away' };
    const cookies = answer.headers.getSetCookie().map((c) => c.split(';')[0] ?? '');
    const cookie = answer.ok ? cookies.find((c) => c.includes('session=')) : undefined;
    if (!cookie) return { why: 'wrong' };
    const end = async () => {
      try {
        const done = await ask('/api/auth/logout', 'POST', { cookie });
        await done.body?.cancel();
      } catch (error) {
        warn(error);
      }
    };
    try {
      const me = (await read('/api/me', cookie)) as { user?: { name?: string; admin?: boolean } } | null;
      if (me?.user?.name === username)
        return {
          admin: me.user.admin === true,
          // A playlist that doesn't exist: that leaves the films out of the answer, and not how far they got.
          read: async () => {
            const [library, films] = await Promise.all([
              read('/api/libraries', cookie),
              read('/api/movies?library=none', cookie),
            ]);
            return readThings(library, films);
          },
          end,
        };
    } catch (error) {
      warn(error);
    }
    await end();
    return { why: 'away' };
  }

  return {
    signIn: (username, password, address) =>
      signIn(username, password, address).catch((error: unknown) => {
        warn(error);
        return { why: 'away' as const };
      }),
  };
}

/** The name of what went wrong only: an error's own words could hold what was sent. */
const warn = (error: unknown) =>
  console.warn(JSON.stringify({ where: 'bring/live', error: error instanceof Error ? error.name : 'unknown' }));
