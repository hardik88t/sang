// The line between a page and its room: how it is kept, and why it ends.

/** Why a room closed a connection. The page decides by the code whether to try again. */
export const CLOSE = {
  /** The page's own: leaving on purpose. */
  left: 4000,
  /** The same person came in on a newer connection. */
  replaced: 4001,
  removed: 4003,
  tooMuch: 4008,
  signedOut: 4401,
  gone: 4404,
  full: 4429,
  /** No answer for a while. */
  silent: 4408,
} as const;
/** After these there is no point in trying again by itself. */
export const FINAL_CLOSES: readonly number[] = [
  CLOSE.left,
  CLOSE.replaced,
  CLOSE.removed,
  CLOSE.signedOut,
  CLOSE.gone,
  CLOSE.full,
];

/** The page says it this often, and the platform answers without waking the room. */
export const PING = 'ping';
export const PONG = 'pong';
export const PING_MS = 5_000;
/** Nothing heard for this long: the connection is dead, whatever the browser says. */
export const SILENT_MS = 12_000;
export const HIDDEN_SILENT_MS = 80_000;
/** A person whose connection broke keeps their place this long. */
export const HOLD_MS = 30_000;
/** One whose page went away (closed, or loading again) is waited for less. */
export const RELOAD_HOLD_MS = 8_000;
