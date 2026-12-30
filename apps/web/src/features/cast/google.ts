// Google Cast: finding a TV (a Chromecast, or a TV with Google Cast in it) and
// telling it what to play. Google's own script does the finding, in Chrome and
// browsers like it, on a computer or an Android phone. The TV runs Google's
// plain player, which fetches the film by its address.
// https://developers.google.com/cast/docs/web_sender
import { t } from '@sang/words';
import { createFields } from '../playback/player/fields.ts';
import type { TvNow } from './follow.ts';
import type { Tv, TvState } from './tv.ts';

const SCRIPT = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
const MEDIA = 'urn:x-cast:com.google.cast.media';

// The parts of Google's script used here.
type Bad = (err: unknown) => void;
interface CastMedia {
  playerState: TvNow['state'];
  idleReason: string | null;
  playbackRate?: number;
  mediaSessionId: number;
  media: { duration: number | null; customData?: { film?: string } | null } | null;
  getEstimatedTime(): number;
  play(req: null, ok: () => void, bad: Bad): void;
  pause(req: null, ok: () => void, bad: Bad): void;
  stop(req: null, ok: () => void, bad: Bad): void;
  seek(req: { currentTime: number }, ok: () => void, bad: Bad): void;
}
interface CastSession {
  getMediaSession(): CastMedia | null;
  getCastDevice(): { friendlyName: string };
  loadMedia(req: unknown): Promise<unknown>;
  sendMessage(ns: string, data: unknown): Promise<unknown>;
  getVolume(): number | null;
  isMute(): boolean | null;
  setVolume(v: number): Promise<unknown>;
  setMute(on: boolean): Promise<unknown>;
  endSession(stop: boolean): void;
}
interface CastContext {
  setOptions(o: unknown): void;
  getCastState(): string;
  getCurrentSession(): CastSession | null;
  requestSession(): Promise<unknown>;
  addEventListener(type: string, fn: () => void): void;
}
interface CastWindow {
  __onGCastApiAvailable?: (ok: boolean) => void;
  cast?: {
    framework: {
      CastContext: { getInstance(): CastContext };
      CastContextEventType: { CAST_STATE_CHANGED: string; SESSION_STATE_CHANGED: string };
    };
  };
  chrome?: {
    cast?: {
      AutoJoinPolicy: { TAB_AND_ORIGIN_SCOPED: string };
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: string;
        StreamType: { BUFFERED: string };
        MediaInfo: new (id: string, type: string) => Record<string, unknown>;
        GenericMediaMetadata: new () => Record<string, unknown>;
        LoadRequest: new (info: unknown) => Record<string, unknown>;
        SeekRequest: new () => { currentTime: number };
      };
    };
  };
}

// Google's player turns away a type it doesn't list, like an MKV's, without
// trying the file. Named an MP4 it tries, and some TVs do play it.
export const castType = (type: string) =>
  type === 'video/webm' || type === 'application/x-mpegurl' ? type : 'video/mp4';

let one: Tv | null = null;
/** The whole page has one: Google's script is loaded once, and answers whoever asked for it first. */
export const googleCast = (): Tv => (one ??= createGoogleCast());

function createGoogleCast(): Tv {
  const w = () => window as unknown as CastWindow;
  const state = createFields<TvState>({ ready: false, found: false, name: null });
  let loading = false;
  const context = () => w().cast?.framework.CastContext.getInstance() ?? null;
  const session = () => (state.get().ready ? (context()?.getCurrentSession() ?? null) : null);
  const media = () => session()?.getMediaSession() ?? null;
  const quiet = () => {};

  function look() {
    const s = context()?.getCurrentSession();
    state.set({
      ready: true,
      found: context()?.getCastState() !== 'NO_DEVICES_AVAILABLE',
      name: s ? s.getCastDevice().friendlyName || t('TV') : null,
    });
  }

  return {
    state,
    start() {
      if (loading || !window.isSecureContext || !('PresentationRequest' in window)) return;
      loading = true;
      w().__onGCastApiAvailable = (ok) => {
        const c = w().chrome?.cast;
        const f = w().cast?.framework;
        if (!ok || !c || !f) return;
        const all = f.CastContext.getInstance();
        // Only this tab goes back to its TV after a reload: two tabs in two rooms never share one.
        all.setOptions({
          receiverApplicationId: c.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
          autoJoinPolicy: c.AutoJoinPolicy.TAB_AND_ORIGIN_SCOPED,
        });
        all.addEventListener(f.CastContextEventType.CAST_STATE_CHANGED, look);
        all.addEventListener(f.CastContextEventType.SESSION_STATE_CHANGED, look);
        look();
      };
      const s = document.createElement('script');
      s.src = SCRIPT;
      s.async = true;
      s.onerror = () => {
        loading = false;
        s.remove();
      };
      document.head.append(s);
    },
    async choose() {
      try {
        await context()?.requestSession();
        return session() !== null;
      } catch (err) {
        if (err !== 'cancel') console.warn('Cast:', err);
        return false;
      }
    },
    leave() {
      session()?.endSession(true);
    },
    async load(film) {
      const s = session();
      const c = w().chrome?.cast;
      if (!s || !c) throw new Error('No TV');
      const info = new c.media.MediaInfo(film.url, castType(film.type));
      const about = new c.media.GenericMediaMetadata();
      about.title = film.title;
      Object.assign(info, { metadata: about, streamType: c.media.StreamType.BUFFERED, customData: { film: film.id } });
      const req = new c.media.LoadRequest(info);
      Object.assign(req, { currentTime: film.pos, autoplay: film.play });
      const err = await s.loadMedia(req);
      if (err) throw new Error(String(err));
    },
    has() {
      const m = media();
      return m && m.playerState !== 'IDLE' ? (m.media?.customData?.film ?? null) : null;
    },
    now() {
      const m = media();
      return (
        m && {
          state: m.playerState,
          time: m.getEstimatedTime(),
          duration: m.media?.duration || 0,
          rate: m.playbackRate || 1,
          idleReason: m.idleReason,
        }
      );
    },
    tell(order) {
      const s = session();
      const m = media();
      const c = w().chrome?.cast;
      if (!s || !m || !c) return;
      const bad = (err: unknown) => console.warn('Cast:', order.do, err);
      if (order.do === 'play') m.play(null, quiet, bad);
      else if (order.do === 'pause') m.pause(null, quiet, bad);
      else if (order.do === 'seek')
        m.seek(Object.assign(new c.media.SeekRequest(), { currentTime: order.to }), quiet, bad);
      // Google's script has no call for the speed, but the TV's player takes the message.
      else
        s.sendMessage(MEDIA, {
          type: 'SET_PLAYBACK_RATE',
          playbackRate: order.rate,
          mediaSessionId: m.mediaSessionId,
          requestId: Date.now() % 1e9,
        }).catch(bad);
    },
    clear() {
      const m = media();
      if (m && m.playerState !== 'IDLE') m.stop(null, quiet, quiet);
    },
    sound: () => ({ volume: session()?.getVolume() ?? 1, muted: Boolean(session()?.isMute()) }),
    setSound(volume, muted) {
      const s = session();
      if (!s) return;
      if (Boolean(s.isMute()) !== muted) s.setMute(muted).catch(quiet);
      if (Math.abs((s.getVolume() ?? 1) - volume) > 0.01) s.setVolume(volume).catch(quiet);
    },
  };
}
