// Which audio track this person hears. Only ever local: the room is never told.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { toast } from 'sonner';
import {
  canPlayAudio,
  defaultTrack,
  listAudioTracks,
  playAudioTrack,
  switchNative,
  trackForLanguage,
  type FileAudioTrack,
  type FilmSource,
} from './audioTracks';

export interface AudioChoice {
  label: string;
  /** A separate audio file beside the film (the PC's) or loaded locally on this device. */
  src?: string;
  /** True when chosen from this device (object URL, never uploaded). */
  local?: boolean;
  /** A track inside the film's own file. */
  track?: FileAudioTrack;
}

export interface AudioClock {
  currentTime: number;
  playbackRate: number;
  paused: boolean;
  buffering?: boolean;
  seeking?: boolean;
}

const choiceKey = (c: AudioChoice): string => (c.local ? 'local' : c.src ? `src:${c.src}` : `track:${c.track!.number}`);

const LANGUAGE_KEY = 'sang-audio-language'; // for this visit: the next films start in it too
const wantedLanguage = (): string | null => {
  try { return sessionStorage.getItem(LANGUAGE_KEY); } catch { return null; }
};
const wantLanguage = (code: string | null) => {
  try {
    if (code && code !== 'und') sessionStorage.setItem(LANGUAGE_KEY, code);
    else sessionStorage.removeItem(LANGUAGE_KEY);
  } catch { /* private mode */ }
};

export interface FilmAudio {
  choices: AudioChoice[];
  /** 0 for the film's usual sound, otherwise choices[active - 1]. */
  active: number;
  defaultLabel: string;
  /** 'none': this film's file can't be read here. */
  status: 'none' | 'idle' | 'checking' | 'done' | 'failed';
  /** The second <audio> is making the sound, so the video stays quiet. */
  separate: boolean;
  /** A local audio file loaded in this browser only (never uploaded). */
  localTrack: { label: string; src: string } | null;
  /** Sync offset for the active track, in milliseconds. */
  offsetMs: number;
  setOffsetMs: (ms: number) => void;
  /** Loads a local audio file via object URL, selects it, and returns its display label. */
  loadLocal: (file: File) => string;
  /** Removes the loaded local audio file and revokes its object URL. */
  removeLocal: () => void;
  /** Reads the film's list of tracks, once per film. */
  look: () => void;
  pick: (n: number) => void;
}

