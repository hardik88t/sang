import { env } from 'cloudflare:workers';
import { type Route, type RouteInput, routes } from '@sang/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { makeSigninLink } from '../../src/auth/links.ts';
import { database } from '../../src/core/db.ts';
import { eventually, reset, Visitor } from '../helpers.ts';

afterEach(() => reset());

const { auth, admin } = routes;
const password = 'correct horse';
const wordOf = (link: { path: string } | null) => link?.path.split('#')[1] ?? '';

/** What a route refuses with. */
async function no<R extends Route>(who: Visitor, route: R, input: RouteInput<R>) {
  const { status, body } = await who.raw(route, input);
  const { error } = body as { error: { code: string; text: string; field?: string; wait?: number } };
  return { status, ...error };
}
/** Olga runs Sang, and Ana was invited. Both have a password. */
async function two() {
  const olga = new Visitor();
  await olga.call(auth.signUp, { username: 'olga', password, setupCode: 'the setup code' });
  olga.name = 'olga';
  const ana = new Visitor();
  await ana.call(auth.signUp, { username: 'Ana', password, invite: wordOf(await olga.call(admin.invite, {})) });
  ana.name = 'ana';
  return { olga, ana };
}
const elsewhere = async (username: string) => {
  const page = new Visitor();
  await page.call(auth.signIn, { username, password });
  return page;
};
const signedIn = async (who: Visitor) => (await who.call(auth.me, {})).viewer?.username ?? null;

