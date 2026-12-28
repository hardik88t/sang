import { z } from 'zod';

export const MeSchema = z.object({
  hosted: z.boolean().default(false),
  accountOnly: z.boolean().optional(),
  first: z.boolean().optional(),
  user: z
    .object({
      name: z.string(),
      admin: z.boolean(),
    })
    .nullable()
    .default(null),
  signups: z.boolean().optional(),
  maxPeople: z.number().optional(),   // the most people any room here holds
  copies: z.boolean().optional(),     // it can keep copies of films in its own storage
  audioUpload: z.boolean().optional(), // it can store uploaded audio tracks for videos
});
export type MeResponse = z.infer<typeof MeSchema>;

// Who sees a room, a library or a media item on the hosted Sang (the PC's Sang
// has no accounts and never sends it).
export const VisibilitySchema = z.enum(['public', 'unlisted', 'private']);
export type Visibility = z.infer<typeof VisibilitySchema>;

// A room's own rules: `false` turns something off here, and what's missing follows
// the site. `site` is what any room here may do.
export const RoomRulesSchema = z.object({
  videoCalls: z.boolean().optional(),
  chat: z.boolean().optional(),
  callMax: z.number().optional(),
});
export type RoomRules = z.infer<typeof RoomRulesSchema>;

export const RoomSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  locked: z.boolean().default(false),
  access: z.boolean().default(true),
  pinned: z.boolean().default(true),
  people: z.number().default(0),
  names: z.array(z.string()).default([]),
  watching: z.string().nullable().default(null),
  thumb: z.string().nullable().optional(),
  playing: z.boolean().default(false),
  position: z.number().nullable().optional(),
  rate: z.number().default(1),
  created: z.number().optional(),
  libraries: z.array(z.string()).nullable().optional(),
  maxPeople: z.number().nullable().optional(),   // its own limit; null: only the site's
  canEdit: z.boolean().optional(),               // may change its name, limit and rules (one room's own answer)
  rules: RoomRulesSchema.optional(),             // only for those who may change them
  site: z.object({ videoCalls: z.boolean(), chat: z.boolean(), callMax: z.number(), maxPeople: z.number() }).optional(),
  // Hosted: its level, whether it's yours, whether you've been in it, and whose it is.
  visibility: VisibilitySchema.optional(),
  mine: z.boolean().optional(),
  joined: z.boolean().optional(),
  by: z.string().optional(),
  added: z.array(z.string()).optional(),         // usernames its owner added; only the owner gets them
  blocked: z.array(z.string()).optional(),       // usernames kept out of it; only the owner and the admin get them
});
export type RoomSummary = z.infer<typeof RoomSummarySchema>;

export const RoomsResponseSchema = z.object({
  rooms: z.array(RoomSummarySchema),
});

export const MovieMembershipSchema = z.object({
  lib: z.string(),
  rel: z.string(),
  hidden: z.boolean().optional(),
  // The folder (PC or Drive) this film came from, to show it as one collection.
  col: z.string().optional(),
  colName: z.string().optional(),
  // The single item (a link) this film is, for removing it.
  item: z.string().optional(),
  // Its place in a YouTube playlist.
  n: z.number().optional(),
});

export const MovieItemSchema = z.object({
  path: z.string(),
  name: z.string(),
  size: z.number().optional(),
  duration: z.number().optional(),
  playable: z.boolean().default(true),
  reason: z.string().optional(),
  drive: z.boolean().optional(),
  yt: z.boolean().optional(),
  link: z.string().optional(),
  thumb: z.string().nullable().optional(),
  subtitles: z.string().nullable().optional(),
  convertedTo: z.string().nullable().optional(),
  job: z.object({ state: z.string(), pct: z.number().optional() }).nullable().optional(),
  in: z.array(MovieMembershipSchema).optional(),
});
export type MovieItem = z.infer<typeof MovieItemSchema>;

// One item of a playlist (a library, in the API): a video (`driveFile`,
// `youtube`, `link`, or `film`: one in the PC's folders), or the source an
// imported playlist follows (`folder`, `drive`, `ytPlaylist`).
// A copy of a film in Sang's own storage (worker/src/copies.js). 'part': the link
// stopped partway, and it plays up to `until` seconds.
export const FilmCopySchema = z.object({
  id: z.string().default(''),
  key: z.string().optional(),
  state: z.enum(['copying', 'converting', 'ready', 'part', 'failed']),
  pct: z.number().default(0),
  why: z.string().optional(),
  until: z.number().nullable().optional(),
  error: z.string().optional(),
  src: z.string().optional(),
  size: z.number().optional(),
  expires: z.number().nullable().optional(),
});
export type FilmCopy = z.infer<typeof FilmCopySchema>;

export const VideoAudioTrackSchema = z.object({
  id: z.string(),
  mediaId: z.string().optional(),
  label: z.string(),
  src: z.string(),
  size: z.number().optional(),
  contentType: z.string().optional(),
  source: z.enum(['uploaded', 'sidecar']).default('uploaded'),
  canDelete: z.boolean().default(false),
  createdAt: z.number().optional(),
});
export type VideoAudioTrack = z.infer<typeof VideoAudioTrackSchema>;

