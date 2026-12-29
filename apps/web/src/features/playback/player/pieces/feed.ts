// Hands a film to a player in pieces, for what a browser can't take from the file itself: the picture as it is, a sound
// track as it is or made into another kind. All of it comes from one reading of the file, from wherever the player is,
// and again after every jump.
import type { AudioSample, Conversion, InputAudioTrack, InputVideoTrack } from 'mediabunny';
import type { Made, SoundPieces } from '../inside/plan.ts';
import { type FileSource, type Media, type MediaTools, openMedia } from '../sound/tools.ts';
import { createArrivals } from './arrivals.ts';
import { type Buffer, createBuffer } from './buffer.ts';
import { createCutter, headOf, withLengths } from './cut.ts';
import { toStereo } from './stereo.ts';

/** Seconds kept ready ahead of the player, and kept behind it for small steps back. */
const AHEAD = 30;
const BEHIND = 60;
/** Picture and sound lie side by side in the file. This close together, neither has to be fetched again for the other. */
const TOGETHER = 4;
/** The sound is made this many seconds at a time. */
const STEP = 2;

const mediaSource = (): typeof MediaSource | null =>
  (globalThis as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource ??
  (typeof MediaSource === 'undefined' ? null : MediaSource);

export interface FeedOptions {
  source: FileSource;
  tools: MediaTools;
  /** What the browser takes the picture as. null: only sound. */
  picture: string | null;
  sound: SoundPieces | null;
  /** When it's known already. */
  length?: number | null;
  /** There's something to play. */
  ready?(): void;
  failed(error: unknown): void;
}

/** One of the two while it's fed: how far it is, in seconds of the film. */
interface Line {
  buffer: Buffer;
  from: number;
  fed: number;
}
interface Run {
  m: Media;
  /** The place in the file it starts from. */
  at: number;
  /** What the file calls the film's first second. */
  zero: number;
  over(): boolean;
  /** Another part of it is in its buffer. */
  came(): void;
  /** Waits while there's enough ready. false: this run is over. */
  room(line: Line): Promise<boolean>;
}

/** How a sound goes: as it is, made into a kind this browser makes by itself, or into AAC with a maker of our own. */
async function wayOf(m: Media, tools: MediaTools, track: InputAudioTrack, { as, made }: SoundPieces) {
  if (as) return { make: null, type: as };
  const codec = await track.getCodec();
  if (codec === 'ac3' || codec === 'eac3') await tools.codec('ac3');
  if (codec === 'dts') await tools.codec('dts');
  if (!(await track.canDecode())) return null;
  for (const make of ['aac', 'opus'] as const) {
    const type = made[make];
    if (type && (await m.canEncodeAudio(make).catch(() => false))) return { make, type };
  }
  if (!made.aac) return null;
  await tools.codec('aac');
  return { make: 'aac' as const, type: made.aac };
}

/** What is made of a sound always has two channels: a phone and headphones have no more. */
const inStereo = (m: Media) => (sample: AudioSample) => {
  const { numberOfChannels, sampleRate, timestamp } = sample;
  if (numberOfChannels === 2) return sample;
  const every = new Float32Array(sample.allocationSize({ planeIndex: 0, format: 'f32' }) / 4);
  sample.copyTo(every, { planeIndex: 0, format: 'f32' });
  const data = toStereo(every, numberOfChannels);
  return new m.AudioSample({ data, format: 'f32', numberOfChannels: 2, sampleRate, timestamp });
};

async function feedPicture(track: InputVideoTrack, line: Line, run: Run) {
  const { m, over } = run;
  const { buffer } = line;
  const packets = new m.EncodedPacketSink(track);
  const begin = (await packets.getKeyPacket(run.at)) ?? (await packets.getFirstKeyPacket());
  const [codec, config] = await Promise.all([track.getCodec(), track.getDecoderConfig()]);
  if (!begin || !codec || !config) throw new Error('This picture can’t be read here');
  line.from = begin.timestamp - run.zero;
  await buffer.clear(-run.zero);
  if (over()) return;

  // The media tools write the head of the file, from its first picture alone. The pieces are cut here.
  const target = new m.BufferTarget();
  const sample = new m.Output({ format: new m.Mp4OutputFormat({ fastStart: 'fragmented' }), target });
  const one = new m.EncodedVideoPacketSource(codec);
  sample.addVideoTrack(one);
  await sample.start();
  await one.add(begin.clone({ timestamp: 0 }), { decoderConfig: config });
  await sample.finalize();
  const head = target.buffer && headOf(new Uint8Array(target.buffer));
  if (!head) throw new Error('This picture can’t be put into pieces');
  await buffer.add(head.head);

  const cutter = createCutter(head);
  const marked = (codec === 'avc' || codec === 'hevc') && !config.description;
  for await (const p of packets.packets(begin)) {
    if (!(await run.room(line))) return;
    const piece = cutter.add({ data: marked ? withLengths(p.data) : p.data, time: p.timestamp, key: p.type === 'key' });
    if (piece) {
      await buffer.add(piece);
      run.came();
      line.fed = Math.max(line.fed, p.timestamp - run.zero);
    }
  }
  const last = cutter.end();
  if (last && !over()) await buffer.add(last);
}

async function feedSound(
  track: InputAudioTrack,
  { make, type }: { make: Made | null; type: string },
  line: Line,
  run: Run & { started(conversion: Conversion): void },
) {
  const { m, over } = run;
  const { buffer } = line;
  // Exactly on one of its packets, so that nothing has to be made again only because of where it starts.
  const packet = await new m.EncodedPacketSink(track).getPacket(run.at);
  const start = Math.max(run.zero, packet?.timestamp ?? (await track.getFirstTimestamp()));
  line.from = start - run.zero;
  await buffer.clear(start - run.zero);
  if (over()) return;
  const output = new m.Output({
    format: type.startsWith('audio/webm')
      ? new m.WebMOutputFormat({ appendOnly: true, minimumClusterDuration: 0.5 })
      : new m.Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 0.5 }),
    target: new m.StreamTarget(
      new WritableStream({ write: (chunk) => buffer.add(chunk.data as Uint8Array<ArrayBuffer>).then(run.came) }),
    ),
  });
  const conversion = await m.Conversion.init({
    input: track.input,
    output,
    tracks: 'all',
    trim: { start },
    video: { discard: true },
    audio: (t) => {
      if (t.number !== track.number) return { discard: true };
      if (!make) return {};
      return {
        codec: make,
        bitrate: 192_000,
        forceTranscode: true,
        process: inStereo(m),
        processedNumberOfChannels: 2,
      };
    },
    copy: { boundaryPolicy: 'shrink' },
    tags: {},
    showWarnings: false,
  });
  if (over()) {
    await conversion.cancel().catch(() => {});
    return;
  }
  if (!conversion.isValid) throw new Error('This track can’t be read here');
  run.started(conversion);
  let until = 0;
  while (conversion.state !== 'done' && (await run.room(line))) {
    until += STEP;
    await conversion.execute({ until });
    line.fed = start - run.zero + until;
  }
}

