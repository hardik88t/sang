// The film of a room (or of watching solo) on a TV. This device goes on being
// the one in the room: it keeps the TV on the room's second (castFollow.ts),
// has the room wait while the TV loads, and moves on to the next video at the end.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { RoomState } from '@sang/core';
import { api } from './api';
import { castSnapshot, castSource, clearTv, filmOnTv, leaveTv, loadOnTv, onCast, startCast, tellTv, tvNow } from './cast';
import { createCastFollower } from './castFollow';

const TICK_MS = 500;
const LOAD_MS = 45_000;       // a TV that hasn't started by then won't

export function useCast({ enabled, state, title, clock, onLoading, onPress, onEnded, onLength, onFailed }: {
  enabled: boolean;
  state: RoomState | null;
  title: string;
  /** Where the room is, in seconds. */
  clock: () => number;
  onLoading: (loading: boolean, movie: string | null) => void;
  onPress: (what: 'play' | 'pause', pos: number) => void;
  onEnded: () => void;
  onLength: (secs: number) => void;
  onFailed: (why: string) => void;
}) {
  const cast = useSyncExternalStore(onCast, castSnapshot);
  useEffect(() => { if (enabled) startCast(); }, [enabled]);

  const source = castSource(state?.media, state?.movie);
  const can = 'no' in source ? null : 'ask' in source ? source.ask : source.url;
  const why = 'no' in source ? source.no : '';
  const type = 'type' in source ? source.type : '';
  const film = state?.movie && can ? `${state.movie}\n${can.split('?')[0]}` : null;
  const [failed, setFailed] = useState<string | null>(null);      // this film doesn't play on this TV
  useEffect(() => { if (!cast.tv) setFailed(null); }, [cast.tv]);
  const [round, setRound] = useState(0);        // played again after its end
  const on = Boolean(enabled && cast.tv && film && failed !== film);

  const now = useRef({ state, title, clock, onLoading, onPress, onEnded, onLength, onFailed });
  now.current = { state, title, clock, onLoading, onPress, onEnded, onLength, onFailed };

  useEffect(() => {
    if (!on || !film || !can) return undefined;
    const movie = now.current.state?.movie ?? null;
    const follow = createCastFollower();
    let stop = false;
    let loaded = false;
    let begun = false;
    let waiting = true;
    let ended = 0;                // its length, once it's over
    const since = Date.now();
    const giveUp = (said: string) => {
      if (stop) return;
      setFailed(film);
      clearTv();
      now.current.onFailed(said);
    };
    void (async () => {
      now.current.onLoading(true, movie);
      if (filmOnTv() === film) { loaded = true; return; }       // it kept playing while this page reloaded
      let from = { url: can, type };
      if (!type) {
        try { from = await api.castLink(can); } catch (err) { giveUp((err as Error).message); return; }
      }
      if (stop) return;
      try {
        await loadOnTv({ id: film, ...from, title: now.current.title, pos: now.current.clock(), play: Boolean(now.current.state?.running) });
        loaded = true;
      } catch (err) {
        console.warn('Cast:', err);
        giveUp('The TV can’t play this film. It plays here instead');
      }
    })();
    let ticks = 0;
    const tick = () => {
      const st = now.current.state;
      // Said again now and then: picking a film clears who's loading.
      if (waiting && ticks++ % 4 === 3) now.current.onLoading(true, movie);
      if (!begun && Date.now() - since > LOAD_MS) { giveUp('The TV didn’t start this film. It plays here instead'); return; }
      if (ended && st?.running && now.current.clock() < ended - 3) { setRound((n) => n + 1); return; }
      const tv = loaded ? tvNow() : null;
      if (!tv || !st) return;
      if (tv.duration > 0) now.current.onLength(tv.duration);
      const { orders, news } = follow({ running: st.running, playing: st.playing, pos: now.current.clock(), rate: st.rate || 1 }, tv, Date.now());
      if (tv.state === 'PLAYING' || tv.state === 'PAUSED') begun = true;
      orders.forEach(tellTv);
      if (news.loading !== undefined) { waiting = news.loading; now.current.onLoading(waiting, movie); }
      if (news.pressed) now.current.onPress(news.pressed, tv.time);
      if (news.over === 'ended') { ended = tv.duration || st.length || 1; now.current.onEnded(); }
      else if (news.over === 'failed') giveUp('The TV can’t play this film. It plays here instead');
      else if (news.over === 'stopped') leaveTv();
    };
    const timer = window.setInterval(tick, TICK_MS);
    return () => {
      stop = true;
      window.clearInterval(timer);
      if (waiting) now.current.onLoading(false, movie);
    };
  }, [on, film, can, type, round]);

  // The next one plays here: the TV doesn't go on with the last.
  const known = state !== null;          // right after a reload the room hasn't said yet
  useEffect(() => { if (cast.tv && known && !on) clearTv(); }, [cast.tv, known, on]);
  // Out of the room: the TV stops too.
  useEffect(() => () => { if (castSnapshot().tv) leaveTv(); }, []);

  // A phone that sleeps can't keep the TV in step.
  useEffect(() => {
    if (!on || !navigator.wakeLock) return undefined;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const hold = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((l) => { if (done) void l.release(); else lock = l; }, () => { /* not allowed */ });
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', hold);
      void lock?.release().catch(() => {});
    };
  }, [on]);

  return { ready: enabled && cast.ready, found: cast.found, tv: cast.tv, on, why, stop: useCallback(() => leaveTv(), []) };
}
