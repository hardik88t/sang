import { CallSession, iceServers, type Switches } from '@sang/call/web';
import type { RoomClient } from '@sang/room-client';
import { prefs } from '@/app/prefs.ts';
import { say } from '@/ui';

// How they last left their mic and camera on this device: that's how they join.
const LAST = 'sang-call';

/** The first time, the mic is on and the camera off. */
export function lastSwitches(): Switches {
  try {
    const was = JSON.parse(localStorage.getItem(LAST) ?? '{}');
    return { mic: was.mic !== false, cam: was.cam === true };
  } catch {
    return { mic: true, cam: false };
  }
}

function remember(left: Switches) {
  try {
    localStorage.setItem(LAST, JSON.stringify(left));
  } catch {
    // private mode: as the first time
  }
}

/** This page's side of the room's call, made before the room is joined. It ends with the room. */
export function openCall(room: RoomClient): CallSession {
  const call = new CallSession(room, {
    iceServers,
    sound: () => {
      const { noise, wired, bluetooth } = prefs.get();
      return { noise, headphones: wired, ownMic: bluetooth };
    },
    onSwitched: remember,
    onTurnedOff: (what, by) =>
      say(
        what === 'mic'
          ? `${by} muted you. Tap your circle and press the mic to talk again.`
          : `${by} turned off your camera. Tap your circle to turn it back on.`,
      ),
  });
  let said = '';
  const hear = () => call.hear();
  const stops = [
    prefs.subscribe(call.soundChanged),
    call.self.subscribe(() => {
      const { error } = call.self.get();
      if (error && error !== said) say(error, { bad: true });
      said = error;
    }),
    call.blocked.subscribe(() => {
      if (!call.blocked.get()) return;
      say('Tap anywhere to hear the call');
      addEventListener('pointerdown', hear, { once: true, capture: true });
    }),
    room.status.subscribe(() => {
      if (room.status.get().is !== 'ended') return;
      for (const stop of stops) stop();
      removeEventListener('pointerdown', hear, { capture: true });
      call.dispose();
    }),
  ];
  return call;
}
