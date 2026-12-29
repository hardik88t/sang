// The device around the page: the lock screen, a headset's buttons and the
// keyboard's media keys work the room's film, and the screen stays on while it
// plays.
import type { Secs } from '@sang/sync';

export interface NowPlaying {
  title: string;
  from: string;
  poster: string | null;
  playing: boolean;
  pos: Secs;
  length: Secs | null;
  rate: number;
  hasNext: boolean;
}
export interface SystemButtons {
  play(): void;
  pause(): void;
  by(secs: Secs): void;
  seek(to: Secs): void;
  next(): void;
  small(): void;
}

const STEP_S = 10;
/** The system counts on by itself. It hears of the place when it's off by more than this. */
const OFF_S = 2;

export function createSystem(buttons: SystemButtons, nav: Navigator = navigator) {
  const media = 'mediaSession' in nav ? nav.mediaSession : null;
  let shown = '';
  let told: { pos: Secs; at: number; rate: number; playing: boolean; length: Secs | null } | null = null;
  let lock: WakeLockSentinel | null = null;
  let locking = false;
  let wants = false;

  const handle = (name: string, fn: ((d: MediaSessionActionDetails) => void) | null) => {
    // A browser that doesn't know a button throws.
    try { media?.setActionHandler(name as MediaSessionAction, fn); } catch { /* it has no such button */ }
  };
  handle('play', () => buttons.play());
  handle('pause', () => buttons.pause());
  handle('stop', () => buttons.pause());
  handle('seekbackward', (d) => buttons.by(-(d.seekOffset || STEP_S)));
  handle('seekforward', (d) => buttons.by(d.seekOffset || STEP_S));
  handle('seekto', (d) => { if (typeof d.seekTime === 'number') buttons.seek(d.seekTime); });
  handle('enterpictureinpicture', () => buttons.small());

  async function keepOn() {
    if (!wants || lock || locking || !('wakeLock' in nav) || document.visibilityState !== 'visible') return;
    locking = true;
    try {
      const got = await nav.wakeLock.request('screen');
      got.addEventListener('release', () => { if (lock === got) lock = null; });
      lock = got;
      if (!wants) letGo();
    } catch { /* low battery, or not allowed: the screen goes off as usual */ }
    locking = false;
  }
  function letGo() {
    const was = lock;
    lock = null;
    void was?.release().catch(() => {});
  }
  const seen = () => { void keepOn(); };            // a hidden page loses it
  document.addEventListener('visibilitychange', seen);

  return {
    /** Call when anything here changed, and now and then. null: nothing is on. */
    show(now: NowPlaying | null) {
      wants = Boolean(now?.playing);
      if (wants) void keepOn(); else letGo();
      if (!media) return;
      if (!now) {
        if (shown) { media.metadata = null; media.playbackState = 'none'; }
        shown = '';
        told = null;
        return;
      }
      const card = [now.title, now.from, now.poster, now.hasNext].join('\n');
      if (card !== shown) {
        shown = card;
        media.metadata = new MediaMetadata({ title: now.title, artist: now.from, ...(now.poster ? { artwork: [{ src: now.poster }] } : {}) });
        handle('nexttrack', now.hasNext ? () => buttons.next() : null);
        told = null;
      }
      media.playbackState = now.playing ? 'playing' : 'paused';
      const at = performance.now();
      const guess = told && told.pos + (told.playing ? ((at - told.at) / 1000) * told.rate : 0);
      if (told && guess !== null && Math.abs(guess - now.pos) < OFF_S && told.rate === now.rate && told.playing === now.playing && told.length === now.length) return;
      told = { pos: now.pos, at, rate: now.rate, playing: now.playing, length: now.length };
      try {
        if (now.length) media.setPositionState?.({ duration: now.length, playbackRate: now.rate, position: Math.min(now.pos, now.length) });
        else media.setPositionState?.();
      } catch { /* a place it won't take: it shows none */ }
    },
    stop() {
      wants = false;
      letGo();
      document.removeEventListener('visibilitychange', seen);
      for (const name of ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'enterpictureinpicture', 'nexttrack']) handle(name, null);
      if (media && shown) { media.metadata = null; media.playbackState = 'none'; }
    },
  };
}
export type System = ReturnType<typeof createSystem>;
