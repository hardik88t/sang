import { describe, expect, it } from 'vitest';
import {
  driveAddress,
  driveFile,
  driveFolder,
  type Fetch,
  type Google,
  IsZip,
  type KeyState,
  linkFilm,
  Problem,
  tryKey,
  youTubePlaylist,
  youTubeTitle,
} from '../src/index.ts';

const id = (n: number | string) => `drive-file-number-${String(n).padStart(6, '0')}`;
const FOLDER = 'application/vnd.google-apps.folder';
const json = (body: unknown, status = 200) => Response.json(body, { status });

type Answers = (url: URL, init?: RequestInit) => Response | Promise<Response>;
function google(answers: Answers, key: string | null = 'a key'): Google & { asked: URL[] } {
  const asked: URL[] = [];
  const fetch: Fetch = async (url, init) => {
    asked.push(new URL(url));
    return answers(new URL(url), init);
  };
  return { fetch, key, referer: 'https://sang.example/', asked };
}
const problem = async (work: Promise<unknown>) => {
  const err = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(Problem);
  const { kind, message, maybe } = err as Problem;
  return { kind, message, maybe };
};

/** Google's way of saying no: an old reason, and a new one in the details. */
const says = (detail: string, reason = 'forbidden') => ({
  error: { errors: [{ reason }], details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: detail }] },
});

describe('a Drive file', () => {
  it('is asked for with Sang’s address, which its key needs', async () => {
    let referer = '';
    const g = google((_, init) => {
      referer = new Headers(init?.headers).get('referer') ?? '';
      return json({
        id: id(1),
        name: 'A film.mkv',
        mimeType: 'video/x-matroska',
        size: '1234',
        md5Checksum: 'abc',
        videoMediaMetadata: { durationMillis: '61500' },
      });
    });
    expect(await driveFile(id(1), g)).toEqual({
      id: id(1),
      title: 'A film',
      file: 'A film.mkv',
      type: 'video/x-matroska',
      size: 1234,
      version: 'abc',
      seconds: 62,
    });
    expect(referer).toBe('https://sang.example/');
  });

  it.each([
    ['isn’t shared', json({ error: {} }, 404), 'gone', /Anyone with the link/],
    [
      'has had too many downloads',
      json({ error: { errors: [{ reason: 'downloadQuotaExceeded' }] } }, 403),
      'busy',
      /limiting/,
    ],
    ['is refused with the key', json(says('ACCESS_DENIED'), 403), 'off', /key for Drive.*Admin page/],
    ['comes after the day’s share', json(says('', 'dailyLimitExceeded'), 403), 'busy', /in a day/],
    ['is refused otherwise', json({ error: { errors: [{ reason: 'odd' }] } }, 403), 'refused', /403, odd/],
    ['is a folder', json({ mimeType: FOLDER, name: 'x' }), 'wrong', /folder/],
    ['isn’t a video', json({ mimeType: 'application/pdf', name: 'x.pdf' }), 'wrong', /application\/pdf/],
  ])('that %s says so', async (_, answer, kind, text) => {
    const said = await problem(
      driveFile(
        id(1),
        google(() => answer),
      ),
    );
    expect(said.kind).toBe(kind);
    expect(said.message).toMatch(text);
  });

  it('needs a key, and an answer', async () => {
    expect(
      (
        await problem(
          driveFile(
            id(1),
            google(() => json({}), null),
          ),
        )
      ).kind,
    ).toBe('off');
    const down = google(() => {
      throw new TypeError('no network');
    });
    expect((await problem(driveFile(id(1), down))).kind).toBe('busy');
    expect(driveAddress(id(1), 'k&y')).toContain('alt=media&supportsAllDrives=true&key=k%26y');
  });
});

