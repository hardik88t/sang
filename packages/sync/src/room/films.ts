// Which film is on: opening one, the queue moving on, the end, and a film from someone's device.

import {
  type Film,
  type Item,
  type OpenedFilm,
  QUEUE_MAX,
  type QueueCommand,
  type QueueItem,
  SHARED,
} from '@sang/protocol';
import type { Said } from '@sang/words';
import type { Ms, Secs } from '../timeline.ts';
import { endBoost, goTo, mark } from './play.ts';
import * as line from './queue.ts';
import { type Opening, position, type Step, type Watcher } from './state.ts';

/** Opening a film may take this long. */
const OPEN_MS = 30_000;
/** Past the film's end with nobody saying so. */
const END_MS = 4_000;
/** After the first device reached the end, the others have this long to get there too. */
const TOGETHER_MS = 1_000;
/** "It ended" from a device counts this near the end: a file can be shorter than the film. */
const NEAR_END_S = 5;

const many = (n: number, from?: string) => `${n} ${n === 1 ? 'video' : 'videos'}${from ? ` from ${from}` : ''}`;

export function putOn(d: Step, film: Film | null, { pos = 0, play = false }: { pos?: Secs; play?: boolean } = {}) {
  const { s } = d;
  d.keep();
  endBoost(d);
  s.turn += 1;
  s.film = film;
  s.length = film?.length || null;
  goTo(d, pos);
  s.playing = film !== null && play;
  s.hold = null;
  s.pausedFor = null;
}

function open(d: Step, what: Pick<Opening, 'item' | 'account' | 'how' | 'by'> & Partial<Opening>) {
  const { s, now } = d;
  s.opens += 1;
  s.opening = { pos: 0, play: true, queue: null, ...what, id: s.opens, since: now };
  d.open(s.opening);
}

/** Entries are numbered as they come: `q12` is the twelfth. */
const newItem = ({ s }: Step, item: Item, by: QueueItem['by']): QueueItem => {
  s.items += 1;
  return { id: `q${s.items}`, key: item.key, title: item.title || item.key, by };
};

/** The next in the queue, or the film stays at its end. */
function next(d: Step, by: Opening['by']) {
  const { s, now } = d;
  const item = s.queue.items[0];
  if (item) return open(d, { item, account: item.by.account, how: { from: 'queue', id: item.id }, by });
  if (!s.film) return;
  mark(d);
  s.line = { ...s.line, pos: s.length ?? s.line.pos, at: now };
  s.playing = false;
  s.over = true;
}

function ended(d: Step) {
  const { s } = d;
  s.endAt = null;
  if (s.over || s.opening) return; // what is being opened comes next
  endBoost(d);
  if (s.film?.until !== undefined) {
    s.playing = false;
    d.say('That’s as far as the copy goes. Paste a new link to the same film to carry on.');
    return;
  }
  next(d, null);
}

/** Everyone who watches has reached the end. */
export function endIfAllDone(d: Step) {
  if (d.s.endAt !== null && d.people.every((p) => p.seat.done || p.seat.skipped || !p.plays || !p.here)) ended(d);
}

/** This device played the film to its end. */
export function reachedEnd(d: Step, p: Watcher) {
  const { s, now } = d;
  if (!s.playing || (s.length && position(s, now) < s.length - NEAR_END_S)) return;
  p.seat.done = true;
  s.endAt ??= now + TOGETHER_MS;
  endIfAllDone(d);
}

/** When the film is over, whatever the devices say. */
function endsAt({ s }: Pick<Step, 's'>): Ms | null {
  if (s.endAt !== null || !s.line.running || !s.length) return s.endAt;
  return s.line.at + ((s.length - s.line.pos) / s.line.rate) * 1000 + END_MS;
}
/** When something about the film changes by itself. */
export const filmChanges = (d: Pick<Step, 's'>): Ms | null => (d.s.opening ? d.s.opening.since + OPEN_MS : endsAt(d));

export function filmTimers(d: Step) {
  const { opening } = d.s;
  if (opening && d.now - opening.since >= OPEN_MS) {
    openFailed(d, opening.id, `${opening.item.title || 'That video'} took too long to open.`);
  }
  if (!d.s.opening && (endsAt(d) ?? Number.POSITIVE_INFINITY) <= d.now) ended(d);
}

// ---- What the server answers ----

export function opened(d: Step, id: number, got: Extract<OpenedFilm, { ok: true }>) {
  const { s } = d;
  const o = s.opening;
  if (o?.id !== id) return; // something else was asked for since
  s.opening = null;
  const { ok: _, ...film } = got;
  const by = { account: o.account, name: o.by?.name ?? '' };
  const item = () => newItem(d, o.item, by);
  putOn(d, { ...film, key: o.item.key }, { pos: o.pos, play: o.play });
  const list = made(d, o.queue, by);
  const queue =
    o.how.from === 'new'
      ? line.startOver(s.queue, item(), list, o.how.since)
      : (line.goTo(s.queue, o.how.id) ?? line.between(s.queue, item())); // taken out while it opened
  s.queue = { ...queue, now: queue.now && { ...queue.now, title: got.title } };
  d.say(o.by ? `${o.by.name} put on ${got.title}` : `Next: ${got.title}`);
  const n = s.queue.items.filter((x) => list.items.includes(x)).length;
  if (n && o.by) d.say(`${o.by.name} queued ${many(n, list.name)}`);
}
/** A playlist's videos as entries of the queue. */
const made = (d: Step, queue: Opening['queue'], by: QueueItem['by']): line.Around => ({
  ...queue,
  earlier: queue?.earlier.map((x) => newItem(d, x, by)) ?? [],
  items: queue?.items.slice(0, QUEUE_MAX).map((x) => newItem(d, x, by)) ?? [],
});

