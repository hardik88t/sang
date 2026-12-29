import { env } from 'cloudflare:workers';
import { type QueueCommand, routes } from '@sang/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sign } from '../src/core/sign.ts';
import { reset, type Seat, Visitor } from './helpers.ts';
import { Internet, zipOf } from './internet.ts';

// The address of a film that comes through Sang works without a cookie, for a player, a download and a TV. So it
// has to stop by itself as soon as what let its person see the film is over, however young it is.

const { admin, auth, films, library, playlists } = routes;
const ZIP = 'https://files.example/show.zip';
const bytes = Uint8Array.from({ length: 5000 }, (_, i) => i & 255);
let ann: Visitor;
let ben: Visitor;
let boss: Visitor;
let key: string;
let list: { id: string; share: string };

beforeEach(async () => {
  const net = new Internet();
  net.zips.set(ZIP, await zipOf([{ name: 'One.mp4', bytes }]));
  ann = await new Visitor().signIn('ann');
  ben = await new Visitor().signIn('ben');
  boss = await new Visitor().signIn('boss', 'admin');
  const { playlists: made } = await ann.call(library.add, { links: [ZIP], visibility: 'unlisted' });
  const { id, share } = await ann.call(playlists.get, { id: made[0]?.id ?? '' });
  list = { id, share: share ?? '' };
  key = (await ann.call(library.videos, { in: id as 'mine' })).videos[0]?.key ?? '';
});
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

/** What an address answers to someone without a cookie. */
const get = async (url: string) => (await new Visitor().fetch('GET', new URL(url).pathname)).status;
const open = async (who: Visitor, room?: string) =>
  (await who.call(films.open, { key, ...(room ? { room } : {}) })).url;
const own = async (name: string) =>
  (await boss.call(admin.people, { q: name })).people.find((p) => p.username === name)?.id ?? 0;

it('ends when its person is signed out, on that device or by the admin everywhere [Q-166]', async () => {
  const phone = await new Visitor().signIn('ann');
  const [here, there] = [await open(ann), await open(phone)];
  expect([await get(here), await get(there)]).toEqual([200, 200]);
  await phone.call(auth.signOut, {});
  expect([await get(here), await get(there)]).toEqual([200, 410]);
  await boss.call(admin.signOutPerson, { id: String(await own('ann')) });
  expect(await get(here)).toBe(410);
});

it('ends when their account does', async () => {
  await ben.call(library.open, { share: list.share });
  const url = await open(ben);
  await boss.call(admin.removePerson, { id: String(await own('ben')) });
  expect(await get(url)).toBe(410);
});

it.each([
  ['turns private', () => ann.call(playlists.change, { id: list.id, visibility: 'private' })],
  ['is deleted', () => ann.call(playlists.remove, { id: list.id })],
])('ends when the playlist it was open through %s [Q-164]', async (_, change) => {
  await ben.call(library.open, { share: list.share });
  const url = await open(ben);
  expect(await get(url)).toBe(200);
  await change();
  expect(await get(url)).toBe(410);
});

it('ends for the others in a room when who brought the film can’t see it any more [Q-164]', async () => {
  const eve = await new Visitor().signIn('eve');
  await ben.call(library.open, { share: list.share });
  const { id } = await ben.room();
  await (await eve.enter(id)).wait('welcome');
  await put(await ben.enter(id), { do: 'put', item: { key, title: 'One' } });
  const url = await open(eve, id);
  expect(await get(url)).toBe(200);
  await ann.call(playlists.change, { id: list.id, visibility: 'private' });
  expect(await get(url)).toBe(410);
});
async function put(seat: Seat, cmd: QueueCommand) {
  await seat.wait('welcome');
  seat.say({ t: 'q.cmd', id: 1, turn: 0, cmd });
  await seat.wait('pb.ack', (m) => m.id === 1);
}

it('is refused when it’s old, made up, or made for something else [Q-163] [Q-165]', async () => {
  const url = await open(ann);
  const [body = '', mac = ''] = new URL(url).pathname.replace('/media/', '').split('.');
  const { exp, ...says } = JSON.parse(atob(body.replaceAll('-', '+').replaceAll('_', '/'))) as { exp: number };
  expect(exp).toBeGreaterThan(Date.now() / 1000);
  const at = (token: string) => get(`https://sang.test/media/${token}`);
  expect(await at(await sign(env, 'media', says, 60))).toBe(200);
  expect(await at(await sign(env, 'media', says, -1))).toBe(410);
  expect(await at(await sign(env, 'tv', says, 60))).toBe(410);
  expect(await at(await sign(env, 'media', { ...says, version: 'another' }, 60))).toBe(410);
  expect(await at(`${body.slice(0, -2)}AA.${mac}`)).toBe(410);
  expect(await at('nothing')).toBe(410);
});
