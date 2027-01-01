import {
  type PlaybackIn,
  type PlaybackOut,
  playbackAccepts,
  type QueueIn,
  type QueueOut,
  queueAccepts,
} from '@sang/protocol';
import type { LeaveReason, Member, RoomContext, RoomPart } from '@sang/room';
import type { Said } from '@sang/words';
import {
  changeQueue,
  endIfAllDone,
  type FilmNews,
  filmChanges,
  filmTimers,
  leaveOut,
  opened,
  openFailed,
  reachedEnd,
  renew,
  unshare,
} from './films.ts';
import { endBoost, LOOK_MS, mark, press, settle } from './play.ts';
import {
  doings,
  newSeat,
  type Opening,
  position,
  type State,
  type Step,
  start,
  view,
  type Watcher,
  watching,
} from './state.ts';
import { cannot, TIMES, waitingChanges } from './waiting.ts';

export type { FilmNews };

/** The first seconds of a film are only a look at it. */
const KEEP_FROM_S = 5;
/** A new round trip counts when it differs by more than this. */
const RTT_MS = 20;

/** What other parts and the server may ask of it: `ctx.part<PlaybackRoom>('playback')`. */
export interface PlaybackRoom {
  /** The film that is on, and where it is. */
  onNow(): { film: string; at: number } | null;
  /** The server knows more about a film: its copy is ready, or it has another length. Its name here stays. */
  renew(news: FilmNews): void;
  /** Nobody may see this film any more: it goes out of the queue, and stops if it's on. */
  takeOff(film: string, why: Said): void;
}

/**
 * A room's playback: which film is on, where it is, whether it moves, who it waits for, and what comes next.
 *
 * The film moves while someone pressed play, nobody asked to hold on, and every device that plays it is ready.
 * A new film or a jump is a new cue: devices say when they are ready for it, and it starts a moment later for
 * all of them at once.
 */
