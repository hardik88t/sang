// One WebRTC call per room. You are in it from joining until you leave; your mic
// and camera are each on or off by themselves meanwhile, both off included, and
// the others are heard either way.
import type { RoomUser } from '@sang/core';
import { iceServers, loadIce } from './ice';
import { clearVoiceNode, loadClearVoice, VOICE_RATE } from './clearVoice';
import type { NoiseCancel } from './prefs';

const VIDEO: MediaTrackConstraints = {
  width: { ideal: 320 },
  height: { ideal: 240 },
  frameRate: { ideal: 15, max: 15 },
  facingMode: 'user',
};
const VIDEO_BITRATE = 220_000;
// Pictures a second in the call, both ways, for a device too busy to show the film:
// one step each time it's still too busy, until the call ends. Same size and shape.
const EASED_FPS = [6, 3];
const SPEAKING_LEVEL = 0.02;
const SPEAKING_HOLD_MS = 450;
// Someone joining makes both sides of a new pair start at once. If both offer, one
// must take its offer back, and Chromium then sometimes never finds a route: that
// pair stays silent for the whole call. So one side offers and the other waits,
// this long at most; a pair still nowhere after STUCK_MS is tried again.
const WAIT_FOR_OFFER_MS = 4_000;
const STUCK_MS = 8_000;

// Any of the browser's three sound effects on a mic makes Android Chrome switch
// the phone to its call sound, and the film goes flat with it. So with Sang's own
// noise cancelling, or none, and nothing for the mic to hear the film from
// (headphones, or Bluetooth buds with this device's own mic), all three are off.
// On the speaker the echo one stays on, or everyone would hear this film twice.
async function audioConstraints(headphones: boolean, avoidBluetoothMic: boolean, noise: NoiseCancel): Promise<MediaTrackConstraints> {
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
    echoCancellation: !headphones && !(avoidBluetoothMic && noise !== 'standard'),
    noiseSuppression: noise === 'standard',
    autoGainControl: noise === 'standard' && !headphones,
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
  /** Someone in the call turned this person's mic off. */
  hushed: boolean;
  /** Holding their own circle to talk while muted, and live. */
  talking: boolean;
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
  /** Pictures a second they asked us for, being busy. */
  wantsFps: number | null;
}

// How they last left their mic and camera on this device: that's how they join.
// The first time, the mic is on and the camera off.
const LAST = 'wp-call';
export function lastCall(): { mic: boolean; cam: boolean } {
  try {
    const was = JSON.parse(localStorage.getItem(LAST) || '{}') as { mic?: unknown; cam?: unknown };
    return { mic: was.mic !== false, cam: was.cam === true };
  } catch {
    return { mic: true, cam: false };
  }
}
export function rememberCall(left: { mic: boolean; cam: boolean }) {
  try { localStorage.setItem(LAST, JSON.stringify(left)); } catch { /* private mode */ }
}

