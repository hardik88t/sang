import type { Said } from '@sang/words';
import * as z from 'zod/mini';
import { typedName, Visibility } from '../common.ts';
import { route } from './route.ts';

/** Names a video everywhere: in a room, in an address, on the device. It says nothing about where the video is. */
export const VideoKey = z.string().check(z.regex(/^[a-z0-9]{16}$/, 'There is no such video' satisfies Said));
const PlaylistId = z.string().check(z.regex(/^[a-z0-9]{16}$/, 'There is no such playlist' satisfies Said));
/** At most this many videos in one request. */
export const MOST_AT_ONCE = 500;
/** A playlist holds as many. */
export const MOST_IN_PLAYLIST = 500;
const Keys = z.array(VideoKey).check(z.minLength(1, 'Which videos?' satisfies Said), z.maxLength(MOST_AT_ONCE));

export const Site = z.enum(['drive', 'youtube', 'link', 'zip', 'sang']);
export type Site = z.infer<typeof Site>;
export const Followed = z.enum(['drive_folder', 'youtube_playlist', 'zip']);
export type Followed = z.infer<typeof Followed>;

export const VideoCard = z.object({
  key: z.string(),
  title: z.string(),
  site: Site,
  thumb: z.nullable(z.string()),
  /** Seconds. */
  length: z.nullable(z.number()),
  /** Bytes, when its site says. */
  size: z.nullable(z.number()),
  /** Seconds in: where they left it. */
  at: z.number(),
  watched: z.boolean(),
  /** It didn't open the last times someone tried. */
  failing: z.boolean(),
  /** They can't open it any more, though it is in their history. */
  closed: z.boolean(),
  /** In their own Library. */
  mine: z.boolean(),
  /** Who shared it; null when it's in a playlist or their own. */
  by: z.nullable(z.string()),
  /** Who can see it, for their own (in a playlist it's the playlist's) and for what others shared by itself. */
  visibility: z.nullable(Visibility),
  /** When it was added; in the history, when it was last watched. */
  when: z.number(),
  /** The folder it's in, inside what its playlist follows. */
  folder: z.nullable(z.string()),
  /** The names of their playlists it's in. Only in the list of their own. */
  within: z.array(z.string()),
  /** Left out for everyone else. */
  hidden: z.boolean(),
});
export type VideoCard = z.infer<typeof VideoCard>;

/** Why a YouTube playlist shows only its newest videos, or a folder only its first. */
export const PartialWhy = z.enum(['nokey', 'off', 'blocked', 'limit', 'refused', 'long']);

export const PlaylistCard = z.object({
  id: z.string(),
  name: z.string(),
  videos: z.number(),
  /** Its first pictures. */
  thumbs: z.array(z.nullable(z.string())),
  mine: z.boolean(),
  by: z.nullable(z.string()),
  visibility: Visibility,
  /** It shows what's in one of these, so it changes there. */
  follows: z.nullable(Followed),
  createdAt: z.number(),
  /** How many of the videos asked about are in it. */
  has: z.number(),
});
export type PlaylistCard = z.infer<typeof PlaylistCard>;

export const PlaylistDetails = z.extend(PlaylistCard, {
  /** `owner` may change everything, `manager` (the admin) all but who sees it. */
  role: z.enum(['owner', 'manager', 'guest']),
  /** The end of its link, `/l/<share>`; null while it's private to someone else. */
  share: z.nullable(z.string()),
  /** Seconds, of the videos whose length is known. */
  length: z.number(),
  hidden: z.number(),
  source: z.nullable(
    z.object({
      /** Where it is on its own site. Never for a zip. */
      page: z.nullable(z.string()),
      partial: z.nullable(PartialWhy),
      /** When it was last listed. */
      listedAt: z.number(),
      /** What its site said when it was asked last, if that failed. */
      problem: z.nullable(z.string()),
    }),
  ),
});
export type PlaylistDetails = z.infer<typeof PlaylistDetails>;

export const VideoDetails = z.extend(VideoCard, {
  /** Where it is on its own site. */
  page: z.nullable(z.string()),
  share: z.nullable(z.string()),
  /** The playlists they can see that it's in. */
  playlists: z.array(z.object({ id: z.string(), name: z.string(), mine: z.boolean(), follows: z.nullable(Followed) })),
  /** It follows a playlist of theirs, so its own level can't be set. */
  levelFrom: z.nullable(z.string()),
});
export type VideoDetails = z.infer<typeof VideoDetails>;

const PlaylistName = typedName(40, 'Give the playlist a name');
const VideoName = typedName(120, 'Give the video a name');
const Search = z.optional(z.string().check(z.maxLength(100)));

export const VideoList = z.enum(['mine', 'shared', 'history', 'going', 'all']);
export type VideoList = z.infer<typeof VideoList>;

