// What Sang is asked about a film that's to be here.
import { type Found, Trouble, type Why } from '@sang/device-films';
import { type PlayableFilm, routes } from '@sang/protocol';
import { ApiError, api } from '@/app/api.ts';
import type { FilmInfo } from './wire.ts';

/** `gone`: what that means depends on what was asked. */
function trouble(error: unknown, gone: 'gone' | 'changed'): Trouble {
  if (!(error instanceof ApiError)) return new Trouble('network');
  const { code, wait } = error;
  if (code === 'offline' || code === 'broken' || code === 'unreachable') return new Trouble('network');
  if (code === 'slow_down') return new Trouble('limited', wait === undefined ? null : wait * 1000);
  return new Trouble(code === 'gone' ? gone : 'refused');
}

export const infoOf = ({
  url: _url,
  expires: _expires,
  who,
  title,
  called,
  audio,
  at,
  ...film
}: PlayableFilm): FilmInfo => ({
  ...film,
  title: called,
  own: { [who]: { title, audio, at } },
});

interface Address {
  key: string;
  version: string | null;
  room: string | null;
}

export async function openFilm(key: string, room: string | null): Promise<Found<FilmInfo>> {
  const film = await api(routes.films.open, { key, ...(room && { room }) }).catch((error) => {
    throw trouble(error, 'gone');
  });
  if (film.kind !== 'file') throw new Trouble('closed');
  return { version: film.version, film: infoOf(film), url: film.url };
}

export async function addressOf({ key, version, room }: Address): Promise<string> {
  const asked = { key, version: version ?? '', ...(room && { room }) };
  try {
    return (await api(routes.films.address, asked)).url;
  } catch (error) {
    throw trouble(error, 'changed');
  }
}

export const whyNot = (error: unknown): Why => (error instanceof Trouble ? error.why : 'network');
