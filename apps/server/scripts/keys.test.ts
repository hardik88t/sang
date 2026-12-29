import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keysOf } from './keys.ts';

const env = {
  INFISICAL_PROJECT: 'project',
  INFISICAL_IDENTITY: 'identity',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://github.test/note?v=1',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'run',
};
const said: string[] = [];
beforeEach(() => {
  said.length = 0;
  for (const how of ['info', 'warn'] as const)
    vi.spyOn(console, how).mockImplementation((line) => void said.push(line));
});
afterEach(() => vi.restoreAllMocks());

/** GitHub and Infisical, as far as a deploy sees them. */
function world({ letsIn = true, secrets = {} as Record<string, string> }) {
  const asked: string[] = [];
  const ask = (async (input: string | URL, init: RequestInit) => {
    const url = new URL(input);
    asked.push(url.pathname + url.search);
    const token = new Headers(init.headers).get('authorization');
    if (url.host === 'github.test') return Response.json({ value: token === 'Bearer run' ? 'signed note' : '' });
    if (url.pathname.endsWith('/login')) {
      const { identityId, jwt } = JSON.parse(String(init.body));
      const known = letsIn && identityId === 'identity' && jwt === 'signed note';
      return known
        ? Response.json({ accessToken: 'let in' })
        : Response.json({ message: 'signed note' }, { status: 403 });
    }
    if (token !== 'Bearer let in') return new Response(null, { status: 401 });
    return Response.json({
      secrets: Object.entries(secrets).map(([secretKey, secretValue]) => ({ secretKey, secretValue })),
    });
  }) as typeof fetch;
  return { ask, asked };
}

it('reads the keys of one Sang, and says only their names', async () => {
  const { ask, asked } = world({ secrets: { DRIVE_KEY: 'hush' } });
  expect(await keysOf('beta', env, ask)).toEqual({ DRIVE_KEY: 'hush' });
  expect(asked.at(-1)).toBe('/api/v4/secrets?projectId=project&environment=beta&secretPath=%2F');
  expect(said).toEqual(['Keys from Infisical: DRIVE_KEY']);
});

it('sets nothing but the keys it knows', async () => {
  const { ask } = world({ secrets: { DEV_SIGN_IN: 'yes', SITE_SECRET: 'x', DRIVE_KEY: '' } });
  expect(await keysOf('beta', env, ask)).toEqual({});
});

it('goes on without them when Infisical lets nobody in or doesn’t answer', async () => {
  expect(await keysOf('beta', env, world({ letsIn: false }).ask)).toEqual({});
  const down = () => Promise.reject(new TypeError('fetch failed'));
  expect(await keysOf('beta', env, down)).toEqual({});
  expect(said).toHaveLength(2);
  expect(said.join()).not.toContain('note');
});

it('asks nobody where it isn’t set up', async () => {
  const { ask, asked } = world({});
  expect(await keysOf('beta', { ...env, INFISICAL_PROJECT: '' }, ask)).toEqual({});
  expect(asked).toEqual([]);
});
