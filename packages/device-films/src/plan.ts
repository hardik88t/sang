import { gapFrom, type Run, type Runs, reach } from './runs.ts';

/** One for the film, and one more when the player reads in two places at once, as with sound far from its picture. */
const MOST = 2;
/** Someone who reads, and has less than this left to read, soon waits too. */
const LOW = 1024 * 1024;

export interface Loading {
  /** The next byte it brings. */
  at: number;
  to: number;
}

export interface Needs {
  have: Runs;
  size: number;
  /** Where the player reads and what it waits for, the newest first. It can read in more than one place. */
  readers: readonly { at: number; waits: boolean }[];
  /** Where it plays. */
  playAt: number;
  /** How far beyond that the film comes. Infinite: all of it, also what was skipped. */
  ahead: number;
  /** Bytes that arrive so soon that asking again would take longer. */
  soon: number;
}

export interface Plan<L> {
  stop: L[];
  ask: Run[];
}

/**
 * What to stop and what to ask for. What the player waits for goes first and alone. After that the film comes from
 * where it plays to its end, and then what was skipped at its start.
 */
export function plan<L extends Loading>(loading: readonly L[], needs: Needs): Plan<L> {
  return needs.readers.some(({ waits }) => waits) ? feed(loading, needs) : goOn(loading, needs);
}

const brings = ({ at, to }: Loading, place: number, soon: number) => at <= place && place < Math.min(to, at + soon);

function feed<L extends Loading>(loading: readonly L[], { have, size, readers, soon }: Needs): Plan<L> {
  const places = readers.map(({ at, waits }) => ({ at, waits, next: reach(have, at) }));
  const useful = loading.filter((one) =>
    places.some(({ at, waits, next }) => (waits || next - at < LOW) && brings(one, next, soon)),
  );
  const ask: Run[] = [];
  for (const { at, waits } of places) {
    const gap = waits && gapFrom(have, at, size);
    if (!gap || useful.length + ask.length >= MOST) continue;
    const comes = [...useful, ...ask.map(([at, to]) => ({ at, to }))].some((one) => brings(one, gap[0], soon));
    if (!comes) ask.push(gap);
  }
  return { stop: loading.filter((one) => !useful.includes(one)), ask };
}

/** Nobody waits: what is on its way goes on, but only one of them. */
function goOn<L extends Loading>(loading: readonly L[], { have, size, playAt, ahead }: Needs): Plan<L> {
  const [first, ...others] = loading;
  if (first) return { stop: first.at >= playAt + ahead ? [...loading] : others, ask: [] };
  const next = gapFrom(have, playAt, size) ?? (Number.isFinite(ahead) ? null : gapFrom(have, 0, size));
  // Once stopped it waits until half of that has played, so that it's a few long requests and not many short ones.
  return { stop: [], ask: next && next[0] < playAt + ahead / 2 ? [next] : [] };
}
