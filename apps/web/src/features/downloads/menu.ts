import type { VideoCard } from '@sang/protocol';
import { t } from '@sang/words';
import { Download, FileDown, Pause, Trash2 } from 'lucide-react';
import { bytes, type MenuAction, type MenuGroups } from '@/ui';
import { canKeep, device } from './device.ts';
import { type Here, isWhole } from './here.ts';

type Film = Pick<VideoCard, 'key' | 'title'> & Partial<Pick<VideoCard, 'length' | 'thumb' | 'size'>>;
type Line = MenuAction | false;

/** Nothing of YouTube's is ever saved. */
export const canDownload = ({ site, closed }: Pick<VideoCard, 'site' | 'closed'>) =>
  canKeep() && site !== 'youtube' && !closed;

const cardOf = ({ title, length = null, thumb = null }: Film) => ({ title, length, poster: thumb });
export const download = (film: Film, room?: string) =>
  void device.keep(film.key, { card: cardOf(film), ...(room && { room }) });

/** What ⋮ offers to have a film on this device. */
export function downloadLine(film: Film, here: Here | undefined, room?: string): Line {
  const keep = () => download(film, room);
  switch (here) {
    case 'waiting':
    case 'saving':
      return { label: t('Pause the download'), icon: Pause, onSelect: () => void device.pause(film.key) };
    case 'paused':
      return { label: t('Carry on downloading'), icon: Download, onSelect: keep };
    case 'failed':
      return { label: t('Try the download again'), icon: Download, onSelect: keep };
    case 'part':
      return { label: t('Download the rest'), icon: Download, note: t('A part of it is here'), onSelect: keep };
    case 'done':
      return {
        label: t('Keep on this device'),
        icon: Download,
        note: t('Until you delete it, watched or not'),
        onSelect: keep,
      };
    case 'kept':
      return false;
    default:
      return {
        label: t('Download'),
        icon: Download,
        note: film.size
          ? t('{size}, to watch without internet, in Sang', { size: bytes(film.size) })
          : t('To watch without internet, in Sang'),
        onSelect: keep,
      };
  }
}
export const fileLine = (film: Film, here: Here | undefined): Line =>
  isWhole(here) && {
    label: t('Save as a file'),
    icon: FileDown,
    note: t('Outside Sang. It takes the space twice'),
    onSelect: () => void device.toFile(film.key, film.title),
  };
export const deleteLine = ({ key }: Film, here: Here | undefined): Line =>
  here !== undefined && {
    label: isWhole(here) ? t('Delete from this device') : t('Delete what’s here of it'),
    icon: Trash2,
    danger: true,
    onSelect: () => void device.remove(key),
  };

/** For a film the Library doesn't know, such as one from someone else's room. */
export const deviceMenu = (film: Film, here: Here): MenuGroups => [
  [downloadLine(film, here), fileLine(film, here)],
  [deleteLine(film, here)],
];
