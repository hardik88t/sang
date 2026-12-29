// Keeps a second player, which only makes sound, on the film's second.

export interface FilmClock {
  time: number;
  rate: number;
  /** The picture moves. */
  going: boolean;
}

/** Further off than this: jump. */
const JUMP_S = 0.3;
/** Nearer than this is together. */
const NEAR_S = 0.03;
/** The most it runs faster or slower. */
const MOST = 0.08;

const setRate = (alt: HTMLMediaElement, rate: number) => {
  if (Math.abs(alt.playbackRate - rate) > 0.001) alt.playbackRate = rate;
};

/** `later`: this sound belongs that many seconds later in the film than its file says. */
export function followFilm(alt: HTMLMediaElement, film: FilmClock, later = 0): void {
  if (!alt.getAttribute('src')) return;
  const rate = film.rate > 0 ? film.rate : 1;
  const target = film.time - later;
  const past = Number.isFinite(alt.duration) && alt.duration > 0 && target >= alt.duration;
  if (!film.going || !(target >= 0) || past) {
    if (!alt.paused) alt.pause();
    if (target < 0 && alt.currentTime !== 0) alt.currentTime = 0;
    setRate(alt, rate);
    return;
  }
  const off = target - alt.currentTime;
  if (Math.abs(off) > JUMP_S) {
    alt.currentTime = target;
    setRate(alt, rate);
  } else setRate(alt, Math.abs(off) < NEAR_S ? rate : rate * (1 + Math.max(-MOST, Math.min(MOST, off))));
  if (alt.paused) void alt.play().catch(() => {});
}
