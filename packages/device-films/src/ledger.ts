import type { Row } from './row.ts';

export interface RowStore<Film> {
  all(): Promise<Row<Film>[]>;
  put(row: Row<Film>): Promise<void>;
  remove(id: string): Promise<void>;
}

/** The films by name, and what's written down about them. One write at a time, so an older one never comes last. */
export class Ledger<Film> {
  readonly #store: RowStore<Film>;
  /** Puts the film's bytes where they're safe. A row that says they're here comes after that. */
  readonly #flush: (id: string) => Promise<void>;
  readonly #rows: Map<string, Row<Film>>;
  readonly #dirty = new Set<string>();
  #writing: Promise<void> | null = null;

  constructor(store: RowStore<Film>, rows: readonly Row<Film>[], flush: (id: string) => Promise<void>) {
    this.#store = store;
    this.#flush = flush;
    this.#rows = new Map(rows.map((row) => [row.id, row]));
  }

  get all(): Row<Film>[] {
    return [...this.#rows.values()];
  }
  get = (id: string): Row<Film> | undefined => this.#rows.get(id);
  find = (key: string): Row<Film> | undefined => this.all.find((row) => row.key === key);

  add(row: Row<Film>): Row<Film> {
    this.#rows.set(row.id, row);
    void this.write(row.id);
    return row;
  }
  /** Changes it here. `write` puts it down, so that not every few bytes are. */
  note(id: string, change: Partial<Row<Film>>) {
    const row = this.#rows.get(id);
    if (row) this.#rows.set(id, { ...row, ...change });
  }
  set(row: Row<Film>, change: Partial<Row<Film>>): Row<Film> {
    return this.add({ ...(this.#rows.get(row.id) ?? row), ...change });
  }
  delete(id: string): Promise<void> {
    this.#rows.delete(id);
    return this.write(id);
  }

  /** Resolves once the film's row is as it is now, or later. */
  async write(id: string): Promise<void> {
    this.#dirty.add(id);
    this.#writing ??= this.#work().finally(() => {
      this.#writing = null;
    });
    await this.#writing;
  }
  async #work(): Promise<void> {
    // So that changes made together are one write.
    await null;
    for (const id of this.#dirty) {
      this.#dirty.delete(id);
      const row = this.#rows.get(id);
      try {
        if (row) await this.#flush(id);
        if (row && this.#rows.has(id)) await this.#store.put(row);
        else await this.#store.remove(id);
      } catch {
        // A full device refuses this too. What isn't written down is fetched again, so nothing is lost.
      }
    }
  }
}
