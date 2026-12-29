import { allLinks, readLink } from '@sang/library/links';
import type { LinkKind } from '@/screens/library/AddSheet.tsx';
import { ownLink } from '@/screens/search/match.ts';

const SOURCES = { drive_folder: 'drive-folder', youtube_playlist: 'youtube-list', zip: 'zip' } as const;

/** What the text is, as far as its look says. Nothing is asked. */
export function kindOf(text: string, here = location.origin): LinkKind | null {
  if (ownLink(text, here)) return 'sang';
  if (allLinks(text).length > 1) return 'many';
  const pasted = readLink(text);
  if (!pasted) return null;
  if (pasted.is === 'source') return SOURCES[pasted.kind];
  if (pasted.kind === 'drive') return 'drive-video';
  if (pasted.kind === 'youtube') return pasted.list ? 'youtube-both' : 'youtube';
  return 'link';
}

/** The links to add. `whole`: the playlist a YouTube video was opened from, not the video. */
export function linksIn(text: string, whole: boolean): string[] {
  const pasted = readLink(text);
  if (whole && pasted?.is === 'film' && pasted.list) return [`https://www.youtube.com/playlist?list=${pasted.list}`];
  return allLinks(text);
}

/** The second a YouTube link names. */
export function momentIn(text: string): number | undefined {
  const pasted = readLink(text);
  return pasted?.is === 'film' ? pasted.from : undefined;
}
