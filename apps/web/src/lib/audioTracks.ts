// The audio languages inside a film's own file, and playing one of them for this
// person only. Browsers play a file's first audio track and (Safari aside) offer no
// way to pick another, so the picked track is read out of the same file here and fed
// to the page's second <audio>, which the player keeps on the film's second.

import { loadExtra, loadMb } from './prepare';

export interface FileAudioTrack {
  /** 1 for the file's first audio track, 2 for the second… */
  number: number;
  /** ISO 639-2 code; 'und' when the file doesn't say. */
  language: string;
  name: string | null;
  codec: string | null;
  codecString: string;
  /** What the file asks players to start with. */
  main: boolean;
  label: string;
}

/** Where a track is read from: an address, or a file on this device. */
export type FilmSource = string | Blob;

function languageName(code: string): string {
  if (!code || code === 'und') return '';
  try {
    const name = new Intl.DisplayNames(undefined, { type: 'language', fallback: 'none' }).of(code);
    return name || '';
  } catch {
    return '';
  }
}

/** Names people can tell apart: the language, then the file's own name for the track. */
export function labelTracks(tracks: Array<Pick<FileAudioTrack, 'number' | 'language' | 'name'>>): string[] {
  const base = tracks.map((t) => {
    const lang = languageName(t.language);
    const name = t.name?.trim() || '';
    if (!lang) return name || `Track ${t.number}`;
    return name && !name.toLowerCase().includes(lang.toLowerCase()) ? `${lang} (${name})` : name || lang;
  });
  return base.map((label, i) =>
    base.filter((l) => l === label).length > 1 ? `${label}, track ${tracks[i]!.number}` : label,
  );
}

/** The track for a language picked on an earlier video, if this film has it. */
export function trackForLanguage<T extends Pick<FileAudioTrack, 'language'>>(tracks: T[], language: string | null): T | null {
  if (!language || language === 'und') return null;
  return tracks.find((t) => t.language === language) || null;
}

/** The track heard when nothing is picked: the first one this browser can play. */
export function defaultTrack(
  tracks: Pick<FileAudioTrack, 'number' | 'codec' | 'codecString'>[],
  canPlay: (codecString: string) => boolean,
): number | null {
  return tracks.find((t) => t.codecString && canPlay(t.codecString))?.number ?? null;
}

const probe = typeof document !== 'undefined' ? document.createElement('audio') : null;
export const canPlayAudio = (codecString: string): boolean =>
  ['audio/mp4', 'audio/webm'].some((t) => Boolean(probe?.canPlayType(`${t}; codecs="${codecString}"`)));

function openFilm(m: any, source: FilmSource) {
  return new m.Input({
    source:
      typeof source === 'string'
        ? new m.UrlSource(source, { getRetryDelay: (n: number) => (n < 4 ? 2 ** n : null), maxCacheSize: 16 * 1024 * 1024 })
        : new m.BlobSource(source),
    formats: m.ALL_FORMATS,
  });
}

/** Every audio track in the file. Reads only its header. */
export async function listAudioTracks(source: FilmSource): Promise<FileAudioTrack[]> {
  const m = await loadMb();
  const input = openFilm(m, source);
  try {
    const tracks: any[] = await input.getAudioTracks();
    const main = tracks.length ? await input.getPrimaryAudioTrack() : null;
    const out: Omit<FileAudioTrack, 'label'>[] = [];
    for (const t of tracks) {
      out.push({
        number: t.number,
        language: (await t.getLanguageCode()) || 'und',
        name: await t.getName(),
        codec: await t.getCodec(),
        codecString: (await t.getCodecParameterString().catch(() => '')) || '',
        main: t === main || t.number === main?.number,
      });
    }
    const labels = labelTracks(out);
    return out.map((t, i) => ({ ...t, label: labels[i]! }));
  } finally {
    input.dispose();
  }
}

// ---------- Playing one track ----------

const AHEAD = 30; // seconds kept ready in front of the player
const BEHIND = 60; // seconds kept behind it, for small steps back
const STEP = 5;

type MediaSourceClass = typeof MediaSource;
const mediaSourceClass = (): MediaSourceClass | null =>
  (window as unknown as { ManagedMediaSource?: MediaSourceClass }).ManagedMediaSource
  ?? (typeof MediaSource === 'undefined' ? null : MediaSource);

interface Shape { container: 'mp4' | 'webm'; mime: string; codec: string | null }

