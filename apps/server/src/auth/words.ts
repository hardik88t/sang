import { randomId } from '@sang/kit';
import { toHex } from '../core/bytes.ts';

// Secret words: the session cookie, and what stands after the # in an invite or a sign-in link.
// Only the SHA-256 is ever stored, so a copy of the database signs nobody in.
const LETTERS = 32; // 158 bits

export const newWord = (): string => randomId(LETTERS);
export const isWord = (text: string): boolean => text.length === LETTERS && /^[2-9a-z]+$/.test(text);

export async function hashWord(word: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(word));
  return toHex(new Uint8Array(hash));
}

/** Are two secrets the same? How long it takes doesn't tell how much of them is right. */
export async function sameWord(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([hashWord(a), hashWord(b)]);
  return x === y;
}
