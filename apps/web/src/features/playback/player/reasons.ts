// Why a film doesn't play, told apart as well as a page can.
import { type Phrase, t } from '@sang/words';

export type Reason =
  | 'format' // this browser can't play this kind of file
  | 'picture' // it's opened, but nothing here can show its picture
  | 'gone' // there's nothing at that address any more
  | 'refused' // the site won't give it
  | 'busy' // too many requests just now
  | 'drive-limit' // Google Drive's daily limit for this file
  | 'drive-network' // Google turned this whole network away
  | 'server' // the other side has trouble
  | 'offline'
  | 'update' // a newer Sang took this one's place, with what this film needs
  | 'unknown' // the link or the file: the browser doesn't say
  | 'yt-gone'
  | 'yt-owner'
  | 'yt-refused'
  | 'yt-load'
  | 'yt-error'
  | 'share' // the direct connection to someone's device
  | 'tv'; // this TV can't play it

const WORDS: Record<Reason, Phrase> = {
  format: 'This browser can’t play this kind of video.',
  picture: 'This browser can’t show this film’s picture. Another browser or device may.',
  gone: 'This video isn’t there any more.',
  refused: 'The site this video is on won’t let it play here.',
  busy: 'Too many people asked for this video just now. Try again in a minute.',
  'drive-limit': 'Google Drive’s daily limit for this file is used up. Make a copy in Drive, or try again tomorrow.',
  'drive-network': 'Google has stopped Drive videos on this network for a while. Try mobile data, or wait a few hours.',
  server: 'The site this video is on has trouble right now.',
  offline: 'This device is offline.',
  update: 'There’s a new Sang. Load the page again to play this video.',
  unknown: 'This video didn’t load. The link may not work any more, or this browser can’t play it.',
  'yt-gone': 'This YouTube video was removed, or it’s private.',
  'yt-owner': 'This YouTube video’s owner only lets it play on YouTube.',
  'yt-refused': 'YouTube won’t play here.',
  'yt-load': 'YouTube didn’t load. A blocker or the network may be in the way.',
  'yt-error': 'YouTube couldn’t play this video.',
  share: 'This device can’t connect to the one sharing the film.',
  tv: 'This TV can’t play this film.',
};

export const reasonText = (why: Reason): string => t(WORDS[why]);

export type Lack = 'picture' | 'sound';
/** Of a film nobody could look into. It may be music, or a silent film. */
export const LACKS: Record<Lack, Phrase> = {
  picture:
    'There’s no picture. This film may have none, or this browser can’t show it. Keeping a copy in Sang may help',
  sound: 'There’s no sound. This film may have none, or this browser can’t play it. Keeping a copy in Sang may help',
};

/** It may well work a moment later, so it's worth another try by itself. */
const PASSING: ReadonlySet<Reason> = new Set(['server', 'offline', 'busy']);
export const passes = (why: Reason): boolean => PASSING.has(why);
/** A new address may help. */
const ADDRESS: ReadonlySet<Reason> = new Set(['refused', 'gone', 'unknown']);
export const newAddressHelps = (why: Reason): boolean => ADDRESS.has(why);

export interface Asking {
  fetch(
    url: string,
    init: { headers: Record<string, string>; cache: 'no-store'; signal?: AbortSignal },
  ): Promise<Pick<Response, 'status' | 'ok' | 'text'>>;
  online(): boolean;
}

export const webAsk: Asking = { fetch: (url, init) => fetch(url, init), online: () => navigator.onLine };

/** Media error codes, from the HTML standard. */
export const NETWORK = 2;
const DECODE = 3;

/** Asks the address itself for one byte. `code`: the player's own error code. */
export async function whyItBroke(url: string, code: number | undefined, ask: Asking): Promise<Reason> {
  if (code === DECODE) return 'format';
  if (!/^(https?:|\/)/.test(url)) return 'format'; // a file on this device: nothing to ask
  if (!ask.online()) return 'offline';
  let res: Awaited<ReturnType<Asking['fetch']>>;
  try {
    res = await ask.fetch(url, { headers: { Range: 'bytes=0-0' }, cache: 'no-store' });
  } catch {
    // Either the network, or a site that lets a player in but not a page's own request.
    return !ask.online() ? 'offline' : code === NETWORK ? 'server' : 'unknown';
  }
  if (res.ok) return code === NETWORK ? 'server' : 'format';
  if (res.status === 404 || res.status === 410) return 'gone';
  if (res.status >= 500) return 'server';
  if (res.status === 403 || res.status === 429) {
    const said = await res.text().catch(() => '');
    if (/downloadQuotaExceeded/i.test(said)) return 'drive-limit';
    if (/<title>\s*Sorry|unusual traffic|automated queries/i.test(said)) return 'drive-network';
    if (res.status === 429 || /rateLimit|quota/i.test(said)) return 'busy';
  }
  return 'refused';
}
