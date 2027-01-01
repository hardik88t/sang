import type { Native } from '@sang/bridge/web';
import { createStore, type Store, type Timers } from '@sang/kit';
import type { RoomClient } from '@sang/room-client';
import { comesFirst, say } from '@/ui';
import { createAppTv } from '../cast/app.ts';
import { googleCast } from '../cast/google.ts';
import { FIT, type Zoom } from './hands/gestures.ts';
import { createFields, type Fields } from './player/fields.ts';
import { createPlayer, type Player } from './player/player.ts';
import type { Keep } from './player/state.ts';
import type { FilmSource } from './player/types.ts';
import type { Picture } from './view/picture.ts';

export type SettingsStep = 'all' | 'speed' | 'captions' | 'size' | 'sound' | 'quality' | 'sleep' | 'late';

export const CAPTION_SIZES = { small: 0.72, normal: 1, large: 1.35, huge: 1.75 } as const;
export type CaptionSize = keyof typeof CAPTION_SIZES;

/** What this person does to the film on their own screen. Nobody else sees it. */
export interface FilmLook {
  settings: SettingsStep | null;
  /** The list of keys. */
  keys: boolean;
  /** Finding a place: the controls stay, and the time is the one found. */
  finding: number | null;
  /** Stray touches do nothing. */
  locked: boolean;
  zoom: Zoom;
  /** The picture reaches every edge, and loses some of its own. */
  fill: boolean;
  captionSize: CaptionSize;
  /** The time says how long the film still goes on, and not how long it has. */
  left: boolean;
}

/** The film's side of a room, made before it is joined. */
export interface Playback {
  player: Player;
  look: Fields<FilmLook>;
  /** Where the film's own picture is in its box, in pixels. null: none here, or it can't be known (YouTube). */
  picture: Store<Picture | null>;
  alone: boolean;
  /** Everybody in the room, this device too. */
  people: RoomClient['people'];
  /** Why the room may have to wait for some of them, in a few words: weak internet, for instance. */
  reasons: Store<Readonly<Record<string, string>>>;
  /** The last button under the film. A laptop shows the film's settings above it. */
  corner: { current: HTMLButtonElement | null };
  setCaptionSize(size: CaptionSize): void;
  setLeft(left: boolean): void;
  stop(): void;
}

const keep: Keep = {
  get(name) {
    try {
      return localStorage.getItem(`sang:film:${name}`);
    } catch {
      return null; // a browser that keeps nothing
    }
  },
  set(name, value) {
    try {
      if (value === null) localStorage.removeItem(`sang:film:${name}`);
      else localStorage.setItem(`sang:film:${name}`, value);
    } catch {}
  },
};

export function startPlayback(
  room: RoomClient,
  o: { native: Native; source: FilmSource; alone?: boolean; timers?: Timers; ice?: () => RTCIceServer[] },
): Playback {
  const player = createPlayer({
    room,
    source: o.source,
    native: o.native,
    keep,
    said: (text) => say(text),
    alone: o.alone ?? false,
    tv: o.native.cast ? createAppTv(o.native.cast) : googleCast(),
    ...(o.timers ? { timers: o.timers } : {}),
    ...(o.ice ? { ice: o.ice } : {}),
  });
  const size = keep.get('caption-size');
  const look = createFields<FilmLook>({
    settings: null,
    keys: false,
    finding: null,
    locked: false,
    zoom: FIT,
    fill: false,
    captionSize: size && size in CAPTION_SIZES ? (size as CaptionSize) : 'normal',
    left: keep.get('time-left') !== null,
  });
  // Another film starts as it is: whole, and not zoomed.
  let turn = -1;
  const off = player.room.subscribe(() => {
    const next = player.room.get().view?.turn ?? -1;
    if (next === turn) return;
    turn = next;
    look.set({ zoom: FIT, fill: false, finding: null });
  });
  const offFirst = filmFirst(player);
  return {
    player,
    look,
    picture: createStore<Picture | null>(null),
    alone: o.alone ?? false,
    people: room.people,
    reasons: createStore({}),
    corner: { current: null },
    setCaptionSize(next) {
      look.set({ captionSize: next });
      keep.set('caption-size', next === 'normal' ? null : next);
    },
    setLeft(next) {
      look.set({ left: next });
      keep.set('time-left', next ? '1' : null);
    },
    stop() {
      off();
      offFirst();
      player.stop();
    },
  };
}

/** A film that starts has the connection to itself, until the browser says it will play to its end like this. */
function filmFirst({ movie, box }: Player): () => void {
  let isThere: (() => void) | null = null;
  const there = () => {
    isThere?.();
    isThere = null;
  };
  const off = movie.subscribe(() => {
    const { stage, on } = movie.get();
    if (stage === 'opening') isThere ??= comesFirst();
    else if (stage !== 'on' || on !== 'video') there();
  });
  // Events of a video don't rise, but they can be heard on their way down.
  box.addEventListener('canplaythrough', there, { capture: true });
  return () => {
    off();
    there();
  };
}