export function openFailed(d: Step, id: number, why: Said) {
  const { s } = d;
  const o = s.opening;
  if (o?.id !== id) return;
  s.opening = null;
  if (o.by) return d.no(o.by.id, why);
  // The queue moved on by itself: this one goes, and the one after it is tried.
  if (o.how.from !== 'new') s.queue = line.remove(s.queue, o.how.id);
  d.say(`${o.item.title} didn’t open, so it was left out. ${why}`);
  next(d, null);
}

// ---- The queue ----

/** Why not, or nothing when it is done. */
export function changeQueue(d: Step, cmd: QueueCommand, p: Watcher): Said | undefined {
  const { s } = d;
  const by = { id: p.id, account: p.account, name: p.name };
  const own = { account: p.account, name: p.name };
  switch (cmd.do) {
    case 'put':
      open(d, {
        item: cmd.item,
        account: p.account,
        how: { from: 'new', since: s.items },
        by,
        pos: cmd.pos ?? 0,
        play: cmd.play !== false,
        queue: cmd.queue ?? null,
      });
      return undefined;
    case 'next':
      if (s.queue.items.length) next(d, by);
      return undefined;
    case 'jump': {
      const item = [...s.queue.items, ...s.queue.earlier].find((x) => x.id === cmd.item);
      if (!item) return 'That video isn’t in the queue any more.';
      open(d, { item, account: item.by.account, how: { from: 'queue', id: item.id }, by, pos: cmd.pos ?? 0 });
      return undefined;
    }
    case 'add': {
      const n = line.fits(s.queue, cmd.items.length);
      if (n <= 0) return `The queue is full (${QUEUE_MAX} videos at most).`;
      const items = cmd.items.slice(0, n).map((x) => newItem(d, x, own));
      s.queue = line.add(s.queue, items, cmd.first);
      const what = n === 1 && !cmd.name ? items[0]?.title : many(n, cmd.name);
      d.say(`${p.name} added ${what} to the queue`);
      if (s.over && !s.opening) next(d, null); // everyone sat at the end of the last one
      return n < cmd.items.length ? `Only ${many(n)} fit in the queue (${QUEUE_MAX} at most).` : undefined;
    }
    case 'around': {
      const list = { items: cmd.items, earlier: cmd.earlier, ...(cmd.name ? { name: cmd.name } : {}) };
      if (s.opening?.how.from === 'new') s.opening = { ...s.opening, queue: list };
      else s.queue = line.around(s.queue, made(d, list, own));
      return undefined;
    }
    case 'move':
      s.queue = line.move(s.queue, cmd.item, cmd.before);
      return undefined;
    case 'remove':
      s.queue = line.remove(s.queue, cmd.item);
      return undefined;
    case 'clear':
      if (s.queue.items.length) d.say(`${p.name} cleared the queue`);
      s.queue = line.clear(s.queue);
      return undefined;
    case 'share': {
      if (!p.plays) return 'This device plays no film, so it can’t share one.';
      const item = newItem(d, { key: SHARED + p.id, title: cmd.title || 'A video' }, own);
      s.opening = null;
      putOn(d, { key: item.key, title: item.title, kind: 'shared', host: p.id }, { play: true });
      s.queue = line.between(s.queue, item);
      d.say(`${p.name} is sharing ${item.title} from their device`);
      return undefined;
    }
    case 'unshare':
      if (s.film?.host !== p.id) return undefined;
      d.say(`${p.name} stopped sharing ${s.film.title}`);
      takeOff(d);
      return undefined;
  }
}

/** Nothing is on. */
export function takeOff(d: Step) {
  putOn(d, null);
  d.s.queue = { ...d.s.queue, now: null };
}
/** A film shared from a device goes with that device. */
export function unshare(d: Step, id: string) {
  if (d.s.film?.host === id) takeOff(d);
}

/** A film that was deleted: out of the queue, and if it was on, what's next comes on. */
export function leaveOut(d: Step, key: string, why: Said) {
  const { s } = d;
  s.queue = {
    ...s.queue,
    items: s.queue.items.filter((x) => x.key !== key),
    earlier: s.queue.earlier.filter((x) => x.key !== key),
  };
  if (s.film?.key !== key) return;
  d.say(`${s.film.title} stopped: ${why}`);
  takeOff(d);
  next(d, null);
}

/** What the server learned of a film. `until`: null when all of it is there now. */
export type FilmNews = Pick<Film, 'key' | 'version' | 'length'> & { until?: number | null };
/** What is known about a film has changed: a copy is ready, say. With another version, players load it anew. */
export function renew(d: Step, news: FilmNews) {
  const { s } = d;
  if (s.film?.key !== news.key || s.film.kind === 'shared') return;
  const { until, ...more } = news;
  const { until: before, ...rest } = s.film;
  const end = until === undefined ? before : until;
  const film: Film = { ...rest, ...more, ...(end ? { until: end } : {}) };
  const other = s.film.version !== film.version;
  s.film = film;
  if (film.length) s.length = film.length;
  if (!other) return;
  mark(d);
  goTo(d, s.line.pos);
}
