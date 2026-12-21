// Unified WebRTC Call controller (audio + optional camera over ONE peer connection).
// - Cloudflare free STUN on public internet hosts ([] on localhost / Tailscale).
// - 85 Hz Web Audio high-pass noise filter on local mic.
// - Headphones mode disables Chrome's echoCancellation so film audio stays crisp.
// - "Film only" Focus mode releases the mic track (restoring Bluetooth A2DP stereo)
//   and mutes incoming call audio while keeping speaking indicators alive.
import type { RoomUser } from '@sang/core';

const VIDEO: MediaTrackConstraints = {
  width: { ideal: 320 },
  height: { ideal: 240 },
  frameRate: { ideal: 15, max: 15 },
  facingMode: 'user',
};
const VIDEO_BITRATE = 220_000;
const SPEAKING_LEVEL = 0.02;
const SPEAKING_HOLD_MS = 450;

function iceServers(): RTCIceServer[] {
  const h = location.hostname;
  if (h === 'localhost' || h.startsWith('127.') || /\.ts\.net$/i.test(h)) return [];
  return [{ urls: 'stun:stun.cloudflare.com:3478' }];
}

async function audioConstraints(headphones: boolean, avoidBluetoothMic: boolean): Promise<MediaTrackConstraints> {
  let deviceId: ConstrainDOMString | undefined;
  if (avoidBluetoothMic && navigator.mediaDevices?.enumerateDevices) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const hasBt = mics.some((d) => /bluetooth|hands-free|hfp|sco|buds|airpods/i.test(d.label));
      if (hasBt) {
        const builtin = mics.find(
          (d) =>
            d.deviceId !== 'default' &&
            d.deviceId !== 'communications' &&
            !/bluetooth|hands-free|hfp|sco|buds|airpods/i.test(d.label) &&
            /speakerphone|built-in|internal|microphone|bottom|top|phone/i.test(d.label),
        ) || mics.find((d) => d.deviceId !== 'default' && !/bluetooth|hands-free|hfp|sco|buds|airpods/i.test(d.label));
        if (builtin?.deviceId) deviceId = { ideal: builtin.deviceId };
      }
    } catch { /* ignore */ }
  }
  return {
    ...(deviceId ? { deviceId } : {}),
    echoCancellation: !headphones,
    noiseSuppression: true,
    autoGainControl: !headphones,
  };
}

export async function detectAudioHardware(): Promise<{ hasBluetoothMic: boolean; hasWiredHeadset: boolean }> {
  if (!navigator.mediaDevices?.enumerateDevices) return { hasBluetoothMic: false, hasWiredHeadset: false };
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const mics = devices.filter((d) => d.kind === 'audioinput');
    const hasBluetoothMic = mics.some((d) => /bluetooth|hands-free|hfp|sco|buds|airpods/i.test(d.label));
    const hasWiredHeadset = mics.some((d) => /headset earpiece|wired headset|headphones/i.test(d.label));
    return { hasBluetoothMic, hasWiredHeadset };
  } catch {
    return { hasBluetoothMic: false, hasWiredHeadset: false };
  }
}

export interface RemotePeerView {
  stream: MediaStream | null;
  state: RTCPeerConnectionState;
  speaking: boolean;
}

export interface CallStatus {
  joined: boolean;
  joining: boolean;
  cam: boolean;
  hasCam: boolean;
  mic: boolean;
  focus: boolean;
  error: string;
  speaking: Set<number>;
  othersTalking: boolean;
  local: MediaStream | null;
  remote: Map<number, RemotePeerView>;
}

interface Meter {
  speaking: boolean;
  last: number;
  read: () => boolean;
  stop: () => void;
}

interface PeerEntry {
  id: number;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  stream: MediaStream | null;
  audioSender: RTCRtpSender | null;
  videoSender: RTCRtpSender | null;
  meter: Meter | null;
}

