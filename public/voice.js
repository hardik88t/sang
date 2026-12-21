// Voice chat. Each browser talks straight to every other one in the room over
// WebRTC, audio only; the watch party server just passes the setup messages
// along (see 'rtc' in server.js). Everyone on the tailnet can reach everyone
// else directly, so no STUN or TURN server is involved.
//
// Two ways to talk, each person picks:
//   push to talk  hold the button (or V on a keyboard); the mic is open only while held
//   open mic      the mic is open until you mute it
// You hear the others whether or not your own mic is on.
//
// Connections use the "perfect negotiation" pattern: either side may start
// one, and when both do at once the "polite" side (the higher id) gives way.

const SPEAKING_LEVEL = 0.02;        // RMS above this counts as talking
const SPEAKING_HOLD_MS = 450;       // keep "talking" this long after the last loud bit

export function createVoice({ send, onChange }) {
  const peers = new Map();          // id -> peer (see addPeer)
  let myId = null;
  let users = [];                   // others in the room: [{ id, name, voice }]
  let joined = false;
  let mode = localStorage.getItem('wp-voice-mode') === 'open' ? 'open' : 'ptt';
  let held = false;                 // push-to-talk button down
  let muted = false;                // open mic muted
  let stream = null;                // our microphone
  let ctx = null;                   // AudioContext for the talking meters
  let me = null;                    // our own meter
  let meterTimer = null;
  let error = '';

  const live = () => Boolean(stream) && (mode === 'ptt' ? held : !muted);
  const changed = () => onChange(api.status());

  // ------------------------------------------------------------- meters
  function audioContext() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function meter(mediaStream) {
    const c = audioContext();
    const src = c.createMediaStreamSource(mediaStream);
    const an = c.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Float32Array(an.fftSize);
    const m = { speaking: false, last: 0, stop: () => src.disconnect() };
    m.read = () => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const x of buf) sum += x * x;
      const now = performance.now();
      if (Math.sqrt(sum / buf.length) > SPEAKING_LEVEL) m.last = now;
      return (m.speaking = now - m.last < SPEAKING_HOLD_MS);
    };
    return m;
  }
  function tick() {
    let moved = false;
    if (me) {
      const was = me.speaking;
      me.read();
      if (!live()) me.speaking = false;
      moved ||= was !== me.speaking;
    }
    for (const p of peers.values()) {
      if (!p.meter) continue;
      const was = p.meter.speaking;
      p.meter.read();
      moved ||= was !== p.meter.speaking;
    }
    if (moved) changed();
  }
  function runMeters() {
    const any = me || [...peers.values()].some((p) => p.meter);
    if (any && !meterTimer) meterTimer = setInterval(tick, 100);
    if (!any && meterTimer) { clearInterval(meterTimer); meterTimer = null; }
  }

  // -------------------------------------------------------- connections
  const signal = (to, data) => send({ type: 'rtc', to, data });

  function addPeer(id) {
    const h = location.hostname;
    const servers = (h === 'localhost' || h.startsWith('127.') || /\.ts\.net$/i.test(h)) ? [] : [{ urls: 'stun:stun.cloudflare.com:3478' }];
    const pc = new RTCPeerConnection({ iceServers: servers });
    const p = { id, pc, polite: myId > id, makingOffer: false, ignoreOffer: false, sender: null, audio: null, meter: null };
    peers.set(id, p);
    pc.onicecandidate = ({ candidate }) => { if (candidate) signal(id, { candidate: candidate.toJSON() }); };
    pc.onnegotiationneeded = async () => {
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        signal(id, { description: pc.localDescription.toJSON() });
      } catch (err) {
        console.warn('voice: offer failed', err);
      } finally {
        p.makingOffer = false;
      }
    };
    pc.ontrack = ({ track, streams }) => {
      const remote = streams[0] || new MediaStream([track]);
      if (!p.audio) {
        p.audio = new Audio();
        p.audio.autoplay = true;
      }
      p.audio.srcObject = remote;
      p.audio.play().catch(() => { error = 'Tap anywhere to hear voice chat'; changed(); });
      p.meter?.stop();
      p.meter = meter(remote);
      runMeters();
      track.addEventListener('ended', () => { p.meter?.stop(); p.meter = null; runMeters(); changed(); });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') pc.restartIce();
      changed();
    };
    if (stream) p.sender = pc.addTrack(stream.getAudioTracks()[0], stream);
    return p;
  }

  function dropPeer(id) {
    const p = peers.get(id);
    if (!p) return;
    p.meter?.stop();
    if (p.audio) { p.audio.srcObject = null; p.audio = null; }
    p.pc.close();
    peers.delete(id);
    runMeters();
  }

  // Connect to whoever we can hear or who can hear us: a link is needed when
  // either side has their mic on.
  function reconcile() {
    for (const u of users) {
      const want = joined || u.voice;
      if (want && !peers.has(u.id)) addPeer(u.id);
      if (!want && peers.has(u.id)) dropPeer(u.id);
    }
    for (const id of peers.keys()) if (!users.some((u) => u.id === id)) dropPeer(id);
    changed();
  }

  async function onSignal(from, data) {
    if (!users.some((u) => u.id === from)) return;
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
      console.warn('voice: setup message failed', err);
    }
  }

  function applyMic() {
    const track = stream?.getAudioTracks()[0];
    if (track) track.enabled = live();
    if (me && !live()) me.speaking = false;
    changed();
  }

  // ---------------------------------------------------------------- api
  const api = {
    // The room changed: who's here and whose mic is on.
    setRoom(id, everyone) {
      if (id !== myId) {               // a new connection to the server: start over
        for (const pid of [...peers.keys()]) dropPeer(pid);
        myId = id;
        if (joined) send({ type: 'voice', on: true });
      }
      users = everyone.filter((u) => u.id !== id);
      reconcile();
    },
    signal(msg) { onSignal(msg.from, msg.data); },

    async join() {
      if (joined) return;
      error = '';
      if (!navigator.mediaDevices?.getUserMedia) { error = 'This browser can’t use a microphone here'; return changed(); }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch (err) {
        error = err.name === 'NotAllowedError' ? 'Microphone blocked: allow it in the browser’s site settings' : 'No microphone found';
        return changed();
      }
      joined = true;
      held = false;
      muted = false;
      me = meter(stream);
      runMeters();
      const track = stream.getAudioTracks()[0];
      track.enabled = live();
      track.addEventListener('ended', () => api.leave());
      for (const p of peers.values()) {
        if (p.sender) p.sender.replaceTrack(track).catch(() => {});
        else p.sender = p.pc.addTrack(track, stream);
      }
      send({ type: 'voice', on: true });
      reconcile();
    },
    leave() {
      if (!joined) return;
      joined = false;
      held = false;
      // Keep each connection's sender for next time; it just sends nothing now.
      for (const p of peers.values()) p.sender?.replaceTrack(null).catch(() => {});
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      me?.stop();
      me = null;
      runMeters();
      send({ type: 'voice', on: false });
      reconcile();
    },
    setMode(m) {
      mode = m === 'open' ? 'open' : 'ptt';
      localStorage.setItem('wp-voice-mode', mode);
      held = false;
      muted = false;
      applyMic();
    },
    talk(down) { if (mode === 'ptt' && held !== down) { held = down; applyMic(); } },
    toggleMute() { if (mode === 'open') { muted = !muted; applyMic(); } },
    // After a tap, when the browser had blocked playback.
    resume() {
      if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
      for (const p of peers.values()) p.audio?.play().catch(() => {});
      if (error.startsWith('Tap')) { error = ''; changed(); }
    },
    // For troubleshooting from the browser console (localStorage wp-debug=1).
    debug() {
      return [...peers.values()].map((p) => ({
        id: p.id, polite: p.polite, conn: p.pc.connectionState, sig: p.pc.signalingState,
        tx: p.pc.getTransceivers().map((t) => `${t.mid}:${t.direction}/${t.currentDirection}:${t.receiver.track?.readyState}`),
        hasMeter: Boolean(p.meter), speaking: p.meter?.speaking,
      }));
    },
    status() {
      const speaking = new Set();
      for (const p of peers.values()) if (p.meter?.speaking) speaking.add(p.id);
      if (me?.speaking && myId !== null) speaking.add(myId);
      return {
        joined, mode, live: live(), muted, held, error, speaking,
        othersTalking: [...speaking].some((id) => id !== myId),
        connecting: joined && [...peers.values()].some((p) => ['new', 'connecting'].includes(p.pc.connectionState)),
      };
    },
  };
  return api;
}
