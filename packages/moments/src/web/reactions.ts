import { createStore, type Readable, randomId } from '@sang/kit';
import type { FilmMarks, Who } from '@sang/protocol/room';
import type { RoomClient } from '@sang/room-client';
import { withMark } from '../marks.ts';
import type { HowBig, Reaction } from './layer.ts';
import { meIn } from './me.ts';

/**
 * Reactions as the page has them. Yours shows at once and is not shown again when the room sends it
 * back; everyone's leave their mark on the film's seek bar.
 */
export class ReactionsClient {
  readonly #room: RoomClient;
  readonly #marks = createStore<FilmMarks | null>(null);
  readonly #watchers = new Set<(reaction: Reaction) => void>();
  readonly #mine = new Set<string>();
  readonly #stops: (() => void)[];

  /** Make it before the room is joined. */
  constructor(room: RoomClient) {
    this.#room = room;
    this.#stops = [
      room.on('react.marks', ({ marks }) => {
        this.#mine.clear(); // a new connection: nothing is still on its way
        this.#marks.set(marks);
      }),
      room.on('react.show', ({ emoji, size, held, from, key, film, at }) => {
        if (film) this.#marks.update((marks) => withMark(marks, film, at, emoji));
        if (!this.#mine.delete(key)) this.#show(emoji, { size, ...(held === undefined ? {} : { held }) }, from);
      }),
    ];
  }

  get marks(): Readable<FilmMarks | null> {
    return this.#marks;
  }

  onReaction(watch: (reaction: Reaction) => void): () => void {
    this.#watchers.add(watch);
    return () => this.#watchers.delete(watch);
  }

  /** One that can't reach the room now is let go: its moment will have passed. */
  send(emoji: string, big: HowBig = { size: 1 }) {
    const me = meIn(this.#room);
    const key = randomId();
    if (!me) return;
    this.#mine.add(key); // first: a room in this page may answer at once
    if (this.#room.send({ t: 'react.send', emoji, ...big, key })) this.#show(emoji, big, me);
    else this.#mine.delete(key);
  }

  /** Words that float up on this screen alone, one for each of `all`. */
  note(all: readonly { words: string; name: string }[]) {
    all.forEach(({ words, name }, i) => {
      const note = (i + 0.5) / all.length;
      for (const watch of this.#watchers) watch({ emoji: words, size: 1, from: '', name, note });
    });
  }

  dispose() {
    for (const stop of this.#stops) stop();
    this.#watchers.clear();
  }

  #show(emoji: string, big: HowBig, { account, name }: Who) {
    for (const watch of this.#watchers) watch({ emoji, ...big, from: account, name });
  }
}
