// A TV on the same network, in place of Google's Cast script. It is a video in a page of its own
// that fetches the address it's given, through nobody's line, and is slow to do as it's told.
import type { Page } from '@playwright/test';
import type { Internet } from './internet.ts';

/** Milliseconds the TV takes to obey. */
const LATE = 700;

const SCRIPTS = ['/cv/js/sender/v1/cast_sender.js', '/cast/sdk/libs/sender/1.0/cast_framework.js'];

/** Serves the stand-in where Google's script would come from. Each page that loads it finds one TV. */
export function addTv(internet: Internet): void {
  internet.site('www.gstatic.com', (request) =>
    SCRIPTS.includes(new URL(request.url).pathname)
      ? new Response(`(${tv})(${LATE})`, { headers: { 'Content-Type': 'text/javascript' } })
      : new Response('Not here', { status: 404 }),
  );
}

interface TvPage {
  sangTv: { film: HTMLVideoElement; volume: number };
}

/** What is on the TV that this page's owner sent the film to. */
export const onTv = (page: Page) =>
  page.evaluate(() => {
    const { film, volume } = (window as unknown as TvPage).sangTv;
    return { second: film.currentTime, paused: film.paused, speed: film.playbackRate, address: film.src, volume };
  });

/** Somebody uses the TV's own remote. */
export const pressRemote = (page: Page, key: 'play' | 'pause') =>
  page.evaluate((pressed) => (window as unknown as TvPage).sangTv.film[pressed](), key);

/** Runs in the page. */
function tv(late: number) {
  const page = window as unknown as Record<string, unknown> & TvPage;
  if (page.sangTv) return;
  const film = document.createElement('video');
  film.muted = true;
  page.sangTv = { film, volume: 0.3 };
  const heard: (() => void)[] = [];
  let state = 'IDLE';
  let idleReason: string | null = null;
  let media: { contentId: string } | null = null;
  let session: ReturnType<typeof connect> | null = null;
  film.onplaying = () => {
    state = 'PLAYING';
  };
  film.onpause = () => {
    if (!film.ended) state = 'PAUSED';
  };
  film.onwaiting = () => {
    state = 'BUFFERING';
  };
  film.onended = () => {
    state = 'IDLE';
    idleReason = 'FINISHED';
  };
  const later = (act: () => void, done?: () => void) =>
    setTimeout(() => {
      act();
      done?.();
    }, late);

  const playing = {
    mediaSessionId: 1,
    get playerState() {
      return state;
    },
    get idleReason() {
      return idleReason;
    },
    get playbackRate() {
      return film.playbackRate;
    },
    get media() {
      return { ...media, duration: film.duration || null };
    },
    getEstimatedTime: () => film.currentTime,
    play: (_: unknown, done: () => void) => later(() => void film.play(), done),
    pause: (_: unknown, done: () => void) => later(() => film.pause(), done),
    seek: (to: { currentTime: number }, done: () => void) =>
      later(() => {
        film.currentTime = to.currentTime;
      }, done),
    stop: (_: unknown, done: () => void) => {
      film.pause();
      state = 'IDLE';
      idleReason = 'CANCELLED';
      done();
    },
  };
  const connect = () => ({
    getMediaSession: () => (media ? playing : null),
    getCastDevice: () => ({ friendlyName: 'Living room TV' }),
    loadMedia: (request: { media: { contentId: string }; currentTime: number; autoplay: boolean }) =>
      new Promise((done, failed) => {
        media = request.media;
        state = 'BUFFERING';
        idleReason = null;
        film.src = request.media.contentId;
        film.onerror = () => {
          state = 'IDLE';
          idleReason = 'ERROR';
          failed('load_media_failed');
        };
        film.onloadeddata = () => {
          film.currentTime = request.currentTime;
          state = 'PAUSED';
          if (request.autoplay) void film.play();
          done(null);
        };
      }),
    sendMessage: async (_: string, message: { type: string; playbackRate?: number }) => {
      if (message.type === 'SET_PLAYBACK_RATE') film.playbackRate = message.playbackRate ?? 1;
    },
    getVolume: () => page.sangTv.volume,
    setVolume: async (volume: number) => {
      page.sangTv.volume = volume;
    },
    isMute: () => false,
    setMute: async () => {},
    endSession: () => {
      film.pause();
      session = null;
      media = null;
      tell();
    },
  });
  const tell = () => {
    for (const hear of heard) hear();
  };
  const context = {
    setOptions() {},
    addEventListener: (_: string, hear: () => void) => {
      heard.push(hear);
    },
    getCastState: () => (session ? 'CONNECTED' : 'NOT_CONNECTED'),
    getCurrentSession: () => session,
    requestSession: async () => {
      session = connect();
      tell();
    },
  };
  page.cast = {
    framework: {
      CastContext: { getInstance: () => context },
      CastContextEventType: { CAST_STATE_CHANGED: 'a', SESSION_STATE_CHANGED: 'b' },
    },
  };
  page.chrome = {
    ...(page.chrome as object),
    cast: {
      AutoJoinPolicy: { TAB_AND_ORIGIN_SCOPED: 'tab' },
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: 'X',
        StreamType: { BUFFERED: 'B' },
        MediaInfo: class {
          contentId: string;
          contentType: string;
          constructor(contentId: string, contentType: string) {
            this.contentId = contentId;
            this.contentType = contentType;
          }
        },
        GenericMediaMetadata: class {},
        LoadRequest: class {
          media: unknown;
          constructor(media: unknown) {
            this.media = media;
          }
        },
        SeekRequest: class {},
      },
    },
  };
  (page.__onGCastApiAvailable as ((there: boolean) => void) | undefined)?.(true);
}