export const library = {
  /** 100 at a time. `next` goes back in as `cursor`. */
  videos: route('GET', '/api/videos', {
    in: z.object({
      /**
       * mine: their Library. shared: what others shared. history: what they watched. going: what they were in the
       * middle of. all: everything on their pages. Or the id of a playlist.
       */
      in: z.union([VideoList, PlaylistId]),
      q: Search,
      /** Playlists and history keep their own order. */
      sort: z.optional(z.enum(['new', 'az', 'za'])),
      level: z.optional(Visibility),
      /** Only the ones in no playlist of theirs. */
      loose: z.optional(z.literal('yes')),
      cursor: z.optional(z.string().check(z.maxLength(400))),
    }),
    out: z.object({
      videos: z.array(VideoCard),
      next: z.nullable(z.string()),
      /** How many in all. Only with the first ones. */
      total: z.nullable(z.number()),
    }),
  }),
  /** What Home shows of it: a few of each. */
  home: route('GET', '/api/home', {
    out: z.object({
      /** What they were in the middle of, the last one first. */
      going: z.array(VideoCard),
      /** Their own, the last used first, each with what they haven't watched of it yet. */
      playlists: z.array(z.object({ list: PlaylistCard, videos: z.array(VideoCard) })),
      /** Their own that are in no playlist and that they haven't begun, the newest first. */
      loose: z.array(VideoCard),
      shared: z.array(VideoCard),
    }),
  }),
  /** Links to films become videos; a folder, a YouTube playlist or a zip becomes a playlist that follows it. */
  add: route('POST', '/api/videos', {
    limit: 'lookup',
    in: z.object({
      links: z
        .array(z.string().check(z.maxLength(4000)))
        .check(
          z.minLength(1, 'Paste a link' satisfies Said),
          z.maxLength(20, 'That’s a lot of links: 20 at a time' satisfies Said),
        ),
      /** A name of their own. Only with one link. */
      title: z.optional(z.string()),
      visibility: z.optional(Visibility),
      playlist: z.optional(PlaylistId),
      /** Also when Sang couldn't open it itself but their browser may. */
      anyway: z.optional(z.boolean()),
    }),
    out: z.object({
      /** In the order of the links, those they had already too. */
      videos: z.array(VideoCard),
      playlists: z.array(PlaylistCard),
      /** This one's link may open only once. Sang has it open for a few minutes: time to ask for a copy. */
      held: z.nullable(VideoKey),
      /** New in their Library, or in the playlist when they chose one. */
      added: z.number(),
      /** They didn't fit. */
      left: z.number(),
      problems: z.array(
        z.object({
          link: z.string(),
          text: z.string(),
          /** Worth asking again with `anyway`. */
          maybe: z.boolean(),
        }),
      ),
    }),
  }),
  video: route('GET', '/api/videos/:key', { out: VideoDetails }),
  change: route('PATCH', '/api/videos/:key', {
    in: z.object({
      /** null: the name it came with. */
      title: z.optional(z.nullable(VideoName)),
      visibility: z.optional(Visibility),
    }),
    out: VideoDetails,
  }),
  /** Out of their Library, their playlists and their history. */
  remove: route('POST', '/api/videos/remove', {
    in: z.object({
      keys: Keys,
      /** The admin may remove what someone shared. */
      by: z.optional(z.string()),
    }),
    out: z.object({ removed: z.number() }),
  }),
  /** Marks them by hand. Taking the mark off leaves where they were in it. */
  watched: route('POST', '/api/videos/watched', { in: z.object({ keys: Keys, watched: z.boolean() }) }),
  /** Out of their history, with the place they were at. The videos stay. */
  forgetPlayed: route('POST', '/api/history/forget', { in: z.object({ keys: Keys }) }),
  /** The old link stops working. Whoever opened it before still sees it. */
  newLink: route('POST', '/api/videos/:key/link', { out: z.object({ share: z.string() }) }),

  /** Opens a link someone shared, and remembers it. */
  open: route('POST', '/api/open', {
    limit: 'door',
    in: z.object({ share: z.string().check(z.maxLength(64)) }),
    out: z.object({ kind: z.enum(['playlist', 'video']), id: z.string(), name: z.string() }),
  }),
  /** Takes what someone shared off their own pages. */
  forget: route('DELETE', '/api/opened/:kind/:id'),
};

export const playlists = {
  list: route('GET', '/api/playlists', {
    in: z.object({
      /** The playlists of this room, for whoever may be in it. */
      room: z.optional(z.string()),
      /** Videos to look for in them, with commas between: see `has`. */
      with: z.optional(z.string().check(z.maxLength(17 * MOST_AT_ONCE))),
    }),
    out: z.object({ playlists: z.array(PlaylistCard) }),
  }),
  create: route('POST', '/api/playlists', {
    in: z.object({
      name: PlaylistName,
      visibility: z.optional(Visibility),
      keys: z.optional(z.array(VideoKey).check(z.maxLength(MOST_AT_ONCE))),
    }),
    out: PlaylistDetails,
  }),
  get: route('GET', '/api/playlists/:id', { out: PlaylistDetails }),
  change: route('PATCH', '/api/playlists/:id', {
    in: z.object({ name: z.optional(PlaylistName), visibility: z.optional(Visibility) }),
    out: PlaylistDetails,
  }),
  remove: route('DELETE', '/api/playlists/:id'),
  /** Videos they can see, or all of another playlist. Those in it already are left as they are. */
  put: route('POST', '/api/playlists/:id/videos', {
    in: z.object({ keys: z.optional(Keys), playlist: z.optional(PlaylistId) }),
    out: z.object({ added: z.number(), already: z.number(), left: z.number() }),
  }),
  takeOut: route('POST', '/api/playlists/:id/take-out', {
    in: z.object({ keys: Keys }),
    out: z.object({ removed: z.number() }),
  }),
  /** `after` null: to the top. */
  move: route('POST', '/api/playlists/:id/move', { in: z.object({ key: VideoKey, after: z.nullable(VideoKey) }) }),
  hide: route('POST', '/api/playlists/:id/hide', { in: z.object({ keys: Keys, hidden: z.boolean() }) }),
  /** Asks the folder, YouTube or the zip again, now. */
  refresh: route('POST', '/api/playlists/:id/refresh', { limit: 'lookup', out: PlaylistDetails }),
  newLink: route('POST', '/api/playlists/:id/link', { out: z.object({ share: z.string() }) }),
};
