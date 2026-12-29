import type { Env } from './env.ts';
import { refuse } from './errors.ts';

const encoder = new TextEncoder();
const keys = new Map<string, Promise<CryptoKey>>();

function keyFor(secret: string, purpose: string): Promise<CryptoKey> {
  const name = `${purpose}\n${secret}`;
  let key = keys.get(name);
  if (!key) {
    key = crypto.subtle.importKey('raw', encoder.encode(name), { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
      'verify',
    ]);
    keys.set(name, key);
  }
  return key;
}

const toText = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const toBytes = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

/**
 * A short text that proves this server wrote it, for an address that works without a cookie:
 * a film for the player, the converter, a TV. What it says can be read by anyone who has it.
 * One made for one purpose is worth nothing for another.
 */
export async function sign(env: Env, purpose: string, says: object, seconds: number): Promise<string> {
  const secret = env.SITE_SECRET || refuse('off', 'This Sang has no secret to sign with');
  const body = encoder.encode(JSON.stringify({ ...says, exp: Math.floor(Date.now() / 1000) + seconds }));
  const mac = await crypto.subtle.sign('HMAC', await keyFor(secret, purpose), body);
  return `${toText(body)}.${toText(new Uint8Array(mac))}`;
}

/** What it says, or null when it is not ours, not for this, or too old. */
export async function readSigned<T extends object>(env: Env, purpose: string, token: string): Promise<T | null> {
  const [body, mac] = token.split('.');
  if (!env.SITE_SECRET || !body || !mac) return null;
  try {
    const bytes = toBytes(body);
    if (!(await crypto.subtle.verify('HMAC', await keyFor(env.SITE_SECRET, purpose), toBytes(mac), bytes))) return null;
    const { exp, ...says } = JSON.parse(new TextDecoder().decode(bytes)) as T & { exp: number };
    return exp > Date.now() / 1000 ? (says as unknown as T) : null;
  } catch {
    return null;
  }
}
