// Reactions as the page has them. Yours shows at once and is not shown again when the
// room sends it back; everyone's leave their mark on the film's seek bar.
import type { ReactionSize } from '../emojis';
import { withMark, type FilmMarks } from '../marks';
import type { MomentsToPage, MomentsToRoom, Who } from '../wire';
import type { Reaction } from './layer';
import { createStore, type Store } from './store';

export interface ReactionsOptions {
  /** To the room. False when it can't be sent now. */
  send: (msg: MomentsToRoom) => boolean;
  me: () => Who;
}

type In = Extract<MomentsToPage, { t: `react.${string}` }>;

export class ReactionsClient {
  readonly #opts: ReactionsOptions;
  readonly #marks = createStore<FilmMarks | null>(null);
  readonly #watchers = new Set<(reaction: Reaction) => void>();
  readonly #mine = new Set<string>();

  constructor(opts: ReactionsOptions) { this.#opts = opts; }

  get marks(): Store<FilmMarks | null> { return this.#marks; }

  onReaction(fn: (reaction: Reaction) => void): () => void {
    this.#watchers.add(fn);
    return () => { this.#watchers.delete(fn); };
  }

  /** One that can't reach the room now is let go: its moment will have passed. */
  send(emoji: string, size: ReactionSize = 1): void {
    const nonce = crypto.randomUUID();
    this.#mine.add(nonce);                               // first: a room in this page answers at once
    if (this.#opts.send({ t: 'react.send', emoji, size, nonce })) this.#show(emoji, size, this.#opts.me());
    else this.#mine.delete(nonce);
  }

  receive(msg: In): void {
    if (msg.t === 'react.marks') {
      this.#mine.clear();                                // a new connection: nothing is still on its way
      return this.#marks.set(msg.marks);
    }
    if (msg.film) this.#marks.set(withMark(this.#marks.get(), msg.film, msg.at, msg.emoji));
    if (!this.#mine.delete(msg.nonce)) this.#show(msg.emoji, msg.size, msg.from);
  }

  #show(emoji: string, size: ReactionSize, from: Who): void {
    for (const fn of this.#watchers) fn({ emoji, size, from: from.id, name: from.name });
  }
}
