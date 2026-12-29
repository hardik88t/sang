// Where the player's films come from: the server says what a key is and signs an
// address for this person. Films saved on this device come first, once they're here.
import { type Film, type PlayableFilm, routes } from '@sang/protocol';
import { ApiError, api } from '@/app/api.ts';
import { CannotOpen, type FilmSource, type Opened } from './player/types.ts';

const TYPES: Record<Opened['kind'], string> = {
  file: 'video/mp4',
  hls: 'application/x-mpegurl',
  youtube: '',
};

function openedOf(film: PlayableFilm): Opened {
  return {
    key: film.key,
    title: film.title,
    kind: film.kind,
    url: film.youtube ?? film.url,
    version: film.version,
    length: film.length,
    ...(film.expires ? { expires: film.expires } : {}),
    ...(film.mime ? { mime: film.mime } : {}),
    // Of a film nobody knows the kind of, the browser may try first: it's looked into when that goes wrong.
    ...(film.ready === 'check' && film.mime ? { check: true } : {}),
    captions: film.captions.map(({ label, url, language }) => ({ label, url, ...(language ? { language } : {}) })),
    audio: film.audio,
    chapters: film.chapters,
    poster: film.poster,
  };
}

/** What the server said, for a person to read. */
function cannot(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  if (error.code === 'offline') return new CannotOpen('offline');
  return new CannotOpen(error.code === 'gone' ? 'gone' : 'unknown', error.message);
}

type Ask = (key: string, again: boolean, signal: AbortSignal) => Promise<PlayableFilm>;

/** `room`: being in the room it's on in is enough to see it. `ask`: another way to the server's answer. */
export function serverFilms({ room, ask }: { room?: string; ask?: Ask } = {}): FilmSource {
  /** These didn't play last time, so their own site is asked as well. */
  const failed = new Set<string>();
  const within = room ? { room } : {};
  const open: Ask =
    ask ?? ((key, again, signal) => api(routes.films.open, { key, ...within, ...(again ? { again } : {}) }, signal));
  const address = async (film: Opened) => {
    const { url, expires } = await api(routes.films.address, { key: film.key, version: film.version ?? '', ...within });
    return { url, ...(expires ? { expires } : {}) };
  };
  return {
    async open(film: Film, { signal }) {
      try {
        return openedOf(await open(film.key, failed.delete(film.key), signal));
      } catch (error) {
        throw cannot(error);
      }
    },
    renew: address,
    unable: (film) => void failed.add(film.key),
    async forTv(film) {
      if (film.kind === 'youtube') throw new CannotOpen('tv');
      // One that plays from this device has an address only this device knows.
      const { url } = /^https?:|^\//.test(film.url) ? film : await address(film);
      return { url: new URL(url, location.href).href, type: film.mime ?? TYPES[film.kind] };
    },
  };
}
