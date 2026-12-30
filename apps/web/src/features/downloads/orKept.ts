// A film that is about to play, when Sang can't say what it is: this device may know.
import type { PlayableFilm } from '@sang/protocol';
import { ApiError } from '@/app/api.ts';
import { keeping } from './device.ts';

/** This long Sang alone may say what a film is. A site that hangs says nothing for a minute, and nothing is wrong yet. */
const PATIENCE_MS = 3000;

/** What Sang says a film is, or what this device knows of it when Sang can't be asked, or takes its time. */
export function orKept(key: string, asked: Promise<PlayableFilm>): Promise<PlayableFilm> {
  const kept = async (whole: boolean) => (await keeping())?.film(key, { whole });
  return new Promise((resolve, reject) => {
    // It plays without Sang only when nothing of it is missing. Any other goes on waiting.
    const late = setTimeout(async () => {
      const film = await kept(true);
      if (film) resolve(film);
    }, PATIENCE_MS);
    const said = asked.catch(async (error) => {
      const code = error instanceof ApiError ? error.code : null;
      // A film that left Sang still plays for who downloaded it, if nothing of it is missing.
      const film = code === 'offline' || code === 'gone' ? await kept(code === 'gone') : null;
      if (!film) throw error;
      return film;
    });
    said.then(resolve, reject).finally(() => clearTimeout(late));
  });
}
