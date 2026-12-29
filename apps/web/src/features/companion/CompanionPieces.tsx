import { MonitorPlay, Smartphone } from 'lucide-react';
import { useStore } from '@/app/useStore.ts';
import { Button, SwitchRow } from '@/ui';
import type { Companion } from './companion.ts';

/** A small card at the bottom, when someone comes in on a second device. The film goes on behind it. */
export function CompanionAsk({ companion }: { companion: Companion }) {
  if (!useStore(companion.asks)) return null;
  return (
    <section
      aria-label="Use this device as a companion"
      className="fixed inset-x-3 bottom-[max(0.75rem,var(--safe-b))] z-38 mx-auto max-w-sm rounded-sheet bg-surface p-4 text-text shadow-float"
    >
      <div className="flex items-start gap-3">
        <Smartphone size={20} className="mt-0.5 shrink-0" aria-hidden />
        <p className="min-w-0">
          <b className="block font-semibold text-body">You’re here on another device</b>
          <span className="block text-label text-muted">
            Use this one as a companion? It keeps chat, reactions and the call, and the film plays only on the other.
          </span>
        </p>
      </div>
      <div className="mt-3 flex gap-2 *:flex-1">
        <Button onClick={() => companion.pick('companion')}>Companion</Button>
        <Button look="quiet" onClick={() => companion.pick('here')}>
          Play here too
        </Button>
      </div>
    </section>
  );
}

/** In the film's place on a companion. */
export function CompanionStage({ companion, mini }: { companion: Companion; mini: boolean }) {
  return (
    <div className="absolute inset-0 flex items-end justify-center gap-2 bg-black px-4 pb-14 text-label text-on-film">
      <p className="flex min-h-9 min-w-0 items-center gap-2">
        <MonitorPlay size={16} className="shrink-0" aria-hidden />
        <span className="truncate">{mini ? 'On your other device' : 'Playing on your other device'}</span>
      </p>
      {!mini && (
        <Button small look="film" onClick={() => companion.pick('here')}>
          Play here
        </Button>
      )}
    </div>
  );
}

/** In the room's menu. */
export function CompanionSwitch({ companion }: { companion: Companion }) {
  const on = useStore(companion.on);
  return (
    <SwitchRow
      icon={Smartphone}
      label="Companion device"
      note={on ? 'The film plays on your other device' : 'The film plays here'}
      checked={on}
      onChange={(next) => companion.pick(next ? 'companion' : 'here')}
    />
  );
}
