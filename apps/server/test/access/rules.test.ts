import type { Visibility } from '@sang/protocol';
import { describe, expect, it } from 'vitest';
import { type Kind, may, must, type Role, roleOf, type Tie } from '../../src/access/rules.ts';

// The rule once more, written the other way round: for each action, exactly who may. A change to the
// rule has to be made in both places, and whoever isn't named here must be refused.
const OWNER = 1;
const PEOPLE = {
  owner: { id: OWNER, role: 'user', tie: null },
  added: { id: 2, role: 'user', tie: 'added' },
  opened: { id: 2, role: 'user', tie: 'opened' },
  stranger: { id: 2, role: 'user', tie: null },
  blocked: { id: 2, role: 'user', tie: 'blocked' },
  admin: { id: 3, role: 'admin', tie: null },
  'admin who opened it': { id: 3, role: 'admin', tie: 'opened' },
  'admin who was added': { id: 3, role: 'admin', tie: 'added' },
  'blocked admin': { id: 3, role: 'admin', tie: 'blocked' },
} as const satisfies Record<string, { id: number; role: 'user' | 'admin'; tie: Tie }>;
type Person = keyof typeof PEOPLE;
const LEVELS = ['public', 'unlisted', 'private'] as const;
const KINDS = ['room', 'playlist', 'video'] as const;
const everyone = Object.keys(PEOPLE) as Person[];

/** Who may at least open it. A room is asked for by its link; the others here without it. */
const OPENS: Record<'room' | 'other', Record<Visibility, readonly Person[]>> = {
  room: {
    public: everyone.filter((p) => !p.startsWith('blocked')),
    unlisted: everyone.filter((p) => !p.startsWith('blocked')),
    private: ['owner', 'added', 'admin who was added'],
  },
  other: {
    public: ['owner', 'opened', 'stranger', 'admin', 'admin who opened it'],
    unlisted: ['owner', 'opened', 'admin who opened it'],
    private: ['owner'],
  },
};
/** Of those who may open it, who may do this. */
const EVERYONE = () => true;
const KEEPERS = (p: Person) => p === 'owner' || PEOPLE[p].role === 'admin';
const OWNER_ONLY = (p: Person) => p === 'owner';
const ACTIONS: Record<Kind, Record<string, (p: Person) => boolean>> = {
  room: {
    open: EVERYONE,
    change: KEEPERS,
    remove: KEEPERS,
    kick: KEEPERS,
    block: KEEPERS,
    level: OWNER_ONLY,
    people: OWNER_ONLY,
    playlists: OWNER_ONLY,
    link: OWNER_ONLY,
  },
  playlist: { open: EVERYONE, change: KEEPERS, remove: KEEPERS, level: OWNER_ONLY, link: OWNER_ONLY },
  video: { open: EVERYONE, remove: KEEPERS, change: OWNER_ONLY, level: OWNER_ONLY, link: OWNER_ONLY },
};

const roleAs = (person: Person, visibility: Visibility, byLink: boolean) =>
  roleOf(PEOPLE[person], { ownerId: OWNER, visibility }, PEOPLE[person].tie, byLink);
// Nobody is added to or blocked from a playlist or a video: there is no such row to load.
const canBe = (kind: Kind, p: Person) => kind === 'room' || PEOPLE[p].tie === null || PEOPLE[p].tie === 'opened';

describe.each(KINDS)('a %s', (kind) => {
  const cases = LEVELS.flatMap((level) => everyone.filter((p) => canBe(kind, p)).map((p) => [level, p] as const));
  it.each(cases)('%s: what the %s may do', (level, person) => {
    const role = roleAs(person, level, kind === 'room');
    const opens = OPENS[kind === 'room' ? 'room' : 'other'][level].includes(person);
    expect(role !== null).toBe(opens);
    for (const [action, who] of Object.entries(ACTIONS[kind]))
      expect([action, may(kind, role, action as never)]).toEqual([action, opens && who(person)]);
  });
});

describe('the link of a playlist or a video', () => {
  it('opens an unlisted one, and only opens it', () => {
    expect(roleAs('stranger', 'unlisted', true)).toBe('guest');
    expect(roleAs('admin', 'unlisted', true)).toBe('manager');
  });
  it('is worth nothing once the thing is private, or for someone who is blocked', () => {
    for (const person of ['stranger', 'opened', 'admin'] as const) expect(roleAs(person, 'private', true)).toBeNull();
    expect(roleAs('blocked', 'public', true)).toBeNull();
  });
});

it('takes a level it does not know as private', () => {
  for (const level of ['', 'PUBLIC', 'friends', 'null'] as unknown as Visibility[]) {
    expect(roleAs('admin who opened it', level, true)).toBeNull();
    expect(roleAs('owner', level, false)).toBe('owner');
  }
});

it('refuses an action it does not know to everyone but the owner', () => {
  for (const role of ['guest', 'manager'] as const) expect(may('room', role, 'explode' as never)).toBe(false);
  expect(may('room', null, 'open')).toBe(false);
});

it('says who could have done it', () => {
  const said = (role: Role, action: 'change' | 'level') => {
    try {
      return must('room', role, action);
    } catch (error) {
      return error;
    }
  };
  expect(said('guest', 'change')).toMatchObject({
    code: 'not_allowed',
    message: expect.stringContaining('or the admin'),
  });
  expect(said('manager', 'level')).toMatchObject({ code: 'not_allowed', message: 'Only its owner can do this' });
  expect(said('manager', 'change')).toBeUndefined();
});
