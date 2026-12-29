import { useSelect } from '@/app/useStore.ts';
import { Sheet } from '@/ui';
import { KEYS } from '../hands/keys.ts';
import type { Playback } from '../playback.ts';

export function KeysSheet({ playback: { look } }: { playback: Playback }) {
  const open = useSelect(look, (l) => l.keys);
  return (
    <Sheet open={open} onClose={() => look.set({ keys: false })} title="Keys">
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-2.5">
        {KEYS.map(([keys, means]) => (
          <div key={keys} className="contents">
            <dt>
              <kbd className="numbers whitespace-nowrap rounded-chip bg-raised px-2 py-1 font-sans font-semibold text-small">
                {keys}
              </kbd>
            </dt>
            <dd className="text-label">{means}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
