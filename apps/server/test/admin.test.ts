import { env } from 'cloudflare:workers';
import { CLOSE, type Route, type RouteInput, routes } from '@sang/protocol';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setRole } from '../src/admin/people.ts';
import { changeSettings, readSettings } from '../src/admin/settings.ts';
import { database } from '../src/core/db.ts';
import { adminLog, rooms, users } from '../src/db/schema/index.ts';
import { eventually, reset, Visitor } from './helpers.ts';

const { admin, auth, rooms: r } = routes;
const db = database(env);
const password = 'correct horse';
let olga: Visitor;
let ana: Visitor;
const ids: Record<string, string> = {};

beforeEach(async () => {
  olga = await new Visitor().signIn('olga', 'admin');
  ana = await new Visitor().signIn('ana');
  for (const { id, username } of await db.select().from(users)) ids[username] = String(id);
});
afterEach(() => reset());

const idOf = (name: string) => ids[name] ?? 'nobody';
async function no<R extends Route>(who: Visitor, route: R, input: RouteInput<R>) {
  const { status, body } = await who.raw(route, input);
  return { status, ...(body as { error?: { code: string; field?: string } } | undefined)?.error };
}
const signedIn = async (who: Visitor) => (await who.call(auth.me, {})).viewer?.username ?? null;
const wordOf = (link: { path: string }) => link.path.split('#')[1] ?? '';

describe('the admin’s pages', () => {
  it.each(Object.entries(admin))('%s is for admins only', async (_name, route) => {
    const input = { id: idOf('ana'), username: 'ben', password } as never;
    expect(await no(ana, route, input)).toMatchObject({ status: 403, code: 'not_allowed' });
    expect(await no(new Visitor(), route, input)).toMatchObject({ status: 401 });
  });

  it('stop working the moment someone isn’t an admin any more', async () => {
    const boss = await new Visitor().signIn('boss', 'admin');
    await boss.call(admin.changePerson, { id: idOf('olga'), role: 'user' });
    expect(await no(olga, admin.people, {})).toMatchObject({ status: 403 });
  });
});

