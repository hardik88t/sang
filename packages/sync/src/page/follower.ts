// Keeps one player on the room's second. A few times a second it looks at where
// the player is and where the room is, and says what to tell the player: a
// little faster or slower when it's a little off, a jump when it's far off.
// A jump takes a device a while, so jumps land ahead by as much as they take here.
import { SPEEDS } from '@sang/protocol';
import type { Ms, Secs } from '../timeline.ts';

export interface PlayerNow {
  time: Secs;
  paused: boolean;
  /** A jump is under way. */
  seeking: boolean;
  /** It has film to show right here. */
  ready: boolean;
  ended: boolean;
  length: Secs | null;
  rate: number;
  /** There's film loaded at that second, and a little after it. */
  loadedAt?(at: Secs): boolean;
}

export interface RoomNow {
  /** Where the film should be now, and whether it moves. */
  pos: Secs;
  running: boolean;
  /** It starts this many ms from now. */
  startsIn: Ms;
  rate: number;
  /** Goes up with every jump of the room's. */
  cue: number;
}

export type Order = { do: 'play' } | { do: 'pause' } | { do: 'seek'; to: Secs } | { do: 'rate'; rate: number };

export interface FollowLimits {
  /** Further off than this while it plays: jump. */
  jump: Secs;
  /** Further off than this while it stands still: jump. */
  still: Secs;
  /**
   * Off by more than this: start to correct by speed, until nearer than `calm`.
   * `steps`: the only speeds it takes. `over`: looked at this many times first, for a player whose place jitters.
   */
  nudge: { from: Secs; calm: Secs; steps?: readonly number[]; over?: number };
}

/** Standing still is no looser than moving: two devices may each be off by as much, one to either side. */
export const VIDEO: FollowLimits = { jump: 2, still: 0.045, nudge: { from: 0.045, calm: 0.015 } };
/** Nobody to be in step with: a pause stays on the picture it was pressed at, without a jump to the room's exact second. */
export const ALONE: FollowLimits = { ...VIDEO, still: 0.5 };
/** YouTube only takes its own speeds, a jump there shows, and it says its place a few times a second. */
export const YOUTUBE: FollowLimits = { jump: 2, still: 0.3, nudge: { from: 0.15, calm: 0.06, steps: SPEEDS, over: 5 } };

const SETTLE_MS = 700; // after a jump, before the place counts again
const LOADING_MS = 5_000; // the same while nothing is loaded there: another jump would start the loading over
const LANDED_MS = 2_000; // a landing later than this was waiting for film, and says nothing about jumps
const MOST_LEAD_S = 1.5;
const FIRST_LEAD_S = 0.15;
const END_S = 0.5;
/** Its picture stood still anyway, so from here a jump shows less than catching up. */
const AFTER_STALL_S = 0.3;

/** A busy device starts late. Until this long after a start nobody has settled into the sound yet: it may catch up sooner,
    and gets as near as it can. */
const STARTING_MS = 5_000;

/** How much faster or slower, by how far off: too small to hear at first. */
const speedFor = (off: Secs) => (off > 1 ? 0.12 : off > 0.4 ? 0.08 : off > 0.15 ? 0.05 : off > 0.08 ? 0.03 : 0.015);

/** The speed that brings it nearer: its own next step up or down, or a touch faster or slower. */
function towards(off: Secs, rate: number, starting: boolean, steps?: readonly number[]): number {
  const by = Math.min(0.12, speedFor(Math.abs(off)) * (starting ? 2 : 1));
  if (!steps) return Math.round(rate * (1 - by * Math.sign(off)) * 1000) / 1000;
  return (off < 0 ? steps.find((s) => s > rate) : steps.findLast((s) => s < rate)) ?? rate;
}
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0;

