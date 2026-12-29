// The device's side of the room: what the room last said, and what was pressed
// here since. A button works on this device at once; the room's answer then
// settles it. With the connection gone the film plays on here by the same rules,
// and what's pressed counts for this device alone until the room is back.
import type {
  Film,
  Item,
  PeerWord,
  PlaybackIn,
  PlaybackOut,
  PlaybackState,
  PlayCommand,
  QueueCommand,
  QueueIn,
  QueueOut,
  QueueState,
  Timeline,
} from '@sang/protocol';
import { type Ms, positionAt, type Secs } from '../timeline.ts';
import { createRoomClock } from './clock.ts';

/** No answer to a button for this long: it didn't get there. */
export const ANSWER_MS = 5_000;
/** A new connection asks for the time this often at first, then now and then. */
const ASK_FAST = { times: 5, every: 250 };
const ASK_SLOW_MS = 20_000;
/** While a film is waited for: its bytes are in the way of the room's words then, and a start has to come through. */
const ASK_WAITING_MS = 1_000;
const LATELY_MS = 5_000;

/** What is on in one place, as what puts it on in another: with its second and its queue. */
export type Along = Extract<QueueCommand, { do: 'put' }>;

export interface ClientHooks {
  /** false when there's no connection to send it on. */
  send(msg: PlaybackIn | QueueIn): boolean;
  /** This device's own clock, in ms. It must never be set back. */
  local(): Ms;
  /** What the page shows has changed. */
  changed(): void;
  /** Something pressed here didn't happen, and why. '' when the connection was lost. */
  refused(why: string): void;
  /** Word from the other end of a shared film. */
  peer?(from: string, data: PeerWord): void;
}

interface Pending {
  id: number;
  /** The film it was pressed for. */
  turn: number;
  cmd: PlayCommand;
  when: Ms;
  sentAt: Ms;
  /** Pressed without a connection: it was never sent. */
  alone: boolean;
}

