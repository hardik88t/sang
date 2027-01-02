import { createStore, type Readable } from '@sang/kit';
import type { Bridge } from '../client.ts';
import type {
  AudioState,
  CallButton,
  CallStart,
  CallUpdate,
  Capability,
  CastControl,
  CastLoad,
  CastState,
  FilmRef,
  FilmSave,
  Insets,
  MediaButton,
  MediaInfo,
  MediaState,
  Orientation,
  PhoneFilm,
  PipConfigure,
  PipState,
  PlayerCaptions,
  PlayerFilm,
  PlayerLook,
  PlayerOpen,
  PlayerPlace,
  PlayerSound,
  PlayerState,
  PlayerWords,
  Share,
  UpdateState,
} from '../contract.ts';

/**
 * What the device can do for the page, the same way in the app and in a browser. Nobody else asks "am I in the app?":
 * what only one of them has is `null` in the other.
 */
export interface Native {
  can(what: Capability): boolean;
  insets: Readable<Insets>;
  /** The page is alone on the glass: no bars. Must be asked for by a press in a browser. */
  fullscreen(on: boolean): Promise<void>;
  orientation(to: Orientation): Promise<void>;
  /** The screen stays lit. */
  keepOn(on: boolean): void;
  bars(look: { dark: boolean; colour: string }): void;
  /** `copied`: nothing to share with here, so it's on the clipboard. */
  share(what: Share): Promise<'shared' | 'copied' | 'cancelled'>;

  media: {
    set(info: MediaInfo): void;
    state(state: MediaState): void;
    clear(): void;
    onButton(listener: (button: MediaButton) => void): () => void;
  };
  call: {
    /** Before the mic is opened. Fails with `denied` or `denied-forever`. */
    start(call: CallStart): Promise<void>;
    update(call: CallUpdate): Promise<void>;
    end(): void;
    /** Where the sound goes. Null when the browser doesn't say. */
    audio: Readable<AudioState | null>;
    onButton(listener: (button: CallButton) => void): () => void;
  };

  app: NativeApp | null;
  pip: NativePip | null;
  films: NativeFilms | null;
  cast: NativeCast | null;
  player: NativePlayer | null;
  update: NativeUpdate | null;
  /** The phone's own light, when it has one. Says whether it's on then. */
  torch: (() => Promise<boolean>) | null;
  levels: NativeLevels | null;
}

/** How loud and how bright the phone is. */
export interface NativeLevels {
  /** Steps, below 0 for less. */
  volume(by: number): void;
  /** Steps, below 0 for less. 0: as the phone itself has it. */
  brightness(by: number): void;
  /** As bright as it gets, and back to what it was. */
  bright(on: boolean): void;
}

export interface NativeApp {
  version: string;
  /** The page shows only the film, though nobody asked for fullscreen: nothing of Android stays on the screen meanwhile. */
  onlyFilm(on: boolean): void;
  /** The app's own texts are in the page's language: tell it which. */
  language(to: string): void;
  /** Tell it whether back would close something; then `onBack` comes instead of leaving. */
  backAvailable(on: boolean): void;
  onBack(listener: () => void): () => void;
  /** A room link opened, or something shared, while the page is running. */
  onOpen(listener: (path: string) => void): () => void;
  onAway(listener: () => void): () => void;
  onResume(listener: (awayMs: number) => void): () => void;
  openSettings(page: 'app' | 'links' | 'install' | 'battery'): void;
}

export interface NativePip {
  state: Readable<PipState>;
  configure(to: PipConfigure): void;
  enter(): Promise<boolean>;
}

export interface NativeFilms {
  save(film: FilmSave): Promise<PhoneFilm>;
  pause(film: FilmRef): Promise<PhoneFilm>;
  resume(film: FilmRef): Promise<PhoneFilm>;
  remove(film: FilmRef): Promise<void>;
  list(): Promise<{ films: PhoneFilm[]; free: number }>;
  /** An address on this phone, good until the app is closed. */
  open(film: FilmRef): Promise<string>;
  /** Puts a copy among the phone's own videos; says where. */
  toGallery(film: FilmRef & { name: string }): Promise<string>;
  onChange(listener: (film: PhoneFilm) => void): () => void;
}

export interface NativeCast {
  state: Readable<CastState>;
  /** Opens the phone's own list of TVs. */
  pick(): Promise<void>;
  stop(): Promise<void>;
  load(film: CastLoad): Promise<void>;
  control(what: CastControl): Promise<void>;
}

/** The phone's own player, for films a page can't play. Its picture lies under the page. One film at a time. */
export interface NativePlayer {
  /** What's in the file. The film stays half open, so `open` or `close` comes next. */
  look(film: PlayerFilm): Promise<PlayerLook>;
  open(film: PlayerOpen): void;
  play(): void;
  pause(): void;
  seek(to: number): void;
  rate(rate: number): void;
  sound(sound: PlayerSound): void;
  captions(which: PlayerCaptions): void;
  place(where: PlayerPlace): void;
  /** The next picture after the `after`th, as it comes on, small. Fails once there is no film any more. */
  picture(size: { w: number; h: number; after?: number }): Promise<{ n: number; jpeg: string }>;
  close(): void;
  onState(listener: (state: PlayerState) => void): () => void;
  onWords(listener: (words: PlayerWords) => void): () => void;
}

export interface NativeUpdate {
  state: Readable<UpdateState>;
  check(): Promise<void>;
  install(): Promise<void>;
}

