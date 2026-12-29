// A room's playback: which film is on, where it is, whether it moves, who it
// waits for, and what comes next. It runs in the room on the server and, for
// watching alone, inside the page. It knows nothing of sockets, storage or
// timers: whoever runs it passes in what happened and the time, and does what
// it answers.
//
// The film moves while someone pressed play, nobody asked to hold on, and every
// device that plays it is ready. A new film or a jump is a new cue: devices say
// when they're ready for it, and it starts a moment later for all of them at once.
import { positionAt, QUEUE_MAX, type Film, type Item, type Ms, type NotReady, type PlaybackView, type PlayCommand, type QueueCommand, type QueueItem, type Secs, type Timeline, type ToDevice, type ToRoom, type Waiting, type Who } from './types';
import { add, clear, emptyQueue, fits, goTo, move, remove, replace, withId, type From, type QueueState } from './queue';

export const TIMES = {
  /** A device that hasn't said how it's doing with a new cue is waited for this long. */
  unknown: 10_000,
  /** One that said it isn't ready says so again every 5 s. Without that it isn't waited for: it may be gone. */
  stillNotReady: 9_000,
  /** Someone who comes in while the film runs has this long to load before the room waits for them. */
  late: 12_000,
  /** Opening a video. */
  open: 30_000,
  /** Past the film's end with nobody saying so. */
  end: 4_000,
  /** After the first device reached the end, the others have this long to get there too. */
  endTogether: 1_000,
  /** How far back a pause may reach, to the moment it was pressed. */
  back: 1_500,
};

const FILM_END_S = 5;           // an "it ended" from a device counts this near the end
const LEAD = { least: 80, most: 600, spare: 60, unknown: 250 };

export interface SeatInfo {
  /** One per device (or tab), the same after a reconnect. */
  id: string;
  name: string;
  /** The person, who may have more devices here. */
  person: string;
  /** false: a companion, which plays no film. */
  plays: boolean;
}

interface Seat extends SeatInfo {
  joined: Ms;
  /** Its connection broke, and it may come back. */
  away: boolean;
  /** It played to the end of the film on now. */
  done: boolean;
  rtt: number | null;
  /** What it last said about being ready: for which cue, and when. */
  said: { cue: number; ready: boolean; why: NotReady; pct?: number; at: Ms } | null;
  /** It came in while the film ran: the room doesn't wait for it until then, or until it's in step. */
  lateUntil: Ms | null;
  /** The room went on without it, until it's ready again. */
  skipped: boolean;
}

export type Effect =
  | { do: 'send'; to: string | 'all'; msg: ToDevice }
  /** Open a video, then call opened() or openFailed() with this id. */
  | { do: 'open'; id: number; item: Item; by: string | null }
  /** A line in the chat. */
  | { do: 'say'; text: string }
  /** What saved() gives has changed. */
  | { do: 'save' };

export interface SavedPlayback {
  v: 1;
  film: Film | null;
  turn: number;
  cue: number;
  rev: number;
  line: Timeline;
  playing: boolean;
  over: boolean;
  hold: Who | null;
  boost: (Who & { prev: number }) | null;
  pausedFor: string | null;
  length: Secs | null;
  queue: QueueState;
  nextItem: number;
  endAt: Ms | null;
  seats: Array<Pick<Seat, 'id' | 'name' | 'person' | 'plays' | 'away' | 'done' | 'joined' | 'lateUntil' | 'skipped' | 'said' | 'rtt'>>;
}

interface Opening {
  id: number;
  item: Item;
  how: From;
  by: { id: string; name: string } | null;
  pos: Secs;
  play: boolean;
  queue: { items: Item[]; earlier: Item[]; name?: string } | null;
  since: Ms;
}

const many = (n: number) => `${n} ${n === 1 ? 'video' : 'videos'}`;

