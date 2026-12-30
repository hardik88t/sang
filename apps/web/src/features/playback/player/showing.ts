// The film the room has on, shown on this device: opened, and put on the screen
// it needs. A <video>, YouTube, a TV, the app's own player, or straight from the
// device it's shared from. Until a screen has it, the room hears why this device isn't ready.
import type { Film } from '@sang/protocol';
import { type DriverState, type Engine, type PlaybackClient, type Secs, VIDEO } from '@sang/sync';
import { t } from '@sang/words';
import { Unfetched } from '@/ui';
import type { TvEngine } from '../../cast/engine.ts';
import type { Tv } from '../../cast/tv.ts';
import type { Handover } from './handover.ts';
import type { Suited } from './inside/suit.ts';
import type { PhoneScreen } from './phone.ts';
import { LACKS, type Lack, type Reason, reasonText } from './reasons.ts';
import type { Share } from './share.ts';
import { standIn } from './standIn.ts';
import { CannotOpen, type FilmSource, type Opened, type Screen } from './types.ts';
import type { VideoScreen } from './video.ts';
import type { YouTubeScreen } from './youtube.ts';

export type On = 'video' | 'youtube' | 'app' | 'tv' | 'none';

export interface Showing {
  stage: 'none' | 'opening' | 'on' | 'failed';
  on: On;
  /** The room's film. */
  film: Film | null;
  /** The same film as this device opened it. */
  opened: Opened | null;
  /** It's being made ready on this device, 0 to 100. */
  pct: number | null;
  failed: { why: Reason; text: string } | null;
  /** What its sound is, when nothing here can play it. */
  mute: string | null;
}

export interface ShowingParts {
  client: PlaybackClient;
  engine: Engine;
  source: FilmSource;
  video: VideoScreen;
  youtube: YouTubeScreen;
  /** The app's own player, once a film was asked about there. */
  phone(): PhoneScreen | null;
  handover: Handover;
  share: Share;
  /** The TV it can go to, and what keeps that in time. */
  tv: { device: Tv; engine: TvEngine } | null;
  el: HTMLVideoElement;
  /** This device's id in the room. */
  me(): string | null;
  /** The file this device shares. */
  file(): Blob | null;
  changed(): void;
  /** A film was opened: its captions and sounds are known. */
  opened(film: Opened, inFile: boolean): void;
  /** Looks inside the film for how this device can play it. Throws when it can't. `here`: without the app's own player. */
  suit(film: Opened, here: boolean): Promise<Suited>;
  /** It goes on like this. */
  suited(how: Suited): void;
  said(text: string): void;
}

const NOTHING: Showing = {
  stage: 'none',
  on: 'none',
  film: null,
  opened: null,
  pct: null,
  failed: null,
  mute: null,
};

const isSame = (a: Film | null, b: Film | null) =>
  a?.key === b?.key && a?.version === b?.version && a?.host === b?.host;