export function useFilmAudio(o: {
  videoRef: RefObject<HTMLVideoElement | null>;
  audioRef: RefObject<HTMLAudioElement | null>;
  /** The film's address; null where its file can't be read here (YouTube, live streams, someone else's share). */
  src: string | null;
  /** Stable identifier for the current film; resets local/separate state when it changes. */
  filmKey?: string | null;
  sidecars: Array<{ label: string; src: string }>;
  /** Set while the <video> plays an MP4 prepared on this device. */
  preparedUrlRef: RefObject<string | null>;
  /** The original's track numbers in that MP4; null when it doesn't say (then it has just the main one). */
  preparedTracksRef: RefObject<number[] | null>;
  /** Optional clock provider (used for YouTube or non-<video> playback). */
  getClock?: () => AudioClock | null;
  /** True when videoRef is not the active player (e.g. YouTube). */
  externalClock?: boolean;
}): FilmAudio {
  const { videoRef, audioRef, src, filmKey, sidecars, preparedUrlRef, preparedTracksRef, getClock, externalClock = false } = o;
  const resetKey = filmKey !== undefined ? filmKey : src;
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [localTrack, setLocalTrack] = useState<{ label: string; src: string } | null>(null);
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const [separate, setSeparate] = useState(false);
  const [tracks, setTracks] = useState<FileAudioTrack[]>([]);
  const [usual, setUsual] = useState<number | null>(null);
  const [status, setStatus] = useState<FilmAudio['status']>('idle');
  const srcRef = useRef(src);
  const statusRef = useRef(status);
  const localUrlRef = useRef<string | null>(null);
  const getClockRef = useRef(getClock);
  srcRef.current = src;
  statusRef.current = status;
  getClockRef.current = getClock;
  const asked = useRef(false);

  const revokeLocalUrl = useCallback(() => {
    const old = localUrlRef.current;
    if (!old) return;
    const alt = audioRef.current;
    if (alt && alt.getAttribute('src') === old) {
      alt.pause();
      alt.removeAttribute('src');
    }
    URL.revokeObjectURL(old);
    localUrlRef.current = null;
  }, [audioRef]);

  useEffect(() => {
    revokeLocalUrl();
    setLocalTrack(null);
    setActiveKey(null);
    setOffsets({});
    setSeparate(false);
  }, [resetKey, revokeLocalUrl]);

  useEffect(() => () => revokeLocalUrl(), [revokeLocalUrl]);

  useEffect(() => {
    setTracks([]);
    setUsual(null);
    setStatus('idle');
    statusRef.current = 'idle';
    asked.current = false;
  }, [src]);

  const readClock = useCallback((): AudioClock | null => {
    if (getClockRef.current) return getClockRef.current();
    const vid = videoRef.current;
    if (!vid) return null;
    return {
      currentTime: vid.currentTime,
      playbackRate: vid.playbackRate,
      paused: vid.paused,
      buffering: vid.readyState < 3,
      seeking: vid.seeking,
    };
  }, [videoRef]);

  /** The file the <video> plays when that's one on this device. */
  const localFile = useCallback(async (): Promise<Blob | null> => {
    const url = preparedUrlRef.current || videoRef.current?.currentSrc || '';
    return url.startsWith('blob:') ? (await fetch(url)).blob() : null;
  }, [preparedUrlRef, videoRef]);

  const look = useCallback(async () => {
    const film = srcRef.current;
    asked.current = true;
    // Until the film is there (still being prepared, say) its usual track isn't known.
    if (!film || statusRef.current !== 'idle' || !videoRef.current?.readyState) return;
    setStatus('checking');
    statusRef.current = 'checking';
    let list: FileAudioTrack[] | null = null;
    const remote = !film.startsWith('blob:');
    if (remote) list = await listAudioTracks(film).catch(() => null);
    if (!list) {
      // Offline, say: the copy on this device still knows its own tracks.
      const file = await localFile().catch(() => null);
      list = file ? await listAudioTracks(file).catch(() => null) : null;
      const kept = preparedUrlRef.current ? preparedTracksRef.current : null;
      if (list && remote && kept) list = list.map((t, i) => ({ ...t, number: kept[i] ?? t.number }));
    }
    if (srcRef.current !== film) return;
    if (!list) { setStatus('failed'); statusRef.current = 'failed'; return; }
    const native = (videoRef.current as unknown as { audioTracks?: ArrayLike<{ enabled: boolean }> } | null)?.audioTracks;
    const on = native && native.length === list.length ? Array.from(native).findIndex((t) => t.enabled) : -1;
    const main = preparedUrlRef.current
      ? preparedTracksRef.current?.[0] ?? list.find((t) => t.main)?.number ?? null
      : on >= 0 ? list[on]!.number : defaultTrack(list, canPlayAudio);
    setTracks(list);
    setUsual(main);
    setStatus('done');
    statusRef.current = 'done';
    const wanted = trackForLanguage(list, wantedLanguage());
    if (wanted && wanted.number !== main) {
      setActiveKey((now) => now ?? `track:${wanted.number}`);
    }
  }, [localFile, preparedTracksRef, preparedUrlRef, videoRef]);

  // By content: every message from the room brings a new list, and that mustn't restart the sound.
  const sidecarKey = JSON.stringify(sidecars);
  const choices = useMemo<AudioChoice[]>(
    () => [
      ...(JSON.parse(sidecarKey) as Array<{ label: string; src: string }>),
      ...tracks.filter((t) => t.number !== usual).map((t) => ({ label: t.label, track: t })),
      ...(localTrack ? [{ label: localTrack.label, src: localTrack.src, local: true }] : []),
    ],
    [sidecarKey, tracks, usual, localTrack],
  );

  // Once the film is loaded: look if that was waited for, or a language was picked on an earlier film.
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !src) return;
    const on = () => { if (asked.current || wantedLanguage()) void look(); };
    if (vid.readyState >= 1 && vid.currentSrc) on();
    vid.addEventListener('loadedmetadata', on);
    return () => vid.removeEventListener('loadedmetadata', on);
  }, [src, look, videoRef]);

  const activeIndex = activeKey ? choices.findIndex((c) => choiceKey(c) === activeKey) : -1;
  const choice = activeIndex >= 0 ? choices[activeIndex] : undefined;
  const currentKey = choice ? choiceKey(choice) : null;
  const offsetMs = currentKey ? (offsets[currentKey] ?? 0) : 0;
  const currentKeyRef = useRef<string | null>(currentKey);
  const offsetMsRef = useRef(offsetMs);
  currentKeyRef.current = currentKey;
  offsetMsRef.current = offsetMs;

  const setOffsetMs = useCallback((ms: number) => {
    const key = currentKeyRef.current;
    if (!key) return;
    const clean = Math.round(ms);
    setOffsets((prev) => (prev[key] === clean ? prev : { ...prev, [key]: clean }));
  }, []);

  const loadLocal = useCallback((file: File): string => {
    const label = file.name.replace(/\.[^.]+$/, '').slice(0, 48) || 'Local audio';
    const nextUrl = URL.createObjectURL(file);
    revokeLocalUrl();
    localUrlRef.current = nextUrl;
    setLocalTrack({ label, src: nextUrl });
    setOffsets((prev) => ({ ...prev, local: 0 }));
    setActiveKey('local');
    return label;
  }, [revokeLocalUrl]);

  const removeLocal = useCallback(() => {
    revokeLocalUrl();
    setLocalTrack(null);
    setOffsets((prev) => {
      if (!('local' in prev)) return prev;
      const next = { ...prev };
      delete next.local;
      return next;
    });
    setActiveKey((now) => (now === 'local' ? null : now));
  }, [revokeLocalUrl]);

  const pick = useCallback((n: number) => {
    if (n <= 0) {
      setActiveKey(null);
      wantLanguage(null);
      return;
    }
    const picked = choices[n - 1];
    if (!picked) {
      setActiveKey(null);
      wantLanguage(null);
      return;
    }
    setActiveKey(choiceKey(picked));
    wantLanguage(picked.track?.language ?? null);
  }, [choices]);

  // Separate file playback (local object URL or sidecar file). Kept independent of `tracks`
  // so finishing an embedded track scan never restarts a playing local/sidecar file.
  const choiceSrc = choice?.src;
  const choiceLabel = choice?.label;
  const choiceIsLocal = Boolean(choice?.local);
  useEffect(() => {
    const alt = audioRef.current;
    if (!alt || !choiceSrc) return;
    alt.src = choiceSrc;
    const sync = () => {
      const clock = readClock();
      if (clock) followClock(alt, clock, offsetMsRef.current);
    };
    const onError = () => {
      toast.error(`Couldn’t play ${choiceLabel || (choiceIsLocal ? 'local audio' : 'audio track')} on this device`);
    };
    alt.addEventListener('loadedmetadata', sync);
    alt.addEventListener('canplay', sync);
    alt.addEventListener('error', onError);
    sync();
    setSeparate(true);
    return () => {
      alt.removeEventListener('loadedmetadata', sync);
      alt.removeEventListener('canplay', sync);
      alt.removeEventListener('error', onError);
      setSeparate(false);
      alt.pause();
      alt.removeAttribute('src');
    };
  }, [choiceSrc, choiceLabel, choiceIsLocal, audioRef, readClock]);

  // Embedded track playback (native Safari switch or MSE feed).
  useEffect(() => {
    const alt = audioRef.current;
    const vid = videoRef.current;
    if (!alt || !vid || !choice || choice.src || !choice.track) return;

    const track = choice.track;
    // The tracks of the file the <video> itself is playing, as the original numbers them.
    const playing = preparedUrlRef.current ? preparedTracksRef.current ?? [usual ?? 1] : tracks.map((t) => t.number);
    const here = playing.indexOf(track.number);
    if (switchNative(vid, here, playing.length)) {
      return () => { switchNative(vid, Math.max(0, playing.indexOf(usual ?? playing[0]!)), playing.length); };
    }

    let gone = false;
    let player: { stop: () => void } | null = null;
    void (async () => {
      const file = here >= 0 ? await localFile().catch(() => null) : null;
      if (gone) return;
      const source: FilmSource = file || srcRef.current!;
      alt.currentTime = Math.max(0, vid.currentTime + offsetMsRef.current / 1000);
      player = playAudioTrack(alt, {
        source,
        number: file ? here + 1 : track.number,
        duration: vid.duration,
        onReady: () => {
          if (gone) return;
          const clock = readClock();
          if (clock) {
            followClock(alt, clock, offsetMsRef.current);
          } else {
            alt.currentTime = vid.currentTime;
            alt.playbackRate = vid.playbackRate;
            if (!vid.paused) void alt.play().catch(() => {});
          }
          setSeparate(true); // until now the usual sound went on
        },
        onFail: (err) => {
          console.warn('Audio track:', err);
          if (gone) return;
          toast.error(`Couldn’t play ${track.label} on this device`);
          setActiveKey((now) => (now === `track:${track.number}` ? null : now));
        },
      });
    })();
    return () => {
      gone = true;
      player?.stop();
      setSeparate(false);
    };
  }, [choice, tracks, usual, audioRef, videoRef, localFile, preparedTracksRef, preparedUrlRef, readClock]);

  // Apply offset nudges/resets right away without reloading alt.src.
  useEffect(() => {
    const alt = audioRef.current;
    if (!separate || !alt) return;
    const clock = readClock();
    if (clock) followClock(alt, clock, offsetMs);
  }, [offsetMs, separate, audioRef, readClock]);

  // Between the player's own checks, follow the <video> when it plays, waits, jumps, or changes speed.
  useEffect(() => {
    const vid = videoRef.current;
    const alt = audioRef.current;
    if (!separate || !vid || !alt || externalClock) return;
    const follow = () => {
      const clock = readClock();
      if (clock) followClock(alt, clock, offsetMsRef.current);
    };
    const hold = () => alt.pause();
    for (const e of ['playing', 'seeked', 'ratechange', 'timeupdate']) vid.addEventListener(e, follow);
    for (const e of ['waiting', 'pause', 'seeking', 'ended']) vid.addEventListener(e, hold);
    return () => {
      for (const e of ['playing', 'seeked', 'ratechange', 'timeupdate']) vid.removeEventListener(e, follow);
      for (const e of ['waiting', 'pause', 'seeking', 'ended']) vid.removeEventListener(e, hold);
    };
  }, [separate, externalClock, audioRef, videoRef, readClock]);

  const usualTrack = tracks.find((t) => t.number === usual);
  return {
    choices,
    active: choice ? activeIndex + 1 : 0,
    defaultLabel: usualTrack && tracks.length > 1 && usualTrack.language !== 'und' ? `Default (${usualTrack.label})` : 'Default',
    status: src ? status : 'none',
    separate: separate && Boolean(choice),
    localTrack,
    offsetMs,
    setOffsetMs,
    loadLocal,
    removeLocal,
    look: () => void look(),
    pick,
  };
}

