// Direct Peer-to-Peer local video streaming (WebRTC captureStream).
// Zero server media egress: only tiny SDP/ICE JSON passes over room WebSocket.
// Best for 2-4 people; warns gracefully when more peers connect.
import type { RoomUser } from '@sang/core';

function iceServers(): RTCIceServer[] {
  const h = location.hostname;
  if (h === 'localhost' || h.startsWith('127.')) return [];
  return [{ urls: 'stun:stun.cloudflare.com:3478' }];
}

export interface P2pVideoStatus {
  role: 'idle' | 'host' | 'viewer';
  title: string;
  peerCount: number;
  connecting: boolean;
  remoteStream: MediaStream | null;
  error: string;
}

interface P2pPeer {
  id: number;
  pc: RTCPeerConnection;
}

export function createP2pVideo(opts: {
  send: (msg: Record<string, unknown>) => void;
  onChange: (st: P2pVideoStatus) => void;
}) {
  const peers = new Map<number, P2pPeer>();
  let role: 'idle' | 'host' | 'viewer' = 'idle';
  let hostId: number | null = null;
  let myId: number | null = null;
  let title = '';
  let localStream: MediaStream | null = null;
  let remoteStream: MediaStream | null = null;
  let error = '';
  let connecting = false;

  const emit = () => {
    opts.onChange({
      role,
      title,
      peerCount: peers.size,
      connecting,
      remoteStream,
      error,
    });
  };

  function closePeer(id: number) {
    const p = peers.get(id);
    if (!p) return;
    try { p.pc.close(); } catch { /* ignore */ }
    peers.delete(id);
  }

  function closeAll() {
    for (const id of [...peers.keys()]) closePeer(id);
    remoteStream = null;
    connecting = false;
  }

  function connectToViewer(viewerId: number) {
    if (!localStream || peers.has(viewerId)) return;
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    peers.set(viewerId, { id: viewerId, pc });

    for (const track of localStream.getTracks()) {
      pc.addTrack(track, localStream);
    }

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) opts.send({ type: 'p2p-rtc', to: viewerId, data: { candidate: candidate.toJSON() } });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        error = 'Direct P2P connection blocked by one viewer’s network (strict NAT)';
      }
      emit();
    };
    pc.onnegotiationneeded = async () => {
      try {
        await pc.setLocalDescription();
        if (pc.localDescription) {
          opts.send({ type: 'p2p-rtc', to: viewerId, data: { description: pc.localDescription.toJSON() } });
        }
      } catch { /* ignore */ }
    };
    emit();
  }

  function ensureViewerPeer(fromHostId: number): P2pPeer {
    const existing = peers.get(fromHostId);
    // Never reuse a connection we were sending on (left over from when we were the sharer).
    if (existing && !existing.pc.getSenders().some((s) => s.track)) return existing;
    if (existing) closePeer(fromHostId);
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const entry: P2pPeer = { id: fromHostId, pc };
    peers.set(fromHostId, entry);
    connecting = true;
    emit();

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) opts.send({ type: 'p2p-rtc', to: fromHostId, data: { candidate: candidate.toJSON() } });
    };
    pc.ontrack = ({ track, streams }) => {
      if (!remoteStream) remoteStream = streams[0] || new MediaStream();
      if (!remoteStream.getTracks().includes(track)) remoteStream.addTrack(track);
      connecting = false;
      error = '';
      emit();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        connecting = false;
        error = '';
      } else if (pc.connectionState === 'failed') {
        connecting = false;
        error = 'Direct P2P stream blocked by mobile/carrier NAT';
      }
      emit();
    };
    return entry;
  }

  return {
    startHosting(videoEl: HTMLVideoElement, fileTitle: string, duration?: number) {
      closeAll();
      error = '';
      const v = videoEl as HTMLVideoElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      };
      const capture = v.captureStream?.() || v.mozCaptureStream?.();
      if (!capture) {
        error = 'This browser does not support direct P2P video capture';
        emit();
        return false;
      }
      role = 'host';
      title = fileTitle;
      localStream = capture;
      opts.send({ type: 'p2p-start', title: fileTitle, duration: duration && Number.isFinite(duration) ? duration : null });
      emit();
      return true;
    },

    stopHosting(notify = true) {
      if (role === 'host' && notify) opts.send({ type: 'p2p-stop' });
      role = 'idle';
      hostId = null;
      title = '';
      localStream = null;
      error = '';
      closeAll();
      emit();
    },

    syncRoom(currentMyId: number | null, users: RoomUser[], p2p: { hostId: number; title: string } | null) {
      myId = currentMyId;
      if (!p2p) {
        if (role !== 'idle') {
          role = 'idle';
          hostId = null;
          title = '';
          localStream = null;
          error = '';
          closeAll();
          emit();
        }
        return;
      }

      const nextRole = myId !== null && p2p.hostId === myId ? 'host' : 'viewer';
      if ((role !== 'idle' && role !== nextRole) || (hostId !== null && hostId !== p2p.hostId)) {
        // The sharer (or our part in it) changed: old connections and the old stream are stale.
        closeAll();
      }
      title = p2p.title;
      hostId = p2p.hostId;
      if (nextRole === 'host') {
        role = 'host';
        const viewerIds = new Set(users.filter((u) => u.id !== myId).map((u) => u.id));
        for (const vid of viewerIds) connectToViewer(vid);
        for (const pid of [...peers.keys()]) {
          if (!viewerIds.has(pid)) closePeer(pid);
        }
        emit();
      } else {
        role = 'viewer';
        ensureViewerPeer(p2p.hostId);
      }
    },

    async signal(from: number, data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
      if (role === 'idle') return;
      if (role === 'viewer' && hostId !== null && from !== hostId) return;
      const entry = role === 'viewer' ? ensureViewerPeer(from) : peers.get(from);
      if (!entry) return;
      const { pc } = entry;
      try {
        if (data.description) {
          await pc.setRemoteDescription(data.description);
          if (data.description.type === 'offer') {
            await pc.setLocalDescription();
            if (pc.localDescription) {
              opts.send({ type: 'p2p-rtc', to: from, data: { description: pc.localDescription.toJSON() } });
            }
          }
        } else if (data.candidate) {
          await pc.addIceCandidate(data.candidate).catch(() => {});
        }
      } catch { /* ignore */ }
    },

    getHostId() {
      return hostId;
    },
  };
}
