// Voices through the room, for two devices that can't reach each other: mostly phones on two mobile
// networks, or one behind a VPN. Opus in pieces of 60 ms, only while there is something to hear.
import workletUrl from './through-room.worklet.js?url&no-inline';

const RATE = 48_000;
const VOICE = { codec: 'opus', sampleRate: RATE, numberOfChannels: 1 };
/** TypeScript doesn't know them all. A browser that doesn't either leaves them out, or refuses. */
const SPARING: OpusEncoderConfig = {
  frameDuration: 60_000,
  usedtx: true,
  ...{ application: 'voip', signal: 'voice' },
};
/** Silence is a piece of a byte or two: nobody needs to hear of it. */
const SILENCE = 3;

/** Whether this browser can. Safari since 26, Chrome and Edge, Firefox on a computer. */
const knowsHow = () =>
  typeof AudioEncoder !== 'undefined' && typeof AudioDecoder !== 'undefined' && typeof AudioWorkletNode !== 'undefined';

const loudness = (sound: Float32Array) =>
  Math.sqrt(sound.reduce((sum, value) => sum + value * value, 0) / sound.length);

/** One other voice, from the pieces that come to a track to play. */
class Heard {
  readonly track: MediaStreamTrack;
  readonly #node: AudioWorkletNode;
  #decoder: AudioDecoder | null = null;
  /** For the pieces being decoded: whether each follows the one before it. */
  #next: boolean[] = [];
  #last: number | null = null;
  #level = 0;

  constructor(ctx: AudioContext) {
    this.#node = new AudioWorkletNode(ctx, 'sang-play', { numberOfInputs: 0, outputChannelCount: [1] });
    const out = ctx.createMediaStreamDestination();
    this.#node.connect(out);
    this.track = out.stream.getAudioTracks()[0] as MediaStreamTrack;
  }

  take(number: number, data: Uint8Array) {
    // One that failed is closed by the browser: the next piece gets a new one.
    if (this.#decoder?.state !== 'configured') this.#decoder = this.#newDecoder();
    this.#next.push(this.#last !== null && number === ((this.#last + 1) & 0xffff));
    this.#last = number;
    this.#decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: 0, data: data as Uint8Array<ArrayBuffer> }));
  }

  /** How loud they were at most since this was last asked, 0 to 1. */
  level(): number {
    const level = this.#level;
    this.#level = 0;
    return level;
  }

  stop() {
    if (this.#decoder && this.#decoder.state !== 'closed') this.#decoder.close();
    this.#node.port.postMessage(null);
    this.#node.disconnect();
    this.track.stop();
  }

  #newDecoder(): AudioDecoder {
    this.#next = [];
    const decoder = new AudioDecoder({
      output: (data) => {
        const sound = new Float32Array(data.numberOfFrames);
        data.copyTo(sound, { planeIndex: 0, format: 'f32-planar' });
        data.close();
        this.#level = Math.max(this.#level, loudness(sound));
        this.#node.port.postMessage({ sound, next: this.#next.shift() ?? false }, [sound.buffer]);
      },
      error: () => {},
    });
    decoder.configure(VOICE);
    return decoder;
  }
}

/** This device's voice to the room, and the others' from it. Nothing runs while nobody needs it. */
export class ThroughRoom {
  readonly #send: (bytes: Uint8Array<ArrayBuffer>) => void;
  readonly #heard = new Map<number, Heard>();
  /** It failed here once: not tried again on this page. */
  #broken = false;
  #ctx: AudioContext | null = null;
  #ready: Promise<void> | null = null;
  #starting = 0;
  #track: MediaStreamTrack | null = null;
  #stopSpeaking = () => {};
  #count = 0;

  constructor(send: (bytes: Uint8Array<ArrayBuffer>) => void) {
    this.#send = send;
  }

  get works(): boolean {
    return !this.#broken && knowsHow();
  }

  /** The mic, while someone hears it this way; null when nobody does, or it's off. */
  speak(track: MediaStreamTrack | null): void {
    if (track === this.#track) return;
    this.#track = track;
    this.#stopSpeaking();
    this.#stopSpeaking = () => {};
    // Can fail where the mic runs at another rate than this: the others are heard all the same.
    if (track) this.#start(track).catch(() => {});
    this.#rest();
  }

  /** Begins to hear the one in this seat, as a track to play. Null where it can't work. */
  async hear(seat: number): Promise<MediaStreamTrack | null> {
    const ctx = await this.#bench();
    if (!ctx) return null;
    const heard = this.#heard.get(seat) ?? new Heard(ctx);
    this.#heard.set(seat, heard);
    return heard.track;
  }

  forget(seat: number): void {
    this.#heard.get(seat)?.stop();
    this.#heard.delete(seat);
    this.#rest();
  }

  /** A piece of a voice, as the room gave it: seat number, piece number, Opus. */
  receive(bytes: Uint8Array): void {
    if (bytes.length <= 6) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    this.#heard.get(view.getUint32(0))?.take(view.getUint16(4), bytes.subarray(6));
  }

  level(seat: number): number {
    return this.#heard.get(seat)?.level() ?? 0;
  }

  /** From a tap, when the browser held the sound back. */
  wake(): void {
    if (this.#ctx && this.#ctx.state !== 'running') void this.#ctx.resume().catch(() => {});
  }

  async #start(track: MediaStreamTrack): Promise<void> {
    const ctx = await this.#bench();
    const opus = { ...VOICE, bitrate: 24_000 };
    const sparing = { ...opus, opus: SPARING };
    const { supported } = ctx ? await AudioEncoder.isConfigSupported(sparing).catch(() => ({ supported: false })) : {};
    if (!ctx || track !== this.#track || ctx !== this.#ctx) return this.#rest();

    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const encoder = new AudioEncoder({
      output: (piece) => {
        this.#count = (this.#count + 1) & 0xffff; // a silent one counts too: what comes next isn't late
        if (piece.byteLength < SILENCE) return;
        const bytes = new Uint8Array(2 + piece.byteLength);
        new DataView(bytes.buffer).setUint16(0, this.#count);
        piece.copyTo(bytes.subarray(2));
        this.#send(bytes);
      },
      error: () => {},
    });
    encoder.configure(supported ? sparing : opus);
    const cut = new AudioWorkletNode(ctx, 'sang-cut', {
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    let timestamp = 0;
    cut.port.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) => {
      if (encoder.state !== 'configured') return;
      const shape = { format: 'f32-planar', sampleRate: RATE, numberOfChannels: 1 } as const;
      const sound = new AudioData({ ...shape, numberOfFrames: data.length, timestamp, data });
      timestamp += (data.length / RATE) * 1e6;
      encoder.encode(sound);
      sound.close();
    };
    source.connect(cut);
    this.#stopSpeaking = () => {
      source.disconnect();
      cut.port.postMessage(null);
      if (encoder.state !== 'closed') encoder.close();
    };
  }

  /** The place where sound is cut and played. Null where it can't work. */
  async #bench(): Promise<AudioContext | null> {
    if (!this.works) return null;
    this.#starting += 1;
    try {
      this.#ctx ??= new AudioContext({ sampleRate: RATE });
      this.#ready ??= this.#ctx.audioWorklet.addModule(workletUrl);
      this.wake();
      await this.#ready;
      return this.#ctx;
    } catch {
      this.#broken = true;
      return null;
    } finally {
      this.#starting -= 1;
    }
  }

  #rest() {
    if (this.#track || this.#heard.size || this.#starting) return;
    void this.#ctx?.close().catch(() => {});
    this.#ctx = null;
    this.#ready = null;
  }
}
