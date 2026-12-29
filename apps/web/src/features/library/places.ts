// Where the things of the Library are. The only place that writes these addresses.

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

export const videoAt = (key: string) => `/video/${key}`;
export const playlistAt = (id: string) => `/playlist/${id}`;
/** What someone sends to a friend. */
export const sharedAt = (share: string) => `/l/${share}`;

export type ForRoom = { add: string } | { playlist: string };
/** A room, with something for its queue: the room takes it out of the address when it has it. */
export const roomWith = (id: string, what: ForRoom) => `/r/${id}?${new URLSearchParams({ ...what })}`;
