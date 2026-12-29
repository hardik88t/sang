import type { Native } from '@sang/bridge/web';
import type { CallSession } from '@sang/call/web';

type Switches = { mic: boolean; camera: boolean };

/**
 * The room's call as the phone sees it, so that it goes on with the screen off and has its buttons in the
 * notification. Only in the app. Returns how to stop.
 */
export function phoneInCall(phone: Native, call: CallSession, room: () => string): () => void {
  let told: Switches | null = null;
  let telling = false;
  // Theirs went dark because they left the app, not because they pressed it.
  let resting = false;

  const wanted = (): Switches | null => {
    const { inCall, mic, cam } = call.self.get();
    return inCall ? { mic, camera: cam } : null;
  };
  /** One thing after the other: starting can wait for a person who is reading Android's question. */
  const tell = async () => {
    if (telling) return;
    telling = true;
    for (let now = wanted(); now?.mic !== told?.mic || now?.camera !== told?.camera; now = wanted()) {
      const before = told;
      told = now;
      try {
        if (!now) phone.call.end();
        else if (before) await phone.call.update(now);
        else await phone.call.start({ title: room(), ...now });
      } catch (error) {
        console.warn(error); // the call itself goes on; it may stop with the screen off
      }
    }
    telling = false;
  };

  const stops = [
    call.self.subscribe(() => void tell()),
    phone.call.onButton(({ do: what }) => {
      if (what === 'leave') return call.leave();
      if (what === 'camera') resting = false;
      void call.toggle(what === 'mic' ? 'mic' : 'cam');
    }),
    // With the app out of sight nobody looks at the others, and nobody expects to be filmed. The voices go on.
    phone.app?.onAway(() => {
      call.shown(false);
      resting = call.self.get().cam;
      if (resting) void call.toggle('cam');
    }),
    phone.app?.onResume(() => {
      call.shown(true);
      if (resting && !call.self.get().cam) void call.toggle('cam');
      resting = false;
    }),
  ];
  void tell();
  return () => {
    for (const stop of stops) stop?.();
    if (told) phone.call.end();
  };
}
