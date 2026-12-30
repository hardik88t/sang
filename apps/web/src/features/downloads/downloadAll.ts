import { routes, type VideoCard } from '@sang/protocol';
import { t } from '@sang/words';
import { api, sentence } from '@/app/api.ts';
import { say } from '@/ui';
import { device } from './device.ts';
import { type AllHere, isComing } from './here.ts';
import { canDownload, download } from './menu.ts';
import { comingWords } from './total.ts';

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

export async function downloadAll(id: string, here: AllHere): Promise<void> {
  try {
    await downloadThese(
      (await allOf(id)).filter(({ hidden }) => !hidden),
      here,
    );
  } catch (error) {
    say(sentence(error), { bad: true });
  }
}

/** One after another, from the first. */
export async function downloadThese(videos: readonly VideoCard[], here: AllHere): Promise<void> {
  const wanted = videos.filter(canDownload);
  const missing = wanted.filter(({ key }) => here[key] !== 'kept' && !isComing(here[key]));
  for (const video of missing) download(video);
  if (missing.length) say(comingWords(missing, await device.free()));
  else if (wanted.length) say(t('All of it is on this device already'));
  else say(t('None of these can be downloaded. YouTube’s videos never can'));
}
