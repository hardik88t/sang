// The Worker's keys, read from Infisical while it's put live. GitHub signs a note that says which repository and
// branch a run is for, and Infisical lets only the base branch in: no password for it is kept anywhere.
// A key's name may be printed here, never its value.

/** What a deploy may set. Another name in Infisical is left alone, so a slip there can't switch anything on. */
const KEYS = ['DRIVE_KEY', 'SETUP_CODE'];
const INFISICAL = 'https://app.infisical.com';

type Ask = typeof fetch;

async function json<T>(ask: Ask, what: string, url: string | URL, init: RequestInit): Promise<T> {
  const answer = await ask(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!answer.ok) throw new Error(`${what}: ${answer.status}`);
  return (await answer.json()) as T;
}
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

async function read(environment: string, env: NodeJS.ProcessEnv, ask: Ask): Promise<Record<string, string>> {
  const { INFISICAL_PROJECT: projectId, INFISICAL_IDENTITY: identityId } = env;
  const { ACTIONS_ID_TOKEN_REQUEST_URL: noteUrl, ACTIONS_ID_TOKEN_REQUEST_TOKEN: noteToken } = env;
  if (!projectId || !identityId || !noteUrl || !noteToken) return {};

  const note = await json<{ value: string }>(ask, 'GitHub', noteUrl, bearer(noteToken));
  const { accessToken } = await json<{ accessToken: string }>(
    ask,
    'Signing in to Infisical',
    `${INFISICAL}/api/v1/auth/oidc-auth/login`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identityId, jwt: note.value }),
    },
  );
  const { secrets } = await json<{ secrets: { secretKey: string; secretValue: string }[] }>(
    ask,
    'Infisical',
    `${INFISICAL}/api/v4/secrets?${new URLSearchParams({ projectId, environment, secretPath: '/' })}`,
    bearer(accessToken),
  );
  return Object.fromEntries(
    secrets.flatMap(({ secretKey, secretValue }) =>
      KEYS.includes(secretKey) && secretValue ? [[secretKey, secretValue]] : [],
    ),
  );
}

/** The keys of one Sang, by name. None when they can't be had: the Worker keeps those it has. */
export async function keysOf(
  environment: 'beta' | 'stable',
  env: NodeJS.ProcessEnv = process.env,
  ask: Ask = fetch,
): Promise<Record<string, string>> {
  try {
    const keys = await read(environment, env, ask);
    console.info(`Keys from Infisical: ${Object.keys(keys).join(', ') || 'none'}`);
    return keys;
  } catch (error) {
    const why = error instanceof Error ? error.message : 'no answer';
    console.warn(`::warning::Infisical was not read (${why}), so the Worker keeps the keys it has.`);
    return {};
  }
}
