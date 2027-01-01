import { t } from '@sang/words';
import { SmilePlus } from 'lucide-react';
import { useStore } from '@/app/useStore.ts';
import { FilmButton } from '@/screens/room/Controls.tsx';
import { reactionSettings } from './settings.ts';

/** Among the film's controls: the emoji bar over the film, there or not. */
export function BarButton() {
  const { bar } = useStore(reactionSettings);
  return (
    <FilmButton
      label={bar ? t('Hide the reactions bar (r)') : t('Show the reactions bar (r)')}
      icon={SmilePlus}
      on={bar}
      onClick={() => reactionSettings.set({ bar: !bar })}
    />
  );
}
