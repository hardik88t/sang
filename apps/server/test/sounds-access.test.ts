import { type PlayableFilm, routes } from '@sang/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Four, four, ownPlaylist, status } from './access/four.ts';
import { pathOf, reset, type Seat, Visitor } from './helpers.ts';
import { driveLink, filmOf, type Internet } from './internet.ts';
import { add, keep, putOn } from './keeping.ts';
import { bring } from './tracks.ts';

// Who may see what Sang knows of a video, and hear the sound tracks its owner brought to it: the same people.

const { films, library, playlists, rooms, sounds } = routes;
let ann: Visitor;
let net: Internet;
let people: Four['people'];
beforeEach(async () => {
  ({ net, ann, people } = await four());
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const play = async (url: string) => (await new Visitor().fetch('GET', pathOf(url))).status;
/** What trying each thing says. Playing comes last: it puts the video in their Library, where they may add to it. */
async function tried(who: Visitor, key: string, id: string) {
  const details = await status(who, library.video, { key });
  const tracks = await status(who, sounds.get, { key });
  const adds = await status(who, sounds.add, { key, name: 'Tamil.mp3', size: 10 });
  const removes = await status(who, sounds.remove, { id });
  const film = await who.raw(films.open, { key });
  const { audio } = film.status === 200 ? (film.body as PlayableFilm) : { audio: [] };
  return { details, tracks, adds, removes, film: film.status, hears: await Promise.all(audio.map((a) => play(a.url))) };
}
const NOTHING = { details: 404, tracks: 404, film: 404, hears: [], adds: 404, removes: 404 };
const LISTENS = { details: 200, tracks: 200, film: 200, hears: [200], adds: 403, removes: 404 };

describe('a video’s details and sound tracks', () => {
  it('are nobody else’s when it’s private, not the admin’s either [Q-256]', async () => {
    const key = await add(ann, driveLink('one'));
    const id = await bring(ann, key);
    expect(await play((await ann.call(films.open, { key })).audio[0]?.url ?? '')).toBe(200);
    for (const who of [people.stranger, people.admin]) expect(await tried(who, key, id)).toEqual(NOTHING);
    expect((await ann.call(sounds.get, { key })).sounds).toHaveLength(1);
  });

  it('are for whoever has its link when it’s unlisted, and for everyone when it’s public [Q-257]', async () => {
    const key = await add(ann, driveLink('one'));
    const id = await bring(ann, key);
    const { share } = await ann.call(library.change, { key, visibility: 'unlisted' });
    const { opened, stranger, admin } = people;
    for (const who of [opened, stranger, admin]) expect(await tried(who, key, id)).toEqual(NOTHING);
    await opened.call(library.open, { share: share ?? '' });
    expect(await tried(opened, key, id)).toEqual(LISTENS);
    for (const who of [stranger, admin]) expect(await tried(who, key, id)).toEqual(NOTHING);
    await ann.call(library.change, { key, visibility: 'public' });
    for (const who of [stranger, admin]) expect(await tried(who, key, id)).toEqual(LISTENS);
  });

  it('follow the playlist it’s in [Q-258]', async () => {
    const { id: list, key } = await ownPlaylist(people, 'private');
    const id = await bring(ann, key);
    const { opened, stranger, admin } = people;
    for (const who of [opened, stranger, admin]) expect(await tried(who, key, id)).toEqual(NOTHING);
    await ann.call(playlists.change, { id: list, visibility: 'public' });
    for (const who of [opened, stranger, admin]) expect(await tried(who, key, id)).toEqual(LISTENS);
    await ann.call(playlists.change, { id: list, visibility: 'private' });
    // Having played it, the video is theirs too. Her sound track isn't.
    for (const who of [opened, stranger, admin]) expect((await who.call(films.open, { key })).audio).toEqual([]);
  });
});

describe('a friend’s private video in a room', () => {
  let key: string;
  let room: string;
  let seat: Seat;
  beforeEach(async () => {
    // Kept in Sang, so the film has an address of Sang's own as well.
    const link = 'https://films.example/one.mp4';
    net.zips.set(link, filmOf(5000));
    key = await add(ann, link);
    await keep(ann, key);
    await bring(ann, key);
    room = (await ann.room('Film night', { visibility: 'unlisted' })).id;
    seat = await ann.enter(room);
    await (await people.opened.enter(room)).wait('welcome');
  });
  const inRoom = async (who: Visitor) => {
    const film = await who.raw(films.open, { key, room });
    if (film.status !== 200) return film.status;
    const { url, audio } = film.body as PlayableFilm;
    return [url, ...audio.map((a) => a.url)];
  };

  it('is seen and heard while it’s on, by who’s in there [Q-258]', async () => {
    const { opened, admin } = people;
    expect(await inRoom(opened)).toBe(404);
    await putOn(room, seat, key, 'one');
    expect(await inRoom(opened)).toHaveLength(2);
    expect(await inRoom(admin)).toBe(404);
  });

  it.each([
    ['they’re blocked', () => ann.call(rooms.block, { id: room, name: 'ben' })],
    ['it’s made private', () => ann.call(rooms.change, { id: room, visibility: 'private' })],
    ['it’s closed for good', () => ann.raw(rooms.remove, { id: room })],
  ])('ends for a guest once %s, also at the addresses they have [Q-258]', async (_, shut) => {
    const { opened } = people;
    await putOn(room, seat, key, 'one');
    const theirs = await inRoom(opened);
    const hers = await inRoom(ann);
    if (typeof theirs === 'number' || typeof hers === 'number') return expect.unreachable();
    expect(await Promise.all([...theirs, ...hers].map(play))).toEqual([200, 200, 200, 200]);
    await shut();
    expect(await inRoom(opened)).toBe(404);
    expect(await Promise.all(theirs.map(play))).toEqual([410, 410]);
    expect(await Promise.all(hers.map(play))).toEqual([200, 200]);
  });
});
