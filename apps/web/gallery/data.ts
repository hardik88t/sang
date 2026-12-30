// Made-up films, rooms and people. Nothing here is anybody's.

import type { Account, AdminRoom, RoomDetails } from '@sang/protocol';
import type { CopyView, StorageProps } from '@/screens/admin/Storage.tsx';
import type { VideoData } from '@/screens/video/Video.tsx';
import type { FilmView, Loaded, PlaylistView, RoomView } from '@/ui';
import { long, person } from './long.ts';

const art = (n: string) => `/art/${n}.jpg`;
const film = (id: string, title: string, length: number, more: Partial<FilmView> = {}): FilmView => ({
  id,
  title,
  length,
  href: `/video/${id}`,
  poster: art(id),
  sub: 'Google Drive',
  ...more,
});

export const FILMS = long({
  lantern: film('lantern', 'The Lantern Keeper', 6720, { at: 3300, sub: undefined }),
  tide: film('tide', 'Tidewater', 5880, { here: true }),
  orchard: film('orchard', 'A Year in the Orchard', 6140, { sub: 'YouTube' }),
  ember: film('ember', 'Ember Road', 5460, { at: 610, sub: 'In Friday films and 2 more · Google Drive' }),
  snowline: film('snowline', 'Above the Snowline', 7010, { at: 5200 }),
  paper: film('paper', 'Paper Boats', 1290, { watched: true }),
  neon: film('neon', 'Neon District, the director’s cut with commentary and deleted scenes', 9120),
  desert: film('desert', 'Salt and Dust', 6480, { sub: 'YouTube' }),
  forest: film('forest', 'The Quiet Forest', 3120),
  harbour: film('harbour', 'Harbour Lights', 5700, { trouble: 'Link may have expired' }),
  garden: film('garden', 'Peonies', 1500, { at: 1200, sub: 'YouTube' }),
  orbit: film('orbit', 'Low Orbit', 8100, { at: 900 }),
  lost: film('lost', 'Letters from the Lighthouse', 4300, { poster: null }),
} as const);
/** Whose Sang this is. */
export const ME = person('asha');
const F = FILMS;
const plain = (f: FilmView): FilmView => ({ ...f, at: 0 });

