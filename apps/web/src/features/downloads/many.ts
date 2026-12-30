import type { PlaylistDetails, VideoCard } from '@sang/protocol';
import { t } from '@sang/words';
import { fetched, say } from '@/ui';
import { device } from './device.ts';
import { type AllHere, isComing } from './here.ts';
import { canDownload } from './menu.ts';

/** The button of a playlist: all of it on this device, or no more of it. What's here already stays. */
export function listDownload({ id }: Pick<PlaylistDetails, 'id'>, cards: readonly VideoCard[], here: AllHere) {
  if (!cards.some(canDownload)) return null;
  const coming = cards.filter(({ key }) => isComing(here[key]));
  return coming.length
    ? {
        label: t('Stop downloading ({n})', { n: coming.length }),
        coming: true,
        onPress: () => {
          for (const { key } of coming) void device.pause(key);
        },
      }
    : { label: t('Download'), coming: false, onPress: () => withPart(({ downloadAll }) => downloadAll(id, here)) };
}

type Part = typeof import('./downloadAll.ts');
const withPart = (todo: (part: Part) => Promise<void>) =>
  void fetched(() => import('./downloadAll.ts')).then(todo, (error: Error) => say(error.message, { bad: true }));

/** Those someone picked in a list. */
export const downloadPicked = (videos: readonly VideoCard[], here: AllHere) =>
  withPart(({ downloadThese }) => downloadThese(videos, here));
