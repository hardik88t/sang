import type { Accepts } from '@sang/protocol';
import { roomAccepts } from '@sang/protocol';
import type { MakePart, RoomContext, RoomPart, RoomSummary } from './types.ts';

interface Entry {
  /** null: the room itself takes it. */
  part: RoomPart | null;
  schema: Accepts[string];
}

/** The parts of one room, and which of them takes which message. */
export class Parts {
  readonly list: readonly RoomPart[];
  readonly #accepts = new Map<string, Entry>();
  readonly #report: ((error: unknown, where: string) => void) | undefined;
  /** Asked for a time that had passed, right after being woken. */
  readonly #stuck = new Set<RoomPart>();

  constructor(
    makers: readonly MakePart[],
    context: (name: () => string) => RoomContext,
    report?: (error: unknown, where: string) => void,
  ) {
    this.#report = report;
    for (const [type, schema] of Object.entries(roomAccepts)) this.#accepts.set(type, { part: null, schema });
    this.list = makers.map((make) => {
      const made: { part?: RoomPart } = {};
      made.part = make(context(() => made.part?.name ?? ''));
      return made.part;
    });
    for (const part of this.list) {
      for (const [type, schema] of Object.entries(part.accepts)) {
        if (this.#accepts.has(type)) throw new Error(`Two parts take "${type}"`);
        this.#accepts.set(type, { part, schema });
      }
    }
  }

  taking = (type: string): Entry | undefined => this.#accepts.get(type);
  get(name: string): RoomPart {
    const part = this.list.find((p) => p.name === name);
    if (!part) throw new Error(`This room has no part "${name}"`);
    return part;
  }

  /** Runs something of a part's. One that fails must not take the room with it. */
  guard<T>(part: RoomPart, where: string, act: (part: RoomPart) => T): T | undefined {
    try {
      return act(part);
    } catch (error) {
      this.#report?.(error, `${part.name}.${where}`);
      return undefined;
    }
  }

  each(where: string, act: (part: RoomPart) => void) {
    for (const part of this.list) this.guard(part, where, act);
  }

  film(): RoomSummary['film'] {
    return this.list.map((part) => this.guard(part, 'film', (p) => p.film?.())).find((film) => film != null) ?? null;
  }

  broughtBy(film: string): string[] {
    return [...new Set(this.list.flatMap((part) => this.guard(part, 'broughtBy', (p) => p.broughtBy?.(film)) ?? []))];
  }

  #next(part: RoomPart): number | null {
    return this.guard(part, 'nextWake', (p) => p.nextWake?.() ?? null) ?? null;
  }

  wake(now: number) {
    this.#stuck.clear();
    for (const part of this.list) {
      if ((this.#next(part) ?? Number.POSITIVE_INFINITY) > now) continue;
      this.guard(part, 'wake', (p) => p.wake?.(now));
      if ((this.#next(part) ?? Number.POSITIVE_INFINITY) <= now) this.#stuck.add(part);
    }
  }

  /** When the parts want to be woken. A stuck one waits a second, or it would wake the room without end. */
  nextWakes(now: number): number[] {
    return this.list.flatMap((part) => {
      const at = this.#next(part);
      return at === null ? [] : [this.#stuck.has(part) ? now + 1000 : at];
    });
  }
}
