// Synced YouTube IFrame Player API controller (<video>-like interface).
// Plays straight from YouTube inside a pointer-events-none host underneath Sang's
// own controls overlay so taps, gestures, seek bar, speed, captions, and room sync stay in charge.

const YT_ENDED = 0;
const YT_PLAYING = 1;
const YT_PAUSED = 2;
const YT_BUFFERING = 3;
const YT_CUED = 5;

export interface YtCaptionTrack {
  languageCode: string;
  displayName: string;
}

interface YTPlayerInstance {
  cueVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  loadVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getVideoLoadedFraction?: () => number;
  getPlaybackRate: () => number;
  setPlaybackRate: (rate: number) => void;
  getAvailablePlaybackRates?: () => number[];
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  loadModule?: (mod: string) => void;
  unloadModule?: (mod: string) => void;
  getOption?: (mod: string, opt: string) => unknown;
  setOption?: (mod: string, opt: string, val: unknown) => void;
  getIframe: () => HTMLIFrameElement;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId: string;
      width: string;
      height: string;
      host?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (ev: { data: number }) => void;
        onApiChange?: () => void;
        onError?: (ev: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeApi(): Promise<YTNamespace> {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    if (window.YT?.Player) {
      resolve(window.YT);
      return;
    }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube player API failed to initialize.'));
    };
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => {
        apiPromise = null;
        s.remove();
        window.onYouTubeIframeAPIReady = prev;
        reject(new Error('YouTube didn’t load. Is this device online?'));
      };
      document.head.appendChild(s);
    }
  });
  return apiPromise;
}

const YT_ERRORS: Record<number, string> = {
  2: 'That YouTube link doesn’t point at a video.',
  5: 'YouTube couldn’t play that video here.',
  100: 'That YouTube video isn’t available: it may be private or removed.',
  101: 'That YouTube video can’t be played here: its owner doesn’t allow it on other sites.',
  150: 'That YouTube video can’t be played here: its owner doesn’t allow it on other sites.',
  153: 'YouTube refused to play here (origin/referrer check failed).',
};

export interface YouTubeControllerCallbacks {
  onReady?: () => void;
  onTimeUpdate?: (info: { currentTime: number; duration: number; bufferedPct: number }) => void;
  onPlaying?: () => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
  onCaptionTracks?: (tracks: YtCaptionTrack[]) => void;
}

export class YouTubeController {
  private container: HTMLElement;
  private cbs: YouTubeControllerCallbacks;
  private player: YTPlayerInstance | null = null;
  private ready = false;
  private videoId: string | null = null;
  private ytState = -1;
  private rate = 1;
  private appliedRate = 1;
  private vol = 1;
  private isMuted = false;
  private captionLang: string | null = null; // null = CC OFF
  private tickTimer: number | null = null;
  private seekPending: { t: number; at: number } | null = null;
  private destroyed = false;

  constructor(container: HTMLElement, cbs: YouTubeControllerCallbacks = {}) {
    this.container = container;
    this.cbs = cbs;
  }

