import { t } from '@sang/words';
import { CircleX, Plus, Settings2, UsersRound } from 'lucide-react';
import type { MenuGroups } from '@/ui';

/** The `⋮` of a film someone watches alone. */
export const aloneMenu = (does: {
  addVideos: () => void;
  together: () => void;
  settings: () => void;
  stop: () => void;
}): MenuGroups => [
  [{ label: t('Add videos to the queue'), icon: Plus, onSelect: does.addVideos }],
  [
    { label: t('Watch together'), icon: UsersRound, onSelect: does.together },
    { label: t('Settings'), icon: Settings2, onSelect: does.settings },
    { label: t('Stop watching'), icon: CircleX, onSelect: does.stop },
  ],
];
