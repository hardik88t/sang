import type { CallSession } from '@sang/call/web';
import { EarOff, Phone, PhoneOff } from 'lucide-react';
import type { ComponentProps, MouseEvent } from 'react';
import { useStore } from '@/app/useStore.ts';
import { IconButton, say, useHold } from '@/ui';
import { lastSwitches } from './open.ts';
import './buttons.css';

/** Into the call with the mic and camera as they were last left, and out of it. */
export function CallButton({
  call,
  ...rest
}: { call: CallSession } & Omit<ComponentProps<typeof IconButton>, 'label' | 'icon' | 'dot' | 'onClick'>) {
  const { inCall, busy } = useStore(call.self);
  const size = useStore(call.size);
  return (
    <IconButton
      {...rest}
      label={inCall ? 'Leave the call' : size ? `Join the call (${size} in it)` : 'Start a call'}
      icon={inCall ? PhoneOff : Phone}
      disabled={busy && !inCall}
      dot={!inCall && size > 0 && <span className="sang-call-count">{size}</span>}
      onClick={() => (inCall ? call.leave() : void call.join(lastSwitches()))}
    />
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
              ? 'You can hear the call again'
              : 'You can’t hear the call now. Hold the sound button again to hear it.',
          );
        }
      : undefined,
    onTap,
  );
  return {
    ...hold,
    'data-hold-menu': '',
    label: inCall ? `${label} · Hold to ${deaf ? 'hear the call again' : 'stop hearing the call'}` : label,
    dot: inCall && deaf && (
      <span className="sang-call-deaf">
        <EarOff aria-label="Not hearing the call" />
      </span>
    ),
  };
}
