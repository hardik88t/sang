// Unified Call (audio + optional camera) over WebRTC.
// Each browser in the call shares ONE peer connection per remote participant
// for both voice and optional video — so toggling camera or switching between
// mic-only and video never tears down the audio session.
//
// Audio quality & Bluetooth/mobile protections:
// - Uses Cloudflare's free STUN server on public internet hosts (keeps [] on
//   localhost / Tailscale for instant direct mesh).
// - Runs local mic through a lightweight 85 Hz high-pass filter to cut fan/AC
//   rumble (100% client-side).
// - Optional "headphones" mode disables Chrome's echoCancellation so it stops
//   ducking/degrading the film's audio.
// - "Film audio only" (focus mode) mutes incoming call audio AND releases the
//   mic track so Bluetooth/Android returns to full Hi-Fi A2DP stereo, while
//   still reporting when someone else is speaking.

const VIDEO = { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 15 }, facingMode: 'user' };
const VIDEO_BITRATE = 220_000;
const SPEAKING_LEVEL = 0.02;
const SPEAKING_HOLD_MS = 450;

function iceServers() {
  const h = location.hostname;
  if (h === 'localhost' || h.startsWith('127.') || /\.ts\.net$/i.test(h)) return [];
  return [{ urls: 'stun:stun.cloudflare.com:3478' }];
}

function audioConstraints(headphones) {
  return {
    echoCancellation: !headphones,
    noiseSuppression: true,
    autoGainControl: !headphones,
  };
}