export const VideoDetailsSchema = z.object({
  id: z.string(),
  mediaId: z.string().optional(),
  key: z.string(),
  type: z.enum(['youtube', 'driveFile', 'link', 'film']),
  name: z.string(),
  url: z.string().optional(),
  isZip: z.boolean().optional(),
  thumb: z.string().nullable().optional(),
  owned: z.boolean(),
  canRename: z.boolean(),
  canManageAudio: z.boolean(),
  audioStorage: z.boolean(),
  by: z.string().optional(),
  visibility: VisibilitySchema.optional(),
  share: z.string().optional(),
  lists: z.array(z.string()).default([]),
  inPlaylist: z.boolean().default(false),
  watched: z.boolean().default(false),
  pos: z.number().default(0),
  duration: z.number().default(0),
  failing: z.boolean().optional(),
  copy: FilmCopySchema.optional(),
  copiesEnabled: z.boolean().optional(),
  playable: z.boolean().optional(),
  convertedTo: z.string().nullable().optional(),
  convertJob: z.object({ state: z.string(), pct: z.number().optional() }).nullable().optional(),
  missing: z.boolean().optional(),
  audioTracks: z.array(VideoAudioTrackSchema).default([]),
});
export type VideoDetails = z.infer<typeof VideoDetailsSchema>;

export const LibrarySourceSchema = z.object({
  key: z.string().optional(),
  mediaId: z.string().optional(),
  type: z.string().optional(),
  kind: z.string().optional(),
  id: z.string().optional(),
  drive: z.string().optional(),
  folder: z.string().optional(),
  name: z.string().optional(),
  count: z.number().nullable().optional(),
  at: z.number().nullable().optional(),
  url: z.string().optional(),
  thumb: z.string().nullable().optional(),
  where: z.string().optional(),
  missing: z.boolean().optional(),
  // A YouTube playlist that isn't all listed: why (sources.js listYouTubePlaylist).
  partial: z.string().optional(),
  visibility: VisibilitySchema.optional(),
  owned: z.boolean().optional(),
  by: z.string().optional(),
  share: z.string().optional(),       // the key of its link, /l/<share>
  lists: z.array(z.string()).optional(),   // the playlists this item of yours is in
  added: z.number().optional(),            // when it came into the Library
  failing: z.boolean().optional(),         // it didn't open the last times someone went to play it
  copy: FilmCopySchema.optional(),
});
export type LibrarySource = z.infer<typeof LibrarySourceSchema>;

export const LibrarySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  sources: z.union([z.number(), z.array(LibrarySourceSchema)]).optional(),
  items: z.array(LibrarySourceSchema).optional(),
  hidden: z.array(z.string()).optional(),
  mine: z.boolean().optional(),       // may change it (its owner, or the admin)
  visibility: VisibilitySchema.optional(),
  owned: z.boolean().optional(),
  by: z.string().optional(),
  share: z.string().optional(),
});
export type LibrarySummary = z.infer<typeof LibrarySummarySchema>;

export const MoviesResponseSchema = z.object({
  hosted: z.boolean().optional(),
  dir: z.string().optional(),
  folders: z.array(z.any()).optional(),
  libraries: z.array(LibrarySummarySchema).default([]),
  movies: z.array(MovieItemSchema).default([]),
  recent: z.array(z.any()).default([]),
  /** How far you got in each video you watched: key to [seconds, length]. */
  progress: z.record(z.string(), z.tuple([z.number(), z.number()])).default({}),
  roomLibraries: z.array(z.string()).nullable().optional(),
  canManage: z.boolean().optional(),
});
export type MoviesResponse = z.infer<typeof MoviesResponseSchema>;

export const LibrariesResponseSchema = z
  .object({
    canManage: z.boolean().default(false),
    onPC: z.boolean().default(false),
    driveKey: z.boolean().default(false),
    folders: z.array(z.object({ id: z.string(), name: z.string(), dir: z.string().optional(), kind: z.string().optional() })).default([]),
    libraries: z.array(LibrarySummarySchema).default([]),
    media: z.array(LibrarySourceSchema).default([]),
    // Other people's media: public, or opened by link.
    shared: z.array(LibrarySourceSchema).default([]),
    // After a change: the playlist it made, how many videos went in, and how many didn't fit.
    made: z.string().optional(),
    added: z.number().optional(),
    left: z.number().optional(),
    renamed: z.boolean().optional(),   // it was there already, and took the new name
  })
  // The PC server doesn't say whose a library is: there, whoever may manage libraries owns them all.
  .transform((d) => ({ ...d, libraries: d.libraries.map((l) => ({ ...l, mine: l.mine ?? d.canManage })) }));
export type LibrariesResponse = z.infer<typeof LibrariesResponseSchema>;

