import { t } from '@sang/words';
import { say } from '@/ui';
import { type Prefs, setPref } from './prefs.ts';
import { currentAlone, currentRoom } from './room.ts';

/**
 * A page says everything in the one language it began with (early.js), so another one needs a fresh page. That comes at
 * once, unless a film or a call would stop for it.
 */
export function chooseLanguage(language: Prefs['language']) {
  setPref('language', language);
  const again = () => location.reload();
  if (!currentRoom.get() && !currentAlone.get()) return again();
  say(t('The language changes when Sang opens next'), { action: { label: t('Change now'), onClick: again } });
}
