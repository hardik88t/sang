import { beforeEach, expect, it } from 'vitest';
import { type Cloudflare, cloudflare } from './cloudflare.ts';
import { take, whyNot } from './switch.ts';

const ADDRESS = 'sang.example.com';
let owner: string | null;
let timers: Record<string, string[]>;
const at: Cloudflare = {
  workerAt: async () => owner,
  moveAddress: async (_, worker) => {
    owner = worker;
  },
  timersOf: async (worker) => timers[worker] ?? [],
  setTimers: async (worker, crons) => {
    timers[worker] = [...crons];
  },
  variableOf: async () => null,
};
beforeEach(() => {
  owner = 'sang';
  timers = { sang: ['0 * * * *'], 'sang-stable': ['*/10 * * * *'] };
});

it('moves the address only once today’s clean-up is off, and gives it back', async () => {
  await expect(take('address-to-stable', ADDRESS, at, true)).rejects.toThrow('timer');
  expect(owner).toBe('sang');
  await take('timer-off', ADDRESS, at, true);
  await take('address-to-stable', ADDRESS, at, true);
  expect(owner).toBe('sang-stable');
  await take('address-back', ADDRESS, at, true);
  expect(owner).toBe('sang');
});

it('never turns today’s clean-up on while the new Sang has films in that bucket', async () => {
  timers.sang = [];
  await expect(take('timer-on', ADDRESS, at, true)).rejects.toThrow('same bucket');
  expect(timers.sang).toEqual([]);
  await take('timer-on', ADDRESS, at, false);
  expect(timers.sang).toEqual(['0 * * * *']);
});

it('doesn’t move the address to a stable that isn’t ready, nor from a Worker it doesn’t know', async () => {
  timers = { sang: [] };
  expect(await whyNot('address-to-stable', ADDRESS, at, false)).toContain('SHARED');
  expect(await whyNot('address-to-stable', ADDRESS, at, true)).toContain('no timer yet');
  timers['sang-stable'] = ['*/10 * * * *'];
  owner = 'another';
  expect(await whyNot('address-to-stable', ADDRESS, at, true)).toContain('Neither');
});

it('tells Cloudflare which Worker gets the address, and says nothing of the account when it can’t', async () => {
  const asked: [string, unknown][] = [];
  const ask = (status: number) =>
    (async (url: string, init: RequestInit) => {
      asked.push([`${init.method} ${new URL(url).pathname}`, init.body && JSON.parse(String(init.body))]);
      return Response.json({ result: {}, errors: ['account 123'] }, { status });
    }) as typeof fetch;
  const env = { CLOUDFLARE_ACCOUNT_ID: '123', CLOUDFLARE_API_TOKEN: 't' };
  await cloudflare(env, ask(200)).moveAddress(ADDRESS, 'sang-stable');
  await cloudflare(env, ask(200)).setTimers('sang', []);
  expect(asked).toEqual([
    [
      'PUT /client/v4/accounts/123/workers/scripts/sang-stable/domains/records',
      // Without the second, Cloudflare refuses an address that another Worker has.
      {
        override_scope: true,
        override_existing_origin: true,
        override_existing_dns_record: false,
        origins: [{ hostname: ADDRESS }],
      },
    ],
    ['PUT /client/v4/accounts/123/workers/scripts/sang/schedules', []],
  ]);
  await expect(cloudflare(env, ask(403)).timersOf('sang')).rejects.toThrow(/^Timers: 403$/);
});
