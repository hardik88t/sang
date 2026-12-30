import { t } from '@sang/words';
import { Library, Link2 } from 'lucide-react';
import { Button, Emblem } from '@/ui';
import { useStage } from './stage.ts';

/** On the stage while nothing is on. */
export function NoFilm({ room, onPick, onLink }: { room: string; onPick: () => void; onLink: () => void }) {
  const { mini, alone } = useStage();
  // In the corner of another page, or over another app, there is room for which room it is, and the whole of it is one button back.
  if (mini || alone)
    return (
      <div className="flex size-full items-center gap-3 bg-surface px-4 text-text">
        <Emblem name={room} size={44} />
        <div className="min-w-0">
          <p className="truncate font-medium">{room}</p>
          <p className="text-label text-muted">{t('Nothing on yet')}</p>
        </div>
      </div>
    );
  return (
    <div className="grid size-full place-items-center overflow-hidden bg-surface p-4 text-center text-text [container-type:size]">
      {/* Low down in a small box: the circles lie along its top. */}
      <div className="flex max-w-sm flex-col items-center pt-14 [@container_(min-height:330px)]:pt-0">
        <div className="mb-3 hidden [@container_(min-height:330px)]:block">
          <Emblem name={room} size={56} />
        </div>
        <p className="font-voice text-heading side:text-title">{t('What are we watching?')}</p>
        <p className="mt-0.5 text-label text-muted">{t('Whatever you put on starts for everyone.')}</p>
        <div className="mt-3 flex gap-2 side:mt-5">
          <Button look="main" small icon={Library} onClick={onPick}>
            {t('Library')}
          </Button>
          <Button small icon={Link2} onClick={onLink}>
            {t('Paste a link')}
          </Button>
        </div>
      </div>
    </div>
  );
}
