import type { PlaylistDetails, VideoCard } from '@sang/protocol';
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
        label: `Stop downloading (${coming.length})`,
        coming: true,
        onPress: () => {
          for (const { key } of coming) void device.pause(key);
        },
      }
    : { label: 'Download', coming: false, onPress: () => void start(id, here) };
}

const start = (id: string, here: AllHere) =>
  fetched(() => import('./downloadAll.ts')).then(
    ({ downloadAll }) => downloadAll(id, here),
    (error: Error) => say(error.message, { bad: true }),
  );
