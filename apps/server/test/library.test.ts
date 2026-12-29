import { routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reset, Visitor } from './helpers.ts';
import { driveLink, folderLink, Internet, youTubeLink } from './internet.ts';

const { library, playlists } = routes;
let net: Internet;
let ann: Visitor;
beforeEach(async () => {
  net = new Internet();
  for (const name of ['one', 'two', 'three', 'four']) net.files.set(name, 5000);
  ann = await new Visitor().signIn('ann');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const add = async (who: Visitor, names: string[], more: object = {}) =>
  who.call(library.add, { links: names.map(driveLink), ...more });
const titles = async (who: Visitor, where: string, more: object = {}) =>
  (await who.call(library.videos, { in: where as 'mine', ...more })).videos.map((v) => v.title);

describe('adding', () => {
  it('takes many links at once and says what came of each', async () => {
    net.links.set('https://films.example/My.Film.mp4', 200);
    net.links.set('https://picky.example/a.mp4', 403);
    const links = [
      driveLink('one'),
      youTubeLink('song'),
      'https://films.example/My.Film.mp4',
      driveLink('private'),
      'https://picky.example/a.mp4',
      'hello',
      driveLink('one'),
    ];
    const got = await ann.call(library.add, { links });
    expect(got.videos.map((v) => [v.title, v.site, v.length, v.mine, v.visibility])).toEqual([
      ['one', 'drive', 60, true, 'private'],
      ['Video song_______', 'youtube', null, true, 'private'],
      ['My Film', 'link', null, true, 'private'],
    ]);
    expect(got).toMatchObject({ added: 3, left: 0, playlists: [] });
    expect(got.problems.map((p) => [p.text.slice(0, 30), p.maybe])).toEqual([
      ['Drive says that file doesn’t e', false],
      ['That link refused (it may have', true],
      ['Paste a Google Drive, YouTube,', false],
    ]);
    const anyway = await ann.call(library.add, { links: ['https://picky.example/a.mp4'], anyway: true });
    expect(anyway).toMatchObject({ added: 1, problems: [], videos: [{ title: 'a', site: 'link' }] });
    expect(await titles(ann, 'mine')).toEqual(['a', 'one', 'Video song_______', 'My Film']);
  });

  it('gives a video once, and the second time its new name [Q-375]', async () => {
    await add(ann, ['one']);
    const again = await add(ann, ['one'], { title: '  Our   film ' });
    expect(again).toMatchObject({ added: 0, left: 0, videos: [{ title: 'Our film' }] });
    expect(await titles(ann, 'mine')).toEqual(['Our film']);
    const ben = await new Visitor().signIn('ben');
    expect((await add(ben, ['one'])).videos[0]).toMatchObject({ title: 'one' });
  });

  it('names a video its owner’s way until they take the name off [Q-209]', async () => {
    const [video] = (await add(ann, ['one'])).videos;
    const key = video?.key ?? '';
    expect(await ann.call(library.change, { key, title: 'Mine' })).toMatchObject({ title: 'Mine' });
    expect(await ann.call(library.change, { key, title: null })).toMatchObject({ title: 'one' });
    expect(await ann.no(library.change, { key, title: '  ' })).toMatchObject({ status: 400 });
  });

  it('removes many at once, from playlists too [Q-209, Q-216]', async () => {
    const { videos } = await add(ann, ['one', 'two', 'three']);
    const keys = videos.map((v) => v.key);
    const list = await ann.call(playlists.create, { name: 'Night', keys });
    expect(await ann.call(library.remove, { keys: keys.slice(0, 2) })).toEqual({ removed: 2 });
    expect(await titles(ann, 'mine')).toEqual(['three']);
    expect(await titles(ann, list.id)).toEqual(['three']);
  });
});

describe('lists', () => {
  it('come 100 at a time, in any order, without one twice or missing [Q-359]', async () => {
    const names = Array.from({ length: 230 }, (_, i) => `film ${String((i * 7) % 230).padStart(3, '0')}`);
    net.folders.set('big', names);
    const { playlists: made } = await ann.call(library.add, { links: [folderLink('big')] });
    const list = made[0]?.id ?? '';
    const all = (await ann.call(library.videos, { in: list as 'mine' })).videos;
    await ann.call(playlists.create, { name: 'Own', keys: all.map((v) => v.key) });
    for (const [where, sort, count] of [
      [list, 'new', 230],
      ['mine', 'new', 100],
      ['mine', 'az', 100],
      ['mine', 'za', 100],
      ['all', 'az', 230],
    ] as const) {
      const got: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await ann.call(library.videos, { in: where as 'mine', sort, ...(cursor ? { cursor } : {}) });
        expect(page.total).toBe(cursor ? null : count);
        got.push(...page.videos.map((v) => v.title));
        cursor = page.next ?? undefined;
      } while (cursor);
      expect(new Set(got).size, `${where} ${sort}`).toBe(count);
      expect(got).toHaveLength(count);
      const inOrder = [...got].sort();
      if (where === list || sort === 'az') expect(got).toEqual(inOrder);
      if (sort === 'za') expect(got).toEqual(inOrder.reverse());
    }
  });

  it('by name go as people sort: numbers as numbers, and accents and capitals don’t matter [Q-356]', async () => {
    const names = ['Clip 10', 'élan', 'Clip 2', 'Eve', 'clip 1', 'Zoo'];
    const files = names.map((_, i) => `file-${i}`);
    for (const file of files) net.files.set(file, 1);
    const { videos } = await add(ann, files);
    for (const [i, title] of names.entries()) await ann.call(library.change, { key: videos[i]?.key ?? '', title });
    const order = ['clip 1', 'Clip 2', 'Clip 10', 'élan', 'Eve', 'Zoo'];
    expect(await titles(ann, 'mine', { sort: 'az' })).toEqual(order);
    expect(await titles(ann, 'mine', { sort: 'za' })).toEqual(order.toReversed());
    expect(await titles(ann, 'mine', { sort: 'az', q: 'clip' })).toEqual(order.slice(0, 3));
  });

  it('can be searched by the words of a name or a folder, and narrowed', async () => {
    const { videos } = await add(ann, ['one', 'two', 'three']);
    const [one, two] = videos;
    await ann.call(library.change, { key: one?.key ?? '', title: '100% Fun_ny' });
    await ann.call(library.change, { key: two?.key ?? '', visibility: 'public' });
    expect(await titles(ann, 'mine', { q: 'fun 100%' })).toEqual(['100% Fun_ny']);
    expect(await titles(ann, 'mine', { q: '%' })).toEqual(['100% Fun_ny']);
    // Longer than D1 takes in a pattern.
    expect(await titles(ann, 'mine', { q: 'फ़िल्म'.repeat(8) })).toEqual([]);
    expect(await titles(ann, 'mine', { q: 'a'.repeat(100) })).toEqual([]);
    expect(await titles(ann, 'mine', { q: "' OR 1=1 --" })).toEqual([]);
    expect(await titles(ann, 'mine', { level: 'public' })).toEqual(['two']);
    await ann.call(playlists.create, { name: 'Listed', visibility: 'unlisted', keys: [one?.key ?? ''] });
    expect(await titles(ann, 'mine', { loose: 'yes' })).toEqual(['two', 'three']);
    // Of their own it's said which playlists they are in, in either order of the list.
    await ann.call(playlists.create, { name: 'Night', keys: [one?.key ?? ''] });
    for (const sort of ['new', 'az'] as const) {
      const { videos: listed } = await ann.call(library.videos, { in: 'mine', sort });
      const within = Object.fromEntries(listed.map((v) => [v.title, v.within.toSorted()]));
      expect(within).toEqual({ '100% Fun_ny': ['Listed', 'Night'], two: [], three: [] });
    }
    expect(await titles(ann, 'mine', { level: 'unlisted' })).toEqual(['100% Fun_ny']);
  });
});

describe('a playlist of their own', () => {
  it('keeps its order, and videos move in it', async () => {
    const { videos } = await add(ann, ['one', 'two', 'three', 'four']);
    const [one, two, three, four] = videos.map((v) => v.key) as [string, string, string, string];
    const { id } = await ann.call(playlists.create, { name: ' Film   night ', keys: [one, two, three] });
    expect(await ann.call(playlists.put, { id, keys: [four, one] })).toEqual({ added: 1, already: 1, left: 0 });
    await ann.call(playlists.move, { id, key: four, after: null });
    await ann.call(playlists.move, { id, key: one, after: three });
    expect(await titles(ann, id)).toEqual(['four', 'two', 'three', 'one']);
    // The numbers between two neighbours run out after some fifty moves; nobody may notice.
    for (let i = 0; i < 60; i++) await ann.call(playlists.move, { id, key: i % 2 ? one : three, after: four });
    expect(await titles(ann, id)).toEqual(['four', 'one', 'three', 'two']);
    expect(await ann.call(playlists.takeOut, { id, keys: [four] })).toEqual({ removed: 1 });
    expect(await ann.call(playlists.get, { id })).toMatchObject({
      name: 'Film night',
      videos: 3,
      length: 180,
      role: 'owner',
    });
    expect(await titles(ann, 'mine')).toHaveLength(4);
    expect(await ann.no(playlists.move, { id, key: four, after: null })).toMatchObject({ status: 404 });
  });

  it('mixes videos from anywhere, and copies them out of a playlist once each [Q-201, Q-202, Q-208]', async () => {
    net.links.set('https://films.example/a.mp4', 200);
    net.folders.set('show', ['a', 'b']);
    const links = [driveLink('one'), youTubeLink('song'), 'https://films.example/a.mp4', folderLink('show')];
    const { videos, playlists: made } = await ann.call(library.add, { links });
    const { id } = await ann.call(playlists.create, { name: 'Night', keys: videos.map((v) => v.key) });
    const put = { id, playlist: made[0]?.id ?? '' };
    expect(await ann.call(playlists.put, put)).toEqual({ added: 2, already: 0, left: 0 });
    expect(await ann.call(playlists.put, put)).toEqual({ added: 0, already: 2, left: 0 });
    expect(await titles(ann, id)).toEqual(['one', 'Video song_______', 'a', 'a', 'b']);
    expect((await titles(ann, 'mine')).sort()).toEqual(['Video song_______', 'a', 'a', 'b', 'one']);
  });

  it('holds 500 videos and says how many didn’t fit [Q-202]', async () => {
    const names = Array.from({ length: 510 }, (_, i) => `film ${i}`);
    net.folders.set('big', names);
    const { playlists: made } = await ann.call(library.add, { links: [folderLink('big')] });
    const { id } = await ann.call(playlists.create, { name: 'All of it' });
    expect(await ann.call(playlists.put, { id, playlist: made[0]?.id ?? '' })).toEqual({
      added: 500,
      already: 0,
      left: 10,
    });
    const more = await add(ann, ['one']);
    const no = await ann.no(playlists.put, { id, keys: more.videos.map((v) => v.key) });
    expect(no).toEqual({ status: 409, text: 'A playlist holds up to 500 videos' });
  });

  it('says which playlists hold the videos asked about', async () => {
    const { videos } = await add(ann, ['one', 'two']);
    const keys = videos.map((v) => v.key);
    await ann.call(playlists.create, { name: 'Both', keys });
    await ann.call(playlists.create, { name: 'None' });
    const { playlists: got } = await ann.call(playlists.list, { with: keys.join(',') });
    expect(got.map((p) => [p.name, p.videos, p.has, p.thumbs.length])).toEqual([
      ['None', 0, 0, 0],
      ['Both', 2, 2, 2],
    ]);
  });
});

describe('a playlist that follows a folder', () => {
  it('shows what’s in it, and can’t be changed here [Q-357]', async () => {
    net.folders.set('show', ['Episode 10', 'Episode 2', 'Episode 1']);
    const got = await ann.call(library.add, { links: [folderLink('show')] });
    expect(got).toMatchObject({
      added: 0,
      playlists: [{ name: 'show', videos: 3, follows: 'drive_folder', mine: true }],
    });
    const id = got.playlists[0]?.id ?? '';
    expect(await titles(ann, id)).toEqual(['Episode 1', 'Episode 2', 'Episode 10']);
    const { videos } = await add(ann, ['one']);
    const no = await ann.no(playlists.put, { id, keys: videos.map((v) => v.key) });
    expect(no.text).toMatch(/^This playlist shows what’s in its Drive folder, so change it there\. To make/);
    // The same folder again is the same playlist.
    expect((await ann.call(library.add, { links: [folderLink('show')] })).playlists[0]?.id).toBe(id);
    // But one of its videos may have a name of its own.
    const [first] = (await ann.call(library.videos, { in: id as 'mine' })).videos;
    expect((await ann.call(library.video, { key: first?.key ?? '' })).playlists).toEqual([
      { id, name: 'show', mine: true, follows: 'drive_folder' },
    ]);
    await ann.call(library.change, { key: first?.key ?? '', title: 'Pilot' });
    expect(await titles(ann, id)).toEqual(['Pilot', 'Episode 2', 'Episode 10']);
  });

  it('follows it: new ones come, old ones go, and a folder that closes leaves the list as it was [Q-251]', async () => {
    net.folders.set('show', ['a', 'b']);
    const id = (await ann.call(library.add, { links: [folderLink('show')] })).playlists[0]?.id ?? '';
    net.folders.set('show', ['b', 'c']);
    await ann.call(playlists.refresh, { id });
    expect(await titles(ann, id)).toEqual(['b', 'c']);
    net.folders.set('show', false);
    expect((await ann.no(playlists.refresh, { id })).text).toMatch(/isn’t shared/);
    expect(await titles(ann, id)).toEqual(['b', 'c']);
    expect((await ann.call(playlists.get, { id })).source?.problem).toMatch(/isn’t shared/);
    // Someone new can't have it from Sang once its owner closed it.
    const ben = await new Visitor().signIn('ben');
    expect(await ben.call(library.add, { links: [folderLink('show')] })).toMatchObject({
      playlists: [],
      problems: [{}],
    });
  });

  it('says so when YouTube gives only the newest', async () => {
    net.lists.set(
      'PLlist',
      Array.from({ length: 15 }, (_, i) => `v${i}`),
    );
    const link = 'https://www.youtube.com/playlist?list=PLlist';
    const id = (await ann.call(library.add, { links: [link] })).playlists[0]?.id ?? '';
    const list = await ann.call(playlists.get, { id });
    expect(list).toMatchObject({ videos: 15, source: { partial: 'limit', page: link } });
  });

  it('of YouTube that went private isn’t given to someone new from what Sang knows [Q-204]', async () => {
    net.lists.set('PLlist', ['a', 'b']);
    const link = 'https://www.youtube.com/playlist?list=PLlist';
    const id = (await ann.call(library.add, { links: [link] })).playlists[0]?.id ?? '';
    net.lists.delete('PLlist');
    const ben = await new Visitor().signIn('ben');
    expect(await ben.call(library.add, { links: [link] })).toMatchObject({ playlists: [], videos: [], problems: [{}] });
    expect(await ben.call(library.home, {})).toMatchObject({ playlists: [] });
    expect(await titles(ann, id)).toHaveLength(2);
  });
});

describe('Home', () => {
  const home = async (who: Visitor) => {
    const { going, playlists: lists, loose, shared } = await who.call(library.home, {});
    const named = (videos: { title: string }[]) => videos.map((v) => v.title);
    return {
      going: named(going),
      loose: named(loose),
      shared: named(shared),
      lists: lists.map(({ list, videos }) => [list.name, ...named(videos)]),
    };
  };

  it('has what they were watching, what’s left of their playlists, and what others share', async () => {
    const got = await add(ann, ['one', 'two', 'three']);
    const [one = '', two = '', three = ''] = got.videos.map((v) => v.key);
    const { id } = await ann.call(playlists.create, { name: 'Older', keys: [one, two, three] });
    await ann.call(playlists.create, { name: 'Newer', keys: [three] });
    await ann.call(playlists.create, { name: 'Empty' });
    const ben = await new Visitor().signIn('ben');
    await add(ben, ['four'], { visibility: 'public' });
    expect(await home(ann)).toEqual({
      going: [],
      loose: [],
      shared: ['four'],
      lists: [
        ['Newer', 'three'],
        ['Older', 'one', 'two', 'three'],
      ],
    });
    // Watching something brings its playlist to the front, and what's watched makes room.
    await ann.call(routes.films.progress, { key: one, at: 60, length: 60 });
    await ann.call(routes.films.progress, { key: two, at: 20, length: 60 });
    await ann.call(playlists.hide, { id, keys: [three], hidden: true });
    expect(await home(ann)).toMatchObject({
      going: ['two'],
      lists: [
        ['Older', 'two'],
        ['Newer', 'three'],
      ],
    });
    expect((await ann.call(library.videos, { in: 'shared' })).videos).toMatchObject([
      { title: 'four', visibility: 'public', by: 'ben' },
    ]);
    expect(await home(ben)).toEqual({ going: [], loose: ['four'], shared: [], lists: [] });
  });

  it('has their videos that are in no playlist, until they begin them or put them in one', async () => {
    const { videos } = await add(ann, ['one', 'two', 'three', 'four']);
    const [one = '', two = '', three = ''] = videos.map((v) => v.key);
    expect((await home(ann)).loose.toSorted()).toEqual(['four', 'one', 'three', 'two']);
    await ann.call(routes.films.progress, { key: one, at: 60, length: 60 });
    await ann.call(routes.films.progress, { key: two, at: 20, length: 60 });
    await ann.call(playlists.create, { name: 'Night', keys: [three] });
    expect(await home(ann)).toEqual({ going: ['two'], loose: ['four'], shared: [], lists: [['Night', 'three']] });
  });
});
