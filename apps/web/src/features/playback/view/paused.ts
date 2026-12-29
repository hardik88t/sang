import type { Person } from '@sang/protocol';

/** Why a film stands still that nobody paused: someone's connection was gone for long. Once they are back it says so. */
export function pausedWords(name: string, here: readonly Pick<Person, 'id' | 'name' | 'away'>[], me: string): string {
  const back = here.find((p) => p.name === name && !p.away);
  if (!back) return `Paused: ${name} lost the connection`;
  return back.id === me ? 'Paused while you were away' : `${name} is back`;
}
