/**
 * What an account hears outside a room, over `/ws/me`. The server sends one with
 * `notify(env, userId, event)`, the page listens with `userEvents`. An event says that
 * something changed; the page asks for the rest, so a missed one does no harm.
 */
export type UserEvent =
  /** Their emojis, on another device of theirs. */
  | { t: 'emojis.changed'; at: number }
  | { t: 'library.changed'; rev: number }
  | { t: 'film.changed'; key: string }
  | { t: 'room.live'; id: string; name: string; people: string[] }
  | { t: 'signed.out' };
