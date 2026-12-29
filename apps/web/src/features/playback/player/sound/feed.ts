// Plays one sound track of a film. Browsers play a file's first track and (Safari
// aside) offer no way to pick another. So the picked one is read out of the same
// file here and fed to a second player, which only makes sound.
import type { Conversion, Input, InputAudioTrack } from 'mediabunny';
import { type Media, type MediaTools, openMedia } from './tools.ts';

/** Seconds kept ready ahead of the player, and kept behind it for small steps back. */
const AHEAD = 30;
const BEHIND = 60;
const STEP = 5;

type MediaSourceClass = typeof MediaSource;
const mediaSource = (): MediaSourceClass | null =>
  (globalThis as { ManagedMediaSource?: MediaSourceClass }).ManagedMediaSource ??
  (typeof MediaSource === 'undefined' ? null : MediaSource);

interface Shape {
  container: 'mp4' | 'webm';
  mime: string;
  make: 'aac' | 'opus' | null;
}

/** How this browser takes the track: as it is, or made into another kind (`make`). */
async function shapeFor(m: Media, tools: MediaTools, MS: MediaSourceClass, codec: string): Promise<Shape | null> {
  for (const container of ['mp4', 'webm'] as const) {
    const mime = `audio/${container}; codecs="${codec}"`;
    if (codec && MS.isTypeSupported(mime)) return { container, mime, make: null };
  }
  const aac: Shape = { container: 'mp4', mime: 'audio/mp4; codecs="mp4a.40.2"', make: 'aac' };
  const opus: Shape = { container: 'webm', mime: 'audio/webm; codecs="opus"', make: 'opus' };
  for (const s of [aac, opus])
    if (MS.isTypeSupported(s.mime) && s.make && (await m.canEncodeAudio(s.make).catch(() => false))) return s;
  if (!MS.isTypeSupported(aac.mime)) return null;
  await tools.codec('aac');
  return aac;
}

export interface FeedOptions {
  source: string | Blob;
  /** The track's number in the file, from 1. */
  number: number;
  length: number | null;
  tools: MediaTools;
  /** There's sound to play. */
  ready(): void;
  failed(err: unknown): void;
}

