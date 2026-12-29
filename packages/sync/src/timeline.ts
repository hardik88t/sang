import type { Timeline } from '@sang/protocol';

export type Ms = number;
export type Secs = number;

export const within = (pos: Secs, length: Secs | null): Secs => Math.max(0, length ? Math.min(length, pos) : pos);

/** Where a film is at `now`. */
export function positionAt(line: Timeline, now: Ms, length: Secs | null = null): Secs {
  const moved = line.running ? (Math.max(0, now - line.at) / 1000) * line.rate : 0;
  return within(line.pos + moved, length);
}