/** How this browser can take a track: as it is, or re-encoded (`codec` set). */
async function shapeFor(m: any, MS: MediaSourceClass, codecString: string): Promise<Shape | null> {
  for (const container of ['mp4', 'webm'] as const) {
    const mime = `audio/${container}; codecs="${codecString}"`;
    if (codecString && MS.isTypeSupported(mime)) return { container, mime, codec: null };
  }
  const targets = [
    { container: 'mp4', codec: 'aac', mime: 'audio/mp4; codecs="mp4a.40.2"' },
    { container: 'webm', codec: 'opus', mime: 'audio/webm; codecs="opus"' },
  ] as const;
  for (const t of targets) {
    if (MS.isTypeSupported(t.mime) && (await m.canEncodeAudio(t.codec).catch(() => false))) return { ...t };
  }
  if (MS.isTypeSupported(targets[0].mime)) {
    (await loadExtra('aac-encoder')).registerAacEncoder();
    return { ...targets[0] };
  }
  return null;
}

export interface TrackPlayer {
  stop(): void;
}

/**
 * Feeds one audio track of a film to `audio`, from wherever its currentTime is and
 * again after every jump. Calls `onReady` once there is sound to play, or `onFail`.
 */
export function playAudioTrack(
  audio: HTMLAudioElement,
  opts: { source: FilmSource; number: number; duration: number; onReady: () => void; onFail: (err: unknown) => void },
): TrackPlayer {
  let stopped = false;
  let ready = false;
  let run = 0; // each jump starts a new run; older ones see the number change and leave
  let from = 0;
  let fed = 0; // the current run has sound for from…fed
  let input: any = null;
  let conversion: any = null;
  let wake: (() => void) | null = null;
  const MS = mediaSourceClass();
  const ms = MS ? new MS() : null;
  const url = ms ? URL.createObjectURL(ms) : '';

  const fail = (err: unknown) => {
    if (stopped) return;
    stop();
    opts.onFail(err);
  };

  const settled = (sb: SourceBuffer) =>
    new Promise<void>((resolve, reject) => {
      if (!sb.updating) return resolve();
      const done = () => { off(); resolve(); };
      const bad = () => { off(); reject(new Error('The browser refused the sound')); };
      const off = () => { sb.removeEventListener('updateend', done); sb.removeEventListener('error', bad); };
      sb.addEventListener('updateend', done);
      sb.addEventListener('error', bad);
    });

  // One change to the buffer at a time, and none from a run that's over.
  let queue: Promise<unknown> = Promise.resolve();
  const change = (sb: SourceBuffer, me: number, ...steps: Array<() => void>): Promise<void> => {
    const mine = queue.then(async () => {
      for (const step of steps) {
        await settled(sb);
        if (stopped || me !== run) return;
        step();
      }
      await settled(sb);
    });
    queue = mine.catch(() => {});
    return mine;
  };

  // The next time the player moves on, jumps, or a new run starts.
  const nap = () => new Promise<void>((resolve) => {
    const t = window.setTimeout(resolve, 1000);
    wake = () => { clearTimeout(t); resolve(); };
  });

  async function feed(m: any, track: any, sb: SourceBuffer, shape: Shape, me: number) {
    const at = Math.max(0, audio.currentTime);
    from = fed = at;
    void conversion?.cancel().catch(() => {});
    conversion = null;
    // Start exactly on a packet, so its times carry over as they are.
    const packet = await new m.EncodedPacketSink(track).getPacket(at);
    const start = Math.max(0, packet?.timestamp ?? (await track.getFirstTimestamp()));
    await change(sb, me, () => sb.abort(), () => sb.remove(0, Infinity), () => { sb.timestampOffset = start; });
    if (stopped || me !== run) return;

    const output = new m.Output({
      format: shape.container === 'mp4'
        ? new m.Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 0.5 })
        : new m.WebMOutputFormat({ appendOnly: true, minimumClusterDuration: 0.5 }),
      target: new m.StreamTarget(new WritableStream({
        async write(chunk: { data: Uint8Array<ArrayBuffer> }) {
          await change(sb, me, () => sb.appendBuffer(chunk.data));
          if (stopped || me !== run) return;
          if (!ready && sb.buffered.length) { ready = true; opts.onReady(); }
        },
      })),
    });
    // Waits while there's enough ready; false once this run is over.
    const room = async () => {
      while (!stopped && me === run && fed - audio.currentTime > AHEAD) {
        if (audio.currentTime > BEHIND) await change(sb, me, () => sb.remove(0, audio.currentTime - BEHIND));
        await nap();
      }
      return !stopped && me === run;
    };

    if (!shape.codec) {
      // As it is: the file's own packets, moved into a container this browser takes.
      const out = new m.EncodedAudioPacketSource(await track.getCodec());
      output.addAudioTrack(out);
      await output.start();
      let meta: object | undefined = { decoderConfig: await track.getDecoderConfig() };
      for await (const p of new m.EncodedPacketSink(track).packets(packet ?? undefined)) {
        if (!(await room())) break;
        await out.add(p.clone({ timestamp: Math.max(0, p.timestamp - start) }), meta);
        meta = undefined;
        fed = p.timestamp;
      }
      if (stopped || me !== run) await output.cancel().catch(() => {});
      else await output.finalize();
      return;
    }

    const conv = await m.Conversion.init({
      input,
      output,
      tracks: 'all',
      trim: { start },
      video: { discard: true },
      audio: (t: any) =>
        t.number === opts.number
          ? { codec: shape.codec, numberOfChannels: 2, bitrate: 160_000, forceTranscode: true }
          : { discard: true },
      tags: {},
      showWarnings: false,
    });
    if (stopped || me !== run) { await conv.cancel().catch(() => {}); return; }
    if (!conv.isValid) throw new Error('This track can’t be read here');
    conversion = conv;
    let until = 0;
    while (conv.state !== 'done' && (await room())) {
      until += STEP;
      await conv.execute({ until });
      fed = start + until;
    }
  }

  const start = (m: any, track: any, sb: SourceBuffer, shape: Shape) => {
    const me = ++run;
    wake?.();
    void feed(m, track, sb, shape, me).catch((err) => {
      if (!stopped && me === run) fail(err);
    });
  };

  let onSeeking: (() => void) | null = null;
  const onTime = () => wake?.();

  function stop() {
    if (stopped) return;
    stopped = true;
    run += 1;
    wake?.();
    audio.removeEventListener('timeupdate', onTime);
    if (onSeeking) audio.removeEventListener('seeking', onSeeking);
    void conversion?.cancel().catch(() => {});
    input?.dispose();
    if (audio.src === url) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
    if (url) URL.revokeObjectURL(url);
  }

  void (async () => {
    if (!ms || !MS) throw new Error('This browser can’t switch audio');
    const at = audio.currentTime;
    audio.disableRemotePlayback = true; // Safari's ManagedMediaSource asks for this
    audio.src = url;
    await new Promise<void>((r) => ms.addEventListener('sourceopen', () => r(), { once: true }));
    const m = await loadMb();
    if (stopped) return;
    input = openFilm(m, opts.source);
    const track = (await input.getAudioTracks()).find((t: any) => t.number === opts.number);
    if (!track) throw new Error('That track isn’t in the file');
    const codec = await track.getCodec();
    const shape = await shapeFor(m, MS, (await track.getCodecParameterString()) || '');
    if (!shape) throw new Error('This browser can’t play that track');
    if (shape.codec) {
      if (codec === 'ac3' || codec === 'eac3') (await loadExtra('ac3')).registerAc3Decoder();
      if (codec === 'dts') (await loadExtra('dts')).registerDtsDecoder();
      if (!(await track.canDecode())) throw new Error('This browser can’t play that track');
    }
    if (stopped) return;
    const sb = ms.addSourceBuffer(shape.mime);
    ms.duration = Number.isFinite(opts.duration) && opts.duration > 0 ? opts.duration : 24 * 3600;
    if (at && !audio.currentTime) audio.currentTime = at;
    onSeeking = () => {
      const t = audio.currentTime;
      // Already here, or about to be.
      if (t >= from - 0.1 && t <= fed + 3) return wake?.();
      for (let i = 0; i < sb.buffered.length; i++) {
        if (t >= sb.buffered.start(i) && t < sb.buffered.end(i) - 1) return wake?.();
      }
      start(m, track, sb, shape);
    };
    audio.addEventListener('seeking', onSeeking);
    audio.addEventListener('timeupdate', onTime);
    start(m, track, sb, shape);
  })().catch(fail);

  return { stop };
}

// ---------- Browsers that can switch by themselves (Safari) ----------

interface NativeTracks { length: number; [i: number]: { enabled: boolean } }

/** Turns on the nth audio track in the <video> itself. False when the browser can't. */
export function switchNative(vid: HTMLVideoElement, index: number, count: number): boolean {
  const list = (vid as unknown as { audioTracks?: NativeTracks }).audioTracks;
  if (!list || list.length !== count || index < 0 || index >= count) return false;
  for (let i = 0; i < list.length; i++) list[i]!.enabled = i === index;
  return true;
}
