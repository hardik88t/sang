// What the page and the Android app say to each other. The app's half is
// android/core/src/main/kotlin/app/sang/core/bridge/Contract.kt; both are tested with the examples in ../contract.
// Add to it, never change what is there: an app on a phone may be older than the page it shows.
import * as z from 'zod/mini';

export const BRIDGE_VERSION = 1;

/** What the app can do. Ask for these, never for a version or "am I in the app". */
export const Capability = z.enum([
  'pip-room',
  'background',
  'media-buttons',
  'cast',
  'save-films',
  'export-films',
  'share',
  'update',
  'player',
  'torch',
  'levels',
]);
export type Capability = z.infer<typeof Capability>;

export const ErrorCode = z.enum([
  'unsupported',
  'bad-request',
  'denied',
  'denied-forever',
  'cancelled',
  'no-space',
  'network',
  'expired',
  'gone',
  'failed',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

const Empty = z.object({});
const Toggle = z.object({ on: z.boolean() });

// --- app and system

export const Hello = z.object({
  bridge: z.number(),
  /** The app's version, as people see it. */
  app: z.string(),
  code: z.number(),
  webview: z.string(),
  sdk: z.number(),
  /** Strings, not `Capability`: a newer app may name some this page doesn't know. */
  can: z.array(z.string()),
});
export type Hello = z.infer<typeof Hello>;

export const Orientation = z.enum(['landscape', 'portrait', 'any']);
export type Orientation = z.infer<typeof Orientation>;

const Share = z.object({ title: z.optional(z.string()), text: z.optional(z.string()), url: z.optional(z.string()) });
export type Share = z.infer<typeof Share>;

/** Parts of the screen to keep clear, in CSS pixels. */
export const Insets = z.object({
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
  left: z.number(),
  keyboard: z.number(),
});
export type Insets = z.infer<typeof Insets>;

// --- calls and sound

const CallStart = z.object({ title: z.string(), mic: z.boolean(), camera: z.boolean() });
const CallUpdate = z.object({ mic: z.boolean(), camera: z.boolean() });
export type CallStart = z.infer<typeof CallStart>;
export type CallUpdate = z.infer<typeof CallUpdate>;

export const AudioState = z.object({
  out: z.enum(['speaker', 'wired', 'usb', 'bluetooth', 'ble']),
  /** The headphones' own name, when they have one. */
  name: z.optional(z.string()),
  mics: z.array(z.enum(['phone', 'wired', 'usb', 'bluetooth'])),
  /** The phone treats its sound as a phone call now, which makes a film flat. */
  callMode: z.boolean(),
  /** This phone has no echo canceller of its own: what its speaker plays, its mic hears. An older app doesn't say. */
  echoes: z.optional(z.boolean()),
});
export type AudioState = z.infer<typeof AudioState>;

export const CallButton = z.object({ do: z.enum(['mic', 'camera', 'leave']) });
export type CallButton = z.infer<typeof CallButton>;

// --- media session and small window

const MediaInfo = z.object({
  title: z.string(),
  room: z.optional(z.string()),
  art: z.optional(z.string()),
  duration: z.optional(z.number()),
  canSeek: z.boolean(),
  /** Keep playing when the app isn't on the screen. */
  background: z.boolean(),
});
export type MediaInfo = z.infer<typeof MediaInfo>;

/** `at` is the place in the film in seconds, `atWall` is `Date.now()` at that moment. */
const MediaState = z.object({ playing: z.boolean(), at: z.number(), rate: z.number(), atWall: z.number() });
export type MediaState = z.infer<typeof MediaState>;

export const MediaButton = z.object({
  /** `hush`: headphones were pulled out. Silent on this phone only; the room plays on. */
  do: z.enum(['play', 'pause', 'seek', 'next', 'previous', 'hush', 'unhush']),
  to: z.optional(z.number()),
  by: z.optional(z.number()),
});
export type MediaButton = z.infer<typeof MediaButton>;

const Rect = z.object({ x: z.int(), y: z.int(), w: z.int(), h: z.int() });
/** `w` and `h` are the film's shape, `rect` its place on the page in CSS pixels. */
const PipConfigure = z.object({ auto: z.boolean(), w: z.int(), h: z.int(), rect: z.optional(Rect) });
export type PipConfigure = z.infer<typeof PipConfigure>;
export const PipState = z.object({ on: z.boolean(), w: z.number(), h: z.number() });
export type PipState = z.infer<typeof PipState>;

// --- films on the phone

/** A film is its key and its version. Its address may change as often as it likes. */
export const FilmRef = z.object({ key: z.string(), version: z.string() });
export type FilmRef = z.infer<typeof FilmRef>;

const FilmSave = z.object({
  key: z.string(),
  version: z.string(),
  title: z.string(),
  url: z.string(),
  size: z.optional(z.int()),
  mime: z.optional(z.string()),
  referer: z.optional(z.string()),
  wifiOnly: z.boolean(),
  /** False: load only what is being played, not the whole film. */
  whole: z.boolean(),
});
export type FilmSave = z.infer<typeof FilmSave>;

export const PhoneFilm = z.object({
  key: z.string(),
  version: z.string(),
  title: z.string(),
  state: z.enum(['waiting', 'saving', 'paused', 'done', 'failed']),
  have: z.number(),
  size: z.optional(z.number()),
  /** What is here, as pairs of first byte and the byte after the last. Not a tuple: checking those weighs on every page. */
  ranges: z.array(z.array(z.number())),
  /** `expired`: give it a new address with `films.save`; it carries on from where it was. */
  why: z.optional(ErrorCode),
});
export type PhoneFilm = z.infer<typeof PhoneFilm>;

// --- TV

export const CastState = z.object({
  /** off: can't cast. none: no TV found. */
  state: z.enum(['off', 'none', 'available', 'connecting', 'on']),
  tv: z.optional(z.string()),
  playing: z.optional(z.boolean()),
  loading: z.optional(z.boolean()),
  at: z.optional(z.number()),
  atWall: z.optional(z.number()),
  rate: z.optional(z.number()),
  ended: z.optional(z.boolean()),
  failed: z.optional(z.boolean()),
});
export type CastState = z.infer<typeof CastState>;

const CastLoad = z.object({
  url: z.string(),
  mime: z.string(),
  title: z.string(),
  art: z.optional(z.string()),
  at: z.number(),
  playing: z.boolean(),
  rate: z.number(),
});
export type CastLoad = z.infer<typeof CastLoad>;

const CastControl = z.object({ do: z.enum(['play', 'pause', 'seek', 'rate']), to: z.optional(z.number()) });
export type CastControl = z.infer<typeof CastControl>;

// --- the app's own player: its picture lies under the page, which is clear there

/** A film to look into or to open. Only http and https; `referer` for a site that asks who shows it. */
const PlayerFilm = z.object({ url: z.string(), mime: z.optional(z.string()), referer: z.optional(z.string()) });
export type PlayerFilm = z.infer<typeof PlayerFilm>;

/** A track in the film's file. `n` counts from 1 among its kind. `plays`: this phone can. */
const Track = {
  n: z.number(),
  /** As the phone names it: audio/ac3, video/hevc, application/pgs. */
  codec: z.string(),
  language: z.optional(z.string()),
  title: z.optional(z.string()),
  plays: z.boolean(),
  /** What the file itself would show or play. */
  usual: z.boolean(),
};
export const PlayerLook = z.object({
  length: z.optional(z.number()),
  picture: z.optional(
    z.object({ codec: z.string(), w: z.number(), h: z.number(), hdr: z.boolean(), plays: z.boolean() }),
  ),
  sounds: z.array(z.object({ ...Track, channels: z.number() })),
  /** Words come to the page; pictures of words are drawn by the app. */
  captions: z.array(z.object({ ...Track, kind: z.enum(['words', 'pictures']), forced: z.boolean() })),
});
export type PlayerLook = z.infer<typeof PlayerLook>;

/** It loads and stands still at `at`. What the player says carries the same `turn`. */
const PlayerOpen = z.extend(PlayerFilm, { turn: z.number(), at: z.number(), rate: z.number() });
export type PlayerOpen = z.infer<typeof PlayerOpen>;
/** Without a `track`, the film's usual one. */
const PlayerSound = z.object({ volume: z.number(), muted: z.boolean(), track: z.optional(z.number()) });
export type PlayerSound = z.infer<typeof PlayerSound>;
/** Without a `track`, none. `delay` in seconds, for those the app draws. */
const PlayerCaptions = z.object({ track: z.optional(z.number()), delay: z.number() });
export type PlayerCaptions = z.infer<typeof PlayerCaptions>;
const Box = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
/** In CSS pixels: the black place in the page, and the picture in it, which may be bigger. Nothing: out of sight.
    `behind`: the colour of the page around it, #rrggbb, or black. The whole page is clear, so that nothing gapes while
    they move. */
const PlayerPlace = z.object({ stage: z.optional(Box), picture: z.optional(Box), behind: z.optional(z.string()) });
export type PlayerPlace = z.infer<typeof PlayerPlace>;

export const PlayerState = z.object({
  turn: z.number(),
  state: z.enum(['loading', 'ready', 'ended', 'failed']),
  /** The picture moves. */
  playing: z.boolean(),
  /** Until the picture of the new place is on the screen. */
  seeking: z.boolean(),
  /** The second on the screen, when the phone's clock said `atWall`. */
  at: z.number(),
  atWall: z.number(),
  rate: z.number(),
  length: z.optional(z.number()),
  loaded: z.array(z.array(z.number())),
  w: z.number(),
  h: z.number(),
  why: z.optional(ErrorCode),
});
export type PlayerState = z.infer<typeof PlayerState>;
/** Words of the caption track that's on, as they're read from the file: ahead of their time. No `to`: until the next. */
export const PlayerWords = z.object({
  turn: z.number(),
  track: z.number(),
  from: z.number(),
  to: z.optional(z.number()),
  text: z.string(),
});
export type PlayerWords = z.infer<typeof PlayerWords>;

// --- updates of the app itself

export const UpdateState = z.object({
  state: z.enum(['none', 'found', 'loading', 'ready', 'needs-permission', 'failed']),
  version: z.optional(z.string()),
  /** This app is too old for the page. */
  required: z.boolean(),
});
export type UpdateState = z.infer<typeof UpdateState>;

// --- the list of everything there is

const call = <A extends z.ZodMiniType, V extends z.ZodMiniType>(args: A, value: V) => ({ args, value });

export const calls = {
  'app.hello': call(Empty, Hello),

  'system.immersive': call(Toggle, Empty),
  'system.orientation': call(z.object({ to: Orientation }), Empty),
  'system.keepOn': call(Toggle, Empty),
  /** `dark`: the page is dark, so the bars get light icons. */
  'system.bars': call(z.object({ dark: z.boolean(), colour: z.string() }), Empty),
  /** What the page speaks, as in its `lang`: the app's notifications and notices speak it too. */
  'system.language': call(z.object({ to: z.string() }), Empty),
  'system.backAvailable': call(Toggle, Empty),
  'system.share': call(Share, Empty),
  /** Its light, on or off, whatever it is now. Answers what it is then: a phone may keep it off while its camera is open. */
  'device.torch': call(Empty, Toggle),
  /** So many steps louder, or softer below 0. */
  'device.volume': call(z.object({ by: z.number() }), Empty),
  /** So many steps brighter, or dimmer below 0, for as long as the app is open. 0: as the phone itself has it. */
  'device.brightness': call(z.object({ by: z.number() }), Empty),
  /** As bright as it gets, and back to what it was. */
  'device.bright': call(Toggle, Empty),
  'system.openSettings': call(z.object({ page: z.enum(['app', 'links', 'install', 'battery']) }), Empty),

  /** Before the mic is opened: it asks for the permissions and keeps the call alive with the screen off. */
  'call.start': call(CallStart, AudioState),
  'call.update': call(CallUpdate, Empty),
  'call.end': call(Empty, Empty),
  'audio.state': call(Empty, AudioState),

  'media.set': call(MediaInfo, Empty),
  'media.state': call(MediaState, Empty),
  'media.clear': call(Empty, Empty),
  'pip.configure': call(PipConfigure, Empty),
  'pip.enter': call(Empty, z.object({ entered: z.boolean() })),

  'films.save': call(FilmSave, PhoneFilm),
  'films.pause': call(FilmRef, PhoneFilm),
  'films.resume': call(FilmRef, PhoneFilm),
  'films.remove': call(FilmRef, Empty),
  'films.list': call(Empty, z.object({ films: z.array(PhoneFilm), free: z.number() })),
  /** An address on this phone, good until the app is closed. What isn't here yet is loaded as it's asked for. */
  'films.open': call(FilmRef, z.object({ url: z.string() })),
  'films.export': call(z.extend(FilmRef, { name: z.string() }), z.object({ where: z.string() })),

  'cast.state': call(Empty, CastState),
  'cast.pick': call(Empty, CastState),
  'cast.stop': call(Empty, CastState),
  'cast.load': call(CastLoad, CastState),
  'cast.control': call(CastControl, Empty),

  'player.look': call(PlayerFilm, PlayerLook),
  'player.open': call(PlayerOpen, Empty),
  'player.play': call(Empty, Empty),
  'player.pause': call(Empty, Empty),
  'player.seek': call(z.object({ to: z.number() }), Empty),
  'player.rate': call(z.object({ rate: z.number() }), Empty),
  'player.sound': call(PlayerSound, Empty),
  'player.captions': call(PlayerCaptions, Empty),
  'player.place': call(PlayerPlace, Empty),
  /** The picture after the `after`th, so many pixels big: for a place that can't be clear, since other things move
      behind it. A JPEG, in base64. */
  'player.picture': call(
    z.object({ w: z.number(), h: z.number(), after: z.optional(z.number()) }),
    z.object({ n: z.number(), jpeg: z.string() }),
  ),
  'player.close': call(Empty, Empty),

  'update.check': call(Empty, UpdateState),
  'update.install': call(Empty, UpdateState),
} as const;

export const events = {
  back: Empty,
  /** The app went off the screen. The page may still be running. */
  away: Empty,
  resume: z.object({ away: z.number() }),
  insets: Insets,
  /** A link or something shared: a path on this site. */
  open: z.object({ path: z.string() }),
  audio: AudioState,
  'call.button': CallButton,
  'media.button': MediaButton,
  pip: PipState,
  film: PhoneFilm,
  cast: CastState,
  player: PlayerState,
  'player.words': PlayerWords,
  update: UpdateState,
} as const;

export type CallName = keyof typeof calls;
export type Args<N extends CallName> = z.infer<(typeof calls)[N]['args']>;
export type Value<N extends CallName> = z.infer<(typeof calls)[N]['value']>;
export type EventName = keyof typeof events;
export type EventData<N extends EventName> = z.infer<(typeof events)[N]>;

/** What the app sends. `value` and `data` aren't checked here: each has a shape of its own, by the name of its call or event. */
export const FromApp = z.union([
  z.object({ v: z.number(), id: z.number(), ok: z.literal(true) }),
  z.object({
    v: z.number(),
    id: z.number(),
    ok: z.literal(false),
    error: z.object({ code: ErrorCode, text: z.string() }),
  }),
  z.object({ v: z.number(), event: z.string() }),
]);
