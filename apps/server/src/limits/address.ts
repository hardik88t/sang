import { parseV6 } from '@sang/safe-url';
import { toHex } from '../core/bytes.ts';

/**
 * What an address counts as for limits. A home or a phone gets a whole /64 of IPv6 (2^64
 * addresses), so those count as one; IPv4 counts as it is.
 */
export function addressKey(address: string): string {
  const bytes = address.includes(':') ? parseV6(address) : null;
  if (!bytes) return address || 'unknown';
  // An IPv4 address written as IPv6 is still that one address.
  if (bytes.slice(0, 12).every((b, i) => b === (i < 10 ? 0 : 255))) return bytes.slice(12).join('.');
  return `${toHex(bytes.slice(0, 8))}/64`;
}

/** Cloudflare sets this header itself and drops one a visitor sends. */
export const clientAddress = (request: Request): string => request.headers.get('cf-connecting-ip') ?? '';