export interface Feeding {
  stop(): void;
  /** What's ready lasts until the next part comes, so it can start and won't stand still again a moment later. */
  enough(): boolean;
}

/** Feeds `el` until it's told to stop. */
export function feedPieces(el: HTMLMediaElement, o: FeedOptions): Feeding {
  const Pieces = mediaSource();
  const pieces = Pieces ? new Pieces() : null;
  const url = pieces ? URL.createObjectURL(pieces) : '';
  const ends = new AbortController();
  let stopped = false;
  let ready = false;
  let runs = 0; // each jump starts a new one; older ones see the number change and leave
  let lines: Line[] = [];
  const arrivals = createArrivals();
  let goes = false; // enough was ready to start, and it hasn't stood still since
  let conversion: Conversion | null = null;
  const waiting = new Set<() => void>();
  let close: (() => void) | null = null;

  const wake = () => {
    for (const go of [...waiting]) go();
  };
  /** Until the player moves on or jumps. */
  const later = () =>
    new Promise<void>((resolve) => {
      const go = () => {
        clearTimeout(timer);
        waiting.delete(go);
        resolve();
      };
      const timer = setTimeout(go, 1_000);
      waiting.add(go);
    });

  function stop() {
    if (stopped) return;
    stopped = true;
    runs += 1;
    ends.abort();
    wake();
    void conversion?.cancel().catch(() => {});
    close?.();
    if (el.src === url) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    if (url) URL.revokeObjectURL(url);
  }
  const fail = (error: unknown) => {
    if (stopped) return;
    stop();
    o.failed(error);
  };
  const came = () => {
    arrivals.came();
    if (ready || stopped) return;
    ready = true;
    o.ready?.();
  };

  async function begin() {
    if (!pieces || !Pieces) throw new Error('This browser takes no pieces');
    const at = el.currentTime;
    el.disableRemotePlayback = true; // Safari asks for this
    el.src = url;
    if (at) el.currentTime = at;
    await new Promise<void>((resolve) => {
      pieces.addEventListener('sourceopen', () => resolve(), { once: true });
    });
    const m = await o.tools.media();
    if (stopped) return;
    const { input, elsewhere } = openMedia(m, o.source);
    close = () => input.dispose();
    const wanted = o.sound;
    const [picture, sounds] = await Promise.all([
      o.picture ? input.getPrimaryVideoTrack() : null,
      wanted ? input.getAudioTracks() : [],
    ]);
    const sound = sounds.find((t) => t.number === wanted?.number);
    if ((o.picture && !picture) || (wanted && !sound)) throw new Error('That track isn’t in the file');
    const kind = sound && wanted ? await wayOf(m, o.tools, sound, wanted) : null;
    if (sound && !kind) throw new Error('This track can’t be played here');
    // A broadcast counts from wherever it was when the recording began.
    const zero = (await input.getFormat()) === m.MPEG_TS ? await input.getFirstTimestamp() : 0;
    const length = o.length || ((await input.getDurationFromMetadata()) || (await input.computeDuration())) - zero;
    if (stopped) return;
    const bufferFor = (type: string) => createBuffer(pieces.addSourceBuffer(type), el, later);
    const forPicture = picture && o.picture ? bufferFor(o.picture) : null;
    const forSound = kind && bufferFor(kind.type);
    pieces.duration = length > 0 ? length : 24 * 3600;
    if (at && !el.currentTime) el.currentTime = at;

    const start = async () => {
      const me = ++runs;
      const over = () => stopped || me !== runs;
      void conversion?.cancel().catch(() => {});
      conversion = null;
      lines = [];
      wake();
      if (me > 1) {
        elsewhere();
        // The media tools have to hear that the older reads failed first, or a new one may join them.
        await new Promise((resolve) => setTimeout(resolve));
        if (over()) return;
      }
      arrivals.again();
      goes = false;
      const run: Run = {
        m,
        at: Math.max(0, el.currentTime) + zero,
        zero,
        over,
        came,
        async room({ buffer, fed }) {
          wake(); // the other one may be waiting for this one
          const far = () => fed - el.currentTime > AHEAD || fed - Math.min(...lines.map((line) => line.fed)) > TOGETHER;
          while (!over() && far()) {
            await buffer.forget(el.currentTime - BEHIND);
            await later();
            arrivals.rested();
          }
          return !over();
        },
      };
      const going: Promise<void>[] = [];
      const line = (buffer: Buffer, feed: (line: Line) => Promise<void>) => {
        const mine = { buffer, from: run.at - zero, fed: run.at - zero };
        lines.push(mine);
        going.push(
          feed(mine).then(() => {
            mine.fed = Number.POSITIVE_INFINITY; // all of it is there
            wake();
          }),
        );
      };
      const started = (it: Conversion) => {
        conversion = it;
      };
      if (picture && forPicture) line(forPicture(over), (mine) => feedPicture(picture, mine, run));
      if (sound && kind && forSound) line(forSound(over), (mine) => feedSound(sound, kind, mine, { ...run, started }));
      Promise.all(going).then(
        // The film's end is an end only once both have come to theirs.
        () => {
          if (!over() && pieces.readyState === 'open') pieces.endOfStream();
        },
        (error: unknown) => {
          if (!over()) fail(error);
        },
      );
    };
    el.addEventListener(
      'seeking',
      () => {
        const t = el.currentTime;
        const soon = lines.every((l) => t >= Math.max(l.from, l.buffer.first()) - 0.1 && t <= l.fed + 3);
        // Here already, or about to be.
        if (soon || lines.every((l) => l.buffer.has(t, 1))) wake();
        else void start();
      },
      { signal: ends.signal },
    );
    el.addEventListener(
      'waiting',
      () => {
        goes = false;
      },
      { signal: ends.signal },
    );
    el.addEventListener('timeupdate', wake, { signal: ends.signal });
    void start();
  }
  begin().catch(fail);
  return {
    stop,
    enough() {
      if (goes) return true;
      const all = lines.length > 0 && lines.every(({ fed }) => fed === Number.POSITIVE_INFINITY);
      const { buffered, currentTime } = el;
      for (let i = 0; i < buffered.length; i++)
        if (currentTime >= buffered.start(i) - 0.1 && currentTime <= buffered.end(i))
          goes = all || arrivals.lasts(buffered.end(i) - currentTime);
      return goes;
    },
  };
}