export const ROOMS: RoomView[] = long([
  {
    id: 'friday',
    name: 'Friday night',
    href: '/r/friday',
    here: ['mira', 'leo', 'noor'],
    film: { title: F.lantern.title, poster: art('lantern'), at: 2460, length: 6720, playing: true },
    facts: ['Unlisted', 'Up to 6'],
  },
  {
    id: 'club',
    name: 'Film club',
    href: '/r/club',
    here: ['theo'],
    film: { title: F.snowline.title, poster: art('snowline'), at: 5200, length: 7010, playing: false },
    facts: ['Public', 'by mira'],
  },
  { id: 'far', name: 'Long distance', href: '/r/far', here: [], last: 'Tidewater', facts: ['Private', 'Up to 2'] },
  { id: 'matinee', name: 'Sunday matinee', href: '/r/matinee', here: [], last: 'Peonies', facts: ['Public', 'by leo'] },
  { id: 'toons', name: 'Cartoons', href: '/r/toons', here: [], last: null, facts: ['Unlisted', 'Up to 4'] },
]);
export const PLAYLISTS: Array<PlaylistView & { films: FilmView[] }> = long([
  {
    id: 'fri',
    name: 'Friday films',
    href: '/playlist/fri',
    videos: 14,
    posters: [art('ember'), art('harbour'), art('neon')],
    sub: 'Unlisted',
    films: [F.neon, plain(F.ember), F.harbour, F.lost, F.desert, plain(F.lantern)],
  },
  {
    id: 'slow',
    name: 'Slow weekends',
    href: '/playlist/slow',
    videos: 5,
    posters: [art('orchard'), art('forest'), art('garden')],
    sub: 'Private',
    films: [F.orchard, F.forest, plain(F.garden), F.paper, F.tide],
  },
  {
    id: 'kids',
    name: 'For the kids',
    href: '/playlist/kids',
    videos: 2,
    posters: [art('paper'), art('orbit')],
    sub: 'Public',
    films: [F.paper, plain(F.orbit)],
  },
]);
export const GOING: FilmView[] = [F.lantern, F.snowline, F.orbit, F.garden, F.ember];
export const LOOSE: FilmView[] = [F.forest, F.neon, F.lost, F.harbour];
export const SHARED: FilmView[] = [
  { ...F.desert, sub: 'From mira' },
  { ...plain(F.snowline), sub: 'From mira' },
  { ...F.tide, sub: 'From leo' },
];
export const NOW = Date.UTC(2026, 11, 29, 18, 0);
export const DAY = 86_400_000;
export const PEOPLE = ['asha', 'mira', 'leo', 'noor', 'sam', 'theo'].map(
  (username, i): Account => ({
    id: i + 1,
    username: person(username),
    role: i === 0 ? 'admin' : 'user',
    trusted: i === 1 || i === 2,
    createdAt: NOW - DAY * 40,
    devices: [3, 2, 1, 1, 0, 1][i] ?? 1,
    seenAt: i === 4 ? null : NOW - i * i * 3_600_000 * 5,
  }),
);
export const EVERY_ROOM = ROOMS.map(
  (r, i): AdminRoom => ({
    id: r.id,
    owner: person('mira'),
    visibility: i === 1 ? 'private' : 'public',
    inside: r.here.length,
    usedAt: NOW - i * DAY,
    shown: i === 1 ? null : { link: r.id, name: r.name, people: [...r.here], film: r.film?.title ?? null },
  }),
);
const copy = (id: keyof typeof FILMS, bytes: number, i: number, more: Partial<CopyView> = {}): CopyView => ({
  id,
  title: FILMS[id].title,
  poster: FILMS[id].poster,
  length: FILMS[id].length,
  bytes,
  addedAt: NOW - i * DAY * 0.7,
  goesAt: NOW + DAY * 0.4,
  keep: 'auto',
  by: 'asha',
  libraries: 1,
  playing: false,
  hidden: false,
  shrink: 'can',
  ...more,
});
const COPIES: CopyView[] = long([
  copy('lantern', 4.2e9, 0, { playing: true, libraries: 3 }),
  copy('snowline', 11.8e9, 1, { goesAt: null, keep: 'forever', by: 'mira' }),
  copy('tide', 7.1e9, 2, {
    shrink: 'going',
    job: { doing: 'Making it smaller', state: 'running', part: 0.34, onCancel: () => {} },
  }),
  copy('harbour', 0, 3, {
    by: 'leo',
    job: { doing: '', state: 'failed', why: 'The site stopped answering partway.', onRetry: () => {} },
  }),
  copy('orbit', 2.6e9, 4, { goesAt: NOW + DAY * 6, keep: 'week', by: 'mira' }),
  copy('paper', 3.3e9, 5, {
    by: 'noor',
    job: { doing: 'Copying', state: 'running', part: 0.38, partly: 'plays up to 8 min', onCancel: () => {} },
  }),
  copy('desert', 9.4e9, 6, {
    goesAt: NOW + DAY * 21,
    keep: 'month',
    by: 'theo',
    job: { doing: '', state: 'queued', place: 2, onCancel: () => {} },
  }),
]);

export const DETAILS: RoomDetails = long<RoomDetails>({
  id: 'friday',
  name: 'Friday night',
  visibility: 'unlisted',
  owner: null,
  kept: true,
  maxPeople: 6,
  people: ['asha', 'mira', 'leo', 'noor'],
  film: { title: F.lantern.title, thumb: art('lantern'), playing: true },
  usedAt: NOW,
  role: 'owner',
  rules: {},
  site: { calls: true, chat: true, callMax: 6, maxPeople: 8 },
  playlists: null,
  added: ['noor'],
  blocked: [],
});

export const STORAGE: StorageProps['of'] extends Loaded<infer Of> ? Of : never = {
  copies: COPIES,
  total: COPIES.length,
  used: 33.4e9,
  limit: 40e9,
  sounds: 1.2e9,
  converting: { used: 5400, limit: 21_600 },
  people: [
    { name: person('asha'), bytes: 11.3e9 },
    { name: person('mira'), bytes: 14.4e9 },
    { name: person('theo'), bytes: 7.7e9 },
  ],
};

/** Sound tracks people brought to a video, and one on its way. */
export const SOUND: VideoData['sound'] = {
  add: 'yes',
  tracks: [
    { id: 'hi', label: 'Hindi', note: '48 MB', mine: true },
    { id: 'ta', label: 'Tamil', note: `From ${person('ravi')}`, mine: false },
  ],
  coming: [{ id: 1, label: 'English', job: { doing: 'Sending', state: 'running', part: 0.6, onCancel: () => {} } }],
};
