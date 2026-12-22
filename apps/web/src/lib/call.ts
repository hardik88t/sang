// Unified WebRTC Call controller with independent Voice (mic) & Video (cam) toggles.
// - Voice ON + Video OFF -> voice-only call (floating PFP circle).
// - Voice OFF + Video ON -> video-only call (floating video circle, no mic).
// - Both ON -> full video + audio call.
// - Both OFF -> automatically leaves the call.
// - Focus mode ("movie audio only") releases mic + mutes all incoming call audio while voice is active.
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
// Someone joining makes both sides of a new pair start at once. If both offer, one
// must take its offer back, and Chromium then sometimes never finds a route: that
// pair stays silent for the whole call. So one side offers and the other waits,
// this long at most; a pair still nowhere after STUCK_MS is tried again.
const WAIT_FOR_OFFER_MS = 4_000;
const STUCK_MS = 8_000;

function iceServers(): RTCIceServer[] {
  const h = location.hostname;
  if (h === 'localhost' || h.startsWith('127.')) return [];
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
        const builtin =
          mics.find(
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
  voice: boolean;
  cam: boolean;
  hasCam: boolean;
  mic: boolean;
  focus: boolean;
  /** Muted, by themself or by someone in the call: still in it, mic off until they press it. */
  hushed: boolean;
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
  name: string;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  stream: MediaStream | null;
  audioSender: RTCRtpSender | null;
  videoSender: RTCRtpSender | null;
  meter: Meter | null;
  timer: number;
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
  let gen = 0;
  let rawAudioTrack: MediaStreamTrack | null = null;
  let filteredAudioTrack: MediaStreamTrack | null = null;
  let videoTrack: MediaStreamTrack | null = null;
  let localStream: MediaStream | null = null;
  let voice = false;
  let cam = false;
  let focus = false;
  let hushed = false;
  let ctx: AudioContext | null = null;
  let filterNodes: { src: MediaStreamAudioSourceNode; hp: BiquadFilterNode } | null = null;
  let meterTimer: number | null = null;
  let error = '';

  const changed = () => opts.onChange(api.status());
  const tell = (unmute = false) => opts.send({ type: 'call', on: true, cam: Boolean(cam && videoTrack), mic: Boolean(voice && !focus && !hushed), ...(unmute ? { unmute } : {}) });
  const signal = (to: number, data: unknown) => opts.send({ type: 'call-rtc', to, data });

  function rebuildLocalStream(): MediaStream {
    const out = new MediaStream();
    if (filteredAudioTrack && filteredAudioTrack.readyState === 'live') out.addTrack(filteredAudioTrack);
    if (videoTrack && videoTrack.readyState === 'live') out.addTrack(videoTrack);
    localStream = out;
    return out;
  }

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

  function filterAudioTrack(inputTrack: MediaStreamTrack): MediaStreamTrack {
    cleanupFilter();
    try {
      const c = audioContext();
      const src = c.createMediaStreamSource(new MediaStream([inputTrack]));
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;
      hp.Q.value = 0.7;
      const dst = c.createMediaStreamDestination();
      src.connect(hp);
      hp.connect(dst);
      filterNodes = { src, hp };
      return dst.stream.getAudioTracks()[0] || inputTrack;
    } catch {
      return inputTrack;
    }
  }

  function releaseAudioTracks() {
    cleanupFilter();
    if (rawAudioTrack) {
      try { rawAudioTrack.stop(); } catch { /* ignore */ }
      rawAudioTrack = null;
    }
    if (filteredAudioTrack) {
      try { filteredAudioTrack.stop(); } catch { /* ignore */ }
      filteredAudioTrack = null;
    }
    for (const p of peers.values()) {
      p.audioSender?.replaceTrack(null).catch(() => {});
    }
    rebuildLocalStream();
  }

  function releaseVideoTrack() {
    if (videoTrack) {
      try { videoTrack.stop(); } catch { /* ignore */ }
      videoTrack = null;
    }
    for (const p of peers.values()) {
      p.videoSender?.replaceTrack(null).catch(() => {});
    }
    rebuildLocalStream();
  }

  async function acquireAudioTrack(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) {
      error = 'Microphone not available in this browser';
      return false;
    }
    try {
      const audio = await audioConstraints(opts.getHeadphones(), opts.getAvoidBluetoothMic?.() ?? false);
      const ms = await navigator.mediaDevices.getUserMedia({ audio });
      const rt = ms.getAudioTracks()[0];
      if (!rt) {
        error = 'No microphone found';
        return false;
      }
      rawAudioTrack = rt;
      filteredAudioTrack = filterAudioTrack(rt);
      const st = rebuildLocalStream();
      for (const p of peers.values()) {
        if (p.audioSender) await p.audioSender.replaceTrack(filteredAudioTrack).catch(() => {});
        else p.audioSender = p.pc.addTrack(filteredAudioTrack, st);
      }
      error = '';
      return true;
    } catch (err) {
      error = err instanceof DOMException && err.name === 'NotAllowedError'
        ? 'Microphone blocked in browser site settings'
        : 'No microphone found';
      return false;
    }
  }

  async function acquireVideoTrack(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) {
      error = 'Camera not available in this browser';
      return false;
    }
    try {
      const ms = await navigator.mediaDevices.getUserMedia({ video: VIDEO });
      const vt = ms.getVideoTracks()[0];
      if (!vt) {
        error = 'No camera found';
        return false;
      }
      videoTrack = vt;
      const st = rebuildLocalStream();
      for (const p of peers.values()) {
        if (p.videoSender) {
          await p.videoSender.replaceTrack(vt).catch(() => {});
        } else {
          const sender = p.pc.addTrack(vt, st);
          p.videoSender = sender;
          const params = sender.getParameters();
          params.encodings = params.encodings?.length ? params.encodings : [{}];
          if (params.encodings[0]) params.encodings[0].maxBitrate = VIDEO_BITRATE;
          sender.setParameters(params).catch(() => {});
        }
      }
      error = '';
      return true;
    } catch (err) {
      error = err instanceof DOMException && err.name === 'NotAllowedError'
        ? 'Camera blocked in browser site settings'
        : 'No camera found';
      return false;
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

  const micOpen = (id: number) => users.find((u) => u.id === id)?.call?.mic !== false;

  function addPeer(id: number): PeerEntry {
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const name = users.find((u) => u.id === id)?.name || '';
    const p: PeerEntry = {
      id,
      name,
      pc,
      polite: (myId ?? 0) > id,
      makingOffer: false,
      ignoreOffer: false,
      stream: null,
      audioSender: null,
      videoSender: null,
      meter: null,
      timer: 0,
    };
    peers.set(id, p);
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) signal(id, { candidate: candidate.toJSON() });
    };
    const offer = async () => {
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) signal(id, { description: pc.localDescription.toJSON() });
      } catch { /* ignore */ } finally {
        p.makingOffer = false;
      }
    };
    const theirsFirst = () => p.polite && !pc.remoteDescription;
    pc.onnegotiationneeded = () => { if (!theirsFirst()) void offer(); };
    const watch = () => {
      if (peers.get(id) !== p || pc.connectionState === 'connected') return;
      if (theirsFirst()) void offer();
      else if (pc.connectionState === 'new' && !p.polite) pc.restartIce();
      p.timer = window.setTimeout(watch, STUCK_MS);
    };
    p.timer = window.setTimeout(watch, p.polite ? WAIT_FOR_OFFER_MS : STUCK_MS);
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
      // One side starts again at once; the other only if that didn't help.
      if (pc.connectionState === 'failed') {
        window.clearTimeout(p.timer);
        p.timer = window.setTimeout(() => { if (peers.get(id) === p && pc.connectionState === 'failed') pc.restartIce(); }, p.polite ? WAIT_FOR_OFFER_MS : 0);
      }
      changed();
    };
    const st = localStream || rebuildLocalStream();
    for (const t of st.getTracks()) {
      const sender = pc.addTrack(t, st);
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
    window.clearTimeout(p.timer);
    p.pc.close();
    peers.delete(id);
    runMeters();
  }

  function reconcile() {
    for (const u of users) {
      const want = joined && Boolean(u.call);
      const have = peers.get(u.id);
      if (have) have.name = u.name;
      if (want && !peers.has(u.id)) addPeer(u.id);
      if (!want && peers.has(u.id)) dropPeer(u.id);
    }
    for (const id of [...peers.keys()]) {
      if (!users.some((u) => u.id === id)) dropPeer(id);
    }
    changed();
  }

  function stopStreams() {
    releaseAudioTracks();
    releaseVideoTrack();
    localStream = null;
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
      if (withCam) await api.toggleVideo();
      else await api.toggleVoice();
    },

    async toggleVoice() {
      if (joining) return;
      const g = gen;
      if (!joined) {
        joining = true;
        error = '';
        changed();
        const ok = await acquireAudioTrack();
        joining = false;
        if (g !== gen) {
          stopStreams();
          changed();
          return;
        }
        if (!ok) {
          changed();
          return;
        }
        voice = true;
        cam = false;
        focus = false;
        joined = true;
        tell();
        reconcile();
        return;
      }

      // Muted: the first press talks again.
      if (voice && hushed) {
        await api.unmute();
        return;
      }

      if (voice) {
        // Turning voice off: if video is also off, leave the call completely!
        if (!cam) {
          api.leave();
          return;
        }
        voice = false;
        focus = false;
        releaseAudioTracks();
        tell();
        changed();
        return;
      }

      // Currently in video-only call -> add voice
      joining = true;
      changed();
      const ok = await acquireAudioTrack();
      joining = false;
      if (g !== gen) {
        stopStreams();
        changed();
        return;
      }
      if (ok) {
        voice = true;
        focus = false;
        tell();
      }
      changed();
    },

    async toggleVideo() {
      if (joining) return;
      const g = gen;
      if (!joined) {
        joining = true;
        error = '';
        changed();
        const ok = await acquireVideoTrack();
        joining = false;
        if (g !== gen) {
          stopStreams();
          changed();
          return;
        }
        if (!ok) {
          changed();
          return;
        }
        cam = true;
        voice = false;
        focus = false;
        joined = true;
        tell();
        reconcile();
        return;
      }

      if (cam) {
        // Turning video off: if voice is also off, leave the call completely!
        if (!voice) {
          api.leave();
          return;
        }
        cam = false;
        releaseVideoTrack();
        tell();
        changed();
        return;
      }

      // Currently in voice-only call -> add video
      joining = true;
      changed();
      const ok = await acquireVideoTrack();
      joining = false;
      if (g !== gen) {
        stopStreams();
        changed();
        return;
      }
      if (ok) {
        cam = true;
        tell();
      }
      changed();
    },

    leave(quiet = false) {
      gen++;
      const wasJoined = joined;
      joining = false;
      joined = false;
      voice = false;
      cam = false;
      focus = false;
      for (const pid of [...peers.keys()]) dropPeer(pid);
      hushed = false;
      stopStreams();
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
      if (wasJoined && !quiet) opts.send({ type: 'call', on: false });
      error = '';
      reconcile();
    },

    toggleMic() {
      void api.toggleVoice();
    },

    async toggleCam() {
      await api.toggleVideo();
    },

    async setFocus(on: boolean) {
      if (!joined || !voice || focus === on) return;
      focus = on;
      if (focus) {
        releaseAudioTracks();
      } else if (!hushed) {
        const ok = await acquireAudioTrack();
        if (!ok) focus = true;
      }
      tell();
      changed();
    },

    /** Turn someone's mic off for the whole call. The server decides, and tells them. */
    muteOther(id: number) {
      if (joined && peers.has(id)) opts.send({ type: 'call-mute', id });
    },

    /** This device's mic closes; the call and its sound go on. */
    hush() {
      if (!joined || !voice || hushed) return;
      hushed = true;
      releaseAudioTracks();
      changed();
    },

    /** The mic on their own circle: on or off, without leaving the call or its sound. */
    async toggleOwnMic() {
      if (!joined || joining || (voice && focus)) return;
      if (voice && !hushed) {
        api.hush();
        tell();
      } else await api.toggleVoice();
    },

    async unmute() {
      if (!joined || !hushed || joining) return;
      const g = gen;
      hushed = false;
      if (!focus && !(await acquireAudioTrack())) hushed = true;
      if (g !== gen) return;
      if (!hushed) tell(true);
      changed();
    },

    full(max: number) {
      api.leave(true);
      error = `Call is full (${max} max)`;
      changed();
    },

    status(): CallStatus {
      const speaking = new Set<number>();
      for (const p of peers.values()) if (p.meter?.speaking && micOpen(p.id)) speaking.add(p.id);
      return {
        joined,
        joining,
        voice: joined && voice,
        cam: Boolean(joined && cam && videoTrack),
        hasCam: Boolean(videoTrack),
        mic: Boolean(joined && voice && !focus && !hushed),
        focus: Boolean(joined && voice && focus),
        hushed: Boolean(joined && voice && hushed),
        error,
        speaking,
        othersTalking: speaking.size > 0,
        local: localStream,
        remote: new Map(
          [...peers].map(([id, p]) => [
            id,
            { stream: p.stream, state: p.pc.connectionState, speaking: speaking.has(id) },
          ]),
        ),
      };
    },
  };

  return api;
}
