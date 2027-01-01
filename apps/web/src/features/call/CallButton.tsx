import type { CallSession } from '@sang/call/web';
import { t } from '@sang/words';
import { EarOff, Phone, PhoneOff } from 'lucide-react';
import type { MouseEvent } from 'react';
import { useStore } from '@/app/useStore.ts';
import { FilmButton } from '@/screens/room/Controls.tsx';
import { Button, people, say, useHold } from '@/ui';
import { lastSwitches } from './switches.ts';
import './buttons.css';

/** Into the call with the mic and camera as they were last left, and out of it. */
export function CallButton({ call }: { call: CallSession }) {
  const { inCall, busy } = useStore(call.self);
  const size = useStore(call.seats).length;
  return (
    <FilmButton
      label={inCall ? t('Leave the call') : size ? t('Join the call ({size} in it)', { size }) : t('Start a call')}
      icon={inCall ? PhoneOff : Phone}
      on={inCall}
      onClick={() => {
        if (inCall) call.leave();
        else if (!busy) void call.join(lastSwitches());
      }}
      dot={!inCall && size > 0 && <span className="sang-call-count">{size}</span>}
    />
  );
}

/**
 * For the bar with the room's name, while others are in a call and you aren't: the film's own buttons are out of
 * sight while it plays, and a line in the chat is easily missed.
 */
export function JoinCall({ call, nameOf }: { call: CallSession; nameOf: (id: string) => string | undefined }) {
  const { inCall, busy } = useStore(call.self);
  const seats = useStore(call.seats);
  if (inCall || !seats.length) return null;
  const names = [...new Set(seats.flatMap(({ id }) => nameOf(id) ?? []))];
  return (
    <Button
      small
      icon={Phone}
      busy={busy}
      aria-label={
        names.length ? t('Join {names} in the call', { names: people(names) }) : t('Join the others in the call')
      }
      onClick={() => void call.join(lastSwitches())}
      className="shrink-0"
    >
      {t('Join')}
    </Button>
  );
}

/**
 * For the film's sound button: held during a call, it stops the call's sound on this device, and held
 * again it brings it back. A tap stays the film's own.
 *
 *   <IconButton icon={Volume2} {...useHearing(call, 'Mute', mute)} />
 */
export function useHearing(call: CallSession, label: string, onTap: (e: MouseEvent) => void) {
  const { inCall, deaf } = useStore(call.self);
  const hold = useHold(
    inCall
      ? () => {
          call.deafen(!deaf);
          say(
            deaf
              ? t('You can hear the call again')
              : t('You can’t hear the call now. Hold the sound button again to hear it.'),
          );
        }
      : undefined,
    onTap,
  );
  return {
    ...hold,
    'data-hold-menu': '',
    label: inCall
      ? `${label} · ${deaf ? t('Hold to hear the call again') : t('Hold to stop hearing the call')}`
      : label,
    dot: inCall && deaf && (
      <span className="sang-call-deaf">
        <EarOff aria-label={t('Not hearing the call')} />
      </span>
    ),
  };
}