export function createShowing(p: ShowingParts) {
  const { client, engine, video, youtube, share, tv } = p;
  let now = NOTHING;
  let turn = -1;
  let run = 0;
  let looked = false; // inside this film
  let strained = false; // it was to go over to the app's player
  let gaveUp = false; // one player couldn't play it: the other has it for good
  let how: Suited | null = null; // and this is how it's played here
  let arrived = false; // on its screen, with a first picture from where the room is
  let opening: AbortController | null = null;
  let before: AbortController | null = null; // of the film that goes on until its finished copy is open
  let objectUrl: string | null = null;

  const set = (patch: Partial<Showing>) => {
    now = { ...now, ...patch };
    p.changed();
  };
  const waiting = standIn(() =>
    now.stage === 'failed' ? { why: 'no' } : now.pct === null ? { why: 'load' } : { why: 'prepare', pct: now.pct },
  );

  function clearScreens(but?: On) {
    p.handover.stop();
    if (but !== 'video') video.clear();
    if (but !== 'youtube') youtube.clear();
    if (but !== 'app') p.phone()?.clear();
    if (but !== 'tv' && tv?.engine.on()) {
      tv.engine.stop();
      tv.device.clear();
    }
  }
  /** `swap`: what's on goes on for now, from the same place. */
  function letGo(swap = false) {
    run += 1;
    if (swap && !before) before = opening;
    else opening?.abort();
    opening = null;
    if (!swap) handedOver();
    share.stop();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  function handedOver() {
    before?.abort();
    before = null;
  }
  function fail(why: Reason, text: string = reasonText(why)) {
    if (now.film) p.source.unable?.(now.film, why);
    set({ stage: 'failed', failed: { why, text }, pct: null });
    engine.use(waiting, turn);
    p.phone()?.clear(); // or the page would stay clear there
    handedOver();
  }

  // ---------- Onto a screen ----------

  function use(screen: Screen, on: On, along = false) {
    clearScreens(on);
    arrived = false;
    engine.use(screen, turn, along);
    set({ stage: 'on', on, pct: null, failed: null });
    handedOver();
  }

  async function show(film: Opened) {
    const me = run;
    if (tv?.device.state.get().name) {
      if (film.kind === 'youtube') p.said(t('YouTube videos can’t go to the TV from here. It plays on this device'));
      else if (await toTv(tv, film, me)) return;
      if (me !== run) return;
    }
    if (film.kind === 'youtube') {
      youtube.load({ id: film.url, at: client.position() });
      use(youtube, 'youtube');
    } else await onVideo(film);
  }
  async function onVideo(film: Opened) {
    if (film.kind === 'file' && (film.check || how || p.handover.costly.get())) return suit(film, run);
    asItIs(film);
  }
  function asItIs(film: Opened) {
    video.load({ url: film.url, hls: film.kind === 'hls', at: client.position() });
    use(video, 'video');
  }

  /** The way this device can play it. `broke`: the player that had it can't, the <video> by itself or the app's own. */
  async function suit(film: Opened, me: number, broke: Reason | null = null) {
    const back = broke !== null && now.on === 'app';
    looked = true;
    let found: Suited;
    try {
      found = (!back && how) || (await p.suit(film, back));
    } catch (err) {
      if (me !== run) return;
      if (err instanceof CannotOpen && !back) fail(err.why, err.message);
      else if (!(err instanceof Unfetched)) fail(broke ?? 'unknown');
      else if (broke) fail(err.replaced ? 'update' : 'offline');
      else if (now.stage === 'on')
        p.said(t('This film’s sound or picture can’t play yet. {why}', { why: err.message }));
      else {
        // The browser may well play it by itself. If something is missing then, it's looked into once more.
        looked = false;
        asItIs(film);
      }
      return;
    }
    if (me !== run) return;
    const { feed, app, mute } = found;
    if (broke && !back && !feed && !app) {
      fail(broke);
      return;
    }
    const first = back || !how;
    how = found;
    if (back) p.opened(film, true); // what the app found in it isn't there in the page
    const phone = p.phone();
    if (app && phone) {
      phone.load({ url: film.url, mime: film.mime, look: app, at: client.position() });
      use(phone, 'app');
    } else if (feed || now.stage !== 'on' || now.on !== 'video') {
      video.load({ url: film.url, feed, at: client.position() });
      use(video, 'video');
    } else phone?.clear(); // it was only asked
    if (first) p.suited(found);
    set({ mute });
  }
  /** true: it's on the TV, or another film came in between. */
  async function toTv(to: { device: Tv; engine: TvEngine }, film: Opened, me: number): Promise<boolean> {
    try {
      if (!p.source.forTv) throw new CannotOpen('tv');
      const { url, type } = await p.source.forTv(film);
      if (me !== run) return true;
      clearScreens('tv');
      engine.use(null);
      to.engine.use({ id: `${film.key} ${film.version ?? ''}`, url, type, title: film.title }, turn);
      set({ stage: 'on', on: 'tv', pct: null, failed: null });
      handedOver();
      return true;
    } catch (err) {
      if (me !== run) return true;
      p.said(err instanceof CannotOpen ? err.message : reasonText('tv'));
      to.device.leave();
      return false;
    }
  }

  // ---------- Opening ----------

  async function open(film: Film, swap: boolean) {
    const me = run;
    opening = new AbortController();
    let got: Opened;
    try {
      got = await p.source.open(film, {
        signal: opening.signal,
        progress: (pct) => {
          if (me === run && !swap) set({ pct: Math.floor(pct) });
        },
      });
    } catch (err) {
      if (me !== run) return;
      if (swap) {
        // The one that's on goes on.
        opening = before;
        before = null;
        return;
      }
      if (err instanceof CannotOpen) fail(err.why, err.message);
      else {
        console.warn('Film:', err);
        fail('unknown');
      }
      return;
    }
    if (me !== run) return;
    looked = strained = gaveUp = false;
    how = null;
    set({ opened: got });
    p.opened(got, true);
    await show(got);
  }

  /** Straight from someone's device. */
  function shared(film: Film) {
    if (tv?.device.state.get().name) p.said(t('Shared films can’t go to the TV from here. It plays on this device'));
    if (film.host === p.me()) {
      const file = p.file();
      if (!file) {
        client.ask({ do: 'unshare' });
        fail('share', t('The file isn’t open here any more. Share it again'));
        return;
      }
      objectUrl = URL.createObjectURL(file);
      const check = !/mp4|webm/.test(file.type);
      const opened: Opened = { key: film.key, title: film.title, kind: 'file', url: objectUrl, file, check };
      set({ opened });
      p.opened(opened, true);
      const me = run;
      void onVideo(opened).then(() => {
        if (me === run && now.stage === 'on' && !share.host(p.el))
          p.said(t('This browser can’t share a film. Try Chrome or Firefox'));
      });
      return;
    }
    p.opened({ key: film.key, title: film.title, kind: 'file', url: '' }, false);
    if (film.host) share.watch(film.host);
  }
  let had: MediaStream | null = null;
  tv?.device.start();
  const unwatch = share.state.subscribe(() => {
    const { role, stream, trouble } = share.state.get();
    if (role !== 'viewer') {
      had = null;
      return;
    }
    if (stream && stream !== had) {
      video.load({ stream });
      use(video, 'video');
    } else if (!stream && trouble && now.stage !== 'failed') fail('share');
    else if (!stream && had) {
      set({ stage: 'opening', on: 'none' });
      engine.use(waiting, turn);
    }
    had = stream;
  });

  function put(film: Film | null, next: number) {
    // The finished copy of what's on: that goes on until the copy is open.
    const swap = next === turn && now.stage === 'on' && !film?.host && Boolean(film);
    letGo(swap);
    turn = next;
    if (!swap) {
      looked = gaveUp = false;
      how = null;
      clearScreens();
      now = { ...NOTHING, film, stage: film ? 'opening' : 'none' };
      engine.use(film ? waiting : null, turn);
    } else now = { ...now, film };
    p.changed();
    if (!film) return;
    if (film.host) shared(film);
    else void open(film, swap);
  }

  function stop() {
    letGo();
    clearScreens();
    engine.use(null);
    now = NOTHING;
    turn = -1;
  }

  return {
    get: () => now,
    turn: () => turn,
    /** Whether there was a picture of it to see. Until then it's black, or a part the others saw long ago:
        while the room moves on, a film that loaded slowly jumps once more. */
    arrived(at: Pick<DriverState, 'time' | 'ready' | 'seeking'>, moving: boolean) {
      arrived ||= at.ready && !at.seeking && !(moving && Math.abs(at.time - client.position()) > VIDEO.jump);
      return arrived;
    },
    /** The room said something: is it still the same film? */
    look() {
      const view = client.view();
      if (!view) return;
      const film = client.film();
      if (view.turn === turn && isSame(film, now.film)) return;
      put(film, view.turn);
    },
    /** The TV was picked, or let go: the same film, somewhere else. */
    moved() {
      if (now.stage !== 'on' || !now.opened || now.film?.host) return;
      const wantsTv = Boolean(tv?.device.state.get().name);
      if (wantsTv === (now.on === 'tv')) return;
      run += 1;
      void show(now.opened);
    },
    /** What's on now is broken for good: the other player may still have it, or the screen says so. */
    broke(why: Reason) {
      if (now.stage !== 'on' || now.on === 'tv') return;
      const other = !gaveUp && (now.on === 'app' || !looked);
      if (why !== 'format' || now.opened?.kind !== 'file' || !other) return fail(why);
      gaveUp = true;
      void suit(now.opened, run, why);
    },
    /** It plays without its sound or its picture. Perhaps it only has to be handed over in another way. */
    lacks(what: Lack) {
      if (now.stage !== 'on' || now.on !== 'video' || now.opened?.kind !== 'file') return;
      if (!looked) return void suit(now.opened, run);
      if (how?.unread) p.said(t(LACKS[what]));
      if (how) how.unread = false; // said once
    },
    /** The page drops too many of its pictures. */
    struggles() {
      if (now.stage !== 'on' || now.on !== 'video' || now.opened?.kind !== 'file' || strained || gaveUp) return;
      strained = p.handover.start(now.opened, turn, (found, phone) => {
        how = found;
        use(phone, 'app', true);
        p.suited(found);
      });
    },
    again() {
      if (now.film) {
        const film = now.film;
        now = NOTHING;
        put(film, turn);
      }
    },
    screen: (): Screen | null =>
      now.stage === 'on' ? { video, youtube, app: p.phone(), tv: null, none: null }[now.on] : null,
    /** Seconds into the film, wherever it plays. */
    time: (): Secs => (now.on === 'tv' && tv ? tv.engine.time() : engine.time()),
    /** Nothing is shown here any more, until `look`. */
    stop,
    /** Out of the room: the TV stops too. */
    end() {
      stop();
      unwatch();
      if (tv?.device.state.get().name) tv.device.leave();
    },
  };
}