/** `cue`: the player goes along already, since that cue. Then it isn't sent there first. */
export function createFollower(limits: FollowLimits = VIDEO, cue = -1) {
  let jumpedAt: Ms = Number.NEGATIVE_INFINITY;
  let measured = true; // where the last jump landed has been looked at
  let lead = FIRST_LEAD_S;
  let correcting = false;
  let lately: Secs[] = []; // how far off it was the last few times
  let asked: number | null = null; // the speed last asked for
  let stalled = false; // it had nothing to show the last time
  let startedAt: Ms | null = null; // when it last began to move
  let onLoaded = false; // where it last went, film was loaded already. Not so when it starts

  return {
    /** Another film: what was learnt about jumps stays. */
    reset() {
      cue = -1;
      jumpedAt = Number.NEGATIVE_INFINITY;
      measured = true;
      correcting = false;
      asked = null;
    },
    /** How long a jump takes here, in seconds. */
    lead: () => lead,

    step(room: RoomNow, player: PlayerNow, now: Ms): Order[] {
      const orders: Order[] = [];
      const end = player.length ?? Number.POSITIVE_INFINITY;
      const target = Math.min(end, room.pos);
      const moving = room.running && room.startsIn <= 0;
      startedAt = moving ? (startedAt ?? now) : null;
      const starting = startedAt !== null && now - startedAt < STARTING_MS;
      const setRate = (rate: number) => {
        if (Math.abs(player.rate - rate) < 0.001 || asked === rate) return;
        asked = rate;
        orders.push({ do: 'rate', rate });
      };
      if (asked !== null && Math.abs(player.rate - asked) < 0.001) asked = null;

      const jumpTo = (to: Secs) => {
        jumpedAt = now;
        lately = [];
        onLoaded = player.loadedAt?.(to) ?? true;
        // Waiting for film to come says nothing about how long a jump takes.
        measured = !moving || !onLoaded;
        correcting = false;
        orders.push({ do: 'seek', to: Math.max(0, Math.min(end, to)) });
      };

      // The last half second plays out by itself, and what's over stays so.
      const atEnd = target >= end - END_S;
      if (player.ended && atEnd) return orders;

      const off = player.time - target;
      const since = now - jumpedAt;
      const settling = since < (player.ready ? SETTLE_MS : LOADING_MS) || (player.seeking && since < LOADING_MS);
      if (room.cue !== cue) {
        // A new place for everyone: go there, unless this player is on it already.
        cue = room.cue;
        if (Math.abs(off) > limits.still) jumpTo(moving ? target + lead * room.rate : target);
        else if (!player.ready) {
          // Opened there, and still loading: that's a jump as well.
          jumpedAt = now;
          onLoaded = false;
        }
        setRate(room.rate);
      } else if (!settling) {
        if (!measured && moving && !player.paused && player.ready) {
          // Landed behind by `-off`: the next one aims further, halfway there at a time.
          measured = true;
          if (since < LANDED_MS) lead = Math.max(0, Math.min(MOST_LEAD_S, lead - off / room.rate / 2));
        }
        const far = Math.abs(off);
        if (!moving) {
          correcting = false;
          // Standing still, but only until someone has loaded: this one may hold film
          // further on, and a jump to where there's none would make them wait for it too.
          if (far > limits.still && (far > limits.jump || player.ready)) jumpTo(target);
          setRate(room.rate);
        } else if (
          far > limits.jump ||
          (stalled && player.ready && far > AFTER_STALL_S && player.loadedAt?.(target + lead))
        ) {
          if (!atEnd) jumpTo(target + lead * room.rate);
          setRate(room.rate);
        } else if (!player.paused && player.ready) {
          const { from, calm, steps, over = 1 } = limits.nudge;
          lately = [...lately, off].slice(-over);
          const was = correcting;
          const most = starting && !steps ? Math.min(from, calm * 2) : from;
          correcting = was ? far > calm : lately.length === over && Math.abs(middle(lately)) > most;
          if (was && !correcting) lately = [];
          setRate(correcting ? towards(off, room.rate, starting, steps) : room.rate);
        } else setRate(room.rate);
      }

      // A player that waits for film where it was sent says it's still jumping.
      // And the first picture comes before there's film as far on as the room is: until then it stays behind.
      if (!player.seeking || !onLoaded)
        stalled = moving && (!player.ready || (stalled && !settling && Math.abs(off) > AFTER_STALL_S));
      if (moving && player.paused) orders.push({ do: 'play' });
      else if (!moving && !player.paused) orders.push({ do: 'pause' });
      return orders;
    },
  };
}
export type Follower = ReturnType<typeof createFollower>;
