// A film from someone's own device, sent straight to each person watching. It
// never passes through Sang. The one sharing plays the file; the others get that
// picture and sound as it plays. Whoever watches asks for it, and asks again when
// the way breaks, so the one sharing needn't know who is in the room.
import type { PeerWord } from '@sang/protocol';
import { createFields } from './fields.ts';

export interface ShareState {
  role: 'none' | 'host' | 'viewer';
  /** How many get it from here. */
  watching: number;
  /** What arrives. null: nothing yet. */
  stream: MediaStream | null;
  /** It should have arrived by now. It's still being tried. */
  trouble: boolean;
}

export interface ShareHooks {
  /** By way of the room. */
  send(to: string, word: PeerWord): void;
  ice(): RTCIceServer[];
}

const ASK_MS = 4_000;
/** A way that broke gets this long to mend by itself. */
const MEND_MS = 4_000;
const TROUBLE_MS = 15_000;
const VIDEO_BITS = 6_000_000;
const SOUND_BITS = 192_000;
/** Kept in hand against an uneven network. A film can wait; a call couldn't. */
const BUFFER_MS = 400;

/** Browsers send sound as speech unless told: this asks for both sides and enough of it. */
export const filmSound = (sdp: string): string => {
  const opus = sdp.match(/^a=rtpmap:(\d+) opus\/48000/im)?.[1];
  if (!opus) return sdp;
  const line = new RegExp(`^(a=fmtp:${opus} )(.*)$`, 'm');
  const more = `stereo=1;sprop-stereo=1;maxaveragebitrate=${SOUND_BITS}`;
  return line.test(sdp) ? sdp.replace(line, `$1$2;${more}`) : sdp;
};

interface Peer {
  pc: RTCPeerConnection;
  /** Its words about the way that came before its description. */
  early: RTCIceCandidateInit[];
  mend: ReturnType<typeof setTimeout> | null;
}

