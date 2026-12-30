// What a message holds besides its words: moments of the film to tap, and a video link.
import { t } from '@sang/words';

export interface Piece {
  /** Where in the message it begins. */
  from: number;
  text: string;
  /** The moment it stands for. */
  seconds?: number;
}

const CLOCK = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;

/** "at 1:23 look" is "at ", the moment 1:23, " look". */
export function pieces(text: string): Piece[] {
  const found: Piece[] = [];
  let done = 0;
  const plain = (to: number) => {
    if (to > done) found.push({ from: done, text: text.slice(done, to) });
  };
  for (const { 0: clock, index } of text.matchAll(CLOCK)) {
    const seconds = secondsOf(clock);
    if (seconds === null) continue;
    plain(index);
    found.push({ from: index, text: clock, seconds });
    done = index + clock.length;
  }
  plain(text.length);
  return found;
}

function secondsOf(clock: string): number | null {
  const [s = 0, m = 0, h = 0] = clock.split(':').map(Number).reverse();
  if (s > 59 || (clock.split(':').length === 3 && m > 59)) return null;
  return h * 3600 + m * 60 + s;
}

/** The first link in it, if it's one Sang can play. */
export function videoLink(text: string): string | null {
  const link = /https?:\/\/[^\s"'<>]+/i.exec(text)?.[0];
  if (!link) return null;
  try {
    const { hostname, pathname } = new URL(link);
    const site = /(^|\.)(youtube\.com|youtu\.be|drive\.google\.com)$/i.test(hostname);
    return site || /\.(mp4|webm|mkv|m3u8)$/i.test(pathname) ? link : null;
  } catch {
    return null;
  }
}

/** A line that begins with "." alone is this moment of the film. */
export const isMoment = (text: string) => /^\.(\s|$)/.test(text);

export const typingText = (names: readonly string[]) =>
  names.length > 2
    ? t('Several people are typing…')
    : names.length
      ? names.length > 1
        ? t('{first} and {second} are typing…', { first: names[0] ?? '', second: names[1] ?? '' })
        : t('{name} is typing…', { name: names[0] ?? '' })
      : '';
