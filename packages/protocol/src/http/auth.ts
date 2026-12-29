import * as z from 'zod/mini';
import { Role, Username } from '../common.ts';
import { RoomRules } from './rooms.ts';
import { route } from './route.ts';

// Owner: the sign-in thread. Who you are, coming in, going out, and looking after your own account.

export const Viewer = z.object({ id: z.number(), username: z.string(), role: Role, trusted: z.boolean() });
export type Viewer = z.infer<typeof Viewer>;

export const Me = z.object({
  viewer: z.nullable(Viewer),
  /** Only you see this; null when signed out. */
  account: z.nullable(
    z.object({
      /** What became of your things on the Sang before this one. none: you had none there. */
      bringing: z.enum(['none', 'waiting', 'done', 'failed']),
      /** You came in by a sign-in link just now, and may set a password without knowing the old one. */
      mayReset: z.boolean(),
    }),
  ),
  /** No account here yet: the first one is the admin. */
  first: z.boolean(),
  signUps: z.boolean(),
  site: RoomRules,
  /** What this Sang is set up for. */
  has: z.object({ storage: z.boolean(), drive: z.boolean(), youtube: z.boolean() }),
  version: z.string(),
});
export type Me = z.infer<typeof Me>;

/** What a link that lets someone in is for. */
export const LinkIs = z.discriminatedUnion('is', [
  z.object({ is: z.literal('invite') }),
  z.object({ is: z.literal('signin'), username: z.string() }),
  z.object({ is: z.enum(['used', 'expired', 'unknown']) }),
]);
export type LinkIs = z.infer<typeof LinkIs>;

export const OwnSession = z.object({
  id: z.string(),
  /** "Chrome on Android" */
  device: z.string(),
  createdAt: z.number(),
  seenAt: z.number(),
  /** The one asking. */
  here: z.boolean(),
});
export type OwnSession = z.infer<typeof OwnSession>;

/** As typed. What a new one must be like, the server says in words. */
const Password = z.string().check(z.maxLength(1000, 'That password is too long'));
/** What stands after the # in an invite or a sign-in link. */
const Word = z.string().check(z.maxLength(200));

export const auth = {
  me: route('GET', '/api/me', { auth: 'none', out: Me }),

  signIn: route('POST', '/api/session', {
    auth: 'none',
    limit: 'signIn',
    in: z.object({ username: Username, password: Password }),
    out: Me,
  }),
  signOut: route('DELETE', '/api/session', { auth: 'none' }),
  /** What a link is for, without using it up. A POST, so that the word is in no address and no log. */
  lookAtLink: route('POST', '/api/links/look', {
    auth: 'none',
    limit: 'signIn',
    in: z.object({ word: Word }),
    out: LinkIs,
  }),
  signInByLink: route('POST', '/api/session/link', {
    auth: 'none',
    limit: 'signIn',
    in: z.object({ word: Word }),
    out: Me,
  }),
  signUp: route('POST', '/api/account', {
    auth: 'none',
    limit: 'signIn',
    in: z.object({
      username: Username,
      password: Password,
      /** The word of an invite. */
      invite: z.optional(Word),
      /** For the first account, when there is none to bring from the Sang before. */
      setupCode: z.optional(Password),
    }),
    out: Me,
  }),

  changePassword: route('PUT', '/api/account/password', {
    /** `password`: the one you have now. Left out only while `mayReset`. */
    in: z.object({ password: z.optional(Password), next: Password }),
  }),
  sessions: route('GET', '/api/account/sessions', { out: z.object({ sessions: z.array(OwnSession) }) }),
  endSession: route('DELETE', '/api/account/sessions/:id'),
  /** All but this one. */
  endOtherSessions: route('DELETE', '/api/account/sessions', { out: z.object({ ended: z.number() }) }),
};
