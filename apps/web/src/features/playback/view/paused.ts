import type { Person } from '@sang/protocol';
import { t } from '@sang/words';

/** Why a film stands still that nobody paused: someone's connection was gone for long. Once they are back it says so. */
export function pausedWords(name: string, here: readonly Pick<Person, 'id' | 'name' | 'away'>[], me: string): string {
  const back = here.find((p) => p.name === name && !p.away);
  if (!back) return t('Paused: {name} lost the connection', { name });
  return back.id === me ? t('Paused while you were away') : t('{name} is back', { name });
}
