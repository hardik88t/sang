// What a message holds besides its words: moments of the film to tap, and a video link.

export interface Piece { text: string; /** The moment it stands for, in seconds. */ at?: number }

const CLOCK = /(\b\d{1,2}:\d{2}(?::\d{2})?\b)/;

/** "at 1:23 look" is "at ", the moment 1:23, " look". */
export function pieces(text: string): Piece[] {
  return text.split(CLOCK).flatMap((part, i) => {
    if (!part) return [];
    if (i % 2 === 0) return [{ text: part }];
    const at = secondsOf(part);
    return [at === null ? { text: part } : { text: part, at }];
  });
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
  (names.length > 2 ? 'Several people are typing…' : names.length ? `${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} typing…` : '');
