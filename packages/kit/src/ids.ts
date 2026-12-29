// The page, the Worker and Node all have it; this package takes no types from any of them.
declare const crypto: { getRandomValues(into: Uint8Array): Uint8Array };

// No 0/o, 1/i/l: people read these out loud and type them.
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

/** A random id of `length` letters. 16 of them hold 79 bits: enough for a secret in a link. */
export function randomId(length = 16): string {
  let id = '';
  while (id.length < length) {
    // Bytes past the last whole round of the alphabet would favour its first letters.
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      if (byte < 248 && id.length < length) id += ALPHABET[byte % ALPHABET.length];
    }
  }
  return id;
}
