import { type LinkIs, type Me, routes, type Viewer } from '@sang/protocol';
import type { Said } from '@sang/words';
import { removeAccount } from '../admin/remove.ts';
import { readSettings } from '../admin/settings.ts';
import { bringThings } from '../bring/bring.ts';
import { liveSang, type NotLet } from '../bring/live.ts';
import type { Db } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { refuse } from '../core/errors.ts';
import { type App, type Context, implement } from '../core/implement.ts';
import { googleOf } from '../library/sites.ts';
import { clientAddress } from '../limits/address.ts';
import { sweepAttempts } from '../limits/attempts.ts';
import { notify } from '../users/notify.ts';
import { type Entry, nobodyYet, type Refusal, signUp } from './accounts.ts';
import { noCookie, readCookie, sessionCookie } from './cookie.ts';
import { deviceName } from './device.ts';
import { lookAtLink, sweepLinks } from './links.ts';
import { nameProblem, passwordProblem } from './names.ts';
import { isOwnPassword, keepEmojis, setPassword, signInThere } from './own.ts';
import { endOtherSessions, endSession, listSessions, readOwn, sweepSessions } from './sessions.ts';
import { signIn, signInByLink } from './signin.ts';
import { closeSockets } from './sockets.ts';
import { sameWord } from './words.ts';

const AWAY = 'We couldn’t check that name just now. Try again in a minute';
type NotOpen<Right extends LinkIs['is']> = Record<Exclude<LinkIs['is'], Right>, Said>;
const NO_INVITE: NotOpen<'invite'> = {
  signin: 'This link signs someone in. It isn’t an invite',
  used: 'This invite was already used. Ask for a new one',
  expired: 'This invite has run out. Ask for a new one',
  unknown: 'This invite doesn’t work. Check that the whole link was copied',
};
const NO_LINK: NotOpen<'signin'> = {
  invite: 'This link is an invite. Use it to make an account',
  used: 'This link was already used. Ask the admin for a new one',
  expired: 'This link has run out. Ask the admin for a new one',
  unknown: 'This link doesn’t work. Check that the whole link was copied',
};

type Asked = Pick<Context, 'env' | 'db' | 'session' | 'request' | 'headers' | 'later'> & { viewer: Viewer | null };

export function authRoutes(app: App) {
  implement(app, routes.auth.me, ({ env, db, session }) => tellMe(env, db, session));

  implement(app, routes.auth.signIn, async (asked) => {
    const { env, db, input, request } = asked;
    const got = await signIn(db, input, from(request), Date.now(), before(env));
    if ('why' in got) return notLet(got, 'That name and password don’t go together');
    if (got.bring) asked.later(bringThings(env, got.bring.userId, got.bring.there, googleOf(env, request)));
    return welcome(asked, got);
  });

  implement(app, routes.auth.signOut, async ({ env, db, viewer, session, request, headers, later }) => {
    headers.set('set-cookie', noCookie(new URL(request.url)));
    if (!viewer || !session) return undefined;
    await endSession(db, viewer.id, session);
    later(closeSockets(env, viewer, session));
    return undefined;
  });

  implement(app, routes.auth.lookAtLink, ({ db, input }) => lookAtLink(db, input.word, Date.now()));

  implement(app, routes.auth.signInByLink, async (asked) => {
    const { db, input, request } = asked;
    const got = await signInByLink(db, input.word, from(request), Date.now());
    if (got) return welcome(asked, got);
    const { is } = await lookAtLink(db, input.word, Date.now());
    return refuse('gone', NO_LINK[is === 'signin' ? 'unknown' : is]);
  });

  implement(app, routes.auth.signUp, async (asked) => {
    const { env, db, input, request } = asked;
    const now = Date.now();
    const entry = await mayMakeAccount(env, db, input, now);
    const badName = nameProblem(input.username);
    if (badName) refuse('bad_input', badName, { field: 'username' });
    mustBeGoodPassword(input.password, input.username, 'password');
    const { device } = from(request);
    const got = await signUp(db, { ...input, device }, entry, now);
    return typeof got === 'string' ? notMade(got) : welcome(asked, got);
  });

  implement(app, routes.auth.changePassword, async ({ env, db, input, viewer, session, request, later }) => {
    const here = session ?? '';
    const own = await readOwn(db, here, Date.now());
    if (!own?.account.mayReset) {
      if (input.password === undefined)
        return refuse('bad_input', 'Type the password you have now', { field: 'password' });
      await mustBeOwnPassword(db, viewer, input.password, request);
    }
    mustBeGoodPassword(input.next, viewer.username, 'next');
    const ended = await setPassword(db, viewer.id, input.next, here);
    later(Promise.all(ended.map(({ id }) => closeSockets(env, viewer, id))));
    return undefined;
  });

  implement(app, routes.auth.keepEmojis, async ({ env, db, input, viewer, later }) => {
    const at = Date.now();
    await keepEmojis(db, viewer.id, { ...input, at });
    later(notify(env, viewer.id, { t: 'emojis.changed', at }));
    return { at };
  });

  implement(app, routes.auth.bring, async ({ env, db, input, viewer, request }) => {
    const live = before(env);
    if (!live) return refuse('off', 'There was no other Sang before this one');
    const there = await signInThere(db, live, viewer.username, input.password, clientAddress(request), Date.now());
    if ('why' in there) return notLet(there, 'That isn’t the password you had there', 'password');
    if (await bringThings(env, viewer.id, there, googleOf(env, request))) return undefined;
    return refuse('unreachable', 'Your things didn’t come over just now. Try again in a while');
  });

  implement(app, routes.auth.remove, async ({ env, db, input, viewer, request, headers }) => {
    await mustBeOwnPassword(db, viewer, input.password, request);
    if ((await removeAccount(env, viewer)) === 'last_admin')
      refuse('not_allowed', 'Sang needs an admin. Make someone else one first');
    headers.set('set-cookie', noCookie(new URL(request.url)));
    return undefined;
  });

  implement(app, routes.auth.sessions, async ({ db, viewer, session }) => {
    const all = await listSessions(db, viewer.id, Date.now());
    return { sessions: all.map((one) => ({ ...one, here: one.id === session })) };
  });
  implement(app, routes.auth.endSession, async ({ env, db, input, viewer, later }) => {
    // Already over, or never yours: either way it's not open any more.
    if (await endSession(db, viewer.id, input.id)) later(closeSockets(env, viewer, input.id));
    return undefined;
  });
  implement(app, routes.auth.endOtherSessions, async ({ env, db, viewer, session, later }) => {
    const ended = await endOtherSessions(db, viewer.id, session ?? '');
    later(Promise.all(ended.map(({ id }) => closeSockets(env, viewer, id))));
    return { ended: ended.length };
  });
}

