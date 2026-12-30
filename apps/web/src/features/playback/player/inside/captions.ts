// The captions inside a film's file, as the app's own player found them.

import type { PlayerLook } from '@sang/bridge';
import { t } from '@sang/words';
import { isSameLanguage, labelTracks } from '../sound/tracks.ts';
import type { CaptionFile } from '../types.ts';

/** Those to offer: not the words that lie in a file next to the film as well. */
export function captionsIn({ captions }: PlayerLook, files: readonly CaptionFile[]) {
  const offered = captions.filter(
    ({ plays, kind, language }) =>
      plays && !(kind === 'words' && files.some((f) => !f.language || isSameLanguage(f.language, language))),
  );
  const labels = labelTracks(
    offered.map(({ n, language = 'und', title, forced }) => ({
      number: n,
      language,
      name: title ?? (forced ? t('only signs and foreign words') : null),
    })),
  );
  return offered.map(({ n, language }, i) => ({ app: n, label: labels[i] ?? '', ...(language ? { language } : {}) }));
}
