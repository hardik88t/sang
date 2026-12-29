/** What can go wrong, as the page tells them apart. `text` in the answer is for people. */
export const ERROR_STATUS = {
  bad_input: 400,
  signed_out: 401,
  not_allowed: 403,
  gone: 404, // not there, or not for you: the answer never says which
  no_method: 405,
  taken: 409,
  too_big: 413,
  full: 409,
  slow_down: 429,
  off: 403, // a switch turns it off, or this Sang isn't set up for it
  unreachable: 502, // Drive, YouTube or a link didn't answer
  broken: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export interface ErrorBody {
  error: {
    code: ErrorCode;
    text: string;
    /** The field that was wrong. */
    field?: string;
    /** Seconds to wait (`slow_down`). */
    wait?: number;
    /** Finds the request in the logs (`broken`). */
    id?: string;
  };
}