export function createPlaybackClient(hooks: ClientHooks) {
  const clock = createRoomClock(hooks.local);
  let view: PlaybackState | null = null;
  let film: Film | null = null;
  let filmTurn = -1;
  let queue: QueueState | null = null;
  let online = false;
  let fresh = true; // the first word on a new connection counts, whatever came before
  let ids = 0;
  let pending: Pending[] = [];
  const asked = new Map<number, Ms>(); // queue changes on their way
  let shown: PlaybackState | null = null;
  let askedTime = 0;
  let askedAt: Ms = Number.NEGATIVE_INFINITY;
  let words: { at: Ms; took: Ms }[] = []; // how long what the room said lately was on its way

  const nextAsk = () => {
    const waits = shown?.playing && !shown.running && !shown.over && !shown.hold;
    return askedAt + (askedTime < ASK_FAST.times ? ASK_FAST.every : waits ? ASK_WAITING_MS : ASK_SLOW_MS);
  };
  const lately = () => words.filter((w) => hooks.local() - w.at < LATELY_MS);
  /** The room said something, at `b` by its own clock. */
  function heard(b: Ms) {
    clock.heard(b);
    if (clock.rtt() !== null) words = [...lately(), { at: hooks.local(), took: clock.now() - b }];
  }

  /** What was pressed, on top of what the room said: the same as the room will make of it. */
  function guess(): PlaybackState | null {
    if (!view) return null;
    let v = view;
    for (const p of pending) if (p.turn === v.turn) v = after(v, p);
    return v;
  }

  function after(v: PlaybackState, { cmd, when, id, alone }: Pending): PlaybackState {
    const pos = positionAt(v, when, v.length);
    // Alone, it starts and jumps at once. With others it starts when the room says: together.
    const go = (line: Partial<PlaybackState>): PlaybackState => ({ ...v, pos, at: when, ...line });
    const moves = (playing: boolean) => alone && playing;
    switch (cmd.do) {
      case 'play': {
        const back = cmd.from ?? (v.over ? 0 : null);
        return go({
          playing: true,
          over: false,
          hold: null,
          pausedFor: null,
          running: v.running || moves(true),
          ...(back === null ? {} : { pos: back, cue: v.cue + id / 1e6 }),
        });
      }
      case 'pause':
        return go({ playing: false, running: false });
      case 'seek':
        return go({
          pos: Math.min(cmd.to, v.length ?? Number.POSITIVE_INFINITY),
          over: false,
          playing: v.playing || v.over,
          running: moves(v.playing || v.over),
          cue: v.cue + id / 1e6,
        });
      case 'rate':
        return go({ rate: cmd.rate, boost: null });
      case 'boost':
        return cmd.on && !v.boost ? go({ rate: 2 }) : v;
      case 'hold':
        return go({ running: false, hold: v.hold ?? { id: '', name: '' } });
      case 'release':
        return go({ playing: true, hold: null });
      case 'force':
        return v;
      // It plays on from where it is until the room has said what counts.
      case 'back':
        return go({ pos: cmd.to, playing: true, running: true, over: false, cue: v.cue + id / 1e6 });
    }
  }

  function update() {
    shown = guess();
    hooks.changed();
  }

  const self = {
    clock,
    /** What the page shows: the room's word, with what was just pressed here. */
    view: () => shown,
    film: () => (view && filmTurn === view.turn ? film : null),
    queue: () => queue,
    online: () => online,
    /** Where the film should be now, in seconds. */
    position: (now: Ms = clock.now()): Secs => (shown ? positionAt(shown, now, shown.length) : 0),
    timeline: (): Timeline | null => shown,
    /** How long the room's words take to get here at the moment, in ms. */
    away: (): Ms => Math.max(0, ...lately().map((w) => w.took)),

    // ---------- The connection ----------

    connected() {
      const at = !online && shown?.playing && !shown.over ? self.position() : null;
      online = true;
      fresh = true;
      askedTime = 0;
      askedAt = Number.NEGATIVE_INFINITY;
      // What was pressed alone was for this device alone.
      pending = [];
      asked.clear();
      if (at !== null) self.press({ do: 'back', to: at });
      self.tick();
    },
    disconnected() {
      if (!online) return;
      online = false;
      // What was on its way may never have arrived. It holds here until the room says otherwise.
      pending = pending.map((p) => ({ ...p, alone: true }));
      if (asked.size) hooks.refused('');
      asked.clear();
      // Nobody can say they're ready now: a film that was waiting for someone goes on here.
      if (view?.playing && !view.running && !view.hold && !view.over)
        view = { ...view, running: true, at: clock.now(), waiting: [] };
      update();
    },
    /** This device slept, or its clock jumped: ask the room for the time again. */
    woke() {
      clock.reset();
      words = [];
      askedTime = 0;
      askedAt = Number.NEGATIVE_INFINITY;
      self.tick();
    },

    receive(msg: PlaybackOut | QueueOut) {
      switch (msg.t) {
        case 'pb.peer':
          hooks.peer?.(msg.from, msg.data);
          return;
        case 'pb.time':
          clock.answered(msg.a, msg.b);
          heard(msg.b);
          return;
        case 'pb.film':
          film = msg.film;
          filmTurn = msg.turn;
          break;
        case 'pb.state': {
          const { t: _, now, ...v } = msg;
          heard(now);
          if (view && !fresh && v.rev < view.rev) return; // older than what's known
          fresh = false;
          view = v;
          break;
        }
        case 'q.state': {
          const { t: _, ...q } = msg;
          queue = q;
          break;
        }
        case 'pb.ack':
          pending = pending.filter((p) => p.id !== msg.id);
          asked.delete(msg.id);
          if (msg.no) hooks.refused(msg.no);
          break;
      }
      update();
    },

    // ---------- Buttons ----------

    press(cmd: PlayCommand) {
      if (!view) return;
      const id = ++ids;
      const when = clock.now();
      const sent = online && hooks.send({ t: 'pb.cmd', id, turn: view.turn, when, cmd });
      pending = [...pending, { id, turn: view.turn, cmd, when, sentAt: hooks.local(), alone: !sent }];
      update();
    },
    /** Changes the queue, or puts a film on. false when there's no connection. */
    ask(cmd: QueueCommand): boolean {
      const id = ++ids;
      const sent = online && hooks.send({ t: 'q.cmd', id, turn: view?.turn ?? 0, cmd });
      if (sent) asked.set(id, hooks.local());
      else hooks.refused('');
      return sent;
    },

    /** What is on here, as a command that puts it on in another room. null when there is nothing to take along. */
    takeAlong(): Along | null {
      const on = self.film();
      if (!on || on.kind === 'shared') return null;
      const bare = ({ key, title }: Item): Item => ({ key, title });
      const { items = [], earlier = [] } = queue ?? {};
      return {
        do: 'put',
        item: bare(on),
        pos: self.position(),
        play: shown?.playing ?? false,
        ...(items.length || earlier.length ? { queue: { items: items.map(bare), earlier: earlier.map(bare) } } : {}),
      };
    },

    /** Something this device noticed: it's ready, the film is over. false when there's no connection. */
    tell: (msg: PlaybackIn | QueueIn): boolean => online && hooks.send(msg),
    /** Without a connection the film is wherever this device got to. */
    aloneAt(pos: Secs) {
      if (online || !view) return;
      view = { ...view, ...shown, cue: view.cue, pos, at: clock.now() };
      pending = [];
      shown = view;
    },

    /**
     * The connection has been gone for so long that the room paused for `me`, `ago` ms before now. It stands still here
     * as well, or this device would run ahead of the others and be thrown back to them later.
     */
    waitedFor(me: string, ago: Ms) {
      if (online || !view || !shown?.playing || shown.over) return;
      self.aloneAt(self.position(clock.now() - ago));
      view = { ...view, playing: false, running: false, pausedFor: me };
      update();
    },

    /** Call every second or so, and right after connecting: asks the time, and notices what got no answer. */
    tick() {
      const now = hooks.local();
      if (online && now >= nextAsk()) {
        const rtt = clock.rtt();
        if (hooks.send({ t: 'pb.time', a: now, ...(rtt === null ? {} : { rtt }) })) askedTime += 1;
        askedAt = now;
      }
      const lost = pending.filter((p) => !p.alone && now - p.sentAt > ANSWER_MS);
      const late = [...asked].filter(([, at]) => now - at > ANSWER_MS);
      for (const [id] of late) asked.delete(id);
      if (!lost.length && !late.length) return;
      pending = pending.filter((p) => !lost.includes(p));
      hooks.refused('');
      update();
    },
    /** In how many ms tick() has something to do. */
    nextTick: (): Ms => (online ? Math.max(0, nextAsk() - hooks.local()) : Number.POSITIVE_INFINITY),
  };
  return self;
}
export type PlaybackClient = ReturnType<typeof createPlaybackClient>;
