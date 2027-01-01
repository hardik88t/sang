import { type Doing, type DoingIn, type Doings, doingAccepts } from '@sang/protocol';
import type { MakePart, RoomPart } from '@sang/room';

/**
 * How the film goes on each device, passed on to everyone. It decides nothing: whom the room waits for is the
 * playback's. A page from before this says nothing of itself, and lets go what it hears.
 */
export const makeDoing: MakePart = (ctx) => {
  let said: Record<string, Doing> = {};
  /** What everyone was last told. */
  let told = '{}';

  /** A phone beside the screen plays no film, and who lost the connection says it again once they are back. */
  const all = (): Doings =>
    Object.fromEntries(
      ctx.members().flatMap(({ id, here, companion }) => {
        const doing = said[id];
        return doing && here && !companion ? [[id, doing]] : [];
      }),
    );
  function tell() {
    const of = all();
    const now = JSON.stringify(of);
    ctx.changed();
    if (now === told) return;
    told = now;
    ctx.send('all', { t: 'doing.all', of });
  }

  const part: RoomPart<{ said: Record<string, Doing>; told: string }, DoingIn> = {
    name: 'doing',
    accepts: doingAccepts,
    restore(saved) {
      ({ said, told } = saved ?? { said: {}, told: '{}' });
    },
    snapshot: () => ({ said, told }),
    greet: () => [{ t: 'doing.all', of: all() }],
    message({ id }, { doing }) {
      said = { ...said, [id]: doing };
      tell();
    },
    companion: tell,
    away({ id }) {
      const { [id]: _, ...others } = said;
      said = others;
      tell();
    },
    leave({ id }) {
      const { [id]: _, ...others } = said;
      said = others;
      tell();
    },
  };
  return part;
};
