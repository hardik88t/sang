// Who the room waits for. A film moves only once every device that plays it is ready, but nobody is waited
// for without end: a device has to say so again every few seconds, and one that says nothing may be gone.
import type { Waiting } from '@sang/protocol';
import type { Ms } from '../timeline.ts';
import { type State, type Step, type Watcher, watching } from './state.ts';

export const TIMES = {
  /** A device that hasn't said how it is doing with a new cue is waited for this long. */
  unknown: 10_000,
  /** One that said it isn't ready says so again every 5 s. */
  stillNotReady: 9_000,
  /** Someone who comes in while the film runs has this long to load before the room waits for them. */
  late: 12_000,
};
/** `just`: this long after it got ready its line is still full of film. */
const LEAD = { least: 80, most: 800, spare: 60, unknown: 190, just: 5_000 };

const saidNow = (s: State, p: Watcher) => (p.seat.said?.cue === s.cue ? p.seat.said : null);

/** This film doesn't play on their device. */
export const cannot = (s: State, p: Watcher): boolean => {
  const said = saidNow(s, p);
  return said !== null && !said.ready && said.why === 'no';
};

/** Until when the room waits for this device. null: it doesn't. */
function until(s: State, p: Watcher): Ms | null {
  if (!s.film || !p.plays || !p.here || p.seat.skipped) return null;
  const said = saidNow(s, p);
  if (said?.ready || said?.why === 'no') return null;
  // Nothing said about this cue yet: that isn't "ready", but it isn't waited for without end.
  return said ? said.at + TIMES.stillNotReady : Math.max(s.cueAt, p.seat.joined) + TIMES.unknown;
}

export const holdsUp = ({ s, now, people }: Pick<Step, 's' | 'now' | 'people'>): Watcher[] =>
  people.filter((p) => {
    const at = until(s, p);
    return at !== null && now < at && now >= (p.seat.lateUntil ?? 0);
  });

export const waiting = (d: Pick<Step, 's' | 'now' | 'people'>): Waiting[] =>
  holdsUp(d).map((p) => {
    const said = saidNow(d.s, p);
    return {
      id: p.id,
      name: p.name,
      why: said?.why ?? 'load',
      ...(said?.pct === undefined ? {} : { pct: said.pct }),
    };
  });

/** When the list above changes by itself, counted from the last time anyone looked. */
export function waitingChanges({ s, people }: Pick<Step, 's' | 'people'>): Ms[] {
  const now = s.lookedAt;
  return people.flatMap((p) => {
    const end = until(s, p);
    if (end === null || end <= now) return []; // not waited for, or dealt with
    const from = p.seat.lateUntil ?? 0;
    return from <= now ? [end] : from < end ? [from] : [];
  });
}

/** Everyone here tried, and none can play it: it doesn't run on for nobody. */
export function nobodyCan({ s, people }: Pick<Step, 's' | 'people'>): boolean {
  const here = watching(people);
  return here.length > 0 && here.every((p) => cannot(s, p));
}

/** A start reaches everyone before it happens, by as much as the slowest of them is away and takes to start. */
export function lead({ people, now }: Pick<Step, 'people' | 'now'>): Ms {
  const here = watching(people);
  const alone = here.length < 2;
  const ahead = ({ seat: { rtt, starts, said } }: Watcher) => {
    const usual = rtt === null ? (alone ? 0 : LEAD.unknown) : rtt / 2;
    const away = said && now - said.at < LEAD.just ? Math.max(usual, said.away ?? 0) : usual;
    return away + (alone ? 0 : LEAD.spare) + (starts ?? 0);
  };
  return Math.min(LEAD.most, Math.round(Math.max(alone ? 0 : LEAD.least, ...here.map(ahead))));
}