  async load(id: string, startSeconds = 0): Promise<void> {
    if (this.destroyed) return;
    if (this.videoId === id && this.player && this.ready) return;

    this.videoId = id;
    this.ready = false;
    this.ytState = -1;
    this.seekPending = null;
    this.container.classList.add('yt-cover');
    this.container.style.backgroundImage = `url("https://i.ytimg.com/vi/${id}/hqdefault.jpg")`;

    let YT: YTNamespace;
    try {
      YT = await loadYouTubeApi();
    } catch (err) {
      this.cbs.onError?.(err instanceof Error ? err.message : 'Failed to load YouTube');
      return;
    }
    if (this.destroyed || this.videoId !== id) return;

    if (this.player) {
      try {
        this.player.cueVideoById({ videoId: id, startSeconds: Math.max(0, Math.floor(startSeconds)) });
        return;
      } catch {
        this.destroyPlayer();
      }
    }

    const mount = document.createElement('div');
    mount.style.width = '100%';
    mount.style.height = '100%';
    this.container.replaceChildren(mount);

    this.player = new YT.Player(mount, {
      videoId: id,
      width: '100%',
      height: '100%',
      host: 'https://www.youtube-nocookie.com',
      playerVars: {
        controls: 0,
        disablekb: 1,
        fs: 0,
        rel: 0,
        playsinline: 1,
        iv_load_policy: 3,
        cc_load_policy: 0,
        modestbranding: 1,
        start: Math.max(0, Math.floor(startSeconds)),
        origin: window.location.origin,
        enablejsapi: 1,
      },
      events: {
        onReady: () => {
          if (this.destroyed) return;
          try {
            const iframe = this.player?.getIframe();
            iframe?.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
            iframe?.setAttribute('tabindex', '-1');
          } catch { /* ignore */ }
          this.handleCued();
        },
        onStateChange: (e) => {
          if (this.destroyed) return;
          this.handleStateChange(e.data);
        },
        onApiChange: () => {
          if (this.destroyed) return;
          this.syncCaptions();
          this.publishCaptionTracks();
        },
        onError: (e) => {
          if (this.destroyed) return;
          this.cbs.onError?.(YT_ERRORS[e.data] || `YouTube error ${e.data}.`);
        },
      },
    });
  }

  unload(): void {
    this.videoId = null;
    this.ready = false;
    this.ytState = -1;
    this.seekPending = null;
    this.stopTick();
    this.cbs.onCaptionTracks?.([]);
    try {
      this.player?.stopVideo();
    } catch { /* ignore */ }
  }

  destroy(): void {
    this.destroyed = true;
    this.unload();
    this.destroyPlayer();
  }

  private destroyPlayer(): void {
    if (!this.player) return;
    try {
      this.player.destroy();
    } catch { /* ignore */ }
    this.player = null;
    this.container.replaceChildren();
  }

