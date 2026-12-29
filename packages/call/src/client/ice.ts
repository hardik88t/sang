// The servers a call uses to find a route between two devices. STUN alone works only
// when both can reach each other directly. A relay (TURN) also helps on a VPN or a
// strict network, and the site hands one out where one is set up. Until that has
// loaded, or without one: STUN only.
const STUN: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const LOAD_MS = 3_000;
const HOME = /^(localhost|127\.|\[::1\])/;

export interface IceSource {
  get: () => RTCIceServer[];
  /** Ask the site, before the first call. Once it answered, it isn't asked again. */
  load: () => Promise<void>;
}

export function iceSource(url: string, host = location.hostname): IceSource {
  if (HOME.test(host)) return { get: () => [], load: async () => {} };
  let servers = STUN;
  let loading: Promise<void> | null = null;
  const ask = async () => {
    try {
      const res = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(LOAD_MS) });
      const body = res.ok ? await res.json() as { iceServers?: RTCIceServer[] } : null;
      if (body?.iceServers?.length) servers = body.iceServers;
      else loading = null;
    } catch {
      loading = null;
    }
  };
  return { get: () => servers, load: () => (loading ??= ask()) };
}
