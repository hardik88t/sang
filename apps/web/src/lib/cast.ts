// Google Cast: finding a TV (a Chromecast, or a TV with Google Cast in it) and
// telling it what to play. Google's own script does the finding, in Chrome and
// browsers like it, on a computer or an Android phone. The TV runs Google's
// plain player, which fetches the film by its address.
// https://developers.google.com/cast/docs/web_sender
import type { RoomMedia } from '@sang/core';
import type { TvNow, TvOrder } from './castFollow';

const SCRIPT = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
const MEDIA_NAMESPACE = 'urn:x-cast:com.google.cast.media';

// The parts of Google's script used here.
interface CastMedia {
  playerState: TvNow['state'];
  idleReason: string | null;
  playbackRate?: number;
  mediaSessionId: number;
  media: { contentId: string; duration: number | null; customData?: { film?: string } | null } | null;
  getEstimatedTime(): number;
  play(req: null, ok: () => void, bad: (e: unknown) => void): void;
  pause(req: null, ok: () => void, bad: (e: unknown) => void): void;
  stop(req: null, ok: () => void, bad: (e: unknown) => void): void;
  seek(req: { currentTime: number }, ok: () => void, bad: (e: unknown) => void): void;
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
  cast?: { framework: { CastContext: { getInstance(): CastContext }; CastContextEventType: { CAST_STATE_CHANGED: string; SESSION_STATE_CHANGED: string } } };
  chrome?: { cast?: {
    AutoJoinPolicy: { TAB_AND_ORIGIN_SCOPED: string };
    media: {
      DEFAULT_MEDIA_RECEIVER_APP_ID: string;
      StreamType: { BUFFERED: string };
      MediaInfo: new (id: string, type: string) => Record<string, unknown>;
      GenericMediaMetadata: new () => Record<string, unknown>;
      LoadRequest: new (info: unknown) => Record<string, unknown>;
      SeekRequest: new () => { currentTime: number };
    };
  } };
}
const w = () => window as unknown as CastWindow;

export interface CastSnapshot {
  /** This browser can cast. */
  ready: boolean;
  /** There's a TV on this network. */
  found: boolean;
  /** The TV it's on, once connected. */
  tv: string | null;
}
let snap: CastSnapshot = { ready: false, found: false, tv: null };
const listeners = new Set<() => void>();
let loading = false;

const context = () => w().cast!.framework.CastContext.getInstance();
const session = () => (snap.ready ? context().getCurrentSession() : null);

function look() {
  const s = context().getCurrentSession();
  const next = { ready: true, found: context().getCastState() !== 'NO_DEVICES_AVAILABLE', tv: s ? s.getCastDevice().friendlyName || 'TV' : null };
  if (next.found === snap.found && next.tv === snap.tv && snap.ready) return;
  snap = next;
  for (const fn of listeners) fn();
}

/** Get Google's script, once. Nothing happens in a browser that can't cast. */
export function startCast() {
  if (loading || !window.isSecureContext || !('PresentationRequest' in window)) return;
  loading = true;
  w().__onGCastApiAvailable = (ok) => {
    const c = w().chrome?.cast;
    const f = w().cast?.framework;
    if (!ok || !c || !f) return;
    // Only this tab goes back to its TV after a reload: two tabs in two rooms never share one.
    context().setOptions({ receiverApplicationId: c.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: c.AutoJoinPolicy.TAB_AND_ORIGIN_SCOPED });
    context().addEventListener(f.CastContextEventType.CAST_STATE_CHANGED, look);
    context().addEventListener(f.CastContextEventType.SESSION_STATE_CHANGED, look);
    look();
  };
  const s = document.createElement('script');
  s.src = SCRIPT;
  s.async = true;
  s.onerror = () => { loading = false; s.remove(); };
  document.head.append(s);
}