/** A wish the page can't do anything about if it fails: it's noted, and the film goes on. */
const wish = (asked: Promise<unknown>) => {
  asked.catch((error) => console.warn(error));
};

export async function appNative(bridge: Bridge): Promise<Native> {
  const insets = createStore<Insets>({ top: 0, right: 0, bottom: 0, left: 0, keyboard: 0 });
  const audio = createStore<AudioState | null>(null);
  const pip = createStore<PipState>({ on: false, w: 0, h: 0 });
  const cast = createStore<CastState>({ state: 'off' });
  const update = createStore<UpdateState>({ state: 'none', required: false });
  bridge.on('insets', insets.set);
  bridge.on('audio', audio.set);
  bridge.on('pip', pip.set);
  bridge.on('cast', cast.set);
  bridge.on('update', update.set);

  const hello = await bridge.call('app.hello', {});
  const can = (what: Capability) => hello.can.includes(what);
  if (can('cast')) cast.set(await bridge.call('cast.state', {}));

  /** Why there are no bars: fullscreen was asked for, or the page shows only the film. */
  const bare = { asked: false, onlyFilm: false };
  const setBare = async (why: Partial<typeof bare>) => {
    Object.assign(bare, why);
    await bridge.call('system.immersive', { on: bare.asked || bare.onlyFilm });
  };

  return {
    can,
    insets,
    fullscreen: (asked) => setBare({ asked }),
    orientation: async (to) => void (await bridge.call('system.orientation', { to })),
    keepOn: (on) => wish(bridge.call('system.keepOn', { on })),
    bars: (look) => wish(bridge.call('system.bars', look)),
    share: async (what) => {
      await bridge.call('system.share', what);
      return 'shared';
    },
    media: {
      set: (info) => wish(bridge.call('media.set', info)),
      state: (state) => wish(bridge.call('media.state', state)),
      clear: () => wish(bridge.call('media.clear', {})),
      onButton: (listener) => bridge.on('media.button', listener),
    },
    call: {
      start: async (call) => audio.set(await bridge.call('call.start', call)),
      update: async (call) => void (await bridge.call('call.update', call)),
      end: () => wish(bridge.call('call.end', {})),
      audio,
      onButton: (listener) => bridge.on('call.button', listener),
    },
    app: {
      version: hello.app,
      onlyFilm: (onlyFilm) => wish(setBare({ onlyFilm })),
      language: (to) => wish(bridge.call('system.language', { to })),
      backAvailable: (on) => wish(bridge.call('system.backAvailable', { on })),
      onBack: (listener) => bridge.on('back', listener),
      onOpen: (listener) => bridge.on('open', ({ path }) => listener(path)),
      onAway: (listener) => bridge.on('away', listener),
      onResume: (listener) => bridge.on('resume', ({ away }) => listener(away)),
      openSettings: (page) => wish(bridge.call('system.openSettings', { page })),
    },
    pip: can('pip-room')
      ? {
          state: pip,
          configure: (to) => wish(bridge.call('pip.configure', to)),
          enter: async () => (await bridge.call('pip.enter', {})).entered,
        }
      : null,
    films: can('save-films')
      ? {
          save: (film) => bridge.call('films.save', film),
          pause: (film) => bridge.call('films.pause', film),
          resume: (film) => bridge.call('films.resume', film),
          remove: async (film) => void (await bridge.call('films.remove', film)),
          list: () => bridge.call('films.list', {}),
          open: async (film) => (await bridge.call('films.open', film)).url,
          toGallery: async (film) => (await bridge.call('films.export', film)).where,
          onChange: (listener) => bridge.on('film', listener),
        }
      : null,
    cast: can('cast')
      ? {
          state: cast,
          pick: async () => cast.set(await bridge.call('cast.pick', {})),
          stop: async () => cast.set(await bridge.call('cast.stop', {})),
          load: async (film) => cast.set(await bridge.call('cast.load', film)),
          control: async (what) => void (await bridge.call('cast.control', what)),
        }
      : null,
    player: can('player')
      ? {
          look: (film) => bridge.call('player.look', film),
          open: (film) => wish(bridge.call('player.open', film)),
          play: () => wish(bridge.call('player.play', {})),
          pause: () => wish(bridge.call('player.pause', {})),
          seek: (to) => wish(bridge.call('player.seek', { to })),
          rate: (rate) => wish(bridge.call('player.rate', { rate })),
          sound: (sound) => wish(bridge.call('player.sound', sound)),
          captions: (which) => wish(bridge.call('player.captions', which)),
          place: (where) => wish(bridge.call('player.place', where)),
          picture: (size) => bridge.call('player.picture', size),
          close: () => wish(bridge.call('player.close', {})),
          onState: (listener) => bridge.on('player', listener),
          onWords: (listener) => bridge.on('player.words', listener),
        }
      : null,
    torch: can('torch') ? async () => (await bridge.call('device.torch', {})).on : null,
    levels: can('levels')
      ? {
          volume: (by) => wish(bridge.call('device.volume', { by })),
          brightness: (by) => wish(bridge.call('device.brightness', { by })),
          bright: (on) => wish(bridge.call('device.bright', { on })),
        }
      : null,
    update: can('update')
      ? {
          state: update,
          check: async () => update.set(await bridge.call('update.check', {})),
          install: async () => update.set(await bridge.call('update.install', {})),
        }
      : null,
  };
}
