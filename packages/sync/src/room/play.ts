// The film's place and what moves it: the buttons, and whether it runs.
import type { PlayCommand } from '@sang/protocol';
import { type Ms, positionAt, type Secs, within } from '../timeline.ts';
import { position, type Step, type Watcher, watching } from './state.ts';
import { holdsUp, lead, nobodyCan } from './waiting.ts';

/** While the film runs the room looks at it this often: it keeps the places, and knows it is running. */
export const LOOK_MS = 15_000;
/** Not looked at for longer: the room wasn't there (a restart, a page that was closed). */
const GAP_MS = LOOK_MS + 5_000;
/** How far back a pause may reach, to the moment it was pressed. */
const BACK_MS = 1_500;

/** Brings the place up to now, before something about it changes. A start still ahead stays ahead. */
export function mark({ s, now }: Step, at: Ms = now) {
  if (s.line.running && at > s.line.at) s.line = { ...s.line, pos: positionAt(s.line, at, s.length), at: now };
}

const nobodyLate = (d: Step) => {
  for (const p of d.people) p.seat.lateUntil = null;
};

/** The film is at `pos` from now on, and everyone says again when they are ready. */
export function goTo(d: Step, pos: Secs) {
  const { s, now } = d;
  s.cue += 1;
  s.cueAt = now;
  s.over = false;
  s.endAt = null;
  s.line = { ...s.line, pos: within(pos, s.length), at: now, running: false };
  for (const { seat } of d.people) Object.assign(seat, { skipped: false, done: false });
  nobodyLate(d);
}

/** Lets it run or stand still, by all that decides it. */
export function settle(d: Step) {
  const { s, now, people } = d;
  const run =
    s.film !== null &&
    s.playing &&
    !s.over &&
    !s.hold &&
    watching(people).length > 0 &&
    holdsUp(d).length === 0 &&
    !nobodyCan(d);
  if (run === s.line.running) return;
  if (!run) {
    mark(d, now - s.lookedAt > GAP_MS ? s.lookedAt : now);
    // It stands still anyway, so it waits for everyone.
    nobodyLate(d);
  } else s.kept = { ...s.kept, at: now };
  s.line = { ...s.line, running: run, at: run ? now + lead(d) : now };
}

function setRate(d: Step, rate: number) {
  mark(d);
  d.s.line = { ...d.s.line, rate };
}

/** Lets go of 2×, if it is this member who holds it. */
export function endBoost(d: Step, id: string | undefined = d.s.boost?.id) {
  const { boost } = d.s;
  if (!boost || boost.id !== id) return;
  setRate(d, boost.before);
  d.s.boost = null;
}

export function press(d: Step, cmd: PlayCommand, p: Watcher, when: Ms) {
  const { s, now } = d;
  if (!s.film) return;
  switch (cmd.do) {
    case 'play':
      if (cmd.from !== undefined || s.over) goTo(d, cmd.from ?? 0);
      s.playing = true;
      s.hold = null;
      s.pausedFor = null;
      return;
    case 'pause': {
      // To the moment they pressed it, not the moment the room heard.
      const at = when > 0 ? Math.min(now, Math.max(when, now - BACK_MS)) : now;
      if (s.line.running) s.line = { ...s.line, pos: position(s, at), at: now, running: false };
      s.playing = false;
      s.endAt = null;
      return;
    }
    case 'seek':
      if (s.over) s.playing = true; // back from the end: it was playing
      goTo(d, cmd.to);
      return;
    case 'rate':
      if (cmd.rate === s.line.rate && !s.boost) return;
      setRate(d, cmd.rate);
      s.boost = null; // a chosen speed outlasts a hold
      d.say(cmd.rate === 1 ? `${p.name} set the speed to normal` : `${p.name} set the speed to ${cmd.rate}×`);
      return;
    case 'boost':
      if (!cmd.on) return endBoost(d, p.id);
      if (s.boost) return;
      s.boost = { id: p.id, name: p.name, before: s.line.rate };
      setRate(d, 2);
      d.say(`${p.name} is holding for 2×`);
      return;
    case 'hold':
      if (s.hold) return;
      s.hold = { id: p.id, name: p.name };
      d.say(`${p.name}: hold on!`);
      return;
    case 'release':
      if (s.hold) s.playing = true;
      s.hold = null;
      return;
    case 'force':
      for (const x of holdsUp(d)) x.seat.skipped = true;
      return;
    case 'back': {
      const alone = watching(d.people).every((x) => x.id === p.id);
      if (s.over || !p.plays || !alone || !(s.playing || s.pausedFor === p.name)) return;
      goTo(d, cmd.to);
      s.playing = true;
      s.pausedFor = null;
    }
  }
}
