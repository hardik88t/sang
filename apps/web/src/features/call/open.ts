import { CallSession, iceServers, isBlocked, type Switches } from '@sang/call/web';
import type { RoomClient } from '@sang/room-client';
import { native } from '@/app/native.ts';
import { prefs } from '@/app/prefs.ts';
import { say } from '@/ui';
import { inEars } from '../phone/ears.ts';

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

/** This page's side of the room's call, made before the room is joined. `close` it with the room. */
export function openCall(room: RoomClient): { call: CallSession; close: () => void } {
  const phone = native();
  const call = new CallSession(room, {
    iceServers,
    sound: () => {
      const { noise, wired, bluetooth } = prefs.get();
      return { noise, headphones: wired || inEars(phone.call.audio.get()), ownMic: bluetooth };
    },
    onSwitched: remember,
    onTurnedOff: (what, by) =>
      say(
        what === 'mic'
          ? `${by} muted you. Tap your circle and press the mic to talk again.`
          : `${by} turned off your camera. Tap your circle to turn it back on.`,
      ),
  });
  /** In the app there are no browser settings, and it can open the right ones. */
  const tell = (error: string) => {
    const { app } = phone;
    if (!app || !isBlocked(error)) return say(error, { bad: true });
    say(`Android doesn’t let Sang use your ${error.startsWith('Camera') ? 'camera' : 'microphone'}`, {
      bad: true,
      action: { label: 'Settings', onClick: () => app.openSettings('app') },
    });
  };
  let said = '';
  const hear = () => call.hear();
  const stops = [
    prefs.subscribe(call.soundChanged),
    phone.call.audio.subscribe(call.soundChanged),
    call.self.subscribe(() => {
      const { error } = call.self.get();
      if (error && error !== said) tell(error);
      said = error;
    }),
    call.blocked.subscribe(() => {
      if (!call.blocked.get()) return;
      say('Tap anywhere to hear the call');
      addEventListener('pointerdown', hear, { once: true, capture: true });
    }),
  ];
  let closed = false;
  if (phone.app)
    void import('../phone/inCall.ts').then(({ phoneInCall }) => {
      if (!closed) stops.push(phoneInCall(phone, call, () => room.room.get()?.name ?? ''));
    });
  return {
    call,
    close() {
      closed = true;
      for (const stop of stops) stop();
      removeEventListener('pointerdown', hear, { capture: true });
      call.dispose();
    },
  };
}
