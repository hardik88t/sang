// The servers a call uses to find a route. STUN alone only works when both sides
// can reach each other directly; on a VPN, a phone network or a strict office
// network it often can't, so the hosted Sang also hands out a relay (TURN) when
// one is set up (GET /api/ice). Loaded once; until it arrives, STUN only.
const STUN: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const LOAD_MS = 3_000;

let servers: RTCIceServer[] = STUN;
let loading: Promise<void> | null = null;

export function loadIce(): Promise<void> {
  const h = location.hostname;
  if (h === 'localhost' || h.startsWith('127.') || /\.ts\.net$/i.test(h)) return Promise.resolve();
  loading ??= fetch('/api/ice', { credentials: 'same-origin', signal: AbortSignal.timeout(LOAD_MS) })
    .then((r) => (r.ok ? r.json() : null))
    .then((body: { iceServers?: RTCIceServer[] } | null) => {
      if (body?.iceServers?.length) servers = body.iceServers;
      else loading = null;
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

export function iceServers(): RTCIceServer[] {
  const h = location.hostname;
  if (h === 'localhost' || h.startsWith('127.')) return [];
  return servers;
}
