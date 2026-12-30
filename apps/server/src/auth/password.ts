import { scrypt, timingSafeEqual } from 'node:crypto';
import { toBytes, toText } from '../core/bytes.ts';

/**
 * scrypt, because it also costs memory: a graphics card gains far less on it than on a plain hash.
 * 2^14, 8, 5 is 16 MB and about 0.15 s. A stored hash names its own cost, so these can rise and old
 * ones still work. (Most tests make it cheap: test/setup.ts.)
 */
export const COST = { log2N: 14, r: 8, p: 5 };
const BYTES = 32;

interface Stored {
  log2N: number;
  r: number;
  p: number;
  salt: Uint8Array;
  hash: Uint8Array;
}

function derive(password: string, salt: Uint8Array, { log2N, r, p }: Omit<Stored, 'salt' | 'hash'>) {
  // The same letter can be typed as one character or as two, by keyboard.
  const typed = password.normalize('NFC');
  return new Promise<Uint8Array>((resolve, reject) => {
    scrypt(typed, salt, BYTES, { N: 2 ** log2N, r, p, maxmem: 256 * 2 ** log2N * r }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

function read(stored: string): Stored | null {
  const [, log2N, r, p, salt, hash] = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([\w-]+)\$([\w-]+)$/.exec(stored) ?? [];
  if (!salt || !hash) return null;
  return { log2N: Number(log2N), r: Number(r), p: Number(p), salt: toBytes(salt), hash: toBytes(hash) };
}

/** As the Sang before this one kept them. It took a password as it was typed. */
async function isOldMatch(password: string, stored: string): Promise<boolean | null> {
  const [, iterations, salt, hash] = /^pbkdf2\$(\d+)\$([\w-]+)\$([\w-]{43})$/.exec(stored) ?? [];
  if (!salt || !hash) return null;
  const typed = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const how = { name: 'PBKDF2', hash: 'SHA-256', salt: toBytes(salt), iterations: Number(iterations) };
  return timingSafeEqual(new Uint8Array(await crypto.subtle.deriveBits(how, typed, BYTES * 8)), toBytes(hash));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, COST);
  return ['scrypt', COST.log2N, COST.r, COST.p, toText(salt), toText(hash)].join('$');
}

/** `stored`: the account's hash, or null when there's no such account: then it's false, after the same work. */
export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  const old = stored === null ? null : await isOldMatch(password, stored);
  if (old !== null) return old;
  // Nobody's password, so that the time an answer takes doesn't tell which names exist.
  const nobody: Stored = { ...COST, salt: new Uint8Array(16), hash: new Uint8Array(BYTES) };
  const known = stored === null ? null : read(stored);
  const against = known ?? nobody;
  const same = timingSafeEqual(await derive(password, against.salt, against), against.hash);
  return same && known !== null;
}

/** Was it made with less than today's cost, or by the Sang before? Then it's made again the next time the password is right. */
export function isOldHash(stored: string): boolean {
  const known = read(stored);
  return !known || known.log2N < COST.log2N || known.r < COST.r || known.p < COST.p;
}