export function createUnifiedCall(opts: {
  send: (msg: Record<string, unknown>) => void;
  onChange: (st: CallStatus) => void;
  getHeadphones: () => boolean;
  getAvoidBluetoothMic?: () => boolean;
}) {
  const peers = new Map<number, PeerEntry>();
  let myId: number | null = null;
  let users: RoomUser[] = [];
  let joined = false;
  let joining = false;
  let rawStream: MediaStream | null = null;
  let stream: MediaStream | null = null;
  let hasCam = false;
  let cam = false;
  let mic = true;
  let focus = false;
  let ctx: AudioContext | null = null;
  let filterNodes: { src: MediaStreamAudioSourceNode; hp: BiquadFilterNode } | null = null;
  let meterTimer: number | null = null;
  let error = '';

  const changed = () => opts.onChange(api.status());
  const tell = () => opts.send({ type: 'call', on: true, cam: cam && hasCam, mic: mic && !focus });
  const signal = (to: number, data: unknown) => opts.send({ type: 'call-rtc', to, data });

  function audioContext(): AudioContext {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function cleanupFilter() {
    if (!filterNodes) return;
    try {
      filterNodes.src.disconnect();
      filterNodes.hp.disconnect();
    } catch { /* ignore */ }
    filterNodes = null;
  }

  function filterAudio(input: MediaStream): MediaStream {
    cleanupFilter();
    const audioTrack = input.getAudioTracks()[0];
    if (!audioTrack) return input;
    try {
      const c = audioContext();
      const src = c.createMediaStreamSource(new MediaStream([audioTrack]));
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;
      hp.Q.value = 0.7;
      const dst = c.createMediaStreamDestination();
      src.connect(hp);
      hp.connect(dst);
      filterNodes = { src, hp };
      const out = new MediaStream();
      const filtered = dst.stream.getAudioTracks()[0];
      if (filtered) out.addTrack(filtered);
      for (const v of input.getVideoTracks()) out.addTrack(v);
      return out;
    } catch {
      return input;
    }
  }

  function makeMeter(ms: MediaStream): Meter | null {
    try {
      const c = audioContext();
      const src = c.createMediaStreamSource(ms);
      const an = c.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      const m: Meter = {
        speaking: false,
        last: 0,
        read: () => {
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += (buf[i] ?? 0) ** 2;
          const now = performance.now();
          if (Math.sqrt(sum / buf.length) > SPEAKING_LEVEL) m.last = now;
          m.speaking = now - m.last < SPEAKING_HOLD_MS;
          return m.speaking;
        },
        stop: () => { try { src.disconnect(); } catch { /* ignore */ } },
      };
      return m;
    } catch {
      return null;
    }
  }

  function runMeters() {
    const any = [...peers.values()].some((p) => p.meter);
    if (any && meterTimer === null) {
      meterTimer = window.setInterval(() => {
        let moved = false;
        for (const p of peers.values()) {
          if (!p.meter) continue;
          const was = p.meter.speaking;
          p.meter.read();
          moved ||= was !== p.meter.speaking;
        }
        if (moved) changed();
      }, 120);
    }
    if (!any && meterTimer !== null) {
      clearInterval(meterTimer);
      meterTimer = null;
    }
  }

  function addPeer(id: number): PeerEntry {
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const p: PeerEntry = {
      id,
      pc,
      polite: (myId ?? 0) > id,
      makingOffer: false,
      ignoreOffer: false,
      stream: null,
      audioSender: null,
      videoSender: null,
      meter: null,
    };
    peers.set(id, p);
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) signal(id, { candidate: candidate.toJSON() });
    };
    pc.onnegotiationneeded = async () => {
      if (p.polite) return;
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) signal(id, { description: pc.localDescription.toJSON() });
      } catch { /* ignore */ } finally {
        p.makingOffer = false;
      }
    };
    pc.ontrack = ({ track, streams }) => {
      if (!p.stream) p.stream = streams[0] || new MediaStream();
      if (!p.stream.getTracks().includes(track)) p.stream.addTrack(track);
      if (track.kind === 'audio') {
        p.meter?.stop();
        p.meter = makeMeter(new MediaStream([track]));
        runMeters();
      }
      changed();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') pc.restartIce();
      changed();
    };
    for (const t of stream?.getTracks() || []) {
      const sender = pc.addTrack(t, stream!);
      if (t.kind === 'audio') p.audioSender = sender;
      if (t.kind === 'video') {
        p.videoSender = sender;
        const params = sender.getParameters();
        params.encodings = params.encodings?.length ? params.encodings : [{}];
        if (params.encodings[0]) params.encodings[0].maxBitrate = VIDEO_BITRATE;
        sender.setParameters(params).catch(() => {});
      }
    }
    return p;
  }

  function dropPeer(id: number) {
    const p = peers.get(id);
    if (!p) return;
    p.meter?.stop();
    p.pc.close();
    peers.delete(id);
    runMeters();
  }

  function reconcile() {
    for (const u of users) {
      const want = joined && Boolean(u.call);
      if (want && !peers.has(u.id)) addPeer(u.id);
      if (!want && peers.has(u.id)) dropPeer(u.id);
    }
    for (const id of [...peers.keys()]) {
      if (!users.some((u) => u.id === id)) dropPeer(id);
    }
    changed();
  }

  function stopStreams() {
    cleanupFilter();
    rawStream?.getTracks().forEach((t) => t.stop());
    stream?.getTracks().forEach((t) => t.stop());
    rawStream = null;
    stream = null;
  }

  const api = {
    setRoom(id: number | null, everyone: RoomUser[]) {
      if (id !== myId) {
        for (const pid of [...peers.keys()]) dropPeer(pid);
        myId = id;
        if (joined && id !== null) tell();
      }
      users = everyone.filter((u) => u.id !== id);
      reconcile();
    },

    async signal(from: number, data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
      if (!joined) return;
      const p = peers.get(from) || addPeer(from);
      const { pc } = p;
      try {
        if (data.description) {
          const offer = data.description.type === 'offer';
          const collision = offer && (p.makingOffer || pc.signalingState !== 'stable');
          p.ignoreOffer = !p.polite && collision;
          if (p.ignoreOffer) return;
          await pc.setRemoteDescription(data.description);
          if (offer) {
            await pc.setLocalDescription();
            if (pc.localDescription) signal(from, { description: pc.localDescription.toJSON() });
          }
        } else if (data.candidate) {
          await pc.addIceCandidate(data.candidate).catch(() => {});
        }
      } catch { /* ignore */ }
    },

    async join(withCam: boolean) {
      if (joined || joining) return;
      error = '';
      if (!navigator.mediaDevices?.getUserMedia) {
        error = 'Camera or mic not available in this browser';
        return changed();
      }
      joining = true;
      changed();
      const audio = await audioConstraints(opts.getHeadphones(), opts.getAvoidBluetoothMic?.() ?? false);
      try {
        if (withCam) {
          try {
            rawStream = await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio });
          } catch (err) {
            if (err instanceof DOMException && err.name === 'NotAllowedError') throw err;
            rawStream = await navigator.mediaDevices.getUserMedia({ audio });
          }
        } else {
          rawStream = await navigator.mediaDevices.getUserMedia({ audio });
        }
      } catch (err) {
        joining = false;
        error = err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone/camera blocked in browser site settings'
          : 'No microphone or camera found';
        return changed();
      }
      joining = false;
      hasCam = rawStream.getVideoTracks().length > 0;
      cam = withCam && hasCam;
      mic = true;
      focus = false;
      stream = filterAudio(rawStream);
      joined = true;
      tell();
      reconcile();
    },

    leave(quiet = false) {
      if (!joined) return;
      joined = false;
      focus = false;
      for (const pid of [...peers.keys()]) dropPeer(pid);
      stopStreams();
      if (!quiet) opts.send({ type: 'call', on: false });
      error = '';
      reconcile();
    },

    toggleMic() {
      if (!joined) return;
      if (focus) { void api.setFocus(false); return; }
      mic = !mic;
      for (const t of stream?.getAudioTracks() || []) t.enabled = mic;
      tell();
      changed();
    },

    async toggleCam() {
      if (!joined) return;
      if (!hasCam) {
        try {
          const camStream = await navigator.mediaDevices.getUserMedia({ video: VIDEO });
          const vt = camStream.getVideoTracks()[0];
          if (!vt) return;
          rawStream?.addTrack(vt);
          stream?.addTrack(vt);
          hasCam = true;
          cam = true;
          for (const p of peers.values()) {
            if (p.videoSender) await p.videoSender.replaceTrack(vt).catch(() => {});
            else if (stream) p.videoSender = p.pc.addTrack(vt, stream);
          }
          tell();
          changed();
        } catch {
          error = 'Camera unavailable';
          changed();
        }
        return;
      }
      cam = !cam;
      for (const t of stream?.getVideoTracks() || []) t.enabled = cam;
      tell();
      changed();
    },

    async setFocus(on: boolean) {
      if (!joined || focus === on) return;
      focus = on;
      if (focus) {
        cleanupFilter();
        for (const p of peers.values()) p.audioSender?.replaceTrack(null).catch(() => {});
        for (const t of rawStream?.getAudioTracks() || []) { t.stop(); rawStream?.removeTrack(t); }
        for (const t of stream?.getAudioTracks() || []) { t.stop(); stream?.removeTrack(t); }
      } else {
        try {
          const audio = await audioConstraints(opts.getHeadphones(), opts.getAvoidBluetoothMic?.() ?? false);
          const micStream = await navigator.mediaDevices.getUserMedia({ audio });
          const rt = micStream.getAudioTracks()[0];
          if (rt) {
            if (!rawStream) rawStream = new MediaStream();
            rawStream.addTrack(rt);
            stream = filterAudio(rawStream);
            const stTrack = stream.getAudioTracks()[0];
            if (stTrack) {
              stTrack.enabled = mic;
              for (const p of peers.values()) {
                if (p.audioSender) await p.audioSender.replaceTrack(stTrack).catch(() => {});
                else p.audioSender = p.pc.addTrack(stTrack, stream);
              }
            }
          }
        } catch {
          focus = true;
          error = 'Could not re-enable microphone';
        }
      }
      tell();
      changed();
    },

    full(max: number) {
      api.leave(true);
      error = `Call is full (${max} max)`;
      changed();
    },

    status(): CallStatus {
      const speaking = new Set<number>();
      for (const p of peers.values()) if (p.meter?.speaking) speaking.add(p.id);
      return {
        joined,
        joining,
        cam: cam && hasCam,
        hasCam,
        mic: mic && !focus,
        focus,
        error,
        speaking,
        othersTalking: speaking.size > 0,
        local: stream,
        remote: new Map([...peers].map(([id, p]) => [id, { stream: p.stream, state: p.pc.connectionState, speaking: Boolean(p.meter?.speaking) }])),
      };
    },
  };

  return api;
}
