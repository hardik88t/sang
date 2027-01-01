import { Trouble, type Why } from './answer.ts';
import { Ledger } from './ledger.ts';
import { Loader } from './loader.ts';
import { patient } from './patient.ts';
import type { FilmDisk, Play, Rules, Saved, ShelfPorts, Sink } from './ports.ts';
import { isDone, isForGood, isStuck, type Row, spare, stale, stateOf, withName } from './row.ts';
import { total } from './runs.ts';

/** How often what is here gets written down. More is lost only when the browser is killed. */
const WRITE_MS = 2000;
const NEWS_MS = 250;
const TIDY_MS = 6 * 3600_000;
/** What gets cleared at once when this device is full, so that it isn't full again right away. */
const PLENTY = 1024 ** 3;
/** Downloads that can't go on let the next one go, and try again after this. The rest wait for a tap. */
const AGAIN_MS: Partial<Record<Why, number>> = {
  network: 10 * 60_000,
  limited: 10 * 60_000,
  full: 10 * 60_000,
  disk: 10 * 60_000,
  // Google answers so when a film was fetched a lot today.
  refused: 3600_000,
};
/** A site may be down while the others aren't. */
const DOWN_MS = 2 * 60_000;

/** A film that's being loaded, or read. */
interface Open {
  id: string;
  loader: Loader;
  disk: FilmDisk;
  url: string | null;
  players: Set<string>;
  reads: number;
  /** Since when its site can't be reached. */
  down: number | null;
  /** Told of everything that happens to it. */
  heard: Set<() => void>;
  write: (() => void) | null;
}

/**
 * The films on this device, and the only one that adds to them or takes from them. What plays comes first. Then come
 * the downloads, one after another.
 */
export class Shelf<Film> {
  readonly #ports: ShelfPorts<Film>;
  readonly #rows: Ledger<Film>;
  readonly #disk: (folder: string) => FilmDisk;
  readonly #open = new Map<string, Open>();
  /** Downloads that wait before they try again. */
  readonly #resting = new Map<string, () => void>();
  #rules: Rules = { tidy: true, sparing: false };
  #news: (() => void) | null = null;
  /** Of the last download that was added. */
  #order: number;
  #stopTidying: () => void = () => {};

