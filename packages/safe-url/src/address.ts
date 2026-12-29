// Which internet addresses belong to the public internet. A name can point
// anywhere, so whoever connects (the converter) asks this about the address the
// name led to, and connects to that same address.

type Range = readonly [base: string, bits: number];

// https://www.iana.org/assignments/iana-ipv4-special-registry
const V4_RESERVED: readonly Range[] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

// In IPv6 only 2000::/3 is handed out to the public. These parts of it aren't
// ordinary addresses: tunnels that carry an IPv4 address, and examples.
const V6_RESERVED: readonly Range[] = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
];

export function parseV4(text: string): number[] | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) return null;
  const bytes = text.split('.').map(Number);
  return bytes.every((b) => b <= 255) ? bytes : null;
}

/** The 16 bytes of an IPv6 address, or null. A zone (`%eth0`) is never public, so it's refused. */
export function parseV6(text: string): number[] | null {
  let rest = text;
  const tail: number[] = [];
  const v4 = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(rest);
  if (v4) {
    const bytes = parseV4(v4[2] ?? '');
    if (!bytes) return null;
    tail.push(...bytes);
    rest = `${v4[1]}`;
    if (!rest.endsWith('::')) rest = rest.slice(0, -1);
  }
  const halves = rest.split('::');
  if (halves.length > 2) return null;
  const read = (half: string | undefined): number[] | null => {
    if (!half) return [];
    const bytes: number[] = [];
    for (const group of half.split(':')) {
      if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
      const n = Number.parseInt(group, 16);
      bytes.push(n >> 8, n & 255);
    }
    return bytes;
  };
  const head = read(halves[0]);
  const back = read(halves[1]);
  if (!head || !back) return null;
  const missing = 16 - head.length - back.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 2) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...back, ...tail];
}

const inside = (address: readonly number[], base: readonly number[], bits: number): boolean => {
  for (let i = 0; i * 8 < bits; i++) {
    const mask = (0xff << Math.max(0, 8 - (bits - i * 8))) & 0xff;
    if (((address[i] ?? 0) & mask) !== ((base[i] ?? 0) & mask)) return false;
  }
  return true;
};

const V4_BLOCKED = V4_RESERVED.map(([base, bits]) => ({ base: parseV4(base) ?? [], bits }));
const V6_BLOCKED = V6_RESERVED.map(([base, bits]) => ({ base: parseV6(base) ?? [], bits }));

/** Is this an address on the public internet? Anything that can't be read is not. */
export function isPublicAddress(text: string): boolean {
  const v4 = parseV4(text);
  if (v4) return !V4_BLOCKED.some((r) => inside(v4, r.base, r.bits));
  const v6 = parseV6(text);
  if (!v6) return false;
  return ((v6[0] ?? 0) & 0xe0) === 0x20 && !V6_BLOCKED.some((r) => inside(v6, r.base, r.bits));
}
