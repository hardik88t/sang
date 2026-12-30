import { t } from '@sang/words';

/** What the play button does, and to whom. */
export function toggleLabel({ playing, over, alone }: { playing: boolean; over?: boolean; alone?: boolean }): string {
  if (playing) return alone ? t('Pause') : t('Pause for everyone');
  if (over) return alone ? t('Play again') : t('Play again for everyone');
  return alone ? t('Play') : t('Play for everyone');
}