export const AdminOverviewSchema = z.object({
  users: z.array(
    z.object({
      id: z.number(),
      username: z.string(),
      role: z.string(),
      created_at: z.number(),
      sessions: z.number(),
      trusted: z.boolean().optional(),       // copies made for them stay a week, not a day
    }),
  ),
  invites: z.array(
    z.object({
      code: z.string(),
      created_at: z.number(),
      expires_at: z.number(),
      used_at: z.number().nullable().optional(),
    }),
  ),
  rooms: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      people: z.number(),
      names: z.array(z.string()).default([]),
      members: z.array(z.object({ id: z.number(), name: z.string() })).default([]),
      watching: z.string().nullable().default(null),
      playing: z.boolean().default(false),
      position: z.number().nullable().optional(),
      visibility: VisibilitySchema.optional(),
      by: z.string().optional(),
      // Someone else's room the admin can't open: no name, people or film, and `id` is only a handle to close it by.
      concealed: z.boolean().default(false),
    }),
  ),
  copies: z.boolean().optional(),
  libraries: z.number(),
  media: z.number().optional(),
  signups: z.enum(['open', 'closed']),
  switches: z.object({
    videoCalls: z.boolean(),
    voiceChat: z.boolean(),
    chat: z.boolean(),
    uploads: z.boolean(),
    guests: z.boolean(),
    trustTailnet: z.boolean(),
    maxPeople: z.number(),
    callMax: z.number(),
  }),
  // The number switches' limits (from switches.js), for the steppers.
  limits: z.record(z.string(), z.object({ min: z.number(), max: z.number() })).default({}),
  driveKey: z.boolean(),
});
export type AdminOverview = z.infer<typeof AdminOverviewSchema>;

export interface RoomUser {
  id: number;
  name: string;
  loading?: boolean;
  ready?: boolean;
  voice?: boolean;
  /** `muted`, `camOff`: someone else turned their mic or camera off; only they can turn it back on. */
  call?: { cam: boolean; mic: boolean; muted?: boolean; camOff?: boolean } | null;
  progress?: number | null;
  /** A second device of the same person that plays no film (it chats, reacts and calls). */
  companion?: boolean;
}

export interface QueueItem {
  id: string;
  movie: string | null;
  url: string | null;
  title: string;
  kind?: string;
  addedBy?: string;
}

export interface P2pShareState {
  hostId: number;
  hostName: string;
  title: string;
  duration?: number | null;
}

export interface RoomMedia {
  kind?: 'file' | 'drive' | 'yt' | 'youtube' | 'hls' | 'direct' | 'p2p';
  title?: string;
  src?: string;
  url?: string;
  id?: string;
  videoId?: string;
  size?: number;
  hostId?: number;
  hostName?: string;
  playable?: boolean;
  remux?: boolean;
  prepare?: boolean;
  version?: string;
  type?: string;
  subtitles?: string | null;
  subtitleTracks?: Array<{ label: string; src: string }>;
  audioTracks?: Array<{ label: string; src: string }>;
  thumb?: string | null;
  copy?: FilmCopy;
}

export interface RoomState {
  /** Its name and limit as they are now: they can change while you're in it. */
  room?: { id: string; name: string; maxPeople: number | null } | null;
  movie: string | null;
  media: RoomMedia | null;
  pos: number;
  playing: boolean;
  running: boolean;
  rate: number;
  at: number;
  users: RoomUser[];
  waiting: string[];
  queue?: QueueItem[];
  /** The playlist the playing video was opened from, in order. */
  list?: Array<{ movie: string | null; url: string | null; title: string }> | null;
  p2p?: P2pShareState | null;
  holding?: string | null;
  boost?: { id?: number; name?: string } | null;
  preparing?: Array<{ name: string; pct: number }>;
  pausedFor?: string | null;
  features?: { calls: boolean; voice: boolean; chat: boolean; uploads: boolean };
  callMax?: number;
  /** How long the film is, told by a device that plays it; null until one has. */
  length?: number | null;
  /** This Sang can keep copies of films. */
  copies?: boolean;
}

export interface ChatReact { emoji: string; names: string[] }

export interface ChatMessage {
  id?: string;
  system?: boolean;
  from?: string;
  fromId?: number;
  text: string;
  ts?: number;
  /** Sent with ".": the film its time belongs to. */
  movie?: string;
  reacts?: ChatReact[];
}

/** The admin's storage page: what's kept, and for whom. */
export interface StoredCopy {
  id: string;
  title: string;
  /** Someone else's private film: named here for the admin, but with no address and not to be taken. */
  private: boolean;
  kind: 'drive_file' | 'link' | 'zip';
  /** The zip an episode came from. */
  zip: string | null;
  /** The film's real size, where `bytes` is what it holds in the bucket (more while an MP4 is made). */
  size: number;
  by: string | null;
  trusted: boolean;
  state: FilmCopy['state'];
  pct: number;
  bytes: number;
  created: number;
  expires: number | null;
  keep: 'auto' | 'week' | 'month' | 'forever';
  /** How many people have the film in their Library. */
  people: number;
  playing: boolean;
  /** How far along making it smaller is, in percent. */
  shrinking?: number;
  error?: string;
  src?: string;
}
export interface StorageView { used: number; limit: number; warn: number; copies: StoredCopy[] }
export interface TidyView { bytes: number; items: Array<{ what: 'expired' | 'half' | 'duplicate' | 'leftover' | 'orphan'; bytes: number; title: string | null }> }