export function createUnifiedCall(opts: {
  send: (msg: Record<string, unknown>) => void;
  onChange: (st: CallStatus) => void;
  getHeadphones: () => boolean;
  getAvoidBluetoothMic?: () => boolean;
  getNoiseCancel?: () => NoiseCancel;
  /** They turned their own mic or camera on or off: how they'll join next time. */
  onLeft?: (left: { mic: boolean; cam: boolean }) => void;
}) {
  void loadIce();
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
  let mic = false;
  let cam = false;
  let hushed = false;
  let camHushed = false;
  let talking = false;
  let micSetup = '';               // what the open mic was asked for
  let ctx: AudioContext | null = null;
  let filterNodes: { src: MediaStreamAudioSourceNode; hp: BiquadFilterNode; voice: { node: AudioWorkletNode; stop: () => void } | null } | null = null;
  let meterTimer: number | null = null;
  let error = '';
  let eased = 0;                   // how many steps of EASED_FPS

  const changed = () => opts.onChange(api.status());
  // `unmute`, `uncam`: they turned their own mic or camera on, which also ends it
  // being off by someone else.
  const tell = (own: { unmute?: true; uncam?: true } = {}) => opts.send({ type: 'call', on: true, cam: Boolean(cam && videoTrack), mic, ...own });
  // Turned off by someone else isn't how they left it.
  const left = () => opts.onLeft?.({ mic: mic || hushed, cam: cam || camHushed });
  const signal = (to: number, data: unknown) => opts.send({ type: 'call-rtc', to, data });

  const ownFps = () => (eased ? EASED_FPS[eased - 1] : null);
  function limitVideo(p: PeerEntry) {
    if (!p.videoSender) return;
    const params = p.videoSender.getParameters();
    params.encodings = params.encodings?.length ? params.encodings : [{}];
    const enc = params.encodings[0];
    if (!enc) return;
    enc.maxBitrate = VIDEO_BITRATE;
    if (p.wantsFps) enc.maxFramerate = p.wantsFps;
    p.videoSender.setParameters(params).catch(() => {});
  }
  // The camera itself slows down too: its own circle and the sending both cost.
  function slowCamera() {
    const fps = ownFps();
    if (fps) videoTrack?.applyConstraints?.({ ...VIDEO, frameRate: { ideal: fps, max: fps } }).catch(() => {});
  }

  function rebuildLocalStream(): MediaStream {
    const out = new MediaStream();
    if (filteredAudioTrack && filteredAudioTrack.readyState === 'live') out.addTrack(filteredAudioTrack);
    if (videoTrack && videoTrack.readyState === 'live') out.addTrack(videoTrack);
    localStream = out;
    return out;
  }

  function audioContext(): AudioContext {
    if (!ctx) {
      try { ctx = new AudioContext({ sampleRate: VOICE_RATE }); } catch { ctx = new AudioContext(); }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function cleanupFilter() {
    if (!filterNodes) return;
    try {
      filterNodes.src.disconnect();
      filterNodes.hp.disconnect();
      filterNodes.voice?.stop();
    } catch { /* ignore */ }
    filterNodes = null;
  }

  async function filterAudioTrack(inputTrack: MediaStreamTrack, noise: NoiseCancel): Promise<MediaStreamTrack> {
    cleanupFilter();
    if (noise === 'original') return inputTrack;
    try {
      const c = audioContext();
      const src = c.createMediaStreamSource(new MediaStream([inputTrack]));
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 85;
      hp.Q.value = 0.7;
      const dst = c.createMediaStreamDestination();
      const voice = noise === 'clear' ? await clearVoiceNode(c) : null;
      // Turned off, or opened again, while it loaded.
      if (rawAudioTrack !== inputTrack) { voice?.stop(); return inputTrack; }
      src.connect(hp);
      if (voice) {
        hp.connect(voice.node).connect(dst);
        // It broke: the mic goes on without it.
        voice.node.onprocessorerror = () => { try { hp.connect(dst); } catch { /* closed */ } };
      }
      else hp.connect(dst);
      filterNodes = { src, hp, voice };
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

  const noiseCancel = () => opts.getNoiseCancel?.() ?? 'clear';
  const avoidBluetooth = () => opts.getAvoidBluetoothMic?.() ?? false;
  // What the mic should be opened with, to tell whether it has to open again.
  const setup = async (noise = noiseCancel()) => JSON.stringify([noise, await audioConstraints(opts.getHeadphones(), avoidBluetooth(), noise)]);

  async function acquireAudioTrack(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) {
      error = 'Microphone not available in this browser';
      return false;
    }
    try {
      let noise = noiseCancel();
      micSetup = await setup(noise);
      // Where Sang's own can't work, the browser's does.
      if (noise === 'clear') {
        try { await loadClearVoice(audioContext()); } catch { noise = 'standard'; }
      }
      const audio = await audioConstraints(opts.getHeadphones(), avoidBluetooth(), noise);
      const ms = await navigator.mediaDevices.getUserMedia({ audio });
      const rt = ms.getAudioTracks()[0];
      if (!rt) {
        error = 'No microphone found';
        return false;
      }
      rawAudioTrack = rt;
      filteredAudioTrack = await filterAudioTrack(rt, noise);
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
      slowCamera();
      const st = rebuildLocalStream();
      for (const p of peers.values()) {
        if (p.videoSender) {
          await p.videoSender.replaceTrack(vt).catch(() => {});
        } else {
          const sender = p.pc.addTrack(vt, st);
          p.videoSender = sender;
          limitVideo(p);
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
      wantsFps: null,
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
      if (theirsFirst()) {
        if (!pc.getTransceivers().length) pc.addTransceiver('audio', { direction: 'recvonly' });
        void offer();
      } else if (pc.connectionState === 'new' && !p.polite) pc.restartIce();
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
        limitVideo(p);
      }
    }
    // Nothing of ours to send yet: still offer, to hear them.
    if (!p.polite && !p.audioSender && !p.videoSender) pc.addTransceiver('audio', { direction: 'recvonly' });
    if (eased) signal(id, { fps: ownFps() });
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

  // A mic or camera switched on during the call: false when it can't be, or they left meanwhile.
  async function turnOn(acquire: () => Promise<boolean>): Promise<boolean> {
    const g = gen;
    joining = true;
    error = '';
    changed();
    const ok = await acquire();
    if (g !== gen) {
      stopStreams();
      return false;
    }
    joining = false;
    if (!ok) changed();
    return ok;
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

    async signal(from: number, data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; fps?: unknown }) {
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
        } else if (typeof data.fps === 'number' && data.fps >= 1) {
          p.wantsFps = Math.min(15, data.fps);
          limitVideo(p);
        }
      } catch { /* ignore */ }
    },

    /** Into the call, with the mic and camera as asked. One that can't be had stays off. */
    async join(want: { mic: boolean; cam: boolean }) {
      if (joined || joining) return;
      const g = gen;
      joining = true;
      error = '';
      changed();
      const gotMic = want.mic && await acquireAudioTrack();
      const micError = error;
      const gotCam = g === gen && want.cam && await acquireVideoTrack();
      if (g !== gen) {
        stopStreams();
        changed();
        return;
      }
      if (micError) error = error && error !== micError ? `${micError}. ${error}` : micError;
      joining = false;
      joined = true;
      mic = gotMic;
      cam = gotCam;
      hushed = false;
      camHushed = false;
      tell();
      reconcile();
    },

    async toggleMic() {
      if (!joined || joining) return;
      if (mic) {
        mic = false;
        talking = false;
        releaseAudioTracks();
        tell();
      } else {
        if (!(await turnOn(acquireAudioTrack))) return;
        mic = true;
        hushed = false;
        tell({ unmute: true });
      }
      left();
      changed();
    },

    /** A sound setting changed: an open mic opens again with it. A muted one reads it when it's next on. */
    async resetMic() {
      const g = gen;
      while (joining) await new Promise((r) => { window.setTimeout(r, 50); });
      if (g !== gen || !joined || !mic) return;
      const want = await setup();
      if (g !== gen || joining || !mic || want === micSetup) return;
      // The old one closes first: some phones can't have two open.
      releaseAudioTracks();
      const ok = await turnOn(acquireAudioTrack);
      if (g !== gen) return;
      if (!mic) releaseAudioTracks();             // muted meanwhile
      else if (!ok) { mic = false; talking = false; tell(); }
      changed();
    },

    /** Hold to talk: the mic is on from pressing until letting go. Not how they left it. */
    async talk(on: boolean) {
      if (on) {
        if (!joined || joining || mic || talking) return;
        talking = true;
        const ok = await turnOn(acquireAudioTrack);
        if (!ok) { talking = false; return; }
        // Let go before the mic was there.
        if (!talking) { releaseAudioTracks(); changed(); return; }
        mic = true;
        hushed = false;
        tell({ unmute: true });
      } else {
        if (!talking) return;
        talking = false;
        if (!mic) return;
        mic = false;
        releaseAudioTracks();
        tell();
      }
      changed();
    },

    async toggleCam() {
      if (!joined || joining) return;
      if (cam) {
        cam = false;
        releaseVideoTrack();
        tell();
      } else {
        if (!(await turnOn(acquireVideoTrack))) return;
        cam = true;
        camHushed = false;
        tell({ uncam: true });
      }
      left();
      changed();
    },

    /** This device can't keep up with the film: fewer pictures a second in the call, both ways. */
    easeVideo() {
      const pictures = Boolean(videoTrack) || users.some((u) => u.call?.cam && peers.has(u.id));
      if (!joined || !pictures || eased >= EASED_FPS.length) return;
      eased++;
      slowCamera();
      for (const id of peers.keys()) signal(id, { fps: ownFps() });
    },

    leave(quiet = false) {
      gen++;
      const wasJoined = joined;
      joining = false;
      joined = false;
      mic = false;
      cam = false;
      hushed = false;
      camHushed = false;
      talking = false;
      eased = 0;
      for (const pid of [...peers.keys()]) dropPeer(pid);
      stopStreams();
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
      if (wasJoined && !quiet) opts.send({ type: 'call', on: false });
      error = '';
      reconcile();
    },

    /** Turn someone's mic off for the whole call. The server decides, and tells them. */
    muteOther(id: number) {
      if (joined && peers.has(id)) opts.send({ type: 'call-mute', id });
    },

    /** The same for someone's camera. */
    camOffOther(id: number) {
      if (joined && peers.has(id)) opts.send({ type: 'call-cam-off', id });
    },

    /** Someone turned this device's mic off. */
    hush() {
      if (!joined || !mic) return;
      mic = false;
      hushed = true;
      talking = false;
      releaseAudioTracks();
      changed();
    },

    /** Someone turned this device's camera off. */
    hushCam() {
      if (!joined || !cam) return;
      cam = false;
      camHushed = true;
      releaseVideoTrack();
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
        cam: Boolean(joined && cam && videoTrack),
        hasCam: Boolean(videoTrack),
        mic: joined && mic,
        hushed: joined && hushed,
        talking: joined && talking && mic,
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
