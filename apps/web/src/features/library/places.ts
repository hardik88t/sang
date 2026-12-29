// Where the things of the Library are. The only place that writes these addresses.

import { defaultStringifySearch } from '@tanstack/react-router';
import type { LibraryView } from '@/screens/library/Library.tsx';

/** The Library as it opens. */
export const EVERYTHING: LibraryView = { tab: 'playlists', sort: 'new', level: 'any', loose: false, q: '' };

export interface WatchPlace {
  /** Go on with the rest of this playlist, */
  list?: string | undefined;
  /** in any order. */
  shuffle?: boolean;
  /** Seconds in, instead of where they left it. 0: from the start. */
  at?: number | undefined;
}
/** Watching by yourself. */
export function watchAt(key: string, { list, shuffle, at }: WatchPlace = {}): string {
  const more = new URLSearchParams();
  if (list) more.set('list', list);
  if (shuffle) more.set('shuffle', 'yes');
  if (at !== undefined) more.set('at', String(Math.floor(at)));
  return `/watch/${key}${more.size ? `?${more}` : ''}`;
}

/** One of the Library's pages. What's as usual is left out, so the same page has one address. */
export function libraryAt(view: Partial<LibraryView>): string {
  const special = Object.entries(view).filter(([name, value]) => value !== EVERYTHING[name as keyof LibraryView]);
  return `/library${defaultStringifySearch(Object.fromEntries(special))}`;
}

export const videoAt = (key: string) => `/video/${key}`;
export const playlistAt = (id: string) => `/playlist/${id}`;
/** What someone sends to a friend. */
export const sharedAt = (share: string) => `/l/${share}`;

export type ForRoom = { add: string } | { playlist: string };
/** A room, with something for its queue: the room takes it out of the address when it has it. */
export const roomWith = (id: string, what: ForRoom) => `/r/${id}?${new URLSearchParams({ ...what })}`;
