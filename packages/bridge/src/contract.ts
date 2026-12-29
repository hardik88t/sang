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
  'system.backAvailable': call(Toggle, Empty),
  'system.share': call(Share, Empty),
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
  update: UpdateState,
} as const;

export type CallName = keyof typeof calls;
export type Args<N extends CallName> = z.infer<(typeof calls)[N]['args']>;
export type Value<N extends CallName> = z.infer<(typeof calls)[N]['value']>;
export type EventName = keyof typeof events;
export type EventData<N extends EventName> = z.infer<(typeof events)[N]>;

export const FromApp = z.union([
  z.object({ v: z.number(), id: z.number(), ok: z.literal(true), value: z.unknown() }),
  z.object({
    v: z.number(),
    id: z.number(),
    ok: z.literal(false),
    error: z.object({ code: ErrorCode, text: z.string() }),
  }),
  z.object({ v: z.number(), event: z.string(), data: z.unknown() }),
]);
