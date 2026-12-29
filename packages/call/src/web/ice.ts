// STUN tells a device how the internet sees it, so two of them can find a way to each other. On a strict
// network or some VPNs there is no such way.
const STUN: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];

export const iceServers = (host = location.hostname): RTCIceServer[] =>
  /^(localhost|127\.|\[::1\])/.test(host) ? [] : STUN;
