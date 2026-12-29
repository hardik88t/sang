/** Why a film isn't being saved. The page has the words. */
export type Why =
  /** The file behind the address is another one now. */
  | 'changed'
  /** Its site says no. */
  | 'refused'
  | 'gone'
  /** Its site wants us to wait. */
  | 'limited'
  /** Its site sends films only from the start, or doesn't let pages read them. */
  | 'closed'
  /** No room on this device. */
  | 'full'
  /** This device's storage doesn't answer. */
  | 'disk'
  | 'network';

export class Trouble extends Error {
  readonly why: Why;
  /** How long the site wants us to wait, in ms. */
  readonly wait: number | null;
  constructor(why: Why, wait: number | null = null) {
    super(why);
    this.why = why;
    this.wait = wait;
  }
}

/** What a site said before the bytes. */
export interface Head {
  status: number;
  header(name: string): string | null;
}
export interface Asked {
  from: number;
  /** The byte after the last one we want. Null: to the end, wherever that is. */
  to: number | null;
  /** What is known of the file so far. */
  size: number | null;
  etag: string | null;
}

const number = (text: string | null): number | null => (text && /^\d+$/.test(text) ? Number(text) : null);

/**
 * Are these the bytes we asked for? Some sites ignore a range and send the film from the start, and a file can change
 * behind its address. One wrong byte would stay on the device for good, so whatever can be checked is checked: Google
 * doesn't let a page see the range it sends, and there the length has to be right.
 */
export function look(head: Head, { from, to, size, etag }: Asked): { size: number; etag: string | null } {
  const { status } = head;
  if (status === 429) {
    const seconds = number(head.header('retry-after'));
    throw new Trouble('limited', seconds === null ? null : seconds * 1000);
  }
  if (status === 401 || status === 403) throw new Trouble('refused');
  if (status === 404 || status === 410) throw new Trouble('gone');
  // Past the end of a file that was longer when we started.
  if (status === 416) throw new Trouble('changed');
  // From the start, the whole file is what we asked for.
  if (status === 200 ? from > 0 : status !== 206) throw new Trouble(status === 200 ? 'closed' : 'network');

  const range = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(head.header('content-range') ?? '');
  if (range && Number(range[1]) !== from) throw new Trouble('closed');
  const length = number(head.header('content-length'));
  const toTheEnd = to === null || status === 200;
  if (!toTheEnd && length !== null && length !== to - from) throw new Trouble('closed');
  const whole = number(range?.[2] ?? null) ?? (toTheEnd && length !== null ? from + length : null);
  const tag = head.header('etag');
  if (whole === null && size === null) throw new Trouble('closed');
  if (whole !== null && size !== null && whole !== size) throw new Trouble('changed');
  if (tag && etag && tag !== etag) throw new Trouble('changed');
  return { size: whole ?? size ?? 0, etag: tag ?? etag };
}
