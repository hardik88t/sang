// A TV reached by the Android app: the phone finds it, and the page keeps it in time as with Google's own script.

import type { NativeCast } from '@sang/bridge/web';
import { derive } from '@sang/kit';
import { t } from '@sang/words';
import { castType } from './google.ts';
import type { Tv, TvState } from './tv.ts';

const sameState = (a: TvState, b: TvState) => a.ready === b.ready && a.found === b.found && a.name === b.name;

export function createAppTv(cast: NativeCast, wall: () => number = Date.now): Tv {
  let film: string | null = null;
  const wish = (asked: Promise<unknown>) => void asked.catch((error) => console.warn('Cast:', error));
  const state = derive(
    [cast.state],
    ({ state: is, tv }): TvState => ({
      ready: is !== 'off',
      found: is !== 'off' && is !== 'none',
      name: is === 'on' ? (tv ?? t('TV')) : null,
    }),
    sameState,
  );
  return {
    state,
    start() {},
    async choose() {
      try {
        await cast.pick();
        return state.get().name !== null;
      } catch {
        return false; // closed without picking one
      }
    },
    leave() {
      film = null;
      wish(cast.stop());
    },
    async load(next) {
      film = null;
      await cast.load({
        url: next.url,
        mime: castType(next.type),
        title: next.title,
        at: next.pos,
        playing: next.play,
        rate: 1,
      });
      film = next.id;
    },
    has: () => film,
    now() {
      const now = cast.state.get();
      if (now.state !== 'on' || film === null) return null;
      const { playing = false, loading = false, at = 0, atWall = wall(), rate = 1 } = now;
      const over = now.ended || now.failed;
      return {
        state: over ? 'IDLE' : loading ? 'BUFFERING' : playing ? 'PLAYING' : 'PAUSED',
        time: at + (playing && !loading ? ((wall() - atWall) / 1000) * rate : 0),
        duration: 0, // the phone doesn't say
        rate,
        idleReason: now.ended ? 'FINISHED' : now.failed ? 'ERROR' : null,
      };
    },
    tell(order) {
      const to = order.do === 'seek' ? order.to : order.do === 'rate' ? order.rate : undefined;
      wish(cast.control({ do: order.do, ...(to === undefined ? {} : { to }) }));
    },
    clear() {
      if (film === null) return;
      film = null;
      wish(cast.control({ do: 'pause' }));
    },
    // The phone's own volume keys are the TV's while it plays there.
    sound: () => ({ volume: 1, muted: false }),
    setSound() {},
  };
}
