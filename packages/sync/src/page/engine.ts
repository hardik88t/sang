// Joins one player to the room: keeps it on the room's second, tells the room
// whether it's ready, how long the film is and when it's over. The player can be
// a <video>, YouTube, a TV or a phone's own: it's a Driver here.
import type { Timers } from '@sang/kit';
import type { NotReady } from '@sang/protocol';
import type { Ms, Secs } from '../timeline.ts';
import type { PlaybackClient } from './client.ts';
import { createFollower, type FollowLimits, type PlayerNow } from './follower.ts';
import { createReadiness } from './ready.ts';

export interface DriverState extends PlayerNow {
  /** There's film loaded at `at`, and a little after it. */
  loadedAt(at: Secs): boolean;
  /** A live stream, or someone else's player: it has no place of its own to keep to. */
  free?: boolean;
  /** Something else than loading keeps it from playing. */
  why?: NotReady;
  pct?: number;
}

export interface Driver {
  limits: FollowLimits;
  read(): DriverState;
  play(): void;
  pause(): void;
  seek(to: Secs): void;
  setRate(rate: number): void;
}

export interface EngineHooks {
  client: PlaybackClient;
  /** With this device's own clock, as the client has it. */
  timers: Timers;
  /** Seconds this device's picture runs ahead of the room, for sound that comes late (Bluetooth). */
  ahead?(): Secs;
}

const STEP_MS = 250;
/** A start that took longer waited for something else, a film to come for instance. */
const START_MS = 600;
/** Said to the room again when it's off by more than this. */
const NEWS_MS = 30;

export function createEngine({ client, timers, ahead = () => 0 }: EngineHooks) {
  const local = timers.now;
  let driver: Driver | null = null;
  let turn = -1; // the film the driver has
  let follower = createFollower();
  let readiness = createReadiness();
  let lengthTold = false;
  let endTold = -1; // the cue whose end was told
  let pausedHere: string | null = null; // what the room was doing when it was
  let wasOnline = false;
  let starts: Ms = 0; // from "play" until the picture moves on this device
  let startsTold: Ms = 0;
  let started: { at: Ms; from: Secs } | null = null; // told to play, and its picture hasn't been seen moving yet
  let stopTimer: (() => void) | null = null;

  const doing = (v: { cue: number; playing: boolean }) => `${v.cue} ${v.playing}`;
  const aheadAt = (rate: number) => ahead() * rate;

  /** The picture moves: how long that took is how much sooner it's told the next time. */
  function learn(p: DriverState) {
    if (!started) return;
    if (p.paused || p.seeking || !p.ready) started = null;
    else if (p.time > started.from) {
      const took = local() - started.at - ((p.time - started.from) / p.rate) * 1000;
      if (took < START_MS) starts = Math.max(0, Math.round(starts ? (starts + took) / 2 : took));
      started = null;
    }
  }

  function again(ms: Ms) {
    stopTimer?.();
    stopTimer = driver ? timers.after(ms, step) : null;
  }

  function step() {
    stopTimer = null;
    const v = client.view();
    if (!driver || !v || v.turn !== turn) {
      again(STEP_MS);
      return;
    }
    const now = client.clock.now();
    const p = driver.read();
    const online = client.online();
    if (online && !wasOnline) {
      readiness.again();
      lengthTold = false;
      startsTold = 0;
    }
    wasOnline = online;
    learn(p);
    if (Math.abs(starts - startsTold) > NEWS_MS && client.tell({ t: 'pb.starts', ms: starts })) startsTold = starts;

    if (p.length && !p.free && !lengthTold)
      lengthTold = v.length !== null || client.tell({ t: 'pb.length', turn, secs: p.length });
    if (p.ended && v.playing && !v.over && endTold !== v.cue && client.tell({ t: 'pb.ended', turn })) endTold = v.cue;

    const pos = client.position(now) + aheadAt(v.rate);
    // The room's next word outranks a pause made on this device.
    if (pausedHere !== null && pausedHere !== doing(v)) pausedHere = null;
    if (pausedHere === null && p.free) {
      if (p.paused === (v.running && v.at <= now)) {
        if (p.paused) driver.play();
        else driver.pause();
      }
    } else if (pausedHere === null) {
      const orders = follower.step(
        { pos, running: v.running, startsIn: v.at - now - starts, rate: v.rate, cue: v.cue },
        p,
        local(),
      );
      for (const o of orders) {
        if (o.do === 'seek') {
          readiness.ownJump(local());
          driver.seek(o.to);
        } else if (o.do === 'rate') driver.setRate(o.rate);
        else if (o.do === 'play') {
          driver.play();
          started = p.ready ? { at: local(), from: p.time } : null;
        } else driver.pause();
      }
    }

    // Ready: it can go on from where the room is. A cue that's only guessed here has no number the room knows.
    const near =
      p.free ||
      Math.abs(p.time - pos) <= Math.max(2, driver.limits.jump) ||
      (p.length !== null && pos >= p.length - 0.5);
    const canPlay = p.ended || (p.ready && !p.seeking && near);
    if (online && Number.isInteger(v.cue)) {
      const said = readiness.step(
        v.cue,
        {
          canPlay,
          moreLoaded: p.loadedAt(p.time),
          ...(p.why ? { why: p.why } : {}),
          ...(p.pct === undefined ? {} : { pct: p.pct }),
        },
        local(),
      );
      if (said && !client.tell({ t: 'pb.ready', ...said, away: Math.round(client.away()) })) readiness.again();
    } else if (!online && !canPlay && v.running && !p.seeking) {
      client.aloneAt(p.time - aheadAt(v.rate)); // by itself, the film waits for this device
    }

    const startsIn = v.running ? v.at - client.clock.now() - starts : 0;
    again(startsIn > 0 && startsIn < STEP_MS ? Math.ceil(startsIn) : STEP_MS);
  }

  return {
    /** The player for this film, or none. `along`: it's in step with the room already. */
    use(next: Driver | null, forTurn = -1, along = false) {
      if (next === driver && forTurn === turn) return;
      driver = next;
      turn = forTurn;
      follower = createFollower(next?.limits, along ? client.view()?.cue : undefined);
      readiness = createReadiness();
      lengthTold = false;
      endTold = -1;
      pausedHere = null;
      started = null;
      again(0);
    },
    /** Something changed: look now, not at the next step. */
    look() {
      again(0);
    },
    /** Paused on this device only (a headset's button, a phone call), until the room's next word. */
    pauseHere(on: boolean) {
      const v = client.view();
      pausedHere = on && v ? doing(v) : null;
      again(0);
    },
    pausedHere: () => pausedHere !== null,
    /** Where this player is, in the room's seconds. */
    time(): Secs {
      const v = client.view();
      return driver && v && !driver.read().free ? Math.max(0, driver.read().time - aheadAt(v.rate)) : client.position();
    },
    step,
    stop() {
      driver = null;
      again(0);
    },
  };
}
export type Engine = ReturnType<typeof createEngine>;
