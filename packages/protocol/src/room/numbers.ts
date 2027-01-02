// What a page has to know of a room without checking a message. Not beside the checks: whoever imports one of these
// from there gets the library that does the checking along with it.

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
/** Videos in the queue: what was on, what is on and what waits. */
export const QUEUE_MAX = 200;
/** The key of a film shared from a device starts so. Nobody can ask for one by its key. */
export const SHARED = 'shared:';
/** Letters in one chat message. */
export const CHAT_TEXT_MOST = 1_000;