export function createPlayback(saved: SavedPlayback | null = null) {
  let film: Film | null = saved?.film ?? null;
  let turn = saved?.turn ?? 0;
  let cue = saved?.cue ?? 0;
  let rev = saved?.rev ?? 0;
  let line: Timeline = saved?.line ?? { pos: 0, at: 0, rate: 1, running: false };
  let playing = saved?.playing ?? false;
  let over = saved?.over ?? false;
  let hold = saved?.hold ?? null;
  let boost = saved?.boost ?? null;
  let pausedFor = saved?.pausedFor ?? null;
  let length = saved?.length ?? null;
  let queue = saved?.queue ?? emptyQueue();
  let nextItem = saved?.nextItem ?? 1;
  let opening: Opening | null = null;
  let endAt: Ms | null = saved?.endAt ?? null;         // someone reached the end: it's over for all by then
  let opens = 0;
  const seats = new Map<string, Seat>((saved?.seats ?? []).map((s) => [s.id, { ...s }]));

  // ---------- What one step leaves to do ----------

  let effects: Effect[] = [];
  let told = { view: '', queue: '', film: turn };

  /** Runs one change, then works out whether the film moves and who must hear of it. */
  function step(now: Ms, change: () => void): Effect[] {
    effects = [];
    change();
    settle(now);
    const v = view(now);
    // The position isn't compared: it moves by itself. `at` is, and changes with every change to it.
    const said = JSON.stringify({ ...v, rev: 0 });
    const listed = JSON.stringify(queue);
    const changed = said !== told.view || listed !== told.queue;
    if (changed) rev += 1;
    if (said !== told.view) effects.unshift({ do: 'send', to: 'all', msg: { t: 'pb', now, ...v, rev } });
    // The film goes ahead of the state that names its turn.
    if (told.film !== turn) effects.unshift({ do: 'send', to: 'all', msg: { t: 'pb.film', turn, film } });
    if (listed !== told.queue) effects.push({ do: 'send', to: 'all', msg: queueMsg() });
    if (changed) effects.push({ do: 'save' });
    told = { view: said, queue: listed, film: turn };
    return effects;
  }
  const say = (text: string) => { effects.push({ do: 'say', text }); };
  const tellNo = (to: string, no: string) => { effects.push({ do: 'send', to, msg: { t: 'pb.ack', id: 0, no } }); };
  const queueMsg = (): ToDevice => ({ t: 'q', rev, ...queue });

  function view(now: Ms): PlaybackView {
    return {
      rev, turn, cue, ...line, playing, over,
      waiting: waiting(now),
      unable: [...seats.values()].filter((s) => s.plays && !s.away && cannot(s)).map(({ id, name }) => ({ id, name })),
      hold, boost: boost && { id: boost.id, name: boost.name },
      pausedFor, length,
      opening: opening && { title: opening.item.title, by: opening.by?.name ?? '' },
    };
  }

  // ---------- Who the room waits for ----------

  /** Until when the room waits for this device. null: it doesn't. */
  function waitsUntil(s: Seat): Ms | null {
    if (!film || !s.plays || s.skipped || s.away) return null;
    const said = s.said?.cue === cue ? s.said : null;
    if (said?.ready || said?.why === 'no') return null;
    // Nothing said about this cue yet: that isn't "ready", but it isn't waited for without end.
    return said ? said.at + TIMES.stillNotReady : Math.max(cueAt, s.joined) + TIMES.unknown;
  }
  let cueAt: Ms = saved ? saved.line.at : 0;

  const held = (now: Ms): Seat[] => [...seats.values()].filter((s) => {
    const until = waitsUntil(s);
    return until !== null && now < until && now >= (s.lateUntil ?? 0);
  });
  const waiting = (now: Ms): Waiting[] => held(now).map((s) => {
    const said = s.said?.cue === cue ? s.said : null;
    return { id: s.id, name: s.name, why: said?.why ?? 'load', ...(said?.pct === undefined ? {} : { pct: said.pct }) };
  });

  // ---------- The film's place ----------

  const position = (now: Ms) => positionAt(line, now, length);

  /** Bring the place up to now, before something about it changes. A start still ahead stays ahead. */
  function mark(now: Ms) {
    if (line.running && now > line.at) line = { ...line, pos: position(now), at: now };
  }

  /** A start reaches everyone before it happens: as far ahead as the slowest of them is away. */
  function lead(): Ms {
    const here = [...seats.values()].filter((s) => s.plays && !s.away);
    if (here.length < 2) return 0;
    const far = Math.max(...here.map((s) => (s.rtt === null ? LEAD.unknown : s.rtt / 2 + LEAD.spare)));
    return Math.min(LEAD.most, Math.max(LEAD.least, Math.round(far)));
  }

  const cannot = (s: Seat) => s.said?.cue === cue && s.said.why === 'no' && !s.said.ready;
  /** Everyone here tried, and none can play it: it doesn't run on for nobody. */
  function nobodyCan(): boolean {
    const here = [...seats.values()].filter((s) => s.plays && !s.away);
    return here.length > 0 && here.every(cannot);
  }

  function settle(now: Ms) {
    const run = Boolean(film && playing && !over && !hold && !held(now).length && !nobodyCan());
    if (run === line.running) return;
    mark(now);
    line = { ...line, running: run, at: run ? now + lead() : now };
    if (!run) nobodyLate();         // it stands still anyway, so it waits for everyone
  }
  const nobodyLate = () => { for (const s of seats.values()) s.lateUntil = null; };

  /** The film is at `pos` from now on, and everyone says again when they're ready. */
  function goto(pos: Secs, now: Ms) {
    cue += 1;
    cueAt = now;
    over = false;
    line = { ...line, pos: Math.max(0, length ? Math.min(length, pos) : pos), at: now, running: false };
    endAt = null;
    for (const s of seats.values()) Object.assign(s, { skipped: false, done: false });
    nobodyLate();
  }

  function setRate(rate: number, now: Ms) {
    mark(now);
    line = { ...line, rate };
  }

  function endBoost(id: string, now: Ms) {
    if (boost?.id !== id) return;
    setRate(boost.prev, now);
    boost = null;
  }

  // ---------- Films ----------

  function putOn(next: Film | null, { pos = 0, play = false }: { pos?: Secs; play?: boolean }, now: Ms) {
    if (boost) endBoost(boost.id, now);
    turn += 1;
    film = next;
    length = next?.length || null;
    goto(pos, now);
    playing = Boolean(next) && play;
    hold = null;
    pausedFor = null;
  }

  function open(o: Omit<Opening, 'id' | 'since'>, now: Ms) {
    opens += 1;
    opening = { ...o, id: opens, since: now };
    effects.push({ do: 'open', id: opens, item: { key: o.item.key, title: o.item.title }, by: o.by?.id ?? null });
  }

  /** The next in the queue, or the film stays at its end. */
  function next(now: Ms, by: Opening['by']) {
    const item = queue.items[0];
    if (item) return open({ item, how: { from: 'queue', id: item.id }, by, pos: 0, play: true, queue: null }, now);
    if (!film) return;
    mark(now);
    line = { ...line, pos: length ?? line.pos };
    playing = false;
    over = true;
  }

  function ended(now: Ms) {
    endAt = null;
    if (over || opening) return;          // what's being opened comes next
    if (boost) endBoost(boost.id, now);
    if (typeof film?.until === 'number') {
      playing = false;
      say('That’s as far as the copy goes. Paste a new link to the same film to carry on.');
      return;
    }
    next(now, null);
  }

  /** A film shared from a device goes with that device. */
  function unshare(id: string, now: Ms) {
    if (film?.host === id) putOn(null, {}, now);
  }

  // ---------- Buttons ----------

  function play(cmd: PlayCommand, s: Seat, when: Ms, now: Ms) {
    if (!film) return;
    switch (cmd.do) {
      case 'play':
        if (cmd.from !== undefined || over) goto(cmd.from ?? 0, now);
        playing = true;
        hold = null;
        pausedFor = null;
        return;
      case 'pause': {
        // To the moment they pressed it, not the moment the room heard.
        const at = when > 0 ? Math.min(now, Math.max(when, now - TIMES.back)) : now;
        if (line.running) line = { ...line, pos: position(at), at: now, running: false };
        playing = false;
        endAt = null;
        return;
      }
      case 'seek':
        if (over) playing = true;       // back from the end: it was playing
        goto(cmd.to, now);
        return;
      case 'rate':
        if (cmd.rate === line.rate && !boost) return;
        setRate(cmd.rate, now);
        boost = null;             // a chosen speed outlasts a hold
        say(`${s.name} set the speed to ${cmd.rate === 1 ? 'normal' : `${cmd.rate}×`}`);
        return;
      case 'boost':
        if (!cmd.on) { endBoost(s.id, now); return; }
        if (boost) return;
        boost = { id: s.id, name: s.name, prev: line.rate };
        setRate(2, now);
        say(`${s.name} is holding for 2×`);
        return;
      case 'hold':
        if (hold) return;
        hold = { id: s.id, name: s.name };
        say(`${s.name}: hold on!`);
        return;
      case 'release':
        if (hold) playing = true;
        hold = null;
        return;
      case 'force':
        for (const x of held(now)) x.skipped = true;
        return;
      case 'back':
        if (over || !s.plays || !(playing || pausedFor === s.name) || [...seats.values()].some((x) => x !== s && x.plays && !x.away)) return;
        goto(cmd.to, now);
        playing = true;
        pausedFor = null;
    }
  }

  const newItem = (item: Item, by?: string) => withId(item, `q${nextItem++}`, by);

  /** Why not, or nothing when it's done. */
  function change(cmd: QueueCommand, s: Seat, now: Ms): string | void {
    const by = { id: s.id, name: s.name };
    switch (cmd.do) {
      case 'put':
        open({ item: cmd.item, how: { from: 'new' }, by, pos: cmd.pos ?? 0, play: cmd.play !== false, queue: cmd.queue ?? null }, now);
        return undefined;
      case 'next':
        if (queue.items.length) next(now, by);
        return undefined;
      case 'jump': {
        const ahead = queue.items.find((x) => x.id === cmd.item);
        const item = ahead ?? queue.earlier.find((x) => x.id === cmd.item);
        if (!item) return 'That video isn’t in the queue any more.';
        open({ item, how: { from: ahead ? 'queue' : 'earlier', id: item.id }, by, pos: 0, play: true, queue: null }, now);
        return undefined;
      }
      case 'add': {
        const n = fits(queue, cmd.items.length);
        if (n <= 0) return `The queue is full (${QUEUE_MAX} videos at most).`;
        queue = add(queue, cmd.items.slice(0, n).map((x) => newItem(x, s.name)), cmd.first);
        say(n === 1 && !cmd.name ? `${s.name} added ${cmd.items[0]!.title} to the queue` : `${s.name} added ${many(n)} from ${cmd.name || 'a playlist'} to the queue`);
        return n < cmd.items.length ? `Only ${many(n)} fit in the queue (${QUEUE_MAX} at most).` : undefined;
      }
      case 'move': queue = move(queue, cmd.item, cmd.before); return undefined;
      case 'remove': queue = remove(queue, cmd.item); return undefined;
      case 'clear':
        if (queue.items.length) say(`${s.name} cleared the queue`);
        queue = clear(queue);
        return undefined;
      case 'share': {
        if (!s.plays) return 'This device plays no film, so it can’t share one.';
        const item = newItem({ key: `p2p:${s.id}`, title: cmd.title });
        opening = null;
        putOn({ key: item.key, title: cmd.title, kind: 'p2p', host: s.id, length: cmd.length ?? null }, { play: true }, now);
        queue = goTo(queue, item, { from: 'new' });
        say(`${s.name} is sharing ${cmd.title} from their device`);
        return undefined;
      }
      case 'unshare':
        if (film?.host !== s.id) return undefined;
        say(`${s.name} stopped sharing ${film.title}`);
        unshare(s.id, now);
        return undefined;
    }
  }

  const self = {
    // ---------- People ----------

    /**
     * A device comes in, or back after its connection broke. It should be sent hello() after.
     */
    join(info: SeatInfo, now: Ms): Effect[] {
      return step(now, () => {
        const was = seats.get(info.id);
        seats.set(info.id, {
          ...info, joined: now, away: false, done: false, rtt: was?.rtt ?? null, said: null, skipped: false,
          lateUntil: line.running ? now + TIMES.late : null,
        });
      });
    },
    /** Its connection broke: the room plays on. Then join() when it's back, or gone() when it stayed away. */
    away(id: string, now: Ms): Effect[] {
      return step(now, () => {
        const s = seats.get(id);
        if (!s || s.away) return;
        endBoost(id, now);
        s.away = true;
        allDone(now);
      });
    },
    /** It didn't come back: the room pauses, so nobody misses anything while they're away. */
    gone(id: string, now: Ms): Effect[] {
      return step(now, () => {
        const s = seats.get(id);
        if (!s) return;
        endBoost(id, now);
        seats.delete(id);
        unshare(id, now);
        const others = [...seats.values()].filter((x) => x.plays && !x.away);
        if (!s.plays || !film || !playing || others.some((x) => x.person === s.person)) return;
        mark(now);
        playing = false;
        pausedFor = s.name;
        say(`Paused: ${s.name} lost their connection. Press play to carry on without them.`);
      });
    },
    /** It left on purpose. */
    leave(id: string, now: Ms): Effect[] {
      return step(now, () => {
        if (!seats.has(id)) return;
        endBoost(id, now);
        unshare(id, now);
        seats.delete(id);
        // Nobody is left to watch it.
        if (![...seats.values()].some((s) => s.plays)) playing = false;
        allDone(now);
      });
    },
    /** It plays the film from now on, or no longer (a companion); or it has a new name. */
    change(id: string, info: Partial<Pick<SeatInfo, 'plays' | 'name'>>, now: Ms): Effect[] {
      return step(now, () => {
        const s = seats.get(id);
        if (!s) return;
        if (info.plays === true && !s.plays) Object.assign(s, { joined: now, lateUntil: line.running ? now + TIMES.late : null, said: null });
        if (info.plays === false && film?.host === id) return;      // it's sharing the film: that needs its player
        Object.assign(s, info);
      });
    },

    // ---------- Messages ----------

    message(id: string, msg: ToRoom, now: Ms): Effect[] {
      const s = seats.get(id);
      if (!s) return [];
      if (msg.t === 'time') {
        if (msg.rtt !== undefined) s.rtt = msg.rtt;
        return [{ do: 'send', to: id, msg: { t: 'time', a: msg.a, b: now } }];
      }
      if (msg.t === 'pb.peer') {
        const between = film?.host && msg.to !== id && (film.host === id || film.host === msg.to) && seats.has(msg.to);
        return between ? [{ do: 'send', to: msg.to, msg: { t: 'pb.peer', from: id, data: msg.data } }] : [];
      }
      if (msg.t === 'pb.cmd' || msg.t === 'q.cmd') {
        let no: string | void;
        const out = step(now, () => {
          if (msg.t === 'pb.cmd') {
            if (msg.turn === turn) play(msg.cmd, s, msg.when, now);
            else if (msg.cmd.do !== 'back') no = 'The room moved on to another film.';
          } else if (msg.cmd.do === 'next' && msg.turn !== turn) no = '';      // someone else did it first
          else no = change(msg.cmd, s, now);
        });
        return [...out, { do: 'send', to: id, msg: { t: 'pb.ack', id: msg.id, ...(no! ? { no } : {}) } }];
      }
      return step(now, () => {
        switch (msg.t) {
          case 'pb.ready':
            if (!s.plays || msg.cue !== cue) return;
            s.said = { cue, ready: msg.ready, why: msg.ready ? 'load' : msg.why ?? 'load', at: now, ...(msg.pct === undefined ? {} : { pct: msg.pct }) };
            if (msg.ready) Object.assign(s, { lateUntil: null, skipped: false });
            return;
          case 'pb.length':
            if (s.plays && msg.turn === turn && film && !length) length = msg.secs;
            return;
          case 'pb.ended':
            if (!s.plays || msg.turn !== turn || !playing) return;
            if (length && position(now) < length - FILM_END_S) return;     // its file is shorter than the film
            s.done = true;
            endAt ??= now + TIMES.endTogether;
            allDone(now);
        }
      });
    },

    // ---------- Opening ----------

    opened(id: number, got: Film, now: Ms): Effect[] {
      return step(now, () => {
        const o = opening;
        if (o?.id !== id) return;           // something else was asked for since
        opening = null;
        const item = o.how.from === 'new' ? newItem({ key: o.item.key, title: got.title || o.item.title }, o.by?.name) : { ...o.item, title: got.title || o.item.title } as QueueItem;
        putOn(got, { pos: o.pos, play: o.play }, now);
        queue = goTo(queue, item, o.how);
        if (o.queue) {
          queue = replace(queue, o.queue.items.map((x) => newItem(x, o.by?.name)), o.queue.earlier.map((x) => newItem(x)));
          if (o.queue.items.length && o.by) say(`${o.by.name} queued ${many(Math.min(QUEUE_MAX, o.queue.items.length))} from ${o.queue.name || 'a playlist'}`);
        }
        say(o.by ? `${o.by.name} put on ${item.title}` : `Next: ${item.title}`);
      });
    },
    openFailed(id: number, why: string, now: Ms): Effect[] {
      return step(now, () => {
        const o = opening;
        if (o?.id !== id) return;
        opening = null;
        if (o.by) tellNo(o.by.id, why);
        if (o.how.from !== 'queue' || o.by) return;
        // The queue moved on by itself: this one goes, and the one after it is tried.
        queue = remove(queue, o.how.id);
        say(`${o.item.title} didn’t open, so it was left out. ${why}`);
        next(now, null);
      });
    },
    /** What's known about the film on now has changed (a copy is ready, say). `again`: players load it anew. */
    refresh(patch: Partial<Film>, now: Ms, again = false): Effect[] {
      return step(now, () => {
        if (!film) return;
        film = { ...film, ...patch, key: film.key };
        if (again) {
          mark(now);
          goto(line.pos, now);
        }
        effects.push({ do: 'send', to: 'all', msg: { t: 'pb.film', turn, film } }, { do: 'save' });
      });
    },
    /** Take the film off, when it's gone from where it was. */
    takeOff(now: Ms): Effect[] {
      return step(now, () => {
        putOn(null, {}, now);
        queue = { ...queue, now: null };
      });
    },

    // ---------- Time ----------

    /** Call at nextWake(), or any time. */
    wake(now: Ms): Effect[] {
      return step(now, () => {
        if (opening && now - opening.since >= TIMES.open) {
          const o = opening;
          if (o.by) tellNo(o.by.id, `${o.item.title} took too long to open.`);
          opening = null;
          if (o.how.from === 'queue' && !o.by) {
            queue = remove(queue, o.how.id);
            next(now, null);
          }
        }
        if (!opening && (endsAt() ?? Infinity) <= now) ended(now);
      });
    },
    /** When something will change by itself. null: nothing will. */
    nextWake(now: Ms): Ms | null {
      const times: Ms[] = [];
      const end = endsAt();
      if (opening) times.push(opening.since + TIMES.open);
      else if (end !== null) times.push(end);
      for (const s of seats.values()) {
        const until = playing ? waitsUntil(s) : null;
        if (until === null || until <= now) continue;               // not waited for, or no longer
        const from = s.lateUntil ?? 0;
        if (from <= now) times.push(until);
        else if (from < until) times.push(from);
      }
      return times.length ? Math.max(now, Math.min(...times)) : null;
    },

    // ---------- Reading ----------

    /** Everything a device needs when it comes in. */
    hello(now: Ms): ToDevice[] {
      return [{ t: 'pb.film', turn, film }, { t: 'pb', now, ...view(now) }, queueMsg()];
    },
    view,
    position,
    film: () => film,
    queue: () => queue,
    /** This video is on, queued, or was on earlier: whoever is here may open it. */
    has: (key: string): boolean => [film, opening?.item, queue.now, ...queue.items, ...queue.earlier].some((x) => x?.key === key),
    seats: (): ReadonlyArray<SeatInfo & { away: boolean }> => [...seats.values()].map(({ id, name, person, plays, away }) => ({ id, name, person, plays, away })),
    saved(): SavedPlayback {
      return { v: 1, film, turn, cue, rev, line, playing, over, hold, boost, pausedFor, length, queue, nextItem, endAt, seats: [...seats.values()].map((s) => ({ ...s })) };
    },
    /** After a restart: the devices whose connections survived. The rest are away. */
    returned(ids: Iterable<string>, now: Ms): Effect[] {
      const here = new Set(ids);
      return step(now, () => {
        for (const s of seats.values()) s.away ||= !here.has(s.id);
      });
    },
  };

  /** Everyone who watches has reached the end. */
  function allDone(now: Ms) {
    if (endAt !== null && [...seats.values()].every((s) => s.done || !s.plays || s.away || s.skipped)) ended(now);
  }

  /** When the film is over, whatever the devices say. */
  function endsAt(): Ms | null {
    return endAt ?? (line.running && length ? line.at + ((length - line.pos) / line.rate) * 1000 + TIMES.end : null);
  }

  return self;
}

export type Playback = ReturnType<typeof createPlayback>;
