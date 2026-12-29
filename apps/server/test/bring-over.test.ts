import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { type Me, type Route, type RouteInput, routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readThings } from '../src/bring/things.ts';
import worker from '../src/index.ts';
import { FILMS, LIBRARY, PASSWORD, SITE, theSiteBefore } from './before.ts';
import { reset, Visitor } from './helpers.ts';
import { driveId, Internet, youTubeId } from './internet.ts';

const { auth, library, playlists } = routes;

describe('what someone has on the Sang before', () => {
  const got = readThings(LIBRARY, FILMS);

  it('is theirs, not what they only see or look after', () => {
    expect(got.videos.map((v) => v.title)).toEqual(['A', 'One', 'File']);
    expect(got.playlists.map((l) => l.name)).toEqual(['Weekend', 'Trips']);
  });

  it('is never more open than it was', () => {
    expect(got.videos.map((v) => v.level)).toEqual(['public', 'private', 'private']);
    expect(got.playlists.map((l) => l.level)).toEqual(['unlisted', 'private']);
  });

  it('leaves out what only that site can open, and says what that is', () => {
    expect(JSON.stringify([got.videos, got.playlists, got.progress])).not.toMatch(/sang\.invalid|p2p/);
    // They are counted, each once, for who brings their things.
    expect(got).toMatchObject({ zips: ['A series'], films: 2 });
  });

  it('keeps what a playlist follows and hides', () => {
    expect(got.playlists[1]).toMatchObject({ follows: { kind: 'drive_folder', ref: driveId('trips') } });
    expect(got.playlists[0]).toMatchObject({
      videos: [`yt:${youTubeId('one')}`, `yt:${youTubeId('two')}`],
      hidden: [`yt:${youTubeId('two')}`],
    });
    expect(got.playlists[0]).not.toHaveProperty('follows');
  });

  it('keeps how far they got; a mark made by hand has no time', () => {
    expect(got.progress).toEqual([
      { key: `yt:${youTubeId('one')}`, position: 30, duration: 100, at: 500 },
      { key: `drive:${driveId('file')}`, position: 90, duration: 90, at: 0 },
    ]);
  });

  it('puts films older than the last twenty in order before them', () => {
    const recent = Array.from({ length: 20 }, (_, i) => ({ movie: `yt:r${i}`, pos: 1, duration: 9, at: 1000 - i }));
    const progress = { ...Object.fromEntries(recent.map((r) => [r.movie, [1, 9]])), 'yt:a': [5, 9], 'yt:b': [6, 9] };
    const [a, b] = readThings({}, { recent, progress }).progress.slice(20);
    expect([a, b]).toMatchObject([
      { key: 'yt:a', position: 5 },
      { key: 'yt:b', position: 6 },
    ]);
    expect(a?.at).toBeLessThan(981);
    expect(b?.at).toBeLessThan(a?.at ?? 0);
    expect(b?.at).toBeGreaterThan(0);
  });

  it('is nothing when the answer isn’t what we expect', () => {
    const none = { videos: [], playlists: [], progress: [], zips: [], films: 0 };
    for (const odd of [null, undefined, 'x', 3, [], { media: 'x', libraries: { a: 1 }, progress: [1], recent: 4 }])
      expect(readThings(odd, odd)).toEqual(none);
  });
});

describe('the first sign-in here', () => {
  let ana: Visitor;
  let net: Internet;
  beforeEach(() => {
    net = new Internet();
    net.folders.set('trips', ['beach']);
    ana = new Visitor();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await reset();
  });

  /** Asks the Worker as it is set up with a Sang before it, and waits for what it does after its answer. */
  async function ask<R extends Route>(route: R, input: RouteInput<R>, site: ReturnType<typeof theSiteBefore>) {
    const later = createExecutionContext();
    const request = new Request(`https://sang.test${route.path}`, {
      method: route.method,
      headers: { origin: 'https://sang.test', cookie: ana.cookie, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    const answer = await worker.fetch(request, { ...env, LIVE: site.binding, LIVE_SITE: SITE }, later);
    const [cookie] = answer.headers.getSetCookie();
    if (cookie) ana.cookie = cookie.split(';')[0] ?? '';
    const body = answer.status === 204 ? null : ((await answer.json()) as Me & { error?: { field?: string } });
    await waitOnExecutionContext(later);
    return { status: answer.status, body };
  }
  const signIn = (site: ReturnType<typeof theSiteBefore>) =>
    ask(auth.signIn, { username: 'ana', password: PASSWORD }, site);
  const account = async () => (await ana.call(auth.me, {})).account;
  const titles = async () => (await ana.call(library.videos, { in: 'mine' })).videos.map((v) => v.title).sort();

  it('lets them in at once, and their things follow', async () => {
    const site = theSiteBefore();
    const { status, body } = await signIn(site);
    expect(status).toBe(200);
    expect(body?.account?.bringing).toBe('waiting');
    expect(await titles()).toEqual(['A', 'File', 'One']);
    expect((await ana.call(playlists.list, {})).playlists.map((l) => [l.name, l.visibility])).toEqual([
      ['Weekend', 'unlisted'],
      ['Trips', 'private'],
    ]);
    expect(await account()).toMatchObject({ bringing: 'done', stayed: { zips: ['A series'], films: 2, failed: 0 } });
    expect(site.open()).toBe(0);
    expect(site.asked.map((one) => one.path)).not.toContain('/api/rooms');
  });

  it('can be asked for again with the password from there, and doubles nothing', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const down = theSiteBefore({ library: () => new Response('', { status: 500 }) });
    await signIn(down);
    expect(await account()).toMatchObject({ bringing: 'failed', stayed: null });
    expect(await titles()).toEqual([]);
    expect(down.open()).toBe(0);
    expect(JSON.stringify(quiet.mock.calls)).not.toContain(PASSWORD);

    const site = theSiteBefore();
    expect(await ask(auth.bring, { password: 'not this one' }, site)).toMatchObject({
      status: 403,
      body: { error: { field: 'password' } },
    });
    expect(await titles()).toEqual([]);
    net.folders.set('trips', false);
    expect((await ask(auth.bring, { password: PASSWORD }, site)).status).toBe(204);
    expect((await account())?.stayed).toEqual({ zips: ['A series'], films: 2, failed: 1 });
    net.folders.set('trips', ['beach']);
    expect((await ask(auth.bring, { password: PASSWORD }, site)).status).toBe(204);
    expect((await account())?.stayed?.failed).toBe(0);
    expect(await titles()).toEqual(['A', 'File', 'One']);
    expect((await ana.call(playlists.list, {})).playlists).toHaveLength(2);
    expect(site.open()).toBe(0);
  });

  it('says it didn’t work when the work was stopped halfway', async () => {
    await signIn(theSiteBefore());
    await env.DB.prepare("UPDATE users SET bringing = 'waiting'").run();
    expect((await account())?.bringing).toBe('waiting');
    await env.DB.prepare('UPDATE users SET created_at = created_at - 200000').run();
    expect((await account())?.bringing).toBe('failed');
  });

  it('is nobody else’s: a name taken here gets nothing without the password from there', async () => {
    await ana.signIn('ana');
    const site = theSiteBefore();
    expect((await ask(auth.bring, { password: 'a guess' }, site)).status).toBe(403);
    expect(await titles()).toEqual([]);
    expect(await ana.no(auth.bring, { password: PASSWORD })).toMatchObject({
      text: expect.stringContaining('no other'),
    });
  });
});
