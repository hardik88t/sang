import { CallSession, iceServers, isBlocked } from '@sang/call/web';
import type { RoomClient } from '@sang/room-client';
import { heard, t } from '@sang/words';
import { native } from '@/app/native.ts';
import { prefs } from '@/app/prefs.ts';
import { say } from '@/ui';
import { inEars } from '../phone/ears.ts';
import type { FilmHeard } from '../phone/inCall.ts';
import { remember } from './switches.ts';

/** This page's side of the room's call, made before the room is joined. `close` it with the room. */
export function openCall(room: RoomClient, film: FilmHeard): { call: CallSession; close: () => void } {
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
          ? t('{by} muted you. Tap your circle and press the mic to talk again.', { by })
          : t('{by} turned off your camera. Tap your circle to turn it back on.', { by }),
      ),
  });
  /** In the app there are no browser settings, and it can open the right ones. */
  const tell = (error: string) => {
    const { app } = phone;
    if (!app || !isBlocked(error)) return say(heard(error), { bad: true });
    const camera = error.startsWith('Camera');
    say(camera ? t('Android doesn’t let Sang use your camera') : t('Android doesn’t let Sang use your microphone'), {
      bad: true,
      action: { label: t('Settings'), onClick: () => app.openSettings('app') },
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
      say(t('Tap anywhere to hear the call'));
      addEventListener('pointerdown', hear, { once: true, capture: true });
    }),
  ];
  let closed = false;
  if (phone.app)
    void import('../phone/inCall.ts').then(({ headphonesHelp, phoneInCall }) => {
      if (closed) return;
      stops.push(
        phoneInCall(phone, call, () => room.room.get()?.name ?? ''),
        headphonesHelp(phone, call, film),
      );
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