export function createCall({ send, onChange, getHeadphones = () => false }) {
  const peers = new Map();          // id -> { pc, polite, makingOffer, ignoreOffer, stream, audioSender, videoSender, meter }
  let myId = null;
  let users = [];                   // everyone else in the room: [{ id, name, call }]
  let joined = false;
  let joining = false;
  let rawStream = null;             // hardware mic + optional cam
  let stream = null;                // stream sent to peers (filtered audio + optional cam)
  let hasCam = false;
  let cam = false;
  let mic = true;
  let focus = false;                // "Film audio only": releases mic + mutes incoming call audio
  let ctx = null;                   // AudioContext for high-pass filter & speaking meters
  let filterNodes = null;           // { src, hp, dst }
  let meterTimer = null;
  let error = '';

  const changed = () => onChange(api.status());
  const tell = () => send({ type: 'call', on: true, cam: cam && hasCam, mic: mic && !focus });
  const signal = (to, data) => send({ type: 'call-rtc', to, data });

  function audioContext() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  // Clean 85 Hz high-pass filter to reduce AC/fan rumble before WebRTC encodes.
  function filterAudio(inputStream) {
    cleanupFilter();
    const audioTrack = inputStream.getAudioTracks()[0];
    if (!audioTrack) return inputStream;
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
      filterNodes = { src, hp, dst };
      const out = new MediaStream();
      const filtered = dst.stream.getAudioTracks()[0];
      if (filtered) out.addTrack(filtered);
      for (const v of inputStream.getVideoTracks()) out.addTrack(v);
      return out;
    } catch {
      return inputStream;
    }
  }

  function cleanupFilter() {
    if (!filterNodes) return;
    try { filterNodes.src.disconnect(); filterNodes.hp.disconnect(); } catch {}
    filterNodes = null;
  }

  function makeMeter(mediaStream) {
    try {
      const c = audioContext();
      const src = c.createMediaStreamSource(mediaStream);
      const an = c.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      const m = { speaking: false, last: 0, stop: () => { try { src.disconnect(); } catch {} } };
      m.read = () => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const x of buf) sum += x * x;
        const now = performance.now();
        if (Math.sqrt(sum / buf.length) > SPEAKING_LEVEL) m.last = now;
        return (m.speaking = now - m.last < SPEAKING_HOLD_MS);
      };
      return m;
    } catch { return null; }
  }

  function tickMeters() {
    let moved = false;
    for (const p of peers.values()) {
      if (!p.meter) continue;
      const was = p.meter.speaking;
      p.meter.read();
      moved ||= was !== p.meter.speaking;
    }
    if (moved) changed();
  }

  function runMeters() {
    const any = [...peers.values()].some((p) => p.meter);
    if (any && !meterTimer) meterTimer = setInterval(tickMeters, 120);
    if (!any && meterTimer) { clearInterval(meterTimer); meterTimer = null; }
  }

  function addPeer(id) {
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const p = { id, pc, polite: myId > id, makingOffer: false, ignoreOffer: false, stream: null, audioSender: null, videoSender: null, meter: null };
    peers.set(id, p);
    pc.onicecandidate = ({ candidate }) => { if (candidate) signal(id, { candidate: candidate.toJSON() }); };
    pc.onnegotiationneeded = async () => {
      if (p.polite) return;
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        signal(id, { description: pc.localDescription.toJSON() });
      } catch (err) {
        console.warn('call: offer failed', err);
      } finally {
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
      track.addEventListener('ended', () => {
        if (track.kind === 'audio') { p.meter?.stop(); p.meter = null; runMeters(); }
        changed();
      });
      changed();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') pc.restartIce();
      changed();
    };
    for (const t of stream?.getTracks() || []) {
      const sender = pc.addTrack(t, stream);
      if (t.kind === 'audio') p.audioSender = sender;
      if (t.kind === 'video') {
        p.videoSender = sender;
        const params = sender.getParameters();
        params.encodings = params.encodings?.length ? params.encodings : [{}];
        params.encodings[0].maxBitrate = VIDEO_BITRATE;
        sender.setParameters(params).catch(() => {});
      }
    }
    return p;
  }

  function dropPeer(id) {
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
    for (const id of peers.keys()) if (!users.some((u) => u.id === id)) dropPeer(id);
    changed();
  }

  async function onSignal(from, data) {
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
          signal(from, { description: pc.localDescription.toJSON() });
        }
      } else if (data.candidate) {
        try { await pc.addIceCandidate(data.candidate); } catch (err) { if (!p.ignoreOffer) throw err; }
      }
    } catch (err) {
      console.warn('call: setup message failed', err);
    }
  }

  function stopStream() {
    cleanupFilter();
    rawStream?.getTracks().forEach((t) => t.stop());
    stream?.getTracks().forEach((t) => t.stop());
    rawStream = null;
    stream = null;
  }

  async function acquireMic() {
    const micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(getHeadphones()) });
    const rawTrack = micStream.getAudioTracks()[0];
    if (!rawStream) rawStream = new MediaStream();
    for (const old of rawStream.getAudioTracks()) { old.stop(); rawStream.removeTrack(old); }
    rawStream.addTrack(rawTrack);
    rawTrack.addEventListener('ended', () => { if (!focus) api.leave(); });
    stream = filterAudio(rawStream);
    const sendTrack = stream.getAudioTracks()[0];
    if (sendTrack) sendTrack.enabled = mic;
    for (const p of peers.values()) {
      if (p.audioSender) await p.audioSender.replaceTrack(sendTrack).catch(() => {});
      else if (sendTrack) p.audioSender = p.pc.addTrack(sendTrack, stream);
    }
  }

  const api = {
    setRoom(id, everyone) {
      if (id !== myId) {
        for (const pid of [...peers.keys()]) dropPeer(pid);
        myId = id;
        if (joined && id !== null) tell();
      }
      users = everyone.filter((u) => u.id !== id);
      reconcile();
    },
    signal(msg) { onSignal(msg.from, msg.data); },
    full(max) {
      api.leave(true);
      error = `The call is full: ${max} people at most`;
      changed();
    },

    // Join unified call: { cam: true } for video call, { cam: false } for voice-only.
    async join({ cam: wantCam = true } = {}) {
      if (joined || joining) return;
      error = '';
      if (!navigator.mediaDevices?.getUserMedia) { error = 'This browser can’t use a camera or mic here'; return changed(); }
      joining = true;
      changed();
      const audio = audioConstraints(getHeadphones());
      try {
        if (wantCam) {
          try {
            rawStream = await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio });
          } catch (err) {
            if (err.name === 'NotAllowedError') throw err;
            rawStream = await navigator.mediaDevices.getUserMedia({ audio });
          }
        } else {
          rawStream = await navigator.mediaDevices.getUserMedia({ audio });
        }
      } catch (err) {
        joining = false;
        error = err.name === 'NotAllowedError' ? 'Camera or microphone blocked: allow them in the browser’s site settings' : 'No camera or microphone found';
        return changed();
      }
      joining = false;
      hasCam = rawStream.getVideoTracks().length > 0;
      cam = wantCam && hasCam;
      mic = true;
      focus = false;
      stream = filterAudio(rawStream);
      for (const t of rawStream.getTracks()) t.addEventListener('ended', () => { if (t.kind === 'audio' && !focus) api.leave(); });
      joined = true;
      tell();
      reconcile();
    },

    leave(quiet = false) {
      if (!joined) return;
      joined = false;
      focus = false;
      for (const pid of [...peers.keys()]) dropPeer(pid);
      stopStream();
      if (!quiet) send({ type: 'call', on: false });
      error = '';
      reconcile();
    },

    toggleMic() {
      if (!joined) return;
      if (focus) return api.setFocus(false);
      mic = !mic;
      for (const t of stream?.getAudioTracks() || []) t.enabled = mic;
      tell();
      changed();
    },

    async toggleCam() {
      if (!joined) return;
      if (!hasCam) {
        // Dynamically add camera to a voice-only call without dropping audio.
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
            else p.videoSender = p.pc.addTrack(vt, stream);
          }
          tell();
          changed();
        } catch {
          error = 'Camera unavailable or blocked';
          changed();
        }
        return;
      }
      cam = !cam;
      for (const t of stream?.getVideoTracks() || []) t.enabled = cam;
      tell();
      changed();
    },

    // Film Audio Only (Focus Mode): releases mic so Bluetooth/OS returns to
    // full A2DP Hi-Fi stereo and mutes incoming call audio, while keeping peer
    // connections & speaking detection alive.
    async setFocus(on) {
      const next = Boolean(on);
      if (!joined || focus === next) return;
      focus = next;
      if (focus) {
        cleanupFilter();
        for (const p of peers.values()) p.audioSender?.replaceTrack(null).catch(() => {});
        for (const t of rawStream?.getAudioTracks() || []) { t.stop(); rawStream.removeTrack(t); }
        for (const t of stream?.getAudioTracks() || []) { t.stop(); stream.removeTrack(t); }
      } else {
        try {
          await acquireMic();
        } catch {
          focus = true;
          error = 'Could not re-enable microphone';
        }
      }
      tell();
      changed();
    },

    toggleFocus() { return api.setFocus(!focus); },

    debug() {
      return [...peers.values()].map((p) => ({ id: p.id, polite: p.polite, conn: p.pc.connectionState, ice: p.pc.iceConnectionState, sig: p.pc.signalingState, tracks: p.stream?.getTracks().length || 0, speaking: Boolean(p.meter?.speaking) }));
    },
    clearError() { if (error) { error = ''; changed(); } },
    status() {
      const speaking = new Set();
      for (const p of peers.values()) if (p.meter?.speaking) speaking.add(p.id);
      return {
        joined, joining, cam: cam && hasCam, hasCam, mic: mic && !focus, focus, error, myId,
        speaking,
        othersTalking: speaking.size > 0,
        local: stream,
        remote: new Map([...peers].map(([id, p]) => [id, { stream: p.stream, state: p.pc.connectionState, speaking: Boolean(p.meter?.speaking) }])),
        connecting: joined && [...peers.values()].some((p) => ['new', 'connecting'].includes(p.pc.connectionState)),
      };
    },
  };
  return api;
}
