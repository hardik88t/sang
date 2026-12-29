// YouTube, as far as Sang uses it: titles, playlists, and the embedded player with its script.
// The player is a page of its own in a frame that is told what to do by messages, as the real one
// is, so it's just as slow to obey and only says where it is a few times a second.
import { createHash } from 'node:crypto';
import type { Internet } from './internet.ts';
import { serve } from './serve.ts';

interface Video {
  id: string;
  title: string;
  file: string;
  /** Its owner lets other sites show it. */
  embed: boolean;
}

export class YouTube {
  readonly key = 'youtube-key-of-the-tests';
  readonly #videos = new Map<string, Video>();
  readonly #lists = new Map<string, { title: string; videos: string[] }>();
  /** The site's key has used up its day. */
  spent = false;

  constructor(internet: Internet) {
    internet.site('www.youtube.com', (request) => this.#site(request));
    internet.site('youtube.googleapis.com', (request) => this.#api(request));
    internet.site('www.youtube-nocookie.com', (request) => this.#player(request));
    internet.site('i.ytimg.com', () => new Response(PICTURE, { headers: { 'Content-Type': 'image/svg+xml' } }));
  }

  video(title: string, film: { file: string }, { embed = true } = {}): string {
    const id = createHash('sha256').update(title).digest('base64url').slice(0, 11);
    this.#videos.set(id, { id, title, file: film.file, embed });
    return id;
  }

  playlist(title: string, videos: string[]): string {
    const id = `PL${createHash('sha256').update(title).digest('base64url').slice(0, 32)}`;
    this.#lists.set(id, { title, videos });
    return id;
  }

  link(id: string): string {
    return this.#lists.has(id)
      ? `https://www.youtube.com/playlist?list=${id}`
      : `https://www.youtube.com/watch?v=${id}`;
  }

  #site(request: Request): Response {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === '/iframe_api')
      return new Response(`(${script})()`, { headers: { 'Content-Type': 'text/javascript' } });
    if (pathname === '/oembed') {
      const video = this.#videos.get(new URL(searchParams.get('url') ?? '').searchParams.get('v') ?? '');
      if (!video) return new Response('Bad Request', { status: 400 });
      return video.embed
        ? Response.json({ title: video.title, type: 'video' })
        : new Response('Unauthorized', { status: 401 });
    }
    const list = pathname === '/feeds/videos.xml' ? this.#lists.get(searchParams.get('playlist_id') ?? '') : undefined;
    if (!list) return new Response('Not Found', { status: 404 });
    const entries = list.videos
      .slice(0, 15)
      .map((id) => `<entry><yt:videoId>${id}</yt:videoId><title>${xml(this.#videos.get(id)?.title)}</title></entry>`);
    return new Response(`<feed><title>${xml(list.title)}</title>${entries.join('')}</feed>`, {
      headers: { 'Content-Type': 'text/xml' },
    });
  }

  #api(request: Request): Response {
    const { pathname, searchParams } = new URL(request.url);
    if (searchParams.get('key') !== this.key)
      return refusal(400, 'API key not valid. Please pass a valid API key.', 'badRequest');
    if (this.spent)
      return refusal(403, 'The request cannot be completed because you have exceeded your quota.', 'quotaExceeded');
    const id = searchParams.get('playlistId') ?? searchParams.get('id') ?? '';
    const list = this.#lists.get(id);
    if (pathname === '/youtube/v3/playlists')
      return Response.json({ items: list ? [{ id, snippet: { title: list.title } }] : [] });
    if (pathname !== '/youtube/v3/playlistItems' || !list)
      return refusal(404, 'The playlist cannot be found.', 'playlistNotFound');
    const from = Number(searchParams.get('pageToken') ?? 0);
    const to = from + Number(searchParams.get('maxResults') ?? 5);
    return Response.json({
      ...(to < list.videos.length && { nextPageToken: String(to) }),
      items: list.videos.slice(from, to).map((videoId) => ({
        snippet: {
          title: this.#videos.get(videoId)?.title ?? 'Private video',
          resourceId: { kind: 'youtube#video', videoId },
        },
        status: { privacyStatus: this.#videos.has(videoId) ? 'public' : 'private' },
      })),
    });
  }

  #player(request: Request): Response {
    const [, what, id = ''] = /^\/(embed|film)\/([\w-]+)$/.exec(new URL(request.url).pathname) ?? [];
    const video = this.#videos.get(id);
    if (what === 'film' && video) return serve(request, video.file, 'video/mp4');
    const error = video ? (video.embed ? 0 : 150) : 100;
    return new Response(
      `<!doctype html><style>body{margin:0;background:#000}video{width:100vw;height:100vh}</style><video playsinline preload="auto"></video><script>(${player})(${JSON.stringify({ id, error })})</script>`,
      { headers: { 'Content-Type': 'text/html' } },
    );
  }
}

/** Runs in the page: `YT.Player`, the part of Google's script that Sang calls. */
function script() {
  class Player {
    #frame: HTMLIFrameElement;
    #now = { state: -1, time: 0, at: 0, rate: 1, duration: 0, loaded: 0, volume: 100, muted: false };
    #hear: (e: MessageEvent) => void;
    constructor(
      place: HTMLElement,
      options: {
        videoId: string;
        host?: string;
        playerVars?: { start?: number };
        events?: Record<string, (e: { target: Player; data?: unknown }) => void>;
      },
    ) {
      this.#frame = document.createElement('iframe');
      this.#frame.src = `${options.host ?? 'https://www.youtube.com'}/embed/${options.videoId}?start=${options.playerVars?.start ?? 0}`;
      this.#frame.allow = 'autoplay; encrypted-media; picture-in-picture';
      this.#frame.style.cssText = 'width:100%;height:100%;border:0';
      this.#hear = (e) => {
        if (e.source !== this.#frame.contentWindow || !e.data?.yt) return;
        const { event, data, info } = e.data;
        if (info) this.#now = { ...info, at: performance.now() };
        if (event) options.events?.[event]?.({ target: this, data });
      };
      addEventListener('message', this.#hear);
      place.replaceWith(this.#frame);
    }
    #say(call: string, ...args: unknown[]) {
      this.#frame.contentWindow?.postMessage({ call, args }, '*');
    }
    getIframe() {
      return this.#frame;
    }
    destroy() {
      removeEventListener('message', this.#hear);
      this.#frame.remove();
    }
    playVideo() {
      this.#say('play');
    }
    pauseVideo() {
      this.#say('pause');
    }
    stopVideo() {
      this.#say('stop');
    }
    seekTo(to: number) {
      this.#now = { ...this.#now, time: to, at: performance.now() };
      this.#say('seek', to);
    }
    cueVideoById(v: { videoId: string; startSeconds?: number }) {
      this.#say('cue', v.videoId, v.startSeconds ?? 0);
    }
    loadVideoById(v: { videoId: string; startSeconds?: number }) {
      this.#say('load', v.videoId, v.startSeconds ?? 0);
    }
    setPlaybackRate(rate: number) {
      this.#say('rate', rate);
    }
    getPlaybackRate() {
      return this.#now.rate;
    }
    getAvailablePlaybackRates() {
      return [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    }
    getCurrentTime() {
      const n = this.#now;
      return n.state === 1 ? n.time + ((performance.now() - n.at) / 1000) * n.rate : n.time;
    }
    getDuration() {
      return this.#now.duration;
    }
    getVideoLoadedFraction() {
      return this.#now.loaded;
    }
    getPlayerState() {
      return this.#now.state;
    }
    setVolume(volume: number) {
      this.#say('volume', volume);
    }
    getVolume() {
      return this.#now.volume;
    }
    mute() {
      this.#say('mute', true);
    }
    unMute() {
      this.#say('mute', false);
    }
    isMuted() {
      return this.#now.muted;
    }
    getOption() {
      return [];
    }
    setOption() {}
    loadModule() {}
    unloadModule() {}
  }
  const page = window as unknown as { YT: unknown; onYouTubeIframeAPIReady?: () => void };
  page.YT = {
    Player,
    loaded: 1,
    PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
  };
  page.onYouTubeIframeAPIReady?.();
}

/** Runs in the player's own page. */
function player({ id, error }: { id: string; error: number }) {
  const film = document.querySelector('video') as HTMLVideoElement;
  let state = -1;
  const say = (event?: string, data?: unknown) =>
    parent.postMessage(
      {
        yt: true,
        event,
        data,
        info: {
          state,
          time: film.currentTime,
          rate: film.playbackRate,
          duration: film.duration || 0,
          volume: film.volume * 100,
          muted: film.muted,
          loaded:
            film.duration && film.buffered.length ? film.buffered.end(film.buffered.length - 1) / film.duration : 0,
        },
      },
      '*',
    );
  const turn = (to: number) => {
    if (state !== to) {
      state = to;
      say('onStateChange', to);
    }
  };
  const open = (video: string, from: number) => {
    film.src = `/film/${video}`;
    film.addEventListener(
      'loadedmetadata',
      () => {
        film.currentTime = from;
        turn(5);
      },
      { once: true },
    );
  };
  film.onplaying = () => turn(1);
  film.onpause = () => {
    if (!film.ended) turn(2);
  };
  film.onwaiting = () => turn(3);
  film.onended = () => turn(0);
  const calls: Record<string, (...args: never[]) => void> = {
    play: () => void film.play(),
    pause: () => film.pause(),
    stop: () => {
      film.pause();
      turn(5);
    },
    seek: (to: number) => {
      film.currentTime = to;
    },
    rate: (to: number) => {
      film.playbackRate = to;
      say('onPlaybackRateChange', to);
    },
    volume: (to: number) => {
      film.volume = to / 100;
    },
    mute: (on: boolean) => {
      film.muted = on;
    },
    cue: (video: string, from: number) => open(video, from),
    load: (video: string, from: number) => {
      open(video, from);
      void film.play();
    },
  };
  addEventListener('message', (e) => calls[e.data?.call]?.(...(e.data.args as never[])));
  setInterval(() => say(), 250);
  if (error) say('onError', error);
  else film.addEventListener('loadedmetadata', () => say('onReady'), { once: true });
  if (!error) open(id, Number(new URLSearchParams(location.search).get('start')) || 0);
}

const xml = (text = '') => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

const refusal = (code: number, message: string, reason: string) =>
  Response.json({ error: { code, message, errors: [{ message, domain: 'youtube', reason }] } }, { status: code });

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#533"/></svg>';
