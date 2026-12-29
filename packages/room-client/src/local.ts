import { realTimers, type Timers } from '@sang/kit';
import { type MakePart, type RoomConfig, RoomCore, type RoomPorts } from '@sang/room';
import type { Connect } from './transport.ts';

/**
 * A room inside this page, for watching alone: the same room with the same parts, so the
 * player has one way to be told what to do. Nothing goes over the network but what `ask` does.
 * With `saved` and `save` it goes on where it was after the page loads again.
 */
export function localRoom(options: {
  config: RoomConfig;
  parts: readonly MakePart[];
  who: { account: string; name: string };
  ask: RoomPorts['ask'];
  /** What was kept, by key, and how to keep it. */
  saved?: (key: string) => unknown;
  save?: RoomPorts['save'];
  timers?: Timers;
  report?: RoomPorts['report'];
}): Connect {
  const timers = options.timers ?? realTimers;
  return (events) => {
    let open = true;
    let stopWake: (() => void) | null = null;
    // Everything waits a turn, as it would on a network: nobody hears an answer in the middle of asking.
    const later = (run: () => void) =>
      timers.after(0, () => {
        if (open) run();
      });
    const end = (code: number) => {
      if (!open) return;
      open = false;
      stopWake?.();
      core.stop();
      events.closed(code);
    };
    const core = new RoomCore({
      config: options.config,
      parts: options.parts,
      ...(options.saved ? { saved: options.saved } : {}),
      ports: {
        now: timers.now,
        send: (_socket, frame) => later(() => events.heard(frame)),
        close: (_socket, code) => end(code),
        lastHeard: () => null,
        save: options.save ?? (() => {}),
        wakeAt: (time) => {
          stopWake?.();
          stopWake = time === null ? null : timers.after(Math.max(0, time - timers.now()), () => open && core.wake());
        },
        ask: options.ask,
        ...(options.report ? { report: options.report } : {}),
      },
    });
    later(() => {
      core.open({ socket: 'me', ...options.who, at: timers.now() });
      events.opened();
    });
    return {
      send: (frame) => {
        if (frame === 'ping') later(() => events.heard('pong'));
        else later(() => core.heard('me', frame));
      },
      close: (code) => {
        // Now, not a turn later: the page may be going away.
        if (open) core.closed('me', code);
        end(code);
      },
    };
  };
}
