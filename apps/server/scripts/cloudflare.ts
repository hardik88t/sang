// What a deploy and the switch ask Cloudflare that wrangler has no command for: which Worker has an address, and timers.

type Ask = typeof fetch;
export interface Cloudflare {
  /** The Worker behind an address; null when there is none. */
  workerAt(hostname: string): Promise<string | null>;
  /** Gives it to this Worker, and takes it from the one that had it. */
  moveAddress(hostname: string, worker: string): Promise<void>;
  timersOf(worker: string): Promise<string[]>;
  setTimers(worker: string, crons: readonly string[]): Promise<void>;
  /** One of the variables it was put live with. Never a secret: Cloudflare doesn't say those. */
  variableOf(worker: string, name: string): Promise<string | null>;
}

export function cloudflare(env: NodeJS.ProcessEnv = process.env, ask: Ask = fetch): Cloudflare {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = env;
  if (!account || !token) throw new Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN');
  const workers = async <T>(what: string, path: string, put?: unknown): Promise<T> => {
    const answer = await ask(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/${path}`, {
      method: put === undefined ? 'GET' : 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(20_000),
      ...(put === undefined ? {} : { body: JSON.stringify(put) }),
    });
    // The log is public, and Cloudflare's own words may name the account or the address.
    if (!answer.ok) throw new Error(`${what}: ${answer.status}`);
    return ((await answer.json()) as { result: T }).result;
  };
  const timers = (worker: string) => `scripts/${worker}/schedules`;
  return {
    async workerAt(hostname) {
      const query = new URLSearchParams({ hostname });
      const found = await workers<{ hostname: string; service: string }[]>('Addresses', `domains?${query}`);
      return found.find((one) => one.hostname === hostname)?.service ?? null;
    },
    async moveAddress(hostname, worker) {
      // As wrangler does it when someone says yes: `domains` refuses an address that another Worker has.
      await workers('Moving the address', `scripts/${worker}/domains/records`, {
        override_scope: true,
        override_existing_origin: true,
        override_existing_dns_record: false,
        origins: [{ hostname }],
      });
    },
    async timersOf(worker) {
      const { schedules } = await workers<{ schedules: { cron: string }[] }>('Timers', timers(worker));
      return schedules.map(({ cron }) => cron);
    },
    async setTimers(worker, crons) {
      const all = crons.map((cron) => ({ cron }));
      await workers('Setting a timer', timers(worker), all);
    },
    async variableOf(worker, name) {
      const { bindings } = await workers<{ bindings: { type: string; name: string; text?: string }[] }>(
        'Variables',
        `scripts/${worker}/settings`,
      );
      return bindings.find((one) => one.type === 'plain_text' && one.name === name)?.text ?? null;
    },
  };
}
