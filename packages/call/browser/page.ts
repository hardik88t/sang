// A page with nothing but the call, for call.browser.ts to drive.
import { CallSession, type Other, type Self, type SoundChoices } from '../src/client';
import type { CallToPage } from '../src/wire';

const q = new URLSearchParams(location.search);
const sound: SoundChoices = { noise: (q.get('noise') ?? 'clear') as SoundChoices['noise'], headphones: false, ownMic: false };
const log: string[] = [];
let ws: WebSocket | null = null;
let resume = '';
let down = false;

const call = new CallSession({
  send: (msg) => {
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  },
  sound: () => sound,
  iceServers: () => [],
  onTurnedOff: (what, by) => log.push(`${what} off by ${by}`),
});

function connect() {
  const mine = new WebSocket(`ws://${location.hostname}:${q.get('ws')}`);
  ws = mine;
  mine.onopen = () => mine.send(JSON.stringify({ type: 'hello', name: q.get('name'), resume }));
  mine.onmessage = ({ data }) => {
    const msg = JSON.parse(data as string) as CallToPage | { type: 'welcome'; id: string; resume: string };
    if (msg.type === 'welcome') {
      resume = msg.resume;
      call.room(msg.id);
    } else call.receive(msg);
  };
  mine.onclose = () => {
    if (ws !== mine) return;
    call.room(null);
    if (!down) setTimeout(connect, 100);
  };
}
connect();

// Every connection the page makes, to look inside.
const made: RTCPeerConnection[] = [];
const Real = RTCPeerConnection;
globalThis.RTCPeerConnection = class extends Real {
  constructor(config?: RTCConfiguration) { super(config); made.push(this); }
};

const api = {
  call,
  log,
  self: (): Self => call.self.get(),
  others: (): readonly Other[] => call.others.get(),
  speaking: () => [...call.speaking.get()],
  setSound: (next: Partial<SoundChoices>) => { Object.assign(sound, next); call.soundChanged(); },
  cut: () => { down = true; ws?.close(); },
  back: () => { down = false; connect(); },
  made: () => made.length,
  open: () => made.filter((pc) => pc.connectionState !== 'closed').length,
  /** The first way of sending voice the two sides agreed on. */
  voice: () => {
    const sdp = made.at(-1)?.remoteDescription?.sdp ?? '';
    const type = /^m=audio \d+ \S+ (\d+)/m.exec(sdp)?.[1];
    return new RegExp(`^a=rtpmap:${type} (\\w+)`, 'm').exec(sdp)?.[1];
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
declare global { var t: typeof api }
globalThis.t = api;
