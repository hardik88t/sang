// A page with nothing but the call, for call.browser.ts to drive.
import { type Connect, RoomClient, webSocket } from '@sang/room-client';
import { CallSession, type Other, type Self, type SoundChoices } from '../src/web/index.ts';

const query = new URLSearchParams(location.search);
const sound: SoundChoices = {
  noise: (query.get('noise') ?? 'clear') as SoundChoices['noise'],
  headphones: false,
  ownMic: false,
};
const log: string[] = [];
const open = webSocket(`ws://${location.hostname}:${query.get('ws')}/?name=${query.get('name')}`);
let down = false;
let cut = () => {};

/** The room's connection, which a test can pull out. */
const connect: Connect = (events) => {
  if (down) {
    setTimeout(() => events.closed(1006));
    return { send: () => {}, close: () => {} };
  }
  const connection = open(events);
  cut = () => connection.close(3000);
  return connection;
};

const room = new RoomClient({ connect, device: 'Test' });
const call = new CallSession(room, {
  sound: () => sound,
  iceServers: () => [],
  onTurnedOff: (what, by) => log.push(`${what} off by ${by}`),
});
room.join();

// Every connection the page makes, to look inside.
const made: RTCPeerConnection[] = [];
const Real = RTCPeerConnection;
globalThis.RTCPeerConnection = class extends Real {
  constructor(config?: RTCConfiguration) {
    super(config);
    made.push(this);
  }
};

// Every mic the page opens.
const mics: MediaStreamTrack[] = [];
const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
navigator.mediaDevices.getUserMedia = async (want) => {
  const stream = await ask(want);
  mics.push(...stream.getAudioTracks());
  return stream;
};

// Every voice it plays, to listen to what comes out.
const players: HTMLAudioElement[] = [];
globalThis.Audio = class extends Audio {
  constructor() {
    super();
    players.push(this);
  }
};

const api = {
  room,
  call,
  log,
  self: (): Self => call.self.get(),
  others: (): readonly Other[] => call.others.get(),
  speaking: () => [...call.speaking.get()],
  setSound: (next: Partial<SoundChoices>) => {
    Object.assign(sound, next);
    call.soundChanged();
  },
  cut: () => {
    down = true;
    cut();
  },
  back: () => {
    down = false;
    room.poke();
  },
  made: () => made.length,
  open: () => made.filter((pc) => pc.connectionState !== 'closed').length,
  /** How many mics it opened, and how many of them are open still. */
  mics: () => [mics.length, mics.filter((mic) => mic.readyState === 'live').length],
  /** The first way of sending voice the two sides agreed on. */
  voice: () => {
    const sdp = made.at(-1)?.remoteDescription?.sdp ?? '';
    const type = /^m=audio \d+ \S+ (\d+)/m.exec(sdp)?.[1];
    return new RegExp(`^a=rtpmap:${type} (\\w+)`, 'm').exec(sdp)?.[1];
  },
  /** The kinds of picture it sends. */
  async kinds() {
    const kinds: string[] = [];
    for (const pc of made) {
      if (pc.connectionState === 'closed') continue;
      const all = (await pc.getStats()) as unknown as Map<string, Record<string, unknown>>;
      for (const s of all.values())
        if (s.type === 'outbound-rtp' && s.kind === 'video') kinds.push(String(all.get(String(s.codecId))?.mimeType));
    }
    return kinds;
  },
  /** How loud the voice it plays gets within a second, 0 to 1. */
  async loudest() {
    const ctx = new AudioContext();
    const heard = ctx.createAnalyser();
    ctx.createMediaStreamSource(players.at(-1)?.srcObject as MediaStream).connect(heard);
    const wave = new Float32Array(heard.fftSize);
    let most = 0;
    for (const end = performance.now() + 1_000; performance.now() < end; ) {
      await new Promise(requestAnimationFrame);
      heard.getFloatTimeDomainData(wave);
      most = Math.max(most, ...wave);
    }
    void ctx.close();
    return most;
  },
  /** Breaks the newest connection from this side, as a crash would. */
  breakOne: () => made.at(-1)?.close(),
  /** Totals over the connections still open. */
  async stats() {
    const sum = { audioIn: 0, audioOut: 0, videoIn: 0, videoOut: 0, samples: 0, madeUp: 0 };
    for (const pc of made) {
      if (pc.connectionState === 'closed') continue;
      for (const s of (await pc.getStats()).values() as Iterable<RTCStats & Record<string, unknown>>) {
        const n = (key: string) => Number(s[key] ?? 0);
        if (s.type === 'inbound-rtp' && s.kind === 'audio') {
          sum.audioIn += n('packetsReceived');
          sum.samples += n('totalSamplesReceived');
          // Sound the browser had to invent for a packet that never came.
          sum.madeUp += n('concealedSamples') - n('silentConcealedSamples');
        }
        if (s.type === 'inbound-rtp' && s.kind === 'video') sum.videoIn += n('framesDecoded');
        if (s.type === 'outbound-rtp' && s.kind === 'audio') sum.audioOut += n('packetsSent');
        if (s.type === 'outbound-rtp' && s.kind === 'video') sum.videoOut += n('framesEncoded');
      }
    }
    return sum;
  },
};
declare global {
  var t: typeof api;
}
globalThis.t = api;
