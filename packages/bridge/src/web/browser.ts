import { createStore } from '@sang/kit';
import type { AudioState, Insets, MediaButton } from '../contract.ts';
import type { Native } from './native.ts';

type TurningScreen = ScreenOrientation & { lock?(to: string): Promise<void> };

/** The same promises, kept with what a browser has. */
export function browserNative(): Native {
  let wake: WakeLockSentinel | null = null;
  let lit = false;
  const light = async () => {
    if (!lit || document.visibilityState !== 'visible' || (wake && !wake.released)) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (lit) wake = lock;
      else await lock.release();
    } catch {
      // Low battery, or not allowed here: the screen dims as always.
    }
  };
  // The browser takes the lock away each time the page is hidden.
  document.addEventListener('visibilitychange', () => void light());

  return {
    can: (what) => what === 'share' || (what === 'media-buttons' && 'mediaSession' in navigator),
    insets: createStore<Insets>({ top: 0, right: 0, bottom: 0, left: 0, keyboard: 0 }),
    async fullscreen(on) {
      if (on) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      else if (document.fullscreenElement) await document.exitFullscreen();
    },
    async orientation(to) {
      const turning = screen.orientation as TurningScreen | undefined;
      try {
        if (to === 'any') turning?.unlock();
        else await turning?.lock?.(to);
      } catch {
        // Only phones in full screen can be turned.
      }
    },
    keepOn(on) {
      lit = on;
      if (on) void light();
      else {
        void wake?.release();
        wake = null;
      }
    },
    bars: ({ colour }) => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colour),
    async share(what) {
      if (navigator.share) {
        try {
          await navigator.share(what);
          return 'shared';
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
        }
      }
      await navigator.clipboard.writeText(what.url ?? what.text ?? '');
      return 'copied';
    },
    media: browserMedia(),
    call: {
      start: async () => {}, // the browser asks by itself when the mic is opened
      update: async () => {},
      end: () => {},
      audio: createStore<AudioState | null>(null),
      onButton: () => () => {},
    },
    app: null,
    pip: null,
    films: null,
    cast: null,
    player: null,
    update: null,
    torch: null,
    levels: null,
  };
}

function browserMedia(): Native['media'] {
  const session = 'mediaSession' in navigator ? navigator.mediaSession : null;
  const listeners = new Set<(button: MediaButton) => void>();
  const press = (button: MediaButton) => {
    for (const listener of [...listeners]) listener(button);
  };
  let duration = 0;

  const handle = (action: MediaSessionAction, what: ((details: MediaSessionActionDetails) => void) | null) => {
    try {
      session?.setActionHandler(action, what);
    } catch {
      // An action this browser doesn't know.
    }
  };

  return {
    set(info) {
      if (!session) return;
      duration = info.duration ?? 0;
      session.metadata = new MediaMetadata({
        title: info.title,
        artist: info.room ?? 'Sang',
        artwork: info.art ? [{ src: info.art }] : [],
      });
      handle('play', () => press({ do: 'play' }));
      handle('pause', () => press({ do: 'pause' }));
      const seek = info.canSeek;
      handle('seekbackward', seek ? (d) => press({ do: 'seek', by: -(d.seekOffset ?? 10) }) : null);
      handle('seekforward', seek ? (d) => press({ do: 'seek', by: d.seekOffset ?? 10 }) : null);
      handle('seekto', seek ? (d) => 'seekTo' in d && press({ do: 'seek', to: Number(d.seekTo) }) : null);
      handle('nexttrack', () => press({ do: 'next' }));
      handle('previoustrack', () => press({ do: 'previous' }));
    },
    state({ playing, at, rate }) {
      if (!session) return;
      session.playbackState = playing ? 'playing' : 'paused';
      if (duration > 0 && rate > 0) {
        session.setPositionState({ duration, position: Math.min(Math.max(at, 0), duration), playbackRate: rate });
      }
    },
    clear() {
      if (!session) return;
      session.metadata = null;
      session.playbackState = 'none';
      for (const action of [
        'play',
        'pause',
        'seekbackward',
        'seekforward',
        'seekto',
        'nexttrack',
        'previoustrack',
      ] as const)
        handle(action, null);
    },
    onButton(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