describe('a Drive folder', () => {
  type Entry = { id: string; name: string; mimeType: string };
  const film = (n: number, name: string): Entry => ({ id: id(n), name, mimeType: 'video/mp4' });
  const folder = (n: string, name: string): Entry => ({ id: id(n), name, mimeType: FOLDER });
  const drive = (inside: Record<string, Entry[]>) =>
    google((url) => {
      if (!url.searchParams.has('q')) return json({ name: 'My show', mimeType: FOLDER });
      const parent = /'([^']+)' in parents/.exec(url.searchParams.get('q') ?? '')?.[1] ?? '';
      const all = inside[parent] ?? [];
      const from = Number(url.searchParams.get('pageToken') ?? 0);
      return json({ files: all.slice(from, from + 2), ...(all.length > from + 2 ? { nextPageToken: from + 2 } : {}) });
    });

  it('lists its videos and those in its folders, in order, page by page', async () => {
    const g = drive({
      [id('top')]: [
        folder('s10', 'Season 10'),
        folder('s2', 'Season 2'),
        film(1, 'Trailer.mp4'),
        film(9, 'notes.txt/x'),
      ],
      [id('s2')]: [film(3, 'Episode 10.mkv'), film(2, 'Episode 2.mkv'), film(4, 'Episode 1.mkv')],
      [id('s10')]: [film(5, 'Episode 1.mkv')],
    });
    // A page token is text in Drive's answers.
    const listed = await driveFolder(id('top'), {
      ...g,
      fetch: async (url, init) => {
        const data = (await (await g.fetch(url, init)).json()) as { nextPageToken?: number };
        return json({ ...data, ...(data.nextPageToken ? { nextPageToken: String(data.nextPageToken) } : {}) });
      },
    });
    expect(listed.name).toBe('My show');
    expect(listed.more).toBe(false);
    expect(listed.films.map((f) => f.path)).toEqual([
      'notes.txt x',
      'Trailer.mp4',
      'Season 2/Episode 1.mkv',
      'Season 2/Episode 2.mkv',
      'Season 2/Episode 10.mkv',
      'Season 10/Episode 1.mkv',
    ]);
  });

  it('goes three folders deep and says when there are more videos than fit', async () => {
    const deep = drive({
      [id('top')]: [folder('a', 'a')],
      [id('a')]: [folder('b', 'b')],
      [id('b')]: [folder('c', 'c')],
      [id('c')]: [film(1, 'in.mp4'), folder('d', 'd')],
      [id('d')]: [film(2, 'out.mp4')],
    });
    expect((await driveFolder(id('top'), deep)).films.map((f) => f.path)).toEqual(['a/b/c/in.mp4']);
    const many = drive({ [id('top')]: [film(1, '1.mp4'), film(2, '2.mp4')], [id('x')]: [] });
    expect(await driveFolder(id('top'), many, { most: 1 })).toMatchObject({ more: true, films: [{ title: '1' }] });
  });

  it('isn’t a file', async () => {
    const g = google(() => json({ name: 'x.mp4', mimeType: 'video/mp4' }));
    expect((await problem(driveFolder(id('top'), g))).message).toMatch(/not a folder/);
  });
});

describe('YouTube', () => {
  const video = (n: number) => `video-${String(n).padStart(5, '0')}`;
  const feed = (n: number) =>
    `<feed><title>Bits &amp; pieces</title>${Array.from({ length: n }, (_, i) => `<entry><yt:videoId>${video(i)}</yt:videoId><title>No. ${i} &#x2764; &lt;3</title></entry>`).join('')}</feed>`;

  it('says a video’s title, or why it can’t play', async () => {
    const say = (answer: Response) => youTubeTitle(video(1), async () => answer);
    expect(await say(json({ title: ' A  song ' }))).toBe('A song');
    expect((await problem(say(json({}, 401)))).kind).toBe('refused');
    expect((await problem(say(json({}, 404)))).kind).toBe('gone');
    expect((await problem(say(json({}, 500)))).kind).toBe('busy');
  });

  it('lists a playlist with the key, without what nobody can play [Q-196, Q-358]', async () => {
    const item = (n: number, level = 'public') => ({
      snippet: { title: `No. ${n}`, resourceId: { videoId: video(n) } },
      status: { privacyStatus: level },
    });
    const g = google((url) => {
      if (url.pathname.endsWith('/playlists')) return json({ items: [{ snippet: { title: 'Songs' } }] });
      return url.searchParams.has('pageToken')
        ? json({ items: [item(3), item(1), item(4, 'privacyStatusUnspecified')] })
        : json({ items: [item(1), item(2, 'private'), item(5, 'unlisted')], nextPageToken: 'two' });
    });
    const listed = await youTubePlaylist('PLsongs', g);
    expect(listed).toMatchObject({ name: 'Songs', more: false, partial: null });
    expect(listed.films.map((f) => f.id)).toEqual([video(1), video(5), video(3)]);
    expect(await youTubePlaylist('PLsongs', g, { most: 1 })).toMatchObject({ more: true, partial: 'long' });
  });

  it('falls back on the newest 15, and says why [Q-197]', async () => {
    const answer = (status: number, error: unknown) =>
      google((url) => (url.pathname.includes('/youtube/v3/') ? json({ error }, status) : new Response(feed(15))));
    const why = async (g: Google) => (await youTubePlaylist('PLsongs', g)).partial;
    expect(await why(answer(403, { reason: 'accessNotConfigured' }))).toBe('off');
    expect(await why(answer(403, { reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }))).toBe('blocked');
    expect(await why(answer(403, { reason: 'quotaExceeded' }))).toBe('limit');
    expect(await why(answer(500, {}))).toBe('refused');
    const noKey = google(() => new Response(feed(15)), null);
    const listed = await youTubePlaylist('PLsongs', noKey);
    expect(listed).toMatchObject({ name: 'Bits & pieces', more: true, partial: 'nokey' });
    expect(listed.films[1]).toEqual({ id: video(1), title: 'No. 1 ❤ <3' });
    const short = await youTubePlaylist(
      'PLsongs',
      google(() => new Response(feed(3)), null),
    );
    expect(short).toMatchObject({ more: false, partial: null });
  });

  it('knows the lists nobody else can see [Q-198]', async () => {
    const g = google(() => json({ items: [] }));
    for (const list of ['WL', 'LL', 'RDabc']) expect((await problem(youTubePlaylist(list, g))).kind).toBe('wrong');
    expect(g.asked).toEqual([]);
    expect((await problem(youTubePlaylist('PLgone', g))).kind).toBe('gone');
  });
});