/** Feeds the track to `audio` from wherever it is, and again after every jump. Gives what stops it. */
export function feedTrack(audio: HTMLAudioElement, o: FeedOptions): () => void {
  const MS = mediaSource();
  const ms = MS ? new MS() : null;
  const url = ms ? URL.createObjectURL(ms) : '';
  let stopped = false;
  let ready = false;
  let run = 0; // each jump starts a new one; older ones see the number change and leave
  let from = 0;
  let fed = 0; // this run has sound for from…fed
  let input: Input | null = null;
  let conversion: Conversion | null = null;
  let wake: (() => void) | null = null;
  let onSeeking: (() => void) | null = null;
  const onTime = () => wake?.();
  const old = (me: number) => stopped || me !== run;

  function stop() {
    if (stopped) return;
    stopped = true;
    run += 1;
    wake?.();
    audio.removeEventListener('timeupdate', onTime);
    if (onSeeking) audio.removeEventListener('seeking', onSeeking);
    void conversion?.cancel().catch(() => {});
    input?.dispose();
    if (audio.src === url) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    if (url) URL.revokeObjectURL(url);
  }
  const fail = (err: unknown) => {
    if (stopped) return;
    stop();
    o.failed(err);
  };

  const settled = (sb: SourceBuffer) =>
    new Promise<void>((resolve, reject) => {
      if (!sb.updating) {
        resolve();
        return;
      }
      const off = () => {
        sb.removeEventListener('updateend', done);
        sb.removeEventListener('error', bad);
      };
      const done = () => {
        off();
        resolve();
      };
      const bad = () => {
        off();
        reject(new Error('The browser refused the sound'));
      };
      sb.addEventListener('updateend', done);
      sb.addEventListener('error', bad);
    });

  // One change to the buffer at a time, and none from a run that's over.
  let queue: Promise<unknown> = Promise.resolve();
  function change(sb: SourceBuffer, me: number, ...steps: Array<() => void>): Promise<void> {
    const mine = queue.then(async () => {
      for (const step of steps) {
        await settled(sb);
        if (old(me)) return;
        step();
      }
      await settled(sb);
    });
    queue = mine.catch(() => {});
    return mine;
  }

  /** Until the player moves on or jumps. */
  const nap = () =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 1_000);
      wake = () => {
        clearTimeout(t);
        resolve();
      };
    });

  /** Waits while there's enough ready. false: this run is over. */
  async function room(sb: SourceBuffer, me: number): Promise<boolean> {
    while (!old(me) && fed - audio.currentTime > AHEAD) {
      const keep = audio.currentTime - BEHIND;
      if (keep > 0) await change(sb, me, () => sb.remove(0, keep));
      await nap();
    }
    return !old(me);
  }

  async function feed(m: Media, track: InputAudioTrack, sb: SourceBuffer, shape: Shape, me: number) {
    const at = Math.max(0, audio.currentTime);
    from = fed = at;
    void conversion?.cancel().catch(() => {});
    conversion = null;
    // Start exactly on a packet, so its times carry over as they are.
    const packet = await new m.EncodedPacketSink(track).getPacket(at);
    const start = Math.max(0, packet?.timestamp ?? (await track.getFirstTimestamp()));
    await change(
      sb,
      me,
      () => sb.abort(),
      () => sb.remove(0, Infinity),
      () => {
        sb.timestampOffset = start;
      },
    );
    if (old(me)) return;

    const output = new m.Output({
      format:
        shape.container === 'mp4'
          ? new m.Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 0.5 })
          : new m.WebMOutputFormat({ appendOnly: true, minimumClusterDuration: 0.5 }),
      target: new m.StreamTarget(
        new WritableStream({
          async write(chunk) {
            await change(sb, me, () => sb.appendBuffer(chunk.data as Uint8Array<ArrayBuffer>));
            if (!old(me) && !ready && sb.buffered.length) {
              ready = true;
              o.ready();
            }
          },
        }),
      ),
    });

    if (!shape.make) {
      // As it is: the file's own packets, in a container this browser takes.
      const codec = await track.getCodec();
      if (!codec) throw new Error('This track can’t be read here');
      const out = new m.EncodedAudioPacketSource(codec);
      output.addAudioTrack(out);
      await output.start();
      const config = await track.getDecoderConfig();
      let meta = config ? { decoderConfig: config } : undefined;
      for await (const p of new m.EncodedPacketSink(track).packets(packet ?? undefined)) {
        if (!(await room(sb, me))) break;
        await out.add(p.clone({ timestamp: Math.max(0, p.timestamp - start) }), meta);
        meta = undefined;
        fed = p.timestamp;
      }
      if (old(me)) await output.cancel().catch(() => {});
      else await output.finalize();
      return;
    }

    const make = shape.make;
    if (!input) return;
    const conv = await m.Conversion.init({
      input,
      output,
      tracks: 'all',
      trim: { start },
      video: { discard: true },
      audio: (t) =>
        t.number === o.number
          ? { codec: make, numberOfChannels: 2, bitrate: 160_000, forceTranscode: true }
          : { discard: true },
      tags: {},
      showWarnings: false,
    });
    if (old(me)) {
      await conv.cancel().catch(() => {});
      return;
    }
    if (!conv.isValid) throw new Error('This track can’t be read here');
    conversion = conv;
    let until = 0;
    while (conv.state !== 'done' && (await room(sb, me))) {
      until += STEP;
      await conv.execute({ until });
      fed = start + until;
    }
  }

  async function begin() {
    if (!ms || !MS) throw new Error('This browser can’t switch sound tracks');
    const at = audio.currentTime;
    audio.disableRemotePlayback = true; // Safari asks for this
    audio.src = url;
    await new Promise<void>((resolve) => {
      ms.addEventListener('sourceopen', () => resolve(), { once: true });
    });
    const m = await o.tools.media();
    if (stopped) return;
    input = openMedia(m, o.source);
    const track = (await input.getAudioTracks()).find((t) => t.number === o.number);
    if (!track) throw new Error('That track isn’t in the file');
    const codec = await track.getCodec();
    const shape = await shapeFor(m, o.tools, MS, (await track.getCodecParameterString()) || '');
    if (!shape) throw new Error('This browser can’t play that track');
    if (shape.make) {
      if (codec === 'ac3' || codec === 'eac3') await o.tools.codec('ac3');
      if (codec === 'dts') await o.tools.codec('dts');
      if (!(await track.canDecode())) throw new Error('This browser can’t play that track');
    }
    if (stopped) return;
    const sb = ms.addSourceBuffer(shape.mime);
    ms.duration = o.length && o.length > 0 ? o.length : 24 * 3600;
    if (at && !audio.currentTime) audio.currentTime = at;
    const start = () => {
      const me = ++run;
      wake?.();
      feed(m, track, sb, shape, me).catch((err: unknown) => {
        if (!old(me)) fail(err);
      });
    };
    onSeeking = () => {
      const t = audio.currentTime;
      if (t >= from - 0.1 && t <= fed + 3) {
        wake?.();
        return;
      } // here already, or about to be
      for (let i = 0; i < sb.buffered.length; i++)
        if (t >= sb.buffered.start(i) && t < sb.buffered.end(i) - 1) {
          wake?.();
          return;
        }
      start();
    };
    audio.addEventListener('seeking', onSeeking);
    audio.addEventListener('timeupdate', onTime);
    start();
  }
  begin().catch(fail);
  return stop;
}
