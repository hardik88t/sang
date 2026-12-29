// What the pages, the worker that saves films and the service worker say to each other. One worker does the work for
// every tab: whoever holds the lock. Orders and news go over one channel, so a page needn't know which tab that is.
import type { Play, Rules, Saved } from '@sang/device-films';
import type { PlayableFilm } from '@sang/protocol';

export const CHANNEL = 'sang:films';
/** Held by the one worker that saves films. */
export const OWNER = 'sang:films';
/** Held by a page while it lives, so that the worker hears when it's gone. */
export const pageLock = (page: string) => `sang:page:${page}`;

/** What is kept of a film to play it without a connection. Its address isn't: it can hold a key. */
export type FilmInfo = Omit<PlayableFilm, 'url' | 'expires'>;
/** What a list shows of one that waits for its turn: Sang is asked for the rest when it comes. */
export type FilmCard = Pick<FilmInfo, 'title' | 'length' | 'poster'>;
export type KnownFilm = FilmInfo | FilmCard;
export type SavedFilm = Saved<KnownFilm>;
export const isOpened = (film: KnownFilm | null | undefined): film is FilmInfo => Boolean(film && 'kind' in film);
export const mimeOf = (film: KnownFilm | null) => (isOpened(film) && film.mime) || 'video/mp4';

export type Order =
  | { do: 'play'; player: string; play: Play<FilmInfo> }
  | { do: 'leave'; player: string }
  | { do: 'keep'; key: string; film: KnownFilm | null; room: string | null; who: string }
  | { do: 'pause'; key: string }
  | { do: 'remove'; key: string; who: string }
  | { do: 'rule'; rules: Rules }
  /** The connection may be back, or someone is looking. */
  | { do: 'poke' }
  /** Says the news again, for a page that just came. */
  | { do: 'tell' };

export type Post =
  | { id: string; page: string; order: Order }
  /** The answer to an order. */
  | { re: string; out: unknown }
  | { news: readonly SavedFilm[] }
  /** Another worker does the work from now on, and knows nothing of what plays. */
  | { owner: true };

/** From the service worker, through a page, to its worker: what a player asks for and isn't in a whole piece. */
export interface ReadAsk {
  read: { key: string; version: string; from: number; to: number };
}
export type ReadAnswer =
  /** Not from here. */
  | { no: true }
  /** It comes: how long the whole film is, and what kind of file. */
  | { size: number; mime: string }
  | Uint8Array<ArrayBuffer>
  /** Still waiting for its site. */
  | 'wait'
  | 'end'
  /** From this byte on it can't come from here. */
  | { pass: number };
/** Back: another helping, or enough. */
export type ReadMore = 'more' | 'stop';

export const filmPath = (key: string, version: string, room?: string | null) =>
  `/film/${encodeURIComponent(key)}/${encodeURIComponent(version)}${room ? `?room=${encodeURIComponent(room)}` : ''}`;