export function createShare({ send, ice }: ShareHooks) {
  const state = createFields<ShareState>({ role: 'none', watching: 0, stream: null, trouble: false });
  const peers = new Map<string, Peer>();
  let source: MediaStream | null = null;
  let host: string | null = null;
  let asking: ReturnType<typeof setInterval> | null = null;
  let askedAt = 0;

  const count = () => {
    if (state.get().role === 'host')
      state.set({ watching: [...peers.values()].filter((p) => p.pc.connectionState === 'connected').length });
  };

  function close(id: string) {
    const p = peers.get(id);
    if (!p) return;
    peers.delete(id);
    if (p.mend) clearTimeout(p.mend);
    p.pc.onconnectionstatechange = p.pc.onicecandidate = p.pc.ontrack = null;
    p.pc.close();
    count();
  }

  function open(id: string, lost: () => void): Peer {
    close(id);
    const pc = new RTCPeerConnection({ iceServers: ice() });
    const peer: Peer = { pc, early: [], mend: null };
    peers.set(id, peer);
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      const { sdpMid, sdpMLineIndex } = candidate;
      send(id, { k: 'ice', candidate: candidate.candidate, sdpMid, sdpMLineIndex });
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (peer.mend) clearTimeout(peer.mend);
      peer.mend = null;
      if (s === 'failed') lost();
      else if (s === 'disconnected') peer.mend = setTimeout(lost, MEND_MS);
      count();
    };
    return peer;
  }

  // ---------- The one sharing ----------

  const describe = (id: string, pc: RTCPeerConnection) => {
    const own = pc.localDescription;
    if (own?.type === 'offer' || own?.type === 'answer') send(id, { k: 'sdp', type: own.type, sdp: own.sdp });
  };
  async function offer(id: string, peer: Peer) {
    await peer.pc.setLocalDescription();
    if (peers.get(id) === peer) describe(id, peer.pc);
  }
  function addTracks(peer: Peer): boolean {
    let more = false;
    if (!source) return false;
    for (const track of source.getTracks()) {
      const has = peer.pc.getSenders().find((s) => s.track?.kind === track.kind);
      if (has) {
        if (has.track !== track) void has.replaceTrack(track).catch(() => {});
        continue;
      }
      const sender = peer.pc.addTrack(track, source);
      more = true;
      if (track.kind !== 'video') continue;
      track.contentHint = 'motion';
      const p = sender.getParameters();
      if (p.encodings?.[0]) {
        p.encodings[0].maxBitrate = VIDEO_BITS;
        void sender.setParameters(p).catch(() => {});
      }
    }
    return more;
  }
  /** The film's tracks are new ones after some jumps and after its end. */
  const tracksChanged = () => {
    for (const [id, peer] of peers) if (addTracks(peer)) void offer(id, peer).catch(() => {});
  };

  // ---------- The ones watching ----------

  function ask() {
    if (!host) return;
    const pc = peers.get(host)?.pc;
    if (pc?.connectionState === 'connected') {
      askedAt = 0;
      return;
    }
    askedAt ||= performance.now();
    if (performance.now() - askedAt > TROUBLE_MS) state.set({ trouble: true });
    // One that's being set up is left alone.
    if (!pc || pc.connectionState === 'failed') send(host, { k: 'want' });
  }

  function stop() {
    if (asking) clearInterval(asking);
    asking = null;
    for (const id of [...peers.keys()]) {
      if (state.get().role !== 'none') send(id, { k: 'bye' });
      close(id);
    }
    source?.removeEventListener('addtrack', tracksChanged);
    source = null;
    host = null;
    askedAt = 0;
    state.set({ role: 'none', watching: 0, stream: null, trouble: false });
  }

  return {
    state,
    /** Share what this <video> plays. false: this browser can't. */
    host(el: HTMLVideoElement): boolean {
      const v = el as HTMLVideoElement & { captureStream?(): MediaStream; mozCaptureStream?(): MediaStream };
      const got = v.captureStream?.() ?? v.mozCaptureStream?.();
      if (!got) return false;
      if (state.get().role === 'host' && source === got) return true;
      stop();
      source = got;
      source.addEventListener('addtrack', tracksChanged);
      state.set({ role: 'host' });
      return true;
    },
    /** Get the film from this device in the room. */
    watch(id: string) {
      if (host === id) return;
      stop();
      host = id;
      state.set({ role: 'viewer' });
      ask();
      asking = setInterval(ask, ASK_MS);
    },
    stop,
    async heard(from: string, w: PeerWord) {
      const { role } = state.get();
      if (role === 'none' || (role === 'viewer' && from !== host)) return;
      try {
        if (w.k === 'want') {
          if (role !== 'host') return;
          const peer = open(from, () => close(from)); // whoever still wants it asks again
          addTracks(peer);
          await offer(from, peer);
          return;
        }
        if (w.k === 'bye') {
          close(from);
          if (role === 'viewer') state.set({ stream: null });
          return;
        }
        let peer = peers.get(from);
        if (w.k === 'sdp' && w.type === 'offer' && role === 'viewer') {
          if (peer?.pc.signalingState !== 'stable' || peer.pc.connectionState === 'failed') {
            peer = open(from, () => {
              close(from);
              state.set({ stream: null });
              ask();
            });
            const { pc } = peer;
            const stream = new MediaStream();
            pc.ontrack = ({ track, receiver }) => {
              Object.assign(receiver, { jitterBufferTarget: BUFFER_MS });
              for (const old of stream.getTracks()) if (old.kind === track.kind) stream.removeTrack(old);
              stream.addTrack(track);
              state.set({ stream, trouble: false });
            };
          }
          await peer.pc.setRemoteDescription(w);
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription({ type: 'answer', sdp: filmSound(answer.sdp ?? '') });
          describe(from, peer.pc);
        } else if (
          w.k === 'sdp' &&
          w.type === 'answer' &&
          role === 'host' &&
          peer?.pc.signalingState === 'have-local-offer'
        ) {
          await peer.pc.setRemoteDescription(w);
        } else if (w.k === 'ice' && peer) {
          if (!peer.pc.remoteDescription) {
            peer.early.push(w);
            return;
          }
          await peer.pc.addIceCandidate(w);
          return;
        } else return;
        for (const c of peer.early.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
      } catch (err) {
        console.warn('Shared film:', err);
      }
    },
  };
}
export type Share = ReturnType<typeof createShare>;
