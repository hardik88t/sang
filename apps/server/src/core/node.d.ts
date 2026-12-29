// The two things of Node that this Worker uses (Workers have them). Node's own types would bring a
// second, different fetch, Request and setTimeout with them.
declare module 'node:crypto' {
  export function scrypt(
    password: string,
    salt: Uint8Array,
    length: number,
    cost: { N: number; r: number; p: number; maxmem: number },
    done: (error: Error | null, key: Uint8Array) => void,
  ): void;
  /** Throws when they aren't equally long. */
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
}