  private stopTick(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private handleCued(): void {
    if (!this.videoId) return;
    this.applyVolume();
    this.appliedRate = 1;
    this.ready = true;
    this.syncCaptions();
    this.publishCaptionTracks();
    this.stopTick();
    this.tickTimer = window.setInterval(() => this.emitTime(), 250);
    this.emitTime();
    this.cbs.onReady?.();
  }

  private handleStateChange(s: number): void {
    this.ytState = s;
    if (s === YT_CUED && !this.ready) this.handleCued();
    if (s === YT_PLAYING) {
      this.container.classList.remove('yt-cover');
      if (this.appliedRate !== this.rate) this.applyRate(this.rate);
      this.syncCaptions();
      this.publishCaptionTracks();
      this.emitTime();
      this.cbs.onPlaying?.();
    }
    if (s === YT_PAUSED || s === YT_BUFFERING) {
      this.emitTime();
    }
    if (s === YT_ENDED) {
      this.emitTime();
      this.cbs.onEnded?.();
    }
  }

  private publishCaptionTracks(): void {
    if (!this.player) return;
    try {
      const raw = (this.player.getOption?.('captions', 'tracklist') ||
        this.player.getOption?.('cc', 'tracklist')) as
        | Array<{ languageCode?: string; displayName?: string; languageName?: string }>
        | undefined;
      if (Array.isArray(raw) && raw.length > 0) {
        const list: YtCaptionTrack[] = raw
          .filter((t) => typeof t?.languageCode === 'string' && t.languageCode)
          .map((t) => ({
            languageCode: t.languageCode!,
            displayName: t.displayName || t.languageName || t.languageCode!,
          }));
        this.cbs.onCaptionTracks?.(list);
      }
    } catch { /* ignore */ }
  }

  /** Sync Sang's Captions setting (null = OFF, or language code = ON) directly to YouTube's IFrame API. */
  setCaptionLang(lang: string | null): void {
    this.captionLang = lang;
    this.syncCaptions();
  }

  private syncCaptions(): void {
    if (!this.player || !this.ready) return;
    try {
      if (!this.captionLang) {
        this.player.setOption?.('captions', 'track', {});
        this.player.setOption?.('cc', 'track', {});
        this.player.unloadModule?.('captions');
        this.player.unloadModule?.('cc');
      } else {
        this.player.loadModule?.('captions');
        this.player.setOption?.('captions', 'track', { languageCode: this.captionLang });
        this.player.setOption?.('cc', 'track', { languageCode: this.captionLang });
      }
    } catch { /* ignore */ }
  }

  private emitTime(): void {
    if (!this.ready || !this.player) return;
    const dur = this.duration;
    const ct = this.currentTime;
    let buf = 0;
    try {
      buf = (this.player.getVideoLoadedFraction?.() || 0) * 100;
    } catch { /* ignore */ }
    this.cbs.onTimeUpdate?.({
      currentTime: ct,
      duration: Number.isFinite(dur) ? dur : 0,
      bufferedPct: Math.min(100, Math.max(0, buf)),
    });
  }

  get isReady(): boolean {
    return this.ready;
  }

  get paused(): boolean {
    return !(this.ytState === YT_PLAYING || this.ytState === YT_BUFFERING);
  }

  get ended(): boolean {
    return this.ytState === YT_ENDED;
  }

  get buffering(): boolean {
    return this.ytState === YT_BUFFERING;
  }

  get duration(): number {
    if (!this.ready || !this.player) return 0;
    try {
      const d = this.player.getDuration();
      return Number.isFinite(d) && d > 0 ? d : 0;
    } catch {
      return 0;
    }
  }

  get currentTime(): number {
    if (!this.ready || !this.player) return 0;
    let now = 0;
    try {
      now = this.player.getCurrentTime() || 0;
    } catch {
      return 0;
    }
    const s = this.seekPending;
    if (s) {
      const since = (performance.now() - s.at) / 1000;
      const want = s.t + (this.paused ? 0 : since * this.appliedRate);
      if (Math.abs(now - s.t) > 0.75 && since < 4) return want;
      this.seekPending = null;
    }
    return now;
  }

  set currentTime(t: number) {
    if (!this.ready || !this.player) return;
    const clamped = Math.max(0, t);
    try {
      this.player.seekTo(clamped, true);
    } catch { /* ignore */ }
    this.seekPending = { t: clamped, at: performance.now() };
    window.setTimeout(() => this.emitTime(), 250);
  }

  get playbackRate(): number {
    return this.rate;
  }

  set playbackRate(r: number) {
    this.rate = r;
    this.applyRate(r);
  }

  private applyRate(r: number): void {
    if (!this.ready || !this.player || r === this.appliedRate) return;
    const allowed = this.player.getAvailablePlaybackRates?.() || [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    if (!allowed.includes(r)) return;
    try {
      this.player.setPlaybackRate(r);
      this.appliedRate = r;
    } catch { /* ignore */ }
  }

  setVolume(v: number, muted: boolean): void {
    this.vol = Math.max(0, Math.min(1, v));
    this.isMuted = muted;
    this.applyVolume();
  }

  private applyVolume(): void {
    if (!this.player) return;
    try {
      this.player.setVolume(Math.round(this.vol * 100));
      if (this.isMuted) this.player.mute();
      else this.player.unMute();
    } catch { /* ignore */ }
  }

  play(): Promise<void> {
    if (!this.ready || !this.player) {
      return Promise.reject(new DOMException('Not ready', 'AbortError'));
    }
    try {
      this.player.playVideo();
    } catch {
      return Promise.reject(new DOMException('Failed to play', 'NotAllowedError'));
    }
    return new Promise<void>((resolve, reject) => {
      const t0 = performance.now();
      const check = () => {
        if (this.destroyed || !this.ready) return resolve();
        if (this.ytState === YT_PLAYING) return resolve();
        if (this.ytState === YT_BUFFERING && performance.now() - t0 < 15_000) {
          window.setTimeout(check, 200);
          return;
        }
        if (performance.now() - t0 > 3200) {
          reject(new DOMException('Needs a tap', 'NotAllowedError'));
          return;
        }
        window.setTimeout(check, 200);
      };
      window.setTimeout(check, 200);
    });
  }

  pause(): void {
    if (!this.ready || !this.player) return;
    try {
      this.player.pauseVideo();
    } catch { /* ignore */ }
  }
}
