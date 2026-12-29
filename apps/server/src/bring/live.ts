// The Sang before this one, asked one thing: is this someone's name and password there? It uses the
// same public addresses as that site's own page and leaves nothing behind but what a sign-in does:
// a session, ended again at once, or a wrong try counted against the visitor who made it.

export interface LiveSang {
  signIn(username: string, password: string, address: string): Promise<{ admin: boolean } | NotLet>;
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

  async function signIn(username: string, password: string, address: string): Promise<{ admin: boolean } | NotLet> {
    // The visitor's own address goes along, so that site's limits count them and not this Worker.
    const answer = await ask('/api/auth/login', 'POST', { 'cf-connecting-ip': address }, { username, password });
    await answer.body?.cancel();
    if (answer.status === 429) return { why: 'wait', ms: (Number(answer.headers.get('retry-after')) || 30) * 1000 };
    if (answer.status >= 500) return { why: 'away' };
    const cookies = answer.headers.getSetCookie().map((c) => c.split(';')[0] ?? '');
    const cookie = answer.ok ? cookies.find((c) => c.includes('session=')) : undefined;
    if (!cookie) return { why: 'wrong' };
    try {
      const me = (await (await ask('/api/me', 'GET', { cookie })).json()) as {
        user?: { name?: string; admin?: boolean };
      } | null;
      return me?.user?.name === username ? { admin: me.user.admin === true } : { why: 'away' };
    } finally {
      const done = await ask('/api/auth/logout', 'POST', { cookie });
      await done.body?.cancel();
    }
  }

  return {
    signIn: (username, password, address) =>
      signIn(username, password, address).catch((error: unknown) => {
        // The name of what went wrong only: an error's own words could hold what was sent.
        console.warn(JSON.stringify({ where: 'bring/live', error: error instanceof Error ? error.name : 'unknown' }));
        return { why: 'away' as const };
      }),
  };
}
