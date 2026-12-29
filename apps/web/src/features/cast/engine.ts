// A room's film on a TV. This device goes on being the one in the room: it keeps
// the TV on the room's second, has the room wait while the TV loads, and says
// when the film is over there.
import type { Timers } from '@sang/kit';
import { createReadiness, type Ms, type PlaybackClient, type Secs } from '@sang/sync';
import { createCastFollower, OFF_BY_S, SETTLE_MS } from './follow.ts';
import type { Tv, TvFilm } from './tv.ts';

const TICK_MS = 500;
/** A TV that hasn't started by then won't. */
const LOAD_MS = 45_000;

export interface TvEngineHooks {
  client: PlaybackClient;
  tv: Tv;
  timers: Timers;
  /** It can't play this film. */
  failed(why: 'cannot' | 'late'): void;
}

export function createTvEngine({ client, tv, timers, failed }: TvEngineHooks) {
  const local = timers.now;
  let run = 0;
  let stopTimer: (() => void) | null = null;
  let turn = -1;
  let film: Omit<TvFilm, 'pos' | 'play'> | null = null;
  let follow = createCastFollower();
  let readiness = createReadiness();
  let loaded = false; // the TV took the film
  let begun = false; // it has shown some of it
  let since: Ms = 0;
  let cue = -1;
  let cueAt: Ms = 0;
  let over = false;
  let lengthTold = false;
  let wasOnline = false;

  function stop() {
    run += 1;
    film = null;
    stopTimer?.();
    stopTimer = null;
  }
  function giveUp(why: 'cannot' | 'late') {
    stop();
    tv.clear();
    failed(why);
  }

  async function put() {
    const me = ++run;
    follow = createCastFollower();
    loaded = begun = over = false;
    since = local();
    if (!film) return;
    const f = film;
    if (tv.has() === f.id)
      loaded = true; // it kept playing while this page reloaded
    else {
      try {
        await tv.load({ ...f, pos: client.position(), play: Boolean(client.view()?.running) });
      } catch (err) {
        console.warn('Cast:', err);
        if (me === run) giveUp('cannot');
        return;
      }
      if (me !== run) return;
      loaded = true;
    }
  }

  function step() {
    stopTimer = timers.after(TICK_MS, step);
    const v = client.view();
    if (!film || !v || v.turn !== turn) return;
    const now = local();
    const online = client.online();
    if (online && !wasOnline) {
      readiness.again();
      lengthTold = false;
    }
    wasOnline = online;
    if (v.cue !== cue) {
      cue = v.cue;
      cueAt = now;
      if (over) void put(); // played again after its end
    }
    if (!begun && now - since > LOAD_MS) {
      giveUp('late');
      return;
    }

    const at = loaded ? tv.now() : null;
    const pos = client.position();
    const showing = at?.state === 'PLAYING' || at?.state === 'PAUSED';
    if (at && !over) {
      const { orders, news } = follow(
        { running: v.running && v.at <= client.clock.now(), playing: v.playing, pos, rate: v.rate },
        at,
        now,
      );
      begun ||= showing;
      for (const o of orders) tv.tell(o);
      if (at.duration > 0 && !lengthTold)
        lengthTold = v.length !== null || client.tell({ t: 'pb.length', turn, secs: at.duration });
      if (news.pressed) client.press({ do: news.pressed });
      if (news.over === 'ended') {
        over = true;
        client.tell({ t: 'pb.ended', turn });
      } else if (news.over === 'failed') {
        giveUp('cannot');
        return;
      } else if (news.over === 'stopped') {
        stop();
        tv.leave();
        return;
      }
    }
    if (!online || !Number.isInteger(v.cue)) return;
    const there = Math.abs((at?.time ?? 0) - pos) < OFF_BY_S || now - cueAt > SETTLE_MS;
    const said = readiness.step(v.cue, { canPlay: over || (showing && there), moreLoaded: true }, now);
    if (said && !client.tell({ t: 'pb.ready', ...said })) readiness.again();
  }

  return {
    /** Put this film on the TV, for this turn of the room. */
    use(next: Omit<TvFilm, 'pos' | 'play'>, forTurn: number) {
      if (film?.id === next.id && film.url === next.url && turn === forTurn) return;
      stop();
      film = next;
      turn = forTurn;
      cue = client.view()?.cue ?? -1;
      cueAt = local();
      readiness = createReadiness();
      lengthTold = false;
      void put();
      step();
    },
    /** Another film plays here instead, or nothing does. */
    stop,
    on: () => film !== null,
    time: (): Secs => tv.now()?.time ?? client.position(),
  };
}
export type TvEngine = ReturnType<typeof createTvEngine>;
