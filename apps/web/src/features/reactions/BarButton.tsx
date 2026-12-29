import { SmilePlus } from 'lucide-react';
import type { ComponentProps } from 'react';
import { useStore } from '@/app/useStore.ts';
import { IconButton } from '@/ui';
import { SolidFace } from './SolidFace.tsx';
import { reactionSettings } from './settings.ts';

/** Among the film's controls: the emoji bar over the film, there or not. */
export function BarButton(rest: Omit<ComponentProps<typeof IconButton>, 'label' | 'icon' | 'onClick'>) {
  const { bar } = useStore(reactionSettings);
  return (
    <IconButton
      {...rest}
      label={bar ? 'Hide the reactions bar (r)' : 'Show the reactions bar (r)'}
      icon={bar ? SolidFace : SmilePlus}
      aria-pressed={bar}
      onClick={() => reactionSettings.set({ bar: !bar })}
    />
  );
}
