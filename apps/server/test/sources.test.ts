import { env } from 'cloudflare:workers';
import { routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSources } from '../src/admin/sources.ts';
import { database } from '../src/core/db.ts';
import { settings } from '../src/db/schema/index.ts';
import { reset, Visitor } from './helpers.ts';

const { sources } = routes.admin;
const KEY = env.DRIVE_KEY ?? '';
const refusal = (reason: string, status = 403) =>
  Response.json({ error: { errors: [{ reason }], message: `The key ${KEY} is refused` } }, { status });

/** What Google says when Sang tries its key. */
let drive: () => Response;
let youtube: () => Response;
let asked: Request[];
let olga: Visitor;
beforeEach(async () => {
  asked = [];
  drive = () => refusal('notFound', 404);
  youtube = () => Response.json({ items: [] });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    asked.push(request);
    return request.url.includes('/youtube/') ? youtube() : drive();
  });
  olga = await new Visitor().signIn('olga', 'admin');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});
const aFewMinutesLater = () =>
  env.DB.exec(`UPDATE settings SET value = json_set(value, '$.askedAt', ${Date.now() - 4 * 60_000})`);

describe('where videos may come from', () => {
  it('is what Google says to the key, asked from Sang’s own address', async () => {
    const said = await olga.call(sources, {});
    expect(said).toEqual({ drive: 'works', youtube: 'works', triedAt: expect.any(Number), storage: true });
    expect(asked.map((one) => one.headers.get('referer'))).toEqual(['https://sang.test/', 'https://sang.test/']);
  });

  it('asks Google once in a few minutes, however many look, and then sees what changed', async () => {
    const first = await olga.call(sources, {});
    youtube = () => refusal('quotaExceeded');
    drive = () => refusal('API_KEY_INVALID', 400);
    expect(await olga.call(sources, {})).toEqual(first);
    expect(asked).toHaveLength(2);

    await aFewMinutesLater();
    const all = await Promise.all([1, 2, 3, 4].map(() => olga.call(sources, {})));
    expect(asked).toHaveLength(4);
    expect(all.filter((one) => one.drive === 'wrong')).not.toEqual([]);
    expect(await olga.call(sources, {})).toMatchObject({ drive: 'wrong', youtube: 'spent' });
  });

  it('says it’s being tried while another admin’s question is on its way', async () => {
    await database(env)
      .insert(settings)
      .values({ key: 'google', value: { askedAt: Date.now() } });
    expect(await olga.call(sources, {})).toMatchObject({ drive: 'trying', youtube: 'trying', triedAt: null });
    expect(asked).toEqual([]);
  });

  it('never shows the key: not in the answer, the log, an error or the database', async () => {
    const wrote = ['log', 'info', 'warn', 'error', 'debug'].map((how) => vi.spyOn(console, how as 'log'));
    const answers = [];
    for (const say of [
      () => refusal('API_KEY_INVALID', 400),
      () => {
        throw new TypeError(`No answer from https://google.test/?key=${encodeURIComponent(KEY)} ${KEY}`);
      },
    ]) {
      drive = youtube = say;
      answers.push(await olga.raw(sources, {}));
      await aFewMinutesLater();
    }
    expect(answers.map(({ body }) => body)).toMatchObject([{ drive: 'wrong' }, { drive: 'silent' }]);
    const { results } = await env.DB.prepare('SELECT * FROM settings').all();
    const everything = JSON.stringify([answers, results, wrote.flatMap((spy) => spy.mock.calls)]);
    for (const hidden of [KEY, encodeURIComponent(KEY)]) expect(everything).not.toContain(hidden);
  });

  it('is off without a key or a bucket, and nobody is asked', async () => {
    const { DRIVE_KEY: _key, FILMS: _films, ...bare } = env;
    const request = new Request('https://sang.test/api/admin/sources');
    const said = await readSources(bare as typeof env, database(env), request, () => {});
    expect(said).toEqual({ drive: 'none', youtube: 'none', triedAt: null, storage: false });
    expect(asked).toEqual([]);
  });
});
