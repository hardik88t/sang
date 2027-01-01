// The films a browser keeps. The work is done in a worker, for all tabs together (worker/main.ts). This is what a page
// says to it, and what it hears back.
import type { Rules } from '@sang/device-films';
import { createStore } from '@sang/kit';
import type { Keeper, KeepRules, Playing, SavedFilm, ToPlay } from './keeper.ts';
import { controlled } from './shell.ts';
import { CHANNEL, filmPath, type Order, type Post, pageLock, type ReadAsk } from './wire.ts';

const wait = <T>(ms: number, then: T) => new Promise<T>((resolve) => setTimeout(() => resolve(then), ms));

/** Only Chrome on phones says what kind of connection it is. Elsewhere it counts as Wi-Fi. */
interface Connection extends EventTarget {
  type?: string;
}
const connection = () => (navigator as { connection?: Connection }).connection;
const rulesNow = ({ tidy, wifiOnly }: KeepRules): Rules => ({
  tidy,
  sparing: wifiOnly && connection()?.type === 'cellular',
});

/** `broken`: called when it turns out that this browser can't after all. */
export function browserKeeper(first: KeepRules, broken: () => void): Keeper {
  const films = createStore<readonly SavedFilm[] | null>(null);
  const page = crypto.randomUUID();
  const channel = new BroadcastChannel(CHANNEL);
  /** The worker that does the work, once it's known. Told to it alone, orders arrive once and one after another. */
  let owner: string | null = null;
  /** Orders without an answer. Said again when another worker takes over. */
  const waiting = new Map<string, { order: Order; done: (out: unknown) => void }>();
  /** What plays here. A new worker knows nothing of it. */
  const playing = new Map<string, Order>();
  let worker: Worker | null = null;
  let isBroken = false;
  let rules = first;
  let n = 0;

  const say = (id: string, order: Order) => {
    if (owner) channel.postMessage({ id, page, to: owner, order } satisfies Post);
  };
  function order(what: Order): Promise<unknown> {
    start();
    const id = `${page} ${n++}`;
    return new Promise((done) => {
      waiting.set(id, { order: what, done });
      say(id, what);
    });
  }

  const tellRules = () => void order({ do: 'rule', rules: rulesNow(rules) });

  function start() {
    if (worker) return;
    // Held until this page is gone, which is how the worker hears of it.
    void navigator.locks.request(pageLock(page), () => new Promise(() => {}));
    channel.onmessage = ({ data }: MessageEvent<Post>) => {
      if ('news' in data) films.set(data.news);
      if ('re' in data) {
        waiting.get(data.re)?.done(data.out);
        waiting.delete(data.re);
      }
      if ('broken' in data) {
        isBroken = true;
        broken();
        films.set([]);
        for (const { done } of waiting.values()) done('network');
        waiting.clear();
      }
      if ('owner' in data && data.owner !== owner) {
        owner = data.owner;
        for (const what of playing.values()) if (![...waiting.values()].some((one) => one.order === what)) order(what);
        for (const [id, { order: what }] of waiting) say(id, what);
      }
    };
    worker = new Worker(new URL('./worker/main.ts', import.meta.url), { type: 'module', name: 'films' });
    worker.postMessage({ rules: rulesNow(rules) });
    connection()?.addEventListener('change', tellRules);
    navigator.serviceWorker.addEventListener('message', ({ data, ports }: MessageEvent<ReadAsk | null>) => {
      if (data && 'read' in data) worker?.postMessage(data, [...ports]);
    });
    navigator.serviceWorker.startMessages();
    channel.postMessage({ hello: page } satisfies Post);
  }

  return {
    films,
    start,
    async play({ key, version, film, url, room, who }: ToPlay, ms: number): Promise<Playing | null> {
      if (isBroken) return null;
      const player = `${page} ${n++}`;
      const what: Order = { do: 'play', player, play: { key, version, film, url, room, who } };
      const leave = () => {
        if (playing.delete(player)) void order({ do: 'leave', player });
      };
      const late = wait(ms, 'network');
      if (!(await Promise.race([controlled(), late.then(() => false)]))) return null;
      playing.set(player, what);
      const why = await Promise.race([order(what), late]);
      if (why === null) return { url: filmPath(key, version, room), leave };
      // Nothing is fetched twice: from here on the player asks the film's site itself.
      leave();
      return null;
    },
    keep: (film) => void order({ do: 'keep', ...film }),
    pause: (key) => void order({ do: 'pause', key }),
    resume: (key) => void order({ do: 'resume', key }),
    remove: async (key, who) => void (await order({ do: 'remove', key, who })),
    toFile: async (key, name) => (await import('./toFile.ts')).toFile(key, name),
    // What a browser says of its space is made up: Chrome always finds 10 GB more.
    free: async () => null,
    rule(to) {
      rules = to;
      if (worker) tellRules();
    },
    poke: () => void (worker && order({ do: 'poke' })),
  };
}
