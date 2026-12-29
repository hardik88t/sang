// How long films stay, and which go when there's no room.

const HOUR = 60 * 60_000;
export const DAY = 24 * HOUR;
/** Someone who watched a moment ago may only have paused. */
const IN_USE_MS = 30 * 60_000;

export interface KeptFilm {
  id: string;
  /** What it takes, or was promised while it's being made. */
  size: number;
  /** Its owner is trusted by the admin. */
  trusted: boolean;
  /** The admin said it stays: never cleared to make room. */
  pinned: boolean;
  /** When its time is over. Null when it has none. */
  until: number | null;
  /** When it was finished. */
  since: number;
  usedAt: number;
  /** A job is working on it, or from it. */
  busy: boolean;
}

/** A day, or a week for people the admin trusts. */
export const staysUntil = (now: number, trusted: boolean): number => now + (trusted ? 7 : 1) * DAY;

/** Above this share even the films of trusted people go. */
const FULL = 0.8;
/** Up to where a film may fill the storage. */
export const mostFor = (limit: number, trusted: boolean): number => (trusted ? limit : limit * FULL);

const canGo = (f: KeptFilm, now: number) => !f.busy && now - f.usedAt >= IN_USE_MS;
export const isPast = (f: KeptFilm, now: number): boolean => f.until !== null && f.until <= now && canGo(f, now);

/**
 * Which films go so that `need` more bytes fit, in the order they go. Those whose
 * time is over always do. Then, above half full, the oldest of people the admin
 * doesn't trust, and above four fifths the oldest of anyone. When it can't fit even
 * so, only those whose time is over go: clearing the rest would be for nothing.
 * `trusted`: whose film it is for. One of anybody else never pushes out a trusted
 * person's, so all of theirs together fill four fifths at most.
 */
export function makeRoom(
  films: KeptFilm[],
  { limit, need, now, trusted }: { limit: number; need: number; now: number; trusted: boolean },
): { go: string[]; fits: boolean } {
  let used = films.reduce((n, f) => n + f.size, 0) + need;
  const past = films.filter((f) => isPast(f, now));
  used -= past.reduce((n, f) => n + f.size, 0);
  const go = past.map((f) => f.id);
  const gone = new Set(go);
  const oldest = films.filter((f) => !gone.has(f.id) && !f.pinned && canGo(f, now)).sort((a, b) => a.since - b.since);
  const clear = (above: number, which: (f: KeptFilm) => boolean) => {
    for (const f of oldest) {
      if (used <= above) return;
      if (gone.has(f.id) || !which(f)) continue;
      gone.add(f.id);
      go.push(f.id);
      used -= f.size;
    }
  };
  clear(limit * 0.5, (f) => !f.trusted);
  if (trusted) clear(limit * FULL, () => true);
  return used <= mostFor(limit, trusted) ? { go, fits: true } : { go: past.map((f) => f.id), fits: false };
}

export interface Counted extends KeptFilm {
  /** What it's the same as, going by its print. */
  print: string | null;
  failed: boolean;
  /** Whether it's in anyone's Library, or in a folder or zip someone follows. */
  wanted: boolean;
}
export interface Goes {
  past: string[];
  failed: string[];
  /** Films that are there twice. `same`: the one that stays, for whoever has this one. */
  twice: { id: string; same: string }[];
  unwanted: string[];
}

/** What "Clean up now" would delete, and why. Each film in one group only, the first that fits. */
export function cleanUp(films: Counted[], now: number): Goes {
  const out: Goes = { past: [], failed: [], twice: [], unwanted: [] };
  const first = new Map<string, string>();
  const byAge = [...films].sort((a, b) => a.since - b.since);
  // The one that stays of two alike is the pinned one, else the oldest whose time isn't over.
  for (const f of [...byAge.filter((x) => x.pinned), ...byAge])
    if (f.print && !f.failed && !isPast(f, now) && !first.has(f.print)) first.set(f.print, f.id);
  for (const f of byAge) {
    if (f.busy) continue;
    const same = f.print ? first.get(f.print) : undefined;
    if (isPast(f, now)) out.past.push(f.id);
    else if (f.failed) out.failed.push(f.id);
    else if (f.pinned || !canGo(f, now)) continue;
    else if (same && same !== f.id) out.twice.push({ id: f.id, same });
    else if (!f.wanted && now - f.since > HOUR) out.unwanted.push(f.id);
  }
  return out;
}
