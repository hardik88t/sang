import type { Asks } from '@sang/protocol';
import type { Env } from '../core/env.ts';
import { openForRoom } from '../films/asks.ts';
import { saveRoomProgress } from '../films/progress.ts';

type Answers = { [K in keyof Asks]: (env: Env, input: Asks[K]['in']) => Promise<Asks[K]['out']> };

/** What the server answers when a part of a room asks (`ctx.ask`). */
export const answers: Answers = {
  'film.open': openForRoom,
  'progress.save': saveRoomProgress,
};

export const answerRoom = <K extends keyof Asks>(env: Env, kind: K, input: Asks[K]['in']): Promise<Asks[K]['out']> =>
  answers[kind](env, input);
