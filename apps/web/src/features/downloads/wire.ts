// What the pages, the worker that saves films and the service worker say to each other. One worker does the work for
// every tab: whoever holds the lock. Orders and news go over one channel, so a page needn't know which tab that is.

import type { Play, Rules, Saved } from '@sang/device-films';
import type { PlayableFilm } from '@sang/protocol';
import { t } from '@sang/words';

export const CHANNEL = 'sang:films';
/** Held by the one worker that saves films. */
export const OWNER = 'sang:films';
/** Held by a page while it lives, so that the worker hears when it's gone. */
export const pageLock = (page: string) => `sang:page:${page}`;

/** What of a film is for one person alone, though others on this device have the same film. */
type Own = Pick<PlayableFilm, 'title'> & Partial<Pick<PlayableFilm, 'audio' | 'at'>>;
interface Shared {
  /** For whoever has no other name for it. Of one that waits nobody has said yet what others call it. */
  title?: string;
  /** By account. */
  own: Readonly<Partial<Record<string, Own>>>;
}
/** What is kept of a film to play it without a connection. Its address isn't: it can hold a key. */
export type FilmInfo = Omit<PlayableFilm, 'url' | 'expires' | 'who' | 'called' | keyof Own> & Shared;
/** What a list shows of one that waits for its turn: Sang is asked for the rest when it comes. */
export type FilmCard = Pick<PlayableFilm, 'title' | 'length' | 'poster'>;
export type KnownFilm = FilmInfo | (Omit<FilmCard, 'title'> & Shared);
export type SavedFilm = Saved<KnownFilm>;
export const isOpened = (film: KnownFilm | null | undefined): film is FilmInfo => Boolean(film && 'captions' in film);
/** By the name this person gave it. Of what waited here since before names were kept apart there is no `own`. */
export const nameFor = (film: KnownFilm | null | undefined, who: string) =>
  film?.own?.[who]?.title ?? film?.title ?? t('A video');

/** What is known of a film now, with what it is to everybody else here. */
export function joined(before: KnownFilm | null | undefined, now: KnownFilm): KnownFilm {
  const own = { ...before?.own };
  for (const [who, theirs] of Object.entries(now.own)) if (theirs) own[who] = { ...own[who], ...theirs };
  // A list knows less of it than whoever opened it.
  return { ...(isOpened(before) && !isOpened(now) ? before : now), own };
}
/** The same film once it's here for the others only. */
export function without(film: KnownFilm, who: string): KnownFilm {
  const { [who]: _, ...own } = film.own ?? {};
  return { ...film, own };
}
export const mimeOf = (film: KnownFilm | null) => (isOpened(film) && film.mime) || 'video/mp4';

export type Order =
  | { do: 'play'; player: string; play: Play<FilmInfo> }
  | { do: 'leave'; player: string }
  | { do: 'keep'; key: string; film: KnownFilm | null; room: string | null; who: string }
  | { do: 'pause' | 'resume'; key: string }
  | { do: 'remove'; key: string; who: string }
  | { do: 'rule'; rules: Rules }
  /** The connection may be back, or someone is looking. */
  | { do: 'poke' };

export type Post =
  /** A page that just came asks which worker does the work, and what's here. */
  | { hello: string }
  /** `to`: the worker that is to do it. Any other, also one that is only just starting, leaves it. */
  | { id: string; page: string; to: string; order: Order }
  /** The answer to an order. */
  | { re: string; out: unknown }
  | { news: readonly SavedFilm[] }
  /** The one that does the work. When it's another one than before, it knows nothing of what plays. */
  | { owner: string }
  /** This browser has the files, and doesn't let us use them: a private window. */
  | { broken: true };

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