/** Keeps separate audio synced to any playback clock (YouTube or HTML5 video). */
export function followClock(alt: HTMLAudioElement, clock: AudioClock, offsetMs = 0): void {
  if (!alt.getAttribute('src')) return;
  const baseRate = Number.isFinite(clock.playbackRate) && clock.playbackRate > 0 ? clock.playbackRate : 1;
  const targetTime = clock.currentTime + offsetMs / 1000;
  const pastEnd = typeof alt.duration === 'number' && Number.isFinite(alt.duration) && alt.duration > 0 && targetTime >= alt.duration;
  if (!Number.isFinite(targetTime) || targetTime < 0 || pastEnd) {
    if (!alt.paused) alt.pause();
    if (targetTime < 0 && alt.currentTime !== 0) alt.currentTime = 0;
    if (Math.abs(alt.playbackRate - baseRate) > 0.001) alt.playbackRate = baseRate;
    return;
  }
  const going = !clock.paused && !clock.buffering && !clock.seeking;
  if (!going) {
    if (!alt.paused) alt.pause();
    if (Math.abs(alt.playbackRate - baseRate) > 0.001) alt.playbackRate = baseRate;
    return;
  }
  const off = targetTime - alt.currentTime;
  const absOff = Math.abs(off);
  if (absOff > 0.3) {
    alt.currentTime = targetTime;
    if (Math.abs(alt.playbackRate - baseRate) > 0.001) alt.playbackRate = baseRate;
  } else if (absOff >= 0.03) {
    const rate = baseRate * (1 + Math.max(-0.08, Math.min(0.08, off)));
    if (Math.abs(alt.playbackRate - rate) > 0.001) alt.playbackRate = rate;
  } else if (Math.abs(alt.playbackRate - baseRate) > 0.001) {
    alt.playbackRate = baseRate;
  }
  if (alt.paused) void alt.play().catch(() => {});
}

/** Keeps the separate audio on the film's second: a jump when far off, else a touch faster or slower. */
export function followFilm(alt: HTMLAudioElement, vid: HTMLVideoElement, offsetMs = 0): void {
  followClock(
    alt,
    {
      currentTime: vid.currentTime,
      playbackRate: vid.playbackRate,
      paused: vid.paused,
      buffering: vid.readyState < 3,
      seeking: vid.seeking,
    },
    offsetMs,
  );
}