describe('the key', () => {
  it.each<[KeyState, number, unknown]>([
    ['works', 404, says('', 'notFound')],
    ['wrong', 400, says('API_KEY_INVALID', 'badRequest')],
    ['site', 403, says('API_KEY_HTTP_REFERRER_BLOCKED')],
    ['site', 403, says('ACCESS_DENIED')],
    ['service', 403, says('SERVICE_DISABLED', 'accessNotConfigured')],
    ['service', 403, says('API_KEY_SERVICE_BLOCKED')],
    ['spent', 403, says('', 'dailyLimitExceeded')],
    ['spent', 403, says('', 'quotaExceeded')],
    ['busy', 403, says('', 'userRateLimitExceeded')],
    ['busy', 429, {}],
    ['silent', 503, {}],
    ['refused', 403, says('CONSUMER_SUSPENDED')],
  ])('%s, when Google says so with %i', async (state, status, body) => {
    const g = google(() => json(body, status));
    expect(await tryKey({ ...g, key: 'a key' })).toEqual({ drive: state, youtube: state });
  });

  it('is tried for Drive and for YouTube apart, and no answer is no refusal', async () => {
    const g = google((url) => {
      if (url.host.startsWith('youtube')) throw new TypeError('a key');
      return json({ files: [] });
    });
    expect(await tryKey({ ...g, key: 'k&y' })).toEqual({ drive: 'works', youtube: 'silent' });
    expect(g.asked.map((url) => url.searchParams.get('key'))).toEqual(['k&y', 'k&y']);
  });
});

describe('a plain link', () => {
  const mp4 = new Uint8Array(4096);
  mp4.set([0, 0, 0, 24, ...new TextEncoder().encode('ftypisom')]);
  const at = 'https://example.com/films/The%20film.mp4';
  const answer = (body: Uint8Array<ArrayBuffer> | string | null, headers: Record<string, string> = {}, status = 200) =>
    linkFilm(at, async () => new Response(body, { status, headers }));

  it('is what its first bytes say, whatever it’s called', async () => {
    expect(
      await answer(mp4, { 'content-type': 'text/plain', 'content-range': 'bytes 0-4095/900000000' }, 206),
    ).toMatchObject({ title: 'The film', format: 'mp4', isStream: false, size: 900_000_000, parts: true });
    const whole = await answer(mp4, { 'content-length': '4096' });
    expect(whole).toMatchObject({ size: 4096, parts: false });
    expect(whole.print).toMatch(/./);
    expect(await answer('#EXTM3U\n#EXTINF:4,\na.ts\n')).toMatchObject({ format: 'hls', isStream: true, print: null });
    expect(await answer(new Uint8Array(64).fill(7), { 'content-type': 'video/mp4' })).toMatchObject({ format: null });
  });

  it('may still play in a browser when it turned Sang away [Q-193]', async () => {
    expect(await problem(answer(null, {}, 403))).toMatchObject({ kind: 'gone', maybe: true });
    expect(await problem(answer(null, {}, 429))).toMatchObject({ kind: 'busy', maybe: true });
    expect(await problem(answer(null, {}, 500))).toMatchObject({
      kind: 'gone',
      message: 'That link’s site has a problem right now. Try again in a while.',
    });
    expect((await problem(answer(null, {}, 404))).message).toMatch(/^Nothing is at that link any more/);
    expect((await problem(answer('<!doctype html><title>x</title>', { 'content-type': 'text/html' }))).message).toMatch(
      /web page/,
    );
    expect((await problem(answer('%PDF-1.7 hello', { 'content-type': 'application/pdf' }))).kind).toBe('wrong');
  });

  it('can be a zip that doesn’t say so', async () => {
    const zip = new Uint8Array(64);
    zip.set([0x50, 0x4b, 3, 4]);
    await expect(answer(zip)).rejects.toBeInstanceOf(IsZip);
  });

  it('is only opened over https, on the open internet', async () => {
    let asked = 0;
    const fetch: Fetch = async () => {
      asked++;
      return new Response(mp4);
    };
    for (const link of [
      'http://example.com/a.mp4',
      'https://localhost/a.mp4',
      'https://10.0.0.1/a.mp4',
      'https://[::1]/a',
    ])
      expect((await problem(linkFilm(link, fetch))).kind).toBe('wrong');
    expect(asked).toBe(0);
  });
});
