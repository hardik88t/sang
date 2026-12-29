// How film work goes wrong. Two ways, and the difference decides what happens next:
//
//   Fail      it's over, and trying again won't help. It carries a code, and the
//             page has the words for it (nothing here is written for people).
//   Trouble   a connection dropped, something was busy. It's tried again.

export const FAILURES = [
  // The link
  'link_gone', // it says no: expired, private, used up
  'link_silent', // it keeps dropping, or never answers
  'link_changed', // it gives another file than before
  'link_whole_only', // it won't send part of a file, which a zip needs
  'not_https',
  'not_video',
  'film_too_big', // whatever space there is
  'empty',
  'drive_limited', // Google: too many downloads of this file today
  'drive_closed', // Google: it isn't there, or isn't shared
  'stream_live',
  'stream_locked',
  'stream_holes', // some of its pieces are missing
  // Zips
  'zip_broken',
  'zip_too_big',
  'zip_empty',
  // Making the film
  'no_picture',
  'picture_unplayable',
  'converter_off', // this Sang has none
  'converter_down', // it kept stopping
  'budget_spent', // this month's converter time is used up
  // Making it smaller
  'no_smaller', // it wouldn't get any smaller
  'too_long_to_fit',
  'no_length', // the file doesn't say how long it is
  'colours_unknown', // Dolby Vision without a normal picture in it
  // Sang
  'storage_full',
  'storage_trouble',
  'film_gone', // it was deleted while this ran
] as const;
export type FailureCode = (typeof FAILURES)[number];

export class Fail extends Error {
  readonly code: FailureCode;
  constructor(code: FailureCode, detail = '') {
    super(detail || code);
    this.name = 'Fail';
    this.code = code;
  }
}

export type TroubleWith = 'link' | 'storage' | 'converter';

export class Trouble extends Error {
  readonly from: TroubleWith;
  /** It asked us to slow down. */
  readonly busy: boolean;
  constructor(from: TroubleWith, detail: string, { busy = false } = {}) {
    super(detail);
    this.name = 'Trouble';
    this.from = from;
    this.busy = busy;
  }
}

/** What trouble that never ended is called. */
export const lasting: Record<TroubleWith, FailureCode> = {
  link: 'link_silent',
  storage: 'storage_trouble',
  converter: 'converter_down',
};

/** For the log and the admin. A link in it may hold the key to someone's film, so it's left out. */
export const messageOf = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(/\bhttps?:\/\/\S+/gi, 'the link').slice(0, 300);