describe('making an account', () => {
  it('takes the setup code for the first one only', async () => {
    const olga = new Visitor();
    expect(await no(olga, auth.signUp, { username: 'olga', password })).toMatchObject({ field: 'setupCode' });
    expect(await no(olga, auth.signUp, { username: 'olga', password, setupCode: 'no' })).toMatchObject({ status: 403 });
    const me = await olga.call(auth.signUp, { username: ' @Olga ', password, setupCode: 'the setup code' });
    expect(me).toMatchObject({
      viewer: { username: 'olga', role: 'admin' },
      account: { bringing: 'none' },
      first: false,
    });
    expect(await signedIn(olga)).toBe('olga');
    const ben = new Visitor();
    expect(await no(ben, auth.signUp, { username: 'ben', password, setupCode: 'the setup code' })).toMatchObject({
      code: 'off',
    });
  });

  it('takes an invite once, and only the admin makes one [Q-440]', async () => {
    const { olga, ana } = await two();
    expect(await signedIn(ana)).toBe('ana');
    expect(await no(ana, admin.invite, {})).toMatchObject({ status: 403 });
    const link = await olga.call(admin.invite, {});
    expect(link.path).toMatch(/^\/invite#[2-9a-z]{32}$/);
    const invite = wordOf(link);
    const ben = new Visitor();
    expect(await ben.call(auth.lookAtLink, { word: invite })).toEqual({ is: 'invite', from: 'olga' });
    expect(await ben.call(auth.signUp, { username: 'ben', password, invite })).toMatchObject({
      viewer: { username: 'ben', role: 'user' },
    });
    const late = new Visitor();
    expect(await late.call(auth.lookAtLink, { word: invite })).toEqual({ is: 'used' });
    expect(await no(late, auth.signUp, { username: 'cy', password, invite })).toMatchObject({
      code: 'gone',
      text: 'This invite was already used. Ask for a new one',
    });
  });

  it('says what is wrong with a name or a password, and keeps the invite', async () => {
    const { olga } = await two();
    const invite = wordOf(await olga.call(admin.invite, {}));
    const ben = new Visitor();
    const tries = [
      [{ username: 'ana', password }, 'taken', 'username'],
      [{ username: 'admin', password }, 'bad_input', 'username'],
      [{ username: 'b!', password }, 'bad_input', 'username'],
      [{ username: 'ben', password: 'short' }, 'bad_input', 'password'],
      [{ username: 'ben', password: 'password123' }, 'bad_input', 'password'],
    ] as const;
    for (const [typed, code, field] of tries)
      expect(await no(ben, auth.signUp, { ...typed, invite })).toMatchObject({ code, field });
    expect(await signedIn(ben)).toBeNull();
    expect(await ben.call(auth.signUp, { username: 'ben', password, invite })).toHaveProperty('viewer.username', 'ben');
  });
});

describe('signing in', () => {
  it('works with the right password, and says nothing about names', async () => {
    await two();
    const page = new Visitor();
    const wrong = await no(page, auth.signIn, { username: 'ana', password: 'wrong horse' });
    expect(wrong).toMatchObject({ status: 403, code: 'not_allowed' });
    expect(await no(page, auth.signIn, { username: 'nobody', password })).toEqual(wrong);
    expect(await page.call(auth.signIn, { username: 'ANA', password })).toHaveProperty('viewer.username', 'ana');
    expect(page.cookie).toMatch(/^__Host-sang=/);
  });

  it('makes someone who keeps guessing wait, and says how long', async () => {
    await two();
    const page = new Visitor();
    for (let i = 0; i < 5; i++) await no(page, auth.signIn, { username: 'ana', password: `guess ${i}` });
    const wait = await no(page, auth.signIn, { username: 'ana', password });
    expect(wait).toMatchObject({ status: 429, code: 'slow_down' });
    expect(wait.wait).toBeGreaterThan(0);
    expect(wait.wait).toBeLessThanOrEqual(30);
    expect(wait.text).toBe(`Too many tries. Wait ${wait.wait} seconds, then try again`);
    // Ana herself, at home, notices nothing.
    expect(await signedIn(await elsewhere('ana'))).toBe('ana');
  });

  it('works by the admin’s link, once, and then a new password can be set', async () => {
    const { ana } = await two();
    const { viewer } = await ana.call(auth.me, {});
    const word = wordOf(await makeSigninLink(database(env), viewer?.id ?? 0, 1, Date.now()));
    const phone = new Visitor();
    expect(await phone.call(auth.lookAtLink, { word })).toEqual({ is: 'signin', username: 'ana' });
    expect(await signedIn(phone)).toBeNull();
    expect(await phone.call(auth.signInByLink, { word })).toMatchObject({ account: { mayReset: true } });
    expect(await no(new Visitor(), auth.signInByLink, { word })).toMatchObject({ code: 'gone' });
    await phone.call(auth.changePassword, { next: 'a new battery' });
    expect(await phone.call(auth.me, {})).toMatchObject({ viewer: { username: 'ana' }, account: { mayReset: false } });
    expect(await signedIn(ana)).toBeNull();
    expect(await no(new Visitor(), auth.signIn, { username: 'ana', password })).toMatchObject({ status: 403 });
    expect(await new Visitor().call(auth.signIn, { username: 'ana', password: 'a new battery' })).toHaveProperty(
      'viewer.username',
      'ana',
    );
  });

  it('ends the session this browser had before', async () => {
    const { ana } = await two();
    const old = ana.cookie;
    await ana.call(auth.signIn, { username: 'olga', password });
    expect(await signedIn(ana)).toBe('olga');
    ana.cookie = old;
    expect(await signedIn(ana)).toBeNull();
  });
});

describe('your devices', () => {
  it('are listed for you only, and can be ended one by one or all but this', async () => {
    const { olga, ana } = await two();
    const [phone, laptop] = [await elsewhere('ana'), await elsewhere('ana')];
    const { sessions } = await ana.call(auth.sessions, {});
    expect(sessions).toHaveLength(3);
    const here = sessions.filter((one) => one.here);
    expect(here).toHaveLength(1);
    const theirs = (await phone.call(auth.sessions, {})).sessions.find((one) => one.here);

    await olga.call(auth.endSession, { id: theirs?.id ?? '' });
    expect(await signedIn(phone)).toBe('ana');
    await ana.call(auth.endSession, { id: theirs?.id ?? '' });
    expect(await signedIn(phone)).toBeNull();
    expect(await ana.call(auth.endOtherSessions, {})).toEqual({ ended: 1 });
    expect([await signedIn(laptop), await signedIn(ana), await signedIn(olga)]).toEqual([null, 'ana', 'olga']);
  });

  it('are closed at once, in rooms too', async () => {
    const { ana, olga } = await two();
    const phone = await elsewhere('ana');
    const room = await olga.room('Film night', { visibility: 'public' });
    const [here, there, host] = [await ana.enter(room.id), await phone.enter(room.id), await olga.enter(room.id)];
    await Promise.all([here, there, host].map((seat) => seat.wait('welcome')));
    await phone.call(auth.signOut, {});
    await eventually(() => there.closed === 4401, 'the phone to be closed');
    expect([here.closed, host.closed]).toEqual([null, null]);
    await phone.call(auth.signIn, { username: 'ana', password });
    await phone.call(auth.endOtherSessions, {});
    await eventually(() => here.closed === 4401, 'the other one to be closed');
    expect(host.closed).toBeNull();
  });

  it('are signed out by signing out, also twice', async () => {
    const { ana } = await two();
    await ana.call(auth.signOut, {});
    expect(ana.cookie).toBe('');
    expect(await signedIn(ana)).toBeNull();
    await ana.call(auth.signOut, {});
  });
});

describe('a new password', () => {
  it('needs the one you have, and signs the others out', async () => {
    const { ana } = await two();
    const phone = await elsewhere('ana');
    const next = 'a new battery';
    expect(await no(ana, auth.changePassword, { next })).toMatchObject({ status: 400, field: 'password' });
    expect(await no(ana, auth.changePassword, { next, password: 'wrong' })).toMatchObject({ status: 403 });
    expect(await no(ana, auth.changePassword, { next: 'short', password })).toMatchObject({ field: 'next' });
    expect(await signedIn(phone)).toBe('ana');
    await ana.call(auth.changePassword, { next, password });
    expect([await signedIn(ana), await signedIn(phone)]).toEqual(['ana', null]);
  });

  it('cannot be reached by guessing at the old one', async () => {
    const { ana } = await two();
    const next = 'a new battery';
    for (let i = 0; i < 5; i++) await no(ana, auth.changePassword, { next, password: `guess ${i}` });
    expect(await no(ana, auth.changePassword, { next, password })).toMatchObject({ code: 'slow_down' });
  });
});