  private constructor(ports: ShelfPorts<Film>, rows: readonly Row<Film>[]) {
    this.#ports = ports;
    this.#disk = (folder) => patient(ports.disk(folder), ports.timers);
    this.#rows = new Ledger(ports.rows, rows, async (id) => {
      if (this.#open.has(id)) await this.#disk(id).flush();
    });
    this.#order = Math.max(0, ...rows.map((row) => row.queued ?? 0));
  }

  static async open<Film>(ports: ShelfPorts<Film>, rules: Rules): Promise<Shelf<Film>> {
    const rows = await ports.rows.all();
    await ports.clear(rows.map((row) => row.id));
    const shelf = new Shelf(ports, rows);
    await shelf.rule(rules);
    return shelf;
  }

  get films(): Saved<Film>[] {
    return this.#rows.all.map((row) => {
      const open = this.#open.get(row.id);
      const { key, version, film, why, size, have, used, kept, who } = row;
      return {
        ...{ key, version, film, why, size, have, used, kept, who },
        state: stateOf(row, open !== undefined),
        speed: open?.loader.speed ?? 0,
        tight: open?.loader.tight ?? false,
        playing: Boolean(open?.players.size),
      };
    });
  }

  // ---------- For the player ----------

  /**
   * Someone starts this film. Null once it can play from here, or why it can't. It comes whole while it plays,
   * unless it was paused.
   */
  async play(player: string, { key, version, film, url, room, who }: Play<Film>): Promise<Why | null> {
    let row = this.#rows.find(key) ?? this.#add(key);
    if (row.version !== null && row.version !== version) row = await this.#again(row);
    const { why } = row;
    const used = this.#ports.timers.now();
    const known = this.#ports.join(row.film, film);
    row = this.#set(row, { version, film: known, room, used, who: withName(row.who, who), why: null });
    this.#ports.known(row);
    const open = this.#take(row);
    open.players.add(player);
    open.url = url;
    const { loader } = open;
    if (why) loader.poke();
    this.#turn();
    while (!total(loader.known.have)) {
      if (isStuck(loader.why)) return loader.why;
      if (this.#open.get(row.id) !== open) return 'gone';
      await new Promise<void>((resolve) => {
        open.heard.add(resolve);
      });
      open.heard.clear();
    }
    return null;
  }

  leave(player: string) {
    for (const open of this.#open.values()) {
      if (!open.players.delete(player)) continue;
      const row = this.#rows.get(open.id);
      if (row) this.#set(row, { used: this.#ports.timers.now() });
    }
    this.#turn();
  }

  /** The bytes from `from` up to `to`, as they come. */
  async read(film: { key: string; version: string }, from: number, to: number, sink: Sink, signal: AbortSignal) {
    const row = this.#rows.find(film.key);
    if (row?.version !== film.version) return sink.pass(from);
    const open = this.#take(row);
    open.reads++;
    try {
      const reading = open.loader.read(from, to, sink, signal);
      this.#turn();
      await reading;
    } finally {
      open.reads--;
      this.#turn();
    }
  }

  // ---------- Downloads ----------

  /** Downloads a film, or keeps one that's here already. */
  keep(key: string, { film = null, room = null, who }: { film?: Film | null; room?: string | null; who: string }) {
    const row = this.#rows.find(key) ?? this.#add(key);
    this.#rest(row.id, null);
    const kept = this.#set(row, {
      ...{ kept: true, paused: false, why: null, used: this.#ports.timers.now(), who: withName(row.who, who) },
      film: film === null ? row.film : this.#ports.join(row.film, film),
      room: room ?? row.room,
      queued: isDone(row) ? null : (row.queued ?? ++this.#order),
    });
    if (isDone(kept)) this.#ports.known(kept);
    this.#open.get(row.id)?.loader.poke();
    this.#turn();
  }

  /** It stays as far as it is, and the next one goes. */
  pause = (key: string) => this.#pause(key, true);
  /** On from there, as it was: one that's only watched doesn't become a download. */
  resume = (key: string) => this.#pause(key, false);
  #pause(key: string, paused: boolean) {
    const row = this.#rows.find(key);
    if (row && !isDone(row)) this.#set(row, { paused });
    this.#turn();
  }

  /** It goes when nobody else on this device has it. */
  async remove(key: string, who: string): Promise<void> {
    const row = this.#rows.find(key);
    if (!row) return;
    const others = row.who.filter((name) => name !== who);
    if (others.length) {
      const film = row.film && this.#ports.without(row.film, who);
      // What was here for them alone goes too.
      this.#ports.known(this.#set(row, { who: others, film }));
    } else await this.#delete(row);
    this.#turn();
  }

  async rule(rules: Rules): Promise<void> {
    this.#rules = rules;
    await this.#tidy();
    this.#turn();
  }

  /** The connection or the space may be back, or someone is looking. */
  poke() {
    for (const id of [...this.#resting.keys()]) this.#rest(id, null);
    for (const { loader } of this.#open.values()) if (loader.why || loader.tight) loader.poke();
    this.#turn();
  }

  /** Writes down what's here, and stops. */
  async close(): Promise<void> {
    this.#stopTidying();
    await Promise.all([...this.#open.values()].map((open) => this.#leave(open)));
  }

  // ---------- Inside ----------

  #add(key: string, from: Partial<Row<Film>> = {}): Row<Film> {
    return this.#set(
      {
        ...{ id: this.#ports.newId(), key, version: null, film: null, size: null, etag: null, site: null, have: [] },
        ...{ loose: false, used: this.#ports.timers.now(), kept: false, queued: null, paused: false },
        ...{ why: null, room: null, who: [] },
      },
      from,
    );
  }
  #set(row: Row<Film>, change: Partial<Row<Film>>): Row<Film> {
    this.#tell();
    return this.#rows.set(row, change);
  }

  /** Nothing but its name, and what people asked for, is left of it. */
  async #again(row: Row<Film>, change: Partial<Row<Film>> = {}): Promise<Row<Film>> {
    const { key, film, used, kept, queued, paused, room, who, loose } = row;
    await this.#delete(row);
    const order = queued ?? (kept ? ++this.#order : null);
    return this.#add(key, { film, used, kept, queued: order, paused, room, who, loose, ...change });
  }

  async #delete({ id }: Row<Film>): Promise<void> {
    // First the row: a folder without one is cleared at the next start, a row without its files would tell a lie.
    const written = this.#rows.delete(id);
    this.#rest(id, null);
    this.#tell();
    const open = this.#open.get(id);
    if (open) await this.#leave(open);
    await written;
    // One that hangs goes at the next start.
    await this.#disk(id)
      .remove()
      .catch(() => {});
  }

  /** The one that loads this film, which starts when there's none. */
  #take(row: Row<Film>): Open {
    const found = this.#open.get(row.id);
    if (found) return found;
    const disk = this.#disk(row.id);
    const { size, etag, site, have } = row;
    const loader = new Loader(
      { size, etag, site, have },
      {
        timers: this.#ports.timers,
        disk,
        address: (stale) => this.#address(open, stale),
        get: async (...asked) => {
          const answer = await this.#ports.get(...asked);
          const isLoose = this.#rows.get(row.id)?.loose;
          return isLoose ? { ...answer, header: (name) => (name === 'etag' ? null : answer.header(name)) } : answer;
        },
        makeRoom: () => this.#makeRoom(row.id),
        changed: () => this.#changed(open),
      },
    );
    const open: Open = {
      ...{ id: row.id, loader, disk, url: null, players: new Set<string>(), reads: 0, down: null },
      ...{ heard: new Set<() => void>(), write: null },
    };
    this.#open.set(row.id, open);
    return open;
  }

  /** Stops loading it. What's here stays, and is written down. */
  async #leave(open: Open): Promise<void> {
    this.#open.delete(open.id);
    open.loader.close();
    this.#hear(open);
    open.write?.();
    try {
      await open.disk.flush();
      await this.#rows.write(open.id);
      // Someone may have started it again meanwhile.
      if (!this.#open.has(open.id)) await open.disk.close();
    } catch {
      // Its disk hangs. What isn't written down is fetched again.
    }
  }

  async #address(open: Open, stale: string | null): Promise<string> {
    if (open.url && open.url !== stale) return open.url;
    const row = this.#rows.get(open.id);
    if (!row) throw new Trouble('gone');
    if (row.version !== null) open.url = await this.#ports.address(row);
    else {
      const { version, film, url } = await this.#ports.open(row.key, row.room);
      this.#ports.known(this.#set(row, { version, film: this.#ports.join(row.film, film) }));
      open.url = url;
    }
    return open.url;
  }

  /** What plays, then the first download that can go on. Everything else stops. */
  #turn() {
    const isUsed = (open: Open) => open.players.size + open.reads > 0;
    const isBusy = [...this.#open.values()].some(
      (open) => isUsed(open) && !open.loader.done && !isStuck(open.loader.why),
    );
    const next = isBusy || this.#rules.sparing ? null : this.#next();
    for (const open of this.#open.values()) if (!isUsed(open) && open.id !== next?.id) void this.#leave(open);
    if (next) this.#take(next);
    for (const open of this.#open.values()) {
      const isAhead = this.#rows.get(open.id)?.paused || this.#rules.sparing;
      open.loader.start(isAhead ? 'ahead' : 'whole', isUsed(open));
    }
    this.#tell();
  }

  #next(): Row<Film> | null {
    const waiting = this.#rows.all.filter(
      ({ id, queued, paused, why }) => queued !== null && !paused && !this.#resting.has(id) && !isForGood(why),
    );
    return waiting.sort((a, b) => (a.queued ?? 0) - (b.queued ?? 0))[0] ?? null;
  }

  #changed(open: Open) {
    const row = this.#rows.get(open.id);
    if (!row || this.#open.get(open.id) !== open) return;
    const { known, why, done } = open.loader;
    const { timers } = this.#ports;
    open.down = why === 'network' ? (open.down ?? timers.now()) : null;
    this.#rows.note(row.id, { ...known, why, ...(done && { queued: null, paused: false }) });
    this.#hear(open);
    open.write ??= timers.after(WRITE_MS, () => {
      open.write = null;
      void this.#rows.write(open.id);
    });
    if (why === 'changed') void this.#startOver(open);
    else if (!open.players.size && (isStuck(why) || (open.down ?? Number.POSITIVE_INFINITY) < timers.now() - DOWN_MS))
      this.#rest(open.id, why && (AGAIN_MS[why] ?? null));
    if (done) this.#ports.known(this.#rows.get(open.id) ?? row);
    if (done || isStuck(why)) this.#turn();
    else this.#tell();
  }

  #hear(open: Open) {
    for (const hear of open.heard) hear();
  }

  /** The file behind it is another one now, so what's here is of no use. Whoever plays it has to open it again. */
  async #startOver({ id }: Open): Promise<void> {
    const row = this.#rows.get(id);
    if (!row) return;
    // The next answer with another tag is that of a site whose tags say nothing.
    await this.#again(row, { why: 'changed', loose: true });
    this.#turn();
  }

  /** Lets the next one go for so long. Null: not any more. */
  #rest(id: string, ms: number | null) {
    this.#resting.get(id)?.();
    this.#resting.delete(id);
    if (ms === null) return;
    const cancel = this.#ports.timers.after(ms, () => {
      this.#resting.delete(id);
      this.#turn();
    });
    this.#resting.set(id, cancel);
    this.#turn();
  }

  async #makeRoom(id: string): Promise<boolean> {
    let freed = 0;
    for (const row of spare(this.#rows.all)) {
      if (freed >= PLENTY) break;
      if (row.id === id || this.#open.has(row.id) || !total(row.have)) continue;
      freed += total(row.have);
      await this.#delete(row);
    }
    return freed > 0;
  }

  /** Now, and again as long as Sang stays open. */
  async #tidy(): Promise<void> {
    const { timers } = this.#ports;
    this.#stopTidying();
    this.#stopTidying = timers.after(TIDY_MS, () => void this.#tidy());
    if (!this.#rules.tidy) return;
    for (const row of stale(this.#rows.all, timers.now())) if (!this.#open.has(row.id)) await this.#delete(row);
  }

  #tell() {
    this.#news ??= this.#ports.timers.after(NEWS_MS, () => {
      this.#news = null;
      this.#ports.news(this.films);
    });
  }
}
