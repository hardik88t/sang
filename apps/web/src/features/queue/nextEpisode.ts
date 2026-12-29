import { type Item, routes } from '@sang/protocol';
import { api } from '@/app/api.ts';
import { videosIn } from '../library/playlistFrom.ts';
import { itemOf } from './bring.ts';

/** The video after this one in the folder it came from. null: it isn't from a folder, or it's the last one there. */
export async function nextEpisode(key: string): Promise<Item | null> {
  const { playlists } = await api(routes.library.video, { key });
  const list = playlists.find(({ follows }) => follows === 'drive_folder' || follows === 'zip');
  if (!list) return null;
  let folder: string | null | undefined; // of the one that was on
  for await (const videos of videosIn(list.id))
    for (const video of videos) {
      if (video.key === key) folder = video.folder;
      else if (folder !== undefined && !video.hidden && !video.closed)
        return video.folder === folder ? itemOf(video) : null;
    }
  return null;
}
