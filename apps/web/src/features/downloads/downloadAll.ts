import { routes, type VideoCard } from '@sang/protocol';
import { api, sentence } from '@/app/api.ts';
import { say } from '@/ui';
import { type AllHere, isComing } from './here.ts';
import { canDownload, download } from './menu.ts';

/** All videos of a playlist, also those the page hasn't read yet. */
async function allOf(id: string): Promise<VideoCard[]> {
  const videos: VideoCard[] = [];
  let next: string | null = '';
  while (next !== null) {
    const more: Record<string, string> = next ? { cursor: next } : {};
    const page = await api(routes.library.videos, { in: id as `list:${string}`, ...more });
    videos.push(...page.videos);
    next = page.next;
  }
  return videos;
}

/** One after another, from the first. */
export async function downloadAll(id: string, here: AllHere): Promise<void> {
  try {
    const wanted = (await allOf(id)).filter((video) => canDownload(video) && !video.hidden);
    const missing = wanted.filter(({ key }) => here[key] !== 'kept' && !isComing(here[key]));
    for (const video of missing) download(video);
    if (!missing.length) say('All of it is on this device already');
  } catch (error) {
    say(sentence(error), { bad: true });
  }
}