export const castSnapshot = () => snap;
export const onCast = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** The browser's own list of TVs. Resolves false when none was picked. */
export const pickTv = () => context().requestSession().then(() => true, (err: unknown) => {
  if (err !== 'cancel') console.warn('Cast:', err);
  return false;
});
/** Stop the film on the TV and let go of it. */
export const leaveTv = () => session()?.endSession(true);

export type CastSource = { ask: string } | { url: string; type: string } | { no: string };

/** How a TV gets this film: a link Sang makes for it, the film's own link, or why it can't. */
export function castSource(m: RoomMedia | null | undefined, movie: string | null | undefined): CastSource {
  const src = m?.src || m?.url || '';
  if (m?.kind === 'youtube' || m?.kind === 'yt' || movie?.startsWith('yt:')) return { no: 'Sang can’t send YouTube videos to a TV. They play here instead' };
  if (m?.kind === 'p2p' || movie?.startsWith('p2p:')) return { no: 'A film shared from someone’s device can’t go to a TV. It plays here instead' };
  if (src.startsWith('/copies/') || src.startsWith('/api/zip/') || src.startsWith('https://www.googleapis.com/drive/v3/files/')) return { ask: src };
  if (!src.startsWith('https://')) return { no: 'This film can’t go to a TV. It plays here instead' };
  if (m?.kind === 'hls' || /\.m3u8(\?|$)/i.test(src)) return { url: src, type: 'application/x-mpegurl' };
  return { url: src, type: /\.webm(\?|$)/i.test(src) ? 'video/webm' : 'video/mp4' };
}

// Google's player turns away a type it doesn't list, like an MKV's, without
// trying the file. Named an MP4 it tries, and some TVs do play it.
export const castType = (type: string) => (type === 'video/webm' || type === 'application/x-mpegurl' ? type : 'video/mp4');

/** Put a film on the TV. Resolves once the TV has it, rejects if it can't play it. */
export async function loadOnTv(film: { id: string; url: string; type: string; title: string; pos: number; play: boolean }) {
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
}

/** Which film the TV has, by the id it was loaded with. */
export const filmOnTv = () => {
  const m = session()?.getMediaSession();
  return m && m.playerState !== 'IDLE' ? m.media?.customData?.film ?? null : null;
};

/** What the TV is doing. null when it has no film. */
export function tvNow(): TvNow | null {
  const m = session()?.getMediaSession();
  return m ? { state: m.playerState, time: m.getEstimatedTime(), duration: m.media?.duration || 0, rate: m.playbackRate || 1, idleReason: m.idleReason } : null;
}

export function tellTv(order: TvOrder) {
  const s = session();
  const m = s?.getMediaSession();
  const c = w().chrome?.cast;
  if (!s || !m || !c) return;
  const ok = () => {};
  const bad = (e: unknown) => console.warn('Cast:', order.do, e);
  if (order.do === 'play') m.play(null, ok, bad);
  else if (order.do === 'pause') m.pause(null, ok, bad);
  else if (order.do === 'seek') {
    const to = new c.media.SeekRequest();
    to.currentTime = order.to;
    m.seek(to, ok, bad);
  } else {
    // Google's script has no call for the speed, but the TV's player takes the message.
    s.sendMessage(MEDIA_NAMESPACE, { type: 'SET_PLAYBACK_RATE', playbackRate: order.rate, mediaSessionId: m.mediaSessionId, requestId: Date.now() % 1e9 }).catch(bad);
  }
}

export const clearTv = () => {
  const m = session()?.getMediaSession();
  if (m && m.playerState !== 'IDLE') m.stop(null, () => {}, () => {});
};

export const tvSound = () => ({ volume: session()?.getVolume() ?? 1, muted: Boolean(session()?.isMute()) });
export function setTvSound(volume: number, muted: boolean) {
  const s = session();
  if (!s) return;
  const quiet = () => {};
  if (Boolean(s.isMute()) !== muted) s.setMute(muted).catch(quiet);
  if (Math.abs((s.getVolume() ?? 1) - volume) > 0.01) s.setVolume(volume).catch(quiet);
}
