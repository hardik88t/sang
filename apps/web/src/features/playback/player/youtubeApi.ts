import type { Reason } from './reasons.ts';

// The parts of YouTube's script used here: https://developers.google.com/youtube/iframe_api_reference
export interface YtPlayer {
  cueVideoById(o: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(secs: number, ahead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getVideoLoadedFraction(): number;
  getPlaybackRate(): number;
  setPlaybackRate(rate: number): void;
  getAvailablePlaybackRates(): number[];
  setVolume(to: number): void;
  mute(): void;
  unMute(): void;
  loadModule?(name: string): void;
  unloadModule?(name: string): void;
  getOption?(module: string, name: string): unknown;
  setOption?(module: string, name: string, value: unknown): void;
  getIframe(): HTMLIFrameElement;
  destroy(): void;
}
export interface YtApi {
  Player: new (
    el: HTMLElement,
    o: {
      videoId: string;
      width: string;
      height: string;
      host: string;
      playerVars: Record<string, string | number>;
      events: Partial<
        Record<'onReady' | 'onApiChange' | 'onAutoplayBlocked', () => void> &
          Record<'onStateChange' | 'onError', (e: { data: number }) => void>
      >;
    },
  ) => YtPlayer;
}

const SCRIPT = 'https://www.youtube.com/iframe_api';
let api: Promise<YtApi> | null = null;

const loadScript = () =>
  new Promise<YtApi>((resolve, reject) => {
    const w = window as unknown as { YT?: YtApi; onYouTubeIframeAPIReady?: () => void };
    if (w.YT?.Player) return resolve(w.YT);
    w.onYouTubeIframeAPIReady = () => (w.YT ? resolve(w.YT) : reject(new Error('YouTube')));
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onerror = () => {
      api = null;
      s.remove();
      reject(new Error('YouTube'));
    };
    document.head.append(s);
  });

/** YouTube's script, once. */
export function loadYouTube(): Promise<YtApi> {
  api ??= loadScript();
  return api;
}

export const YT_ERRORS: Record<number, Reason> = {
  2: 'yt-gone',
  5: 'yt-error',
  100: 'yt-gone',
  101: 'yt-owner',
  150: 'yt-owner',
  153: 'yt-refused',
};
