import type { Native } from '@sang/bridge/web';
import type { CallSession } from '@sang/call/web';
import type { Readable } from '@sang/kit';
import { t } from '@sang/words';
import { say } from '@/ui';
import type { Movie } from '../playback/player/state.ts';

type Switches = { mic: boolean; camera: boolean };

/**
 * The room's call as the phone sees it, so that it goes on with the screen off and has its buttons in the
 * notification. Only in the app. Returns how to stop.
 */
export function phoneInCall(phone: Native, call: CallSession, room: () => string): () => void {
  let told: Switches | null = null;
  let telling = false;
  // Theirs went dark because they left the app, not because they pressed it.
  let resting = false;

  const wanted = (): Switches | null => {
    const { inCall, mic, cam } = call.self.get();
    return inCall ? { mic, camera: cam } : null;
  };
  /** One thing after the other: starting can wait for a person who is reading Android's question. */
  const tell = async () => {
    if (telling) return;
    telling = true;
    for (let now = wanted(); now?.mic !== told?.mic || now?.camera !== told?.camera; now = wanted()) {
      const before = told;
      told = now;
      try {
        if (!now) phone.call.end();
        else if (before) await phone.call.update(now);
        else await phone.call.start({ title: room(), ...now });
      } catch (error) {
        console.warn(error); // the call itself goes on; it may stop with the screen off
      }
    }
    telling = false;
  };

  const stops = [
    call.self.subscribe(() => void tell()),
    phone.call.onButton(({ do: what }) => {
      if (what === 'leave') return call.leave();
      if (what === 'camera') resting = false;
      void call.toggle(what === 'mic' ? 'mic' : 'cam');
    }),
    // With the app out of sight nobody looks at the others, and nobody expects to be filmed. The voices go on.
    phone.app?.onAway(() => {
      call.shown(false);
      resting = call.self.get().cam;
      if (resting) void call.toggle('cam');
    }),
    phone.app?.onResume(() => {
      call.shown(true);
      if (resting && !call.self.get().cam) void call.toggle('cam');
      resting = false;
    }),
  ];
  void tell();
  return () => {
    for (const stop of stops) stop?.();
    if (told) phone.call.end();
  };
}

/** Set on a phone where that was said. */
const SAID = 'sang-headphones';

/** What decides whether a film sounds from this device. */
export interface FilmHeard {
  movie: Readable<Pick<Movie, 'stage' | 'on'>>;
  volume: Readable<{ muted: boolean }>;
}

/**
 * On a phone without an echo canceller the friends hear the film a second time, from its speaker: the
 * browser's own canceller only knows the friends' voices. Said once on that phone, the first time it's so.
 * Returns how to stop.
 */
export function headphonesHelp(phone: Native, call: CallSession, film: FilmHeard): () => void {
  if (localStorage.getItem(SAID)) return () => {};
  const look = () => {
    const sound = phone.call.audio.get();
    const { inCall, mic } = call.self.get();
    const { stage, on } = film.movie.get();
    if (sound?.out !== 'speaker' || !sound.echoes || !inCall || !mic) return;
    if (stage !== 'on' || on === 'tv' || film.volume.get().muted) return;
    stop();
    say(t('With headphones your friends won’t hear the film twice'));
    localStorage.setItem(SAID, 'yes');
  };
  const stops = [phone.call.audio, call.self, film.movie, film.volume].map((part) => part.subscribe(look));
  const stop = () => {
    for (const each of stops) each();
  };
  look();
  return stop;
}
