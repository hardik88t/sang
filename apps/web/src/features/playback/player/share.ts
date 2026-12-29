// A film from someone's own device, sent straight to each person watching. It never passes through Sang. The one sharing
// plays the file; the others get that picture and sound as it plays. Few films are: what sends them comes with the first.
import type { PeerWord } from '@sang/protocol';
import { createFields } from './fields.ts';
import type { Ways } from './ways.ts';

export interface ShareState {
  role: 'none' | 'host' | 'viewer';
  /** How many get it from here. */
  watching: number;
  /** What arrives. null: nothing yet. */
  stream: MediaStream | null;
  /** It should have arrived by now. It's still being tried. */
  trouble: boolean;
}

export interface ShareHooks {
  /** By way of the room. */
  send(to: string, word: PeerWord): void;
  ice(): RTCIceServer[];
}

export function createShare(hooks: ShareHooks) {
  const state = createFields<ShareState>({ role: 'none', watching: 0, stream: null, trouble: false });
  let ways: Ways | null = null;
  let asked: ((ways: Ways) => void)[] | null = null; // what to do once it's here, in order

  function use(act: (ways: Ways) => void) {
    if (ways) act(ways);
    else if (asked) asked.push(act);
    else {
      asked = [act];
      import('./ways.ts').then(
        ({ createWays }) => {
          ways = createWays(hooks, state);
          for (const next of asked ?? []) next(ways);
        },
        () => {
          asked = null;
          state.set({ role: 'viewer', trouble: true });
        },
      );
    }
  }
  return {
    state,
    /** Share what this <video> plays. false: this browser can't. */
    host(el: HTMLVideoElement): boolean {
      const v = el as HTMLVideoElement & { captureStream?(): MediaStream; mozCaptureStream?(): MediaStream };
      const film = v.captureStream?.() ?? v.mozCaptureStream?.();
      if (film) use((to) => to.host(film));
      return Boolean(film);
    },
    /** Get the film from this device in the room. */
    watch: (id: string) => use((from) => from.watch(id)),
    stop() {
      if (ways || asked) use((all) => all.stop());
      else state.set({ role: 'none', trouble: false });
    },
    heard(from: string, word: PeerWord) {
      if (ways || asked) use((all) => void all.heard(from, word));
    },
  };
}
export type Share = ReturnType<typeof createShare>;
