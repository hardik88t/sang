// What an address counts as when wrong passwords are counted. A home or a
// phone is given a whole /64 of IPv6 addresses, so those count as one.
export function addressKey(address) {
  const ip = String(address || '').toLowerCase();
  const v4 = /^::ffff:(\d+(?:\.\d+){3})$/.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const all = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${all.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
