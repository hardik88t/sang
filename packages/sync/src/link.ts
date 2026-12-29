// One connection to a room that mends itself. It notices a connection that died
// without a word (a phone that changed networks, a laptop that slept), and tries
// again at once, then less and less often.
import type { Ms } from './types';

// Every place this runs in has these; the package itself is built without a page's or a server's types.
declare const setTimeout: (fn: () => void, ms: number) => unknown;
declare const clearTimeout: (id: unknown) => void;

export type LinkState = 'off' | 'connecting' | 'open' | 'lost' | 'refused';

/** Close codes. Browsers only let a page close with 1000 or 3000 to 4999. */
export const CLOSE = { leave: 4000, again: 4005 } as const;

export interface Socket {
  send(data: string): void;
  close(code?: number, why?: string): void;
  onopen: ((ev?: any) => void) | null;
  onmessage: ((ev: { data: any }) => void) | null;
  onclose: ((ev: { code: number; reason?: string }) => void) | null;
}

export interface LinkHooks {
  open(): Socket;
  /** Connected: say hello. */
  opened(): void;
  message(msg: unknown): void;
  /** The state changed. With 'refused': the code and words it was closed with. */
  changed(state: LinkState, code?: number, why?: string): void;
  /** true: the room doesn't want us, so don't try again. */
  final(code: number): boolean;
  now?: () => Ms;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  random?: () => number;
}

export const LINK = {
  /** How often to ask if the room is still there. */
  ping: 5_000,
  /** No answer to that for this long: the connection is dead. */
  dead: 8_000,
  /** The same after the device woke up or the network came back. */
  deadAfterWake: 2_500,
  /** A timer this late means the device was asleep. */
  slept: 2_000,
  /** A connection that doesn't open. */
  opening: 10_000,
  retry: [250, 1_000, 2_000, 4_000, 8_000, 15_000, 30_000],
} as const;

/** What the server answers without waking the room up (Cloudflare's auto-response). */
export const PING = 'ping';
export const PONG = 'pong';

export function createLink(hooks: LinkHooks) {
  const now = hooks.now ?? Date.now;
  const setTimer = hooks.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = hooks.clearTimer ?? ((id) => clearTimeout(id));
  const random = hooks.random ?? Math.random;

  let state: LinkState = 'off';
  let socket: Socket | null = null;
  let fails = 0;
  let heardAt = 0;
  /** The first ping nothing has come back for since, and when to give up on it. */
  let waiting: { asked: Ms; due: Ms } | null = null;
  let timers: Record<'retry' | 'ping' | 'dead', unknown> = { retry: null, ping: null, dead: null };

  const clear = (which: keyof typeof timers) => { if (timers[which] !== null) clearTimer(timers[which]); timers[which] = null; };
  const clearAll = () => { clear('retry'); clear('ping'); clear('dead'); };
  const set = (next: LinkState, code?: number, why?: string) => { state = next; hooks.changed(next, code, why); };

  function letGo(code: number, why: string) {
    const s = socket;
    socket = null;
    if (!s) return;
    s.onopen = s.onmessage = s.onclose = null;
    try { s.close(code, why); } catch { /* it's gone already */ }
  }

  function lost(wait?: number) {
    clearAll();
    set('lost');
    const step = LINK.retry[Math.min(fails, LINK.retry.length - 1)]!;
    fails += 1;
    timers.retry = setTimer(connect, wait ?? step * (0.8 + random() * 0.4));
  }

  function ask(patience: Ms) {
    if (!socket || state !== 'open') return;
    try { socket.send(PING); } catch { /* onclose comes */ }
    const at = now();
    // Asking again mustn't give a silent connection more time.
    if (waiting && heardAt < waiting.asked) waiting.due = Math.min(waiting.due, at + patience);
    else waiting = { asked: at, due: at + patience };
    clear('dead');
    timers.dead = setTimer(giveUp, Math.max(0, waiting.due - at));
    clear('ping');
    timers.ping = setTimer(() => ask(LINK.dead), LINK.ping);
  }

  function giveUp() {
    if (!waiting || heardAt >= waiting.asked) return;
    const slept = now() - waiting.due > LINK.slept;
    waiting = null;
    // The device slept through the answer: ask once more before letting go.
    if (slept) { ask(LINK.deadAfterWake); return; }
    letGo(CLOSE.again, 'silent');
    lost(0);
  }

  function connect() {
    clearAll();
    waiting = null;
    letGo(CLOSE.again, 'again');
    set('connecting');
    let s: Socket;
    try { s = hooks.open(); } catch { lost(); return; }
    socket = s;
    timers.dead = setTimer(() => { if (socket === s) { letGo(CLOSE.again, 'slow'); lost(); } }, LINK.opening);
    s.onopen = () => {
      if (socket !== s) return;
      clear('dead');
      heardAt = now();
      set('open');
      hooks.opened();
      timers.ping = setTimer(() => ask(LINK.dead), LINK.ping);
    };
    s.onmessage = ({ data }) => {
      if (socket !== s) return;
      heardAt = now();
      fails = 0;                 // open isn't enough: a server may open and close at once
      if (data === PONG) return;
      let msg: unknown;
      try { msg = JSON.parse(String(data)); } catch { return; }
      hooks.message(msg);
    };
    s.onclose = ({ code, reason }) => {
      if (socket !== s) return;
      socket = null;
      if (!hooks.final(code)) { lost(); return; }
      clearAll();
      set('refused', code, reason);
    };
  }

  return {
    state: () => state,
    start() { if (state === 'off' || state === 'refused') { fails = 0; connect(); } },
    /** Leave on purpose. */
    stop() {
      clearAll();
      letGo(CLOSE.leave, 'left');
      fails = 0;
      if (state !== 'off') set('off');
    },
    send(msg: unknown): boolean {
      if (!socket || state !== 'open') return false;
      try { socket.send(JSON.stringify(msg)); return true; } catch { return false; }
    },
    /** The device woke up, or the network is back: look now, not at the next try. */
    wake() {
      if (state === 'open') ask(LINK.deadAfterWake);
      else if (state === 'lost') { fails = 0; connect(); }
    },
  };
}
export type Link = ReturnType<typeof createLink>;
