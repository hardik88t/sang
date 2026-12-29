// The reactions over the film: passed on to everyone, and kept by place for the seek bar.
import { oneEmoji } from '../emojis';
import { withMark, type FilmMarks } from '../marks';
import type { MomentsToPage, MomentsToRoom } from '../wire';
import type { FilmClock, Member, RoomContext } from './host';

type In = Extract<MomentsToRoom, { t: `react.${string}` }>;

export class ReactionsPart {
  readonly name = 'react';
  #marks: FilmMarks | null = null;

  constructor(private readonly ctx: RoomContext<MomentsToPage>, private readonly clock: FilmClock) {}

  restore(saved: FilmMarks | null | undefined): void { this.#marks = saved ?? null; }
  snapshot(): FilmMarks | null { return this.#marks; }
  greet(): MomentsToPage[] {
    // Gone with the film.
    return [{ t: 'react.marks', marks: this.#marks?.film === this.clock.film() ? this.#marks : null }];
  }

  // Each person picks their own reactions, so any one emoji will do. Works with the chat off.
  message(me: Member, msg: In): void {
    const emoji = oneEmoji(msg.emoji);
    if (!emoji) return;
    const film = this.clock.film();
    const at = film ? Math.floor(this.clock.position()) : 0;
    if (film) {
      this.#marks = withMark(this.#marks, film, at, emoji);
      this.ctx.changed();
    }
    this.ctx.send('all', { t: 'react.show', emoji, size: msg.size, from: { id: me.account, name: me.name }, nonce: msg.nonce, film, at });
  }
}