const from = (request: Request) => ({
  address: clientAddress(request),
  device: deviceName(request.headers.get('user-agent')),
  before: readCookie(request),
});

const before = (env: Env) => (env.LIVE && env.LIVE_SITE ? liveSang(env.LIVE_SITE, env.LIVE) : null);
function notLet(no: NotLet, wrong: Said, field?: string): never {
  if (no.why === 'wait') slowDown(no.ms);
  if (no.why === 'away') return refuse('unreachable', AWAY);
  return refuse('not_allowed', wrong, field ? { field } : {});
}

/** The cookie, and who they are now. */
async function welcome(asked: Asked, { word, session }: { word: string; session: string }): Promise<Me> {
  const { env, db, viewer, session: before, request, headers, later } = asked;
  headers.set('set-cookie', sessionCookie(new URL(request.url), word));
  if (viewer && before) later(closeSockets(env, viewer, before));
  const now = Date.now();
  later(db.batch([sweepSessions(db, now), sweepLinks(db, now), sweepAttempts(db, now)]));
  return tellMe(env, db, session);
}

async function tellMe(env: Env, db: Db, session: string | null): Promise<Me> {
  const own = session ? await readOwn(db, session, Date.now()) : null;
  const { signUps, ...site } = await readSettings(db);
  return {
    viewer: own?.viewer ?? null,
    account: own?.account ?? null,
    first: !own && !env.LIVE && (await nobodyYet(db)),
    signUps,
    site,
    has: { storage: Boolean(env.FILMS), drive: Boolean(env.DRIVE_KEY), youtube: true },
    version: env.VERSION,
  };
}

/** By an invite that's still good, or as the first one here with the setup code. Asked before the slow hash. */
async function mayMakeAccount(
  env: Env,
  db: Db,
  { invite, setupCode }: { invite?: string | undefined; setupCode?: string | undefined },
  now: number,
): Promise<Entry> {
  if (invite !== undefined) {
    const { is } = await lookAtLink(db, invite, now);
    return is === 'invite' ? { by: 'invite', word: invite } : refuse('gone', NO_INVITE[is]);
  }
  if (!(await nobodyYet(db))) {
    if ((await readSettings(db)).signUps) return { by: 'open' };
    return refuse('off', 'Sang is for people who were invited. Ask the admin for an invite');
  }
  if (!env.SETUP_CODE) return refuse('off', 'This Sang has no setup code yet. Set the secret SETUP_CODE first');
  const right = await sameWord(setupCode ?? '', env.SETUP_CODE);
  return right ? { by: 'first' } : refuse('not_allowed', 'That isn’t the setup code', { field: 'setupCode' });
}

function notMade(why: Refusal): never {
  if (why === 'name_taken') return refuse('taken', 'Someone already has that name', { field: 'username' });
  return refuse('gone', why === 'not_first' ? 'Someone else was first. Ask them for an invite' : NO_INVITE.used);
}

async function mustBeOwnPassword(db: Db, viewer: Viewer, password: string, request: Request) {
  const right = await isOwnPassword(db, viewer, password, clientAddress(request), Date.now());
  if (typeof right === 'number') slowDown(right);
  if (!right) refuse('not_allowed', 'That isn’t the password you have now', { field: 'password' });
}

function mustBeGoodPassword(password: string, username: string, field: string) {
  const bad = passwordProblem(password, username);
  if (bad) refuse('bad_input', bad, { field });
}

function slowDown(ms: number): never {
  const seconds = Math.ceil(ms / 1000);
  const long = seconds < 90 ? (`${seconds} seconds` as const) : (`${Math.ceil(seconds / 60)} minutes` as const);
  return refuse('slow_down', `Too many tries. Wait ${long}, then try again`, { wait: seconds });
}
