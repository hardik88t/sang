/// <reference lib="webworker" />
// Saves films on this device, for every tab that has Sang open. Each tab starts one of these, and the one that gets the
// lock does the work. When its tab closes, the next one goes on where it was.
import { isDone, type Rules, Shelf } from '@sang/device-films';
import { realTimers } from '@sang/kit';
import { keepExtras } from '../extras.ts';
import { addressOf, openFilm } from '../sites.ts';
import {
  CHANNEL,
  joined,
  type KnownFilm,
  type Order,
  OWNER,
  type Post,
  pageLock,
  type ReadAsk,
  without,
} from '../wire.ts';
import { get } from './fetch.ts';
import { clear, diskOf } from './folders.ts';
import { serve } from './reads.ts';
import { rows } from './rows.ts';

declare const self: DedicatedWorkerGlobalScope;

const channel = new BroadcastChannel(CHANNEL);
const post = (message: Post) => channel.postMessage(message);
const me = crypto.randomUUID();

let last: Rules | null = null;
let ruled: () => void = () => {};
/** The page says them first thing. */
const hasRules = new Promise<void>((resolve) => {
  ruled = resolve;
});
let shelf: Shelf<KnownFilm> | null = null;

/** Every tab's worker hears what people choose, since any of them may be next. */
function rule(to: Rules) {
  last = to;
  ruled();
}

self.onmessage = ({ data, ports: [port] }: MessageEvent<ReadAsk | { rules: Rules }>) => {
  if ('rules' in data) rule(data.rules);
  else if (port) serve(shelf, data.read, port);
};

const pages = new Set<string>();
const players = new Map<string, string>();
/** A page can go without a word: its lock is free then. */
function watch(page: string) {
  if (pages.has(page)) return;
  pages.add(page);
  void navigator.locks.request(pageLock(page), () => {
    pages.delete(page);
    for (const [player, of] of players)
      if (of === page) {
        players.delete(player);
        shelf?.leave(player);
      }
  });
}

async function obey(films: Shelf<KnownFilm>, page: string, order: Order): Promise<unknown> {
  switch (order.do) {
    case 'play':
      players.set(order.player, page);
      return films.play(order.player, order.play);
    case 'leave':
      players.delete(order.player);
      return films.leave(order.player);
    case 'keep':
      return films.keep(order.key, order);
    case 'pause':
      return films.pause(order.key);
    case 'resume':
      return films.resume(order.key);
    case 'remove':
      return films.remove(order.key, order.who);
    case 'rule':
      return films.rule(order.rules);
    case 'poke':
      return films.poke();
  }
}

function introduce(films: Shelf<KnownFilm>) {
  post({ owner: me });
  post({ news: films.films });
}

channel.onmessage = async ({ data }: MessageEvent<Post>) => {
  if ('hello' in data && shelf) introduce(shelf);
  if (!('order' in data)) return;
  if (data.order.do === 'rule') rule(data.order.rules);
  if (!shelf || data.to !== me) return;
  watch(data.page);
  const out = await obey(shelf, data.page, data.order).catch(() => 'network');
  post({ re: data.id, out: out ?? null });
};

void navigator.locks.request(OWNER, async () => {
  await hasRules;
  const opening = Shelf.open<KnownFilm>(
    {
      timers: realTimers,
      newId: () => crypto.randomUUID(),
      rows,
      disk: diskOf,
      clear,
      open: openFilm,
      join: joined,
      without,
      address: addressOf,
      get,
      known: (row) => void keepExtras(row, row.kept && isDone(row)),
      news: (news) => post({ news }),
    },
    last ?? { tidy: false, sparing: false },
  );
  try {
    shelf = await opening;
  } catch {
    return post({ broken: true });
  }
  introduce(shelf);
  // Until this tab closes.
  await new Promise(() => {});
});
