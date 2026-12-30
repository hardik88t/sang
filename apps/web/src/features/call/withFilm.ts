import type { CallSession } from '@sang/call/web';
import type { Readable, Store } from '@sang/kit';
import { prefs } from '@/app/prefs.ts';

const LOWERED = 0.5;
/** While the film goes on missing frames, the call's pictures slow down one step after the other, this far apart. */
const EASE_MS = 2_500;

/** What the call needs of whatever plays the film. */
export interface FilmBesideCall {
  /** 0 to 1: the film's sound is multiplied by it. */
  duck: Store<number>;
  /** True while this device drops the film's frames. */
  strain: Readable<boolean>;
  /** True once this device was found to pay too much for each picture its browser decodes. */
  costly: Readable<boolean>;
}

/**
 * The call beside a film: the film goes to half its sound while others talk, if they chose that, and
 * the call's pictures come slower when this device can't keep up with the film. Returns how to stop.
 */
export function callWithFilm(call: CallSession, film: FilmBesideCall): () => void {
  let easing: ReturnType<typeof setInterval> | undefined;
  const sound = () => {
    const quiet = prefs.get().duck && !call.self.get().deaf && call.speaking.get().size > 0;
    film.duck.set(quiet ? LOWERED : 1);
  };
  const strained = () => {
    clearInterval(easing);
    if (!film.strain.get()) return;
    call.ease();
    easing = setInterval(() => call.ease(), EASE_MS);
  };
  const costly = () => call.costly(film.costly.get());
  const stops = [
    call.speaking.subscribe(sound),
    call.self.subscribe(sound),
    prefs.subscribe(sound),
    film.strain.subscribe(strained),
    film.costly.subscribe(costly),
    () => clearInterval(easing),
    () => film.duck.set(1),
  ];
  sound();
  strained();
  costly();
  return () => {
    for (const stop of stops) stop();
  };
}
