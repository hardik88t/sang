import type { MediaButton } from '@sang/bridge';
import type { Native } from '@sang/bridge/web';
import type { Film } from '@sang/protocol';
import type { Secs } from '@sang/sync';
import { t } from '@sang/words';
import type { FilmClock, Movie, PlayerCommand } from './state.ts';

export interface NowPlaying {
  title: string;
  from: string;
  poster: string | null;
  playing: boolean;
  pos: Secs;
  length: Secs | null;
  rate: number;
}

/** `room`: its name, when it isn't one person alone. */
export const nowPlaying = (
  film: Film,
  { on, opened, live }: Movie,
  { time, length, running }: FilmClock,
  rate: number,
  room: string | undefined,
): NowPlaying => ({
  title: film.title,
  from: `${on === 'youtube' ? t('YouTube') : 'Sang'}${room ? ` · ${room}` : ''}`,
  poster: opened?.poster ?? film.thumb ?? null,
  playing: running,
  pos: time,
  length: live ? null : length,
  rate,
});

/** What a button outside the page means for the film. null: nothing for the room. */
export function commandOf({ do: pressed, to, by }: MediaButton): PlayerCommand | null {
  if (pressed === 'play' || pressed === 'pause' || pressed === 'next') return { do: pressed };
  if (pressed === 'previous') return { do: 'seek', to: 0 };
  if (pressed !== 'seek') return null;
  if (to !== undefined) return { do: 'seek', to };
  return by === undefined ? null : { do: 'by', secs: by };
}

/** The system counts on by itself. It hears of the place when it's off by more than this. */
const OFF_S = 2;

/**
 * The device around the page: the lock screen, a headset's buttons and the keyboard's media keys work the
 * room's film, and the screen stays on while it plays.
 */
export function createSystem(
  native: Pick<Native, 'media' | 'keepOn'>,
  pressed: (button: MediaButton) => void,
  now: () => number = () => performance.now(),
) {
  let shown = '';
  let told: { pos: Secs; at: number; rate: number; playing: boolean } | null = null;
  let lit = false;
  const off = native.media.onButton(pressed);

  function keepOn(on: boolean) {
    if (lit === on) return;
    lit = on;
    native.keepOn(on);
  }

  return {
    /** Call when anything here changed, and now and then. null: nothing is on. */
    show(is: NowPlaying | null) {
      keepOn(is?.playing ?? false);
      if (!is) {
        if (shown) native.media.clear();
        shown = '';
        told = null;
        return;
      }
      const card = [is.title, is.from, is.poster, is.length].join('\n');
      if (card !== shown) {
        shown = card;
        told = null;
        native.media.set({
          title: is.title,
          room: is.from,
          ...(is.poster ? { art: is.poster } : {}),
          ...(is.length ? { duration: is.length } : {}),
          canSeek: is.length !== null,
          background: true,
        });
      }
      const at = now();
      const guess = told ? told.pos + (told.playing ? ((at - told.at) / 1000) * told.rate : 0) : null;
      if (
        told &&
        guess !== null &&
        Math.abs(guess - is.pos) < OFF_S &&
        told.rate === is.rate &&
        told.playing === is.playing
      )
        return;
      told = { pos: is.pos, at, rate: is.rate, playing: is.playing };
      native.media.state({ playing: is.playing, at: is.pos, rate: is.rate, atWall: Date.now() });
    },
    stop() {
      off();
      keepOn(false);
      if (shown) native.media.clear();
      shown = '';
    },
  };
}
