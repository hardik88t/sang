// Keeps a TV on the room's second. The TV plays the film itself; every half
// second this looks at where it is and where the room is, and says what to tell
// it. A TV is slow to obey (a jump takes it a second or two), so it's given time
// to do as told, and jumps land a little ahead by as much as the last one was late.
// Whether the room waits for it is ready.ts's to say, as for every other player.
export interface RoomNow {
  running: boolean; // the film is moving, for everyone
  playing: boolean; // someone pressed play (it may be waiting for a person to load)
  pos: number;
  rate: number;
}
export interface TvNow {
  state: 'IDLE' | 'PLAYING' | 'PAUSED' | 'BUFFERING' | 'LOADING';
  time: number;
  duration: number;
  rate: number;
  idleReason?: string | null;
}
export type TvOrder = { do: 'play' } | { do: 'pause' } | { do: 'seek'; to: number } | { do: 'rate'; rate: number };
export interface TvNews {
  /** The room waits for this TV, or needn't any more. */
  loading?: boolean;
  /** Someone used the TV's own remote. */
  pressed?: 'play' | 'pause';
  /** The film is over, the TV was stopped by hand, or it can't play this film. */
  over?: 'ended' | 'stopped' | 'failed';
}

export const OFF_BY_S = 1.5; // nearer than this is together
export const OBEY_MS = 2_500; // how long the TV has to do as told
export const SETTLE_MS = 5_000; // after a jump, before its place counts
const STALL_MS = 1_000;
const MAX_LEAD_S = 5;
const RATE_TRIES = 3;

export function createCastFollower() {
  let started = false;
  let waiting = true; // the room was told to wait for it
  let toldAt = -Infinity;
  let seekAt = -Infinity;
  let judged = true; // where the last jump landed has been looked at
  let misses = 0;
  let lead = 0;
  let stallAt: number | null = null;
  let over = false;
  let matched: boolean | null = null; // the last want (playing or not) the TV was seen to follow
  let last: { pos: number; at: number; moving: number } | null = null;
  let rateWanted = 1;
  let rateTries = 0;
  let rateAt = -Infinity;

  return function follow(room: RoomNow, tv: TvNow, now: number): { orders: TvOrder[]; news: TvNews } {
    const orders: TvOrder[] = [];
    const news: TvNews = {};
    const jumped = last !== null && Math.abs(room.pos - (last.pos + ((now - last.at) / 1000) * last.moving)) > OFF_BY_S;
    last = { pos: room.pos, at: now, moving: room.running ? room.rate : 0 };
    if (over) return { orders, news };

    if (tv.state === 'IDLE') {
      if (tv.idleReason === 'FINISHED') news.over = 'ended';
      else if (tv.idleReason === 'ERROR') news.over = 'failed';
      else if (tv.idleReason === 'CANCELLED') news.over = 'stopped';
      if (news.over) over = true;
      return { orders, news };
    }
    if (tv.state === 'BUFFERING' || tv.state === 'LOADING') {
      if (!started || waiting) return { orders, news };
      if (!room.playing) {
        if (now - toldAt > OBEY_MS) {
          toldAt = now;
          orders.push({ do: 'pause' });
        }
        stallAt = null;
      } else if (room.running && now - seekAt > SETTLE_MS) {
        stallAt ??= now;
        if (now - stallAt >= STALL_MS) {
          waiting = true;
          news.loading = true;
        }
      }
      return { orders, news };
    }

    // Playing or paused: it has film to show.
    const playing = tv.state === 'PLAYING';
    stallAt = null;
    started = true;
    if (waiting) {
      waiting = false;
      news.loading = false;
      // The room starts again once it hears this: no pause for the moment between.
      if (playing && room.playing) {
        toldAt = now;
        matched = null;
        return { orders, news };
      }
    }

    if (playing === room.running) matched = room.running;
    else if (
      matched === room.running &&
      now - toldAt > OBEY_MS &&
      now - seekAt > SETTLE_MS &&
      (playing || room.playing)
    ) {
      // It was doing as the room does, and changed by itself: the TV's remote.
      news.pressed = playing ? 'play' : 'pause';
      toldAt = now;
      matched = null;
      return { orders, news };
    } else if (now - toldAt > OBEY_MS || matched !== null) {
      matched = null;
      toldAt = now;
      orders.push({ do: room.running ? 'play' : 'pause' });
    }

    if (room.rate !== rateWanted) {
      rateWanted = room.rate;
      rateTries = 0;
      rateAt = -Infinity;
    }
    if (Math.abs(tv.rate - room.rate) > 0.01 && rateTries < RATE_TRIES && now - rateAt > OBEY_MS) {
      rateTries++;
      rateAt = now;
      orders.push({ do: 'rate', rate: room.rate });
    }

    const end = tv.duration > 0 ? tv.duration : Infinity;
    if (room.pos >= end - 1) return { orders, news }; // the last second plays out by itself
    const off = tv.time - room.pos;
    const settled = now - seekAt > SETTLE_MS * (1 + Math.min(misses, 5));
    if (jumped || settled) {
      const moving = room.running && playing;
      if (!jumped && !judged && moving) {
        judged = true;
        lead = Math.max(0, Math.min(MAX_LEAD_S, lead - off));
        misses = Math.abs(off) > OFF_BY_S ? misses + 1 : 0;
      }
      if (Math.abs(off) > OFF_BY_S) {
        if (jumped) misses = 0;
        judged = !moving;
        seekAt = now;
        orders.push({ do: 'seek', to: Math.min(end - 1, room.pos + (room.running ? lead : 0)) });
      }
    }
    return { orders, news };
  };
}
