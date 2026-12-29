import {
  type FilmDisk,
  type Found,
  isDone,
  PIECE,
  type Play,
  type Row,
  type Saved,
  Shelf,
  Trouble,
} from '../src/index.ts';
import { byteAt, Clock, forever, World } from './world.ts';

interface Site extends World {
  version: string;
}

/** A device with its rows and folders, and films on the internet. Turning it off and on again keeps what's written. */
export class Device {
  readonly timers = new Clock();
  readonly sites = new Map<string, Site>();
  readonly rows = new Map<string, Row<string>>();
  readonly folders = new Map<string, { world: World; open: boolean }>();
  space = Number.POSITIVE_INFINITY;
  news: readonly Saved<string>[] = [];
  told = 0;
  opened: string[] = [];
  readonly knew = new Set<string>();
  /** Films whose sound tracks could come: they were downloaded, and are whole. */
  readonly whole = new Set<string>();
  /** A row said that bytes are here which weren't. */
  lied = false;
  shelf!: Shelf<string>;
  /** Which film a folder is of, by the row that had it last. */
  readonly #keys = new Map<string, string>();
  #id = 0;

  film(key: string, size: number, version = 'v1'): Site {
    const site: Site = Object.assign(new World(size, this.timers), { version });
    site.addresses = [`https://films.test/${key}`];
    this.sites.set(key, site);
    return site;
  }
  site(key: string): Site {
    const site = this.sites.get(key);
    if (!site) throw new Trouble('gone');
    return site;
  }

  async on(rules = { tidy: true, sparing: false }) {
    const { timers } = this;
    this.shelf = await Shelf.open<string>(
      {
        timers,
        newId: () => `folder-${++this.#id}`,
        rows: {
          all: async () => [...this.rows.values()],
          put: async (row) => {
            this.lied ||= row.have.some(([from, to]) => !this.#has(row.id, from, to));
            this.rows.set(row.id, row);
            this.#keys.set(row.id, row.key);
          },
          remove: async (id) => void this.rows.delete(id),
        },
        disk: (folder) => this.#disk(folder),
        clear: async (but) => {
          for (const id of this.folders.keys()) if (!but.includes(id)) this.folders.delete(id);
        },
        open: async (key) => {
          this.opened.push(key);
          return this.found(key);
        },
        join: (before, now) => (before === null || before === now ? now : `${before}, ${now}`),
        without: (film, who) => film.replace(new RegExp(`(, )?${who}’s`, 'i'), ''),
        address: async (row) => {
          if (this.site(row.key).version !== row.version) throw new Trouble('changed');
          return this.site(row.key).addresses[0] ?? '';
        },
        get: (url, from, to, signal) => this.site(url.slice(url.lastIndexOf('/') + 1)).get(url, from, to, signal),
        known: (row) => {
          this.knew.add(row.key);
          if (row.kept && isDone(row)) this.whole.add(row.key);
        },
        news: (films) => {
          this.news = films;
          this.told++;
        },
      },
      rules,
    );
  }
  found(key: string): Found<string> {
    const { version, addresses } = this.site(key);
    return { version, film: `About ${key}`, url: addresses[0] ?? '' };
  }
  play = (player: string, key: string, more: Partial<Play<string>> = {}) =>
    this.shelf.play(player, { ...this.found(key), key, room: null, who: 'maya', ...more });

  /** Pulls the plug: nothing gets a chance to write anything down. */
  off() {
    const kept = new Map(this.rows);
    const { shelf } = this;
    void shelf.close();
    this.rows.clear();
    for (const [id, row] of kept) this.rows.set(id, row);
  }

  #has(folder: string, from: number, to: number): boolean {
    const files = this.folders.get(folder)?.world.files;
    for (let at = from; at < to; at += PIECE / 2)
      if (files?.get(Math.floor(at / PIECE))?.[at % PIECE] !== byteAt(at)) return false;
    return true;
  }
  get used(): number {
    return [...this.folders.values()].reduce((sum, { world }) => sum + world.used, 0);
  }
  #disk(id: string): FilmDisk {
    const folder = () => {
      const found = this.folders.get(id) ?? { world: new World(0, this.timers), open: false };
      found.world.fits = (bytes) => this.used + bytes <= this.space;
      this.folders.set(id, found);
      return found;
    };
    return {
      write: async (piece, ...given) => {
        folder().open = true;
        // It was whole before the plug was pulled, and the row didn't say so yet.
        if (!folder().world.whole.has(piece)) await folder().world.disk.write(piece, ...given);
      },
      read: (...given) => folder().world.disk.read(...given),
      finish: (piece) => folder().world.disk.finish(piece),
      drop: (piece) => folder().world.disk.drop(piece),
      flush: async () => {
        if (folder().world.hangs) await forever;
      },
      close: async () => {
        const found = this.folders.get(id);
        if (found) found.open = false;
      },
      remove: async () => void this.folders.delete(id),
    };
  }

  /** What a page shows of it. */
  see = (key: string) => this.shelf.films.find((film) => film.key === key);
  state = (key: string) => this.see(key)?.state;
  until = (is: () => boolean, ms = 600_000) => this.timers.pass(ms, is);
  pass = (ms: number) => this.timers.pass(ms, () => false);
}
