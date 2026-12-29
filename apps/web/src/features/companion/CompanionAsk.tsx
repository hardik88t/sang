import { Smartphone } from 'lucide-react';
import { useStore } from '@/app/useStore.ts';
import { Button } from '@/ui';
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