export function makePlayback(ctx: RoomContext): RoomPart<State, PlaybackIn | QueueIn> & PlaybackRoom {
  let s = start();

  const people = (): Watcher[] =>
    ctx.members().flatMap((m) => {
      const seat = s.seats[m.id];
      // Who shares the film from their device needs its player.
      return seat ? [{ ...m, plays: !m.companion || s.film?.host === m.id, seat }] : [];
    });

  /** Runs one change, then works out whether the film moves and who must hear of it. */
  function step(change: (d: Step) => void) {
    const before = { film: s.film, queue: s.queue, ran: s.line.running };
    const d: Step = {
      s,
      now: ctx.now(),
      people: people(),
      say: ctx.say,
      no: tellNo,
      open: ask,
      keep: (a) => keep(d, a),
    };
    change(d);
    // Someone beside the film plays it only while they share it, so a new film can change who does.
    const after = { ...d, people: people() };
    settle(after);
    if (before.ran && !s.line.running) after.keep();
    s.lookedAt = d.now;
    const said = JSON.stringify({ ...view(after), rev: 0 });
    const news: (PlaybackOut | QueueOut)[] = [];
    // The film goes ahead of the state that names its turn.
    if (s.film !== before.film) news.push({ t: 'pb.film', turn: s.turn, film: s.film });
    // The place isn't compared: it moves by itself. `at` is, and changes with every change to it.
    if (said !== s.told) {
      s.told = said;
      s.rev += 1;
      news.push({ t: 'pb.state', now: d.now, ...view(after) });
    }
    const doing = doings(after);
    const saidDoing = JSON.stringify(doing);
    if (saidDoing !== (s.toldDoing ?? '{}')) {
      s.toldDoing = saidDoing;
      news.push({ t: 'pb.doing', of: doing });
    }
    if (s.queue !== before.queue) news.push({ t: 'q.state', ...s.queue });
    ctx.changed();
    for (const message of news) ctx.send('all', message);
  }

  function tellNo(to: string, text: Said) {
    const member = ctx.member(to);
    if (member) ctx.no(member, 'not_now', text);
  }

  function ask({ id, item, account }: Opening) {
    ctx.ask('film.open', { key: item.key, title: item.title, account }).then(
      (got) => step((d) => (got.ok ? opened(d, id, got) : openFailed(d, id, got.text))),
      () => step((d) => openFailed(d, id, 'Sang couldn’t open it just now. Try again.')),
    );
  }

  function keep({ now, people }: Step, accounts?: string[]) {
    const { film, length, kept } = s;
    const pos = s.over && length ? length : position(s, now);
    const moved = Math.abs(pos - kept.pos) >= 1;
    if (!accounts) s.kept = { at: now, pos };
    if (!film || film.kind === 'shared' || !length || pos < KEEP_FROM_S || !(moved || accounts)) return;
    const who = accounts ?? [
      ...new Set(
        watching(people)
          .filter((p) => !cannot(s, p))
          .map((p) => p.account),
      ),
    ];
    if (!who.length) return;
    // A place that isn't kept is kept the next time.
    ctx.ask('progress.save', { accounts: who, key: film.key, at: pos, length }).then(undefined, () => {});
  }

  function comeIn({ id }: Member) {
    s.seats[id] = newSeat(ctx.now(), s.line.running, TIMES.late, s.seats[id]);
    step(() => {});
  }

  return {
    name: 'playback',
    accepts: { ...playbackAccepts, ...queueAccepts },
    restore(saved) {
      s = saved ?? start();
      // It was being opened when the room stopped.
      if (s.opening) ask(s.opening);
    },
    snapshot: () => s,

    // ---- People ----

    join: comeIn,
    back: comeIn,
    /** The room plays on without them, for now. */
    away: (member) =>
      step((d) => {
        // Now, not when they are taken for gone: they saw no more than this.
        if (!member.companion) d.keep([member.account]);
        const seat = s.seats[member.id];
        if (seat) seat.away = true;
        endBoost(d, member.id);
        endIfAllDone(d);
      }),
    leave(member, why: LeaveReason) {
      const wasAway = s.seats[member.id]?.away;
      delete s.seats[member.id];
      step((d) => {
        const others = d.people.filter((p) => p.plays);
        if (!member.companion && !wasAway) d.keep([member.account]);
        endBoost(d, member.id);
        unshare(d, member.id);
        if (why === 'gone') {
          // They didn't come back: the room pauses, so nobody misses anything while they are away.
          const stillHere = others.some((p) => p.here && p.account === member.account);
          if (member.companion || !s.film || !s.playing || stillHere) return;
          mark(d);
          s.playing = false;
          s.pausedFor = member.name;
          ctx.say(`Paused: ${member.name} lost their connection. Press play to carry on without them.`);
          return;
        }
        // Nobody is left to watch it.
        if (!others.length) s.playing = false;
        endIfAllDone(d);
      });
    },
    companion: comeIn,

    // ---- Messages ----

    message(member, m) {
      const p = people().find((x) => x.id === member.id);
      if (!p) return;
      switch (m.t) {
        case 'pb.time':
          if (m.rtt !== undefined && Math.abs(m.rtt - (p.seat.rtt ?? Number.NEGATIVE_INFINITY)) > RTT_MS) {
            p.seat.rtt = m.rtt;
            ctx.changed();
          }
          return ctx.send(p.id, { t: 'pb.time', a: m.a, b: ctx.now() });
        case 'pb.peer': {
          const host = s.film?.host;
          if (host && m.to !== p.id && (host === p.id || host === m.to))
            ctx.send(m.to, { t: 'pb.peer', from: p.id, data: m.data });
          return;
        }
        case 'pb.cmd':
        case 'q.cmd': {
          let no: Said | '' | undefined;
          step((d) => {
            if (m.t === 'pb.cmd') {
              if (m.turn === s.turn) press(d, m.cmd, p, m.when);
              else if (m.cmd.do !== 'back') no = 'The room moved on to another film.';
            }
            // Someone else pressed Next first.
            else if (m.cmd.do === 'next' && m.turn !== s.turn) no = '';
            else no = changeQueue(d, m.cmd, p);
          });
          return ctx.send(p.id, { t: 'pb.ack', id: m.id, ...(no === undefined ? {} : { no }) });
        }
        case 'pb.ready':
          if (!p.plays || m.cue !== s.cue) return;
          return step((d) => {
            const { t: _, why = 'load', pct, ...said } = m;
            p.seat.said = { ...said, why, at: d.now, ...(pct === undefined ? {} : { pct: Math.round(pct) }) };
            if (m.ready) Object.assign(p.seat, { lateUntil: null, skipped: false });
          });
        case 'pb.doing':
          return step(() => {
            p.seat.doing = { turn: m.turn, is: m.doing };
          });
        case 'pb.starts':
          p.seat.starts = m.ms;
          return ctx.changed();
        case 'pb.length':
          if (!p.plays || m.turn !== s.turn || !s.film || s.length) return;
          return step(() => {
            s.length = m.secs;
          });
        case 'pb.ended':
          if (p.plays && m.turn === s.turn) step((d) => reachedEnd(d, p));
      }
    },
    greet: () => {
      const now = ctx.now();
      return [
        { t: 'pb.film', turn: s.turn, film: s.film },
        { t: 'pb.state', now, ...view({ s, now, people: people() }) },
        { t: 'q.state', ...s.queue },
        { t: 'pb.doing', of: doings({ s, people: people() }) },
      ];
    },

    // ---- Time ----

    wake: (now) =>
      step((d) => {
        filmTimers(d);
        if (s.line.running && now - s.kept.at >= LOOK_MS) d.keep();
      }),
    nextWake() {
      const film = filmChanges({ s });
      const times = [
        ...(film === null ? [] : [film]),
        ...(s.playing ? waitingChanges({ s, people: people() }) : []),
        ...(s.line.running ? [s.kept.at + LOOK_MS] : []),
      ];
      return times.length ? Math.min(...times) : null;
    },

    // ---- For the rest of the room ----

    broughtBy(key) {
      const { now, items, earlier } = s.queue;
      const queued = [now, ...items, ...earlier].flatMap((x) => (x?.key === key ? x.by.account : []));
      return s.opening?.item.key === key ? [...queued, s.opening.account] : queued;
    },
    film: () => {
      if (!s.film) return null;
      const { key, title, thumb = null } = s.film;
      return { key, title, thumb, playing: s.playing };
    },
    onNow: () => (s.film ? { film: s.film.key, at: position(s, ctx.now()) } : null),
    renew: (news) => step((d) => renew(d, news)),
    takeOff: (film, why) => step((d) => leaveOut(d, film, why)),
  };
}