describe('people', () => {
  it('come by name, a page at a time, each once', async () => {
    await env.DB.batch(
      Array.from({ length: 70 }, (_, i) =>
        env.DB.prepare("INSERT INTO users (username, pass_hash, created_at) VALUES (?, '', 0)").bind(`p${100 + i}`),
      ),
    );
    const first = await olga.call(admin.people, {});
    expect([first.people.length, first.total, first.next]).toEqual([50, 72, first.people.at(-1)?.username]);
    const second = await olga.call(admin.people, { after: first.next ?? '' });
    expect([second.people.length, second.next]).toEqual([22, null]);
    const names = [...first.people, ...second.people].map((p) => p.username);
    expect(names).toEqual([...new Set(names)].sort());
  });

  it('are found by part of a name, taken as it was typed', async () => {
    await olga.call(admin.addPerson, { username: 'a_b', password });
    const find = async (q: string) => (await olga.call(admin.people, { q })).people.map((p) => p.username);
    expect(await find('N')).toEqual(['ana']);
    expect(await find('_')).toEqual(['a_b']);
    for (const q of ['%', "' OR 1=1 --"]) expect(await find(q)).toEqual([]);
  });

  it('are shown with their devices, and nothing secret', async () => {
    const { people } = await olga.call(admin.people, { q: 'ana' });
    expect(people).toEqual([
      {
        id: Number(idOf('ana')),
        username: 'ana',
        role: 'user',
        trusted: false,
        createdAt: expect.any(Number),
        seenAt: expect.any(Number),
        devices: 1,
      },
    ]);
  });

  it('can be added with a password, and trusted', async () => {
    const { id } = await olga.call(admin.addPerson, { username: 'Ben', password });
    const ben = new Visitor();
    await ben.call(auth.signIn, { username: 'ben', password });
    await olga.call(admin.changePerson, { id: String(id), trusted: true });
    expect((await ben.call(auth.me, {})).viewer).toEqual({ id, username: 'ben', role: 'user', trusted: true });
    expect(await no(olga, admin.addPerson, { username: 'ben', password })).toMatchObject({ code: 'taken' });
    expect(await no(olga, admin.addPerson, { username: 'cy', password: 'short' })).toMatchObject({ field: 'password' });
    expect(await no(olga, admin.changePerson, { id: '999', trusted: true })).toMatchObject({ code: 'gone' });
  });

  it('get a sign-in link that ends with the next “sign out everywhere”', async () => {
    const link = await olga.call(admin.signInLink, { id: idOf('ana') });
    expect(link.path).toMatch(/^\/signin#/);
    await olga.call(admin.signOutPerson, { id: idOf('ana') });
    expect(await signedIn(ana)).toBeNull();
    expect(await no(ana, auth.signInByLink, { word: wordOf(link) })).toMatchObject({ code: 'gone' });
    const another = await olga.call(admin.signInLink, { id: idOf('ana') });
    await ana.call(auth.signInByLink, { word: wordOf(another) });
    expect(await signedIn(ana)).toBe('ana');
    // Never for an admin, and it dies when its person becomes one.
    expect(await no(olga, admin.signInLink, { id: idOf('olga') })).toMatchObject({ status: 403 });
    const third = await olga.call(admin.signInLink, { id: idOf('ana') });
    await olga.call(admin.changePerson, { id: idOf('ana'), role: 'admin' });
    expect(await no(new Visitor(), auth.signInByLink, { word: wordOf(third) })).toMatchObject({ code: 'gone' });
  });

  it('are closed in their rooms when they are signed out', async () => {
    const room = await olga.room();
    const seat = await ana.enter(room.id);
    await seat.wait('welcome');
    await olga.call(admin.signOutPerson, { id: idOf('ana') });
    await eventually(() => seat.closed === CLOSE.signedOut);
  });
});

describe('there is always an admin', () => {
  it('because nobody changes or deletes their own', async () => {
    expect(await no(olga, admin.changePerson, { id: idOf('olga'), role: 'user' })).toMatchObject({ status: 403 });
    expect(await no(olga, admin.removePerson, { id: idOf('olga') })).toMatchObject({ status: 403 });
  });
  it('also when two demote each other at once', async () => {
    const boss = await new Visitor().signIn('boss', 'admin');
    const bossId = (await boss.call(auth.me, {})).viewer?.id ?? 0;
    const olgaId = Number(idOf('olga'));
    const both = await Promise.all([setRole(db, olgaId, 'user', bossId), setRole(db, bossId, 'user', olgaId)]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await db.select().from(users).where(eq(users.role, 'admin'))).toHaveLength(1);
  });
  it('and the last one can’t delete their own account', async () => {
    const { id } = await olga.call(admin.addPerson, { username: 'cy', password });
    await olga.call(admin.changePerson, { id: String(id), role: 'admin' });
    const cy = new Visitor();
    await cy.call(auth.signIn, { username: 'cy', password });
    await cy.call(admin.changePerson, { id: idOf('olga'), role: 'user' });
    expect(await no(cy, auth.remove, { password })).toMatchObject({ status: 403 });
    expect(await signedIn(cy)).toBe('cy');
  });
});

describe('an account that is deleted', () => {
  it('takes its rooms and sessions along, and sends everyone out', async () => {
    const room = await ana.room('Film night', { visibility: 'public' });
    const [guest, host] = [await olga.enter(room.id), await ana.enter(room.id)];
    await Promise.all([guest, host].map((seat) => seat.wait('welcome')));
    await olga.call(admin.removePerson, { id: idOf('ana') });
    await eventually(() => guest.closed === CLOSE.gone);
    await eventually(() => host.closed !== null);
    expect(await signedIn(ana)).toBeNull();
    expect(await db.select().from(rooms)).toEqual([]);
    expect((await olga.call(admin.people, {})).people.map((p) => p.username)).toEqual(['olga']);
  });

  it('can be your own, with your password', async () => {
    await olga.call(admin.addPerson, { username: 'ben', password });
    const ben = new Visitor();
    await ben.call(auth.signIn, { username: 'ben', password });
    expect(await no(ben, auth.remove, { password: 'wrong horse' })).toMatchObject({ status: 403, field: 'password' });
    await ben.call(auth.remove, { password });
    expect(ben.cookie).toBe('');
    expect(await no(ben, auth.signIn, { username: 'ben', password })).toMatchObject({ status: 403 });
    expect(await signedIn(ana)).toBe('ana');
  });
});

describe('invites', () => {
  it('are listed until they are used, and can be ended', async () => {
    const [one, two] = [await olga.call(admin.invite, {}), await olga.call(admin.invite, {})];
    const { invites } = await olga.call(admin.invites, {});
    expect(new Set(invites.map((i) => i.id))).toEqual(new Set([one.id, two.id]));
    expect(JSON.stringify(invites)).not.toContain(wordOf(one));
    const ben = new Visitor();
    expect(await ben.call(auth.lookAtLink, { word: wordOf(one) })).toEqual({ is: 'invite', from: 'olga' });
    await olga.call(admin.endInvite, { id: one.id });
    expect(await no(ben, auth.signUp, { username: 'ben', password, invite: wordOf(one) })).toMatchObject({
      code: 'gone',
    });
    await ben.call(auth.signUp, { username: 'ben', password, invite: wordOf(two) });
    expect((await olga.call(admin.invites, {})).invites).toEqual([]);
  });

  it('aren’t needed while anyone may make an account', async () => {
    const ben = new Visitor();
    expect(await no(ben, auth.signUp, { username: 'ben', password })).toMatchObject({ code: 'off' });
    expect(await olga.call(admin.changeSettings, { signUps: true })).toMatchObject({ signUps: true });
    expect((await ben.call(auth.me, {})).signUps).toBe(true);
    expect((await ben.call(auth.signUp, { username: 'ben', password })).viewer?.role).toBe('user');
  });
});

describe('the site’s switches', () => {
  it('start with eight in a room and four in a call, and know no others [Q-273]', async () => {
    const start = { calls: true, chat: true, maxPeople: 8, callMax: 4, signUps: false };
    expect(await olga.call(admin.settings, {})).toEqual(start);
    expect(await olga.call(admin.changeSettings, { maxPeople: 20, uploads: true } as { maxPeople: number })).toEqual({
      ...start,
      maxPeople: 20,
    });
  });

  it('hold in every room at once, whatever a room says [Q-123, Q-159, Q-218]', async () => {
    const room = await ana.room();
    await olga.call(admin.changeSettings, { callMax: 8 });
    await ana.call(r.change, { id: room.id, rules: { calls: true, callMax: 6 } });
    const seat = await ana.enter(room.id);
    expect((await seat.wait('welcome')).room.rules).toMatchObject({ calls: true, callMax: 6 });
    await olga.call(admin.changeSettings, { calls: false, callMax: 4 });
    const { rules } = (await seat.wait('room.info')).room;
    expect(rules).toMatchObject({ calls: false, callMax: 4, chat: true });
    expect((await ana.call(r.get, { id: room.id })).site).toMatchObject({ calls: false, callMax: 4 });
  });

  it('refuse what makes no sense, and keep the others [Q-159]', async () => {
    for (const change of [{ maxPeople: 1 }, { maxPeople: 51 }, { callMax: 9 }, { callMax: 2.5 }])
      expect(await no(olga, admin.changeSettings, change)).toMatchObject({ status: 400 });
    await Promise.all([changeSettings(db, { chat: false }), changeSettings(db, { maxPeople: 12 })]);
    expect(await readSettings(db)).toMatchObject({ chat: false, maxPeople: 12, calls: true, signUps: false });
  });
});

describe('the rooms an admin sees', () => {
  it('have a name only when they are on the admin’s own pages', async () => {
    await ana.room('Open to all', { visibility: 'public' });
    const secret = await ana.room('A secret plan', { visibility: 'private' });
    await ana.room('By link', { visibility: 'unlisted' });
    await (await ana.enter(secret.id)).wait('welcome');
    const list = await eventually(async () => {
      const { rooms } = await olga.call(admin.rooms, {});
      return rooms[0]?.inside === 1 && rooms;
    });
    expect(list.map((one) => [one.owner, one.visibility, one.inside, one.shown?.name ?? null])).toEqual([
      ['ana', 'private', 1, null],
      ['ana', 'unlisted', 0, null],
      ['ana', 'public', 0, 'Open to all'],
    ]);
    const text = JSON.stringify(list);
    for (const hidden of ['secret', 'By link', secret.id]) expect(text).not.toContain(hidden);
    // What they are given to close it by opens nothing.
    expect(await no(olga, r.get, { id: list[0]?.id ?? '' })).toMatchObject({ code: 'gone' });
  });

  it('can be closed, and the log doesn’t give away a private name', async () => {
    const secret = await ana.room('A secret plan', { visibility: 'private' });
    const seat = await ana.enter(secret.id);
    await seat.wait('welcome');
    const { rooms: list } = await olga.call(admin.rooms, {});
    await olga.call(admin.closeRoom, { id: list[0]?.id ?? '' });
    await eventually(() => seat.closed === CLOSE.gone);
    expect(await no(ana, r.get, { id: secret.id })).toMatchObject({ code: 'gone' });
    expect(await no(olga, admin.closeRoom, { id: list[0]?.id ?? '' })).toMatchObject({ code: 'gone' });
    const { entries } = await olga.call(admin.log, {});
    expect(entries).toMatchObject([{ by: 'olga', what: 'room.close', whom: 'ana', detail: null }]);
  });
});

describe('the log', () => {
  it('has each thing an admin did, newest first, a page at a time', async () => {
    await olga.call(admin.invite, {});
    await olga.call(admin.changePerson, { id: idOf('ana'), trusted: true });
    await olga.call(admin.changeSettings, { chat: false });
    await olga.call(admin.removePerson, { id: idOf('ana') });
    const { entries } = await olga.call(admin.log, {});
    expect(entries.map((e) => [e.what, e.whom, e.detail])).toEqual([
      ['person.remove', 'ana', null],
      ['settings.change', null, '{"chat":false}'],
      ['person.trust', 'ana', null],
      ['invite.make', null, null],
    ]);
    const old = Array.from({ length: 60 }, () => ({ at: Date.now(), by: 'olga', what: 'invite.make' as const }));
    for (let i = 0; i < old.length; i += 10) await db.insert(adminLog).values(old.slice(i, i + 10));
    const first = await olga.call(admin.log, {});
    const second = await olga.call(admin.log, { before: first.next ?? 0 });
    expect([first.entries.length, second.entries.length, second.next]).toEqual([50, 14, null]);
  });
});
