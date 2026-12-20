// Video call. Like voice chat (voice.js), each browser in the call sends its
// camera and mic straight to every other one over WebRTC, and Sang's server
// only passes the setup messages along ('call' and 'call-rtc' in server.js).
// The server also holds the limit: at most four people (callMax), since every
// phone sends its picture to each of the others.
//
// Cameras are asked for small (about 320x240 at 15 frames a second, a little
// over 200 kbit/s each way per person): the faces show as bubbles over the
// film, so there's no point spending the network on more.
//
// Turning the camera or mic off disables the track (it keeps its place in the
// connection, so turning it back on needs no new setup) and tells the others
// through the server, who then show your initial instead of a black square.

const VIDEO = { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 15 }, facingMode: 'user' };
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const VIDEO_BITRATE = 220_000;

export function createCall({ send, onChange }) {
  const peers = new Map();          // id -> { pc, polite, makingOffer, ignoreOffer, stream }
  let myId = null;
  let users = [];                   // everyone else in the room: [{ id, name, call }]
  let joined = false;
  let joining = false;
  let stream = null;                // our camera and mic
  let hasCam = false;
  let cam = true;
  let mic = true;
  let error = '';

  const changed = () => onChange(api.status());
  const tell = () => send({ type: 'call', on: true, cam: cam && hasCam, mic });
  const signal = (to, data) => send({ type: 'call-rtc', to, data });

  function addPeer(id) {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const p = { id, pc, polite: myId > id, makingOffer: false, ignoreOffer: false, stream: null };
    peers.set(id, p);
    pc.onicecandidate = ({ candidate }) => { if (candidate) signal(id, { candidate: candidate.toJSON() }); };
    // Only one side of each pair offers (the lower id), so two people joining
    // at once never cross offers. The other side's camera and mic are already
    // on its connection, and its answer carries them.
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
      track.addEventListener('ended', changed);
      changed();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') pc.restartIce();
      changed();
    };
    for (const t of stream?.getTracks() || []) {
      const sender = pc.addTrack(t, stream);
      if (t.kind === 'video') {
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
    p.pc.close();
    peers.delete(id);
  }

  // Connect to everyone else in the call, and only while we're in it.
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
    // The server passes these only between two people in the call, so a
    // message can arrive just before the state that says they joined.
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
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  const api = {
    // The room changed: who's here and who's in the call.
    setRoom(id, everyone) {
      if (id !== myId) {               // a new connection to the server: start over
        for (const pid of [...peers.keys()]) dropPeer(pid);
        myId = id;
        if (joined && id !== null) tell();
      }
      users = everyone.filter((u) => u.id !== id);
      reconcile();
    },
    signal(msg) { onSignal(msg.from, msg.data); },
    // The server turned us away: the call already has callMax people.
    full(max) {
      api.leave(true);
      error = `The call is full: ${max} people at most`;
      changed();
    },

    async join() {
      if (joined || joining) return;
      error = '';
      if (!navigator.mediaDevices?.getUserMedia) { error = 'This browser can’t use a camera here'; return changed(); }
      joining = true;
      changed();
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: AUDIO });
        } catch (err) {
          if (err.name === 'NotAllowedError') throw err;
          // No camera (or it's busy): join with the mic alone.
          stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO });
        }
      } catch (err) {
        joining = false;
        error = err.name === 'NotAllowedError' ? 'Camera or microphone blocked: allow them in the browser’s site settings' : 'No camera or microphone found';
        return changed();
      }
      joining = false;
      hasCam = stream.getVideoTracks().length > 0;
      cam = hasCam;
      mic = true;
      for (const t of stream.getTracks()) t.addEventListener('ended', () => { if (t.kind === 'audio') api.leave(); });
      joined = true;
      tell();
      reconcile();
    },
    leave(quiet = false) {
      if (!joined) return;
      joined = false;
      for (const pid of [...peers.keys()]) dropPeer(pid);
      stopStream();
      if (!quiet) send({ type: 'call', on: false });
      error = '';
      reconcile();
    },
    toggleMic() {
      if (!joined) return;
      mic = !mic;
      for (const t of stream.getAudioTracks()) t.enabled = mic;
      tell();
      changed();
    },
    toggleCam() {
      if (!joined || !hasCam) return;
      cam = !cam;
      for (const t of stream.getVideoTracks()) t.enabled = cam;
      tell();
      changed();
    },
    // For troubleshooting from the browser console (localStorage wp-debug=1).
    debug() {
      return [...peers.values()].map((p) => ({ id: p.id, polite: p.polite, conn: p.pc.connectionState, ice: p.pc.iceConnectionState, sig: p.pc.signalingState, tracks: p.stream?.getTracks().length || 0 }));
    },
    clearError() { if (error) { error = ''; changed(); } },
    status() {
      return {
        joined, joining, cam: cam && hasCam, hasCam, mic, error, myId,
        local: stream,
        remote: new Map([...peers].map(([id, p]) => [id, { stream: p.stream, state: p.pc.connectionState }])),
        connecting: joined && [...peers.values()].some((p) => ['new', 'connecting'].includes(p.pc.connectionState)),
      };
    },
  };
  return api;
}
