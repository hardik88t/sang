// The sound tracks inside a film's own file: what's there, and playing one that the browser can't switch to by itself.
// It brings the media tools, so it's fetched once somebody looks.
import { browserCan, soundPieces } from '../inside/plan.ts';
import { type FeedOptions, feedPieces } from '../pieces/feed.ts';
import { type FileSource, openMedia, webTools } from './tools.ts';
import { type FileTrack, labelTracks } from './tracks.ts';

/** Reads only the file's header. */
export async function listTracks(source: FileSource): Promise<FileTrack[]> {
  const { input } = openMedia(await webTools.media(), source);
  try {
    const found = await Promise.all(
      (await input.getAudioTracks()).map(async (t) => ({
        number: t.number,
        language: (await t.getLanguageCode()) || 'und',
        name: await t.getName(),
        codec: (await t.getCodecParameterString().catch(() => '')) || '',
      })),
    );
    const labels = labelTracks(found);
    return found.map((t, i) => ({ ...t, label: labels[i] ?? '' }));
  } finally {
    input.dispose();
  }
}

/** Plays only this track, on `el`. What comes back stops it. */
export function playAlone(
  el: HTMLMediaElement,
  { number, codec }: FileTrack,
  options: Omit<FeedOptions, 'tools' | 'picture' | 'sound'>,
): () => void {
  const sound = soundPieces({ number, exact: codec }, browserCan());
  if (!sound) throw new Error('This browser takes no sound in pieces');
  return feedPieces(el, { ...options, tools: webTools, picture: null, sound }).stop;
}
