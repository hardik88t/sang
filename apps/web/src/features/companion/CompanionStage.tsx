import { t } from '@sang/words';
import { MonitorPlay } from 'lucide-react';
import { useStage } from '@/screens/room/stage.ts';
import { Button } from '@/ui';
import type { Companion } from './companion.ts';

/** In the film's place on a companion. */
export function CompanionStage({ companion }: { companion: Companion }) {
  const { mini } = useStage();
  return (
    <div className="absolute inset-0 flex items-end justify-center gap-2 bg-black px-4 pb-[calc(var(--foot,0px)+8px)] text-label text-on-film">
      <p className="flex min-h-9 min-w-0 items-center gap-2">
        <MonitorPlay size={16} className="shrink-0" aria-hidden />
        <span className="truncate">{mini ? t('On your other device') : t('Playing on your other device')}</span>
      </p>
      {!mini && (
        <Button small look="film" onClick={() => companion.pick('here')}>
          {t('Play here')}
        </Button>
      )}
    </div>
  );
}
