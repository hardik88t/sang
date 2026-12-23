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
  /** A separate audio file beside the film (the PC's). */
  src?: string;
  /** A track inside the film's own file. */
  track?: FileAudioTrack;
}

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
  /** The second <audio> is making the sound, so the <video> stays quiet. */
  separate: boolean;
  /** Reads the film's list of tracks, once per film. */
  look: () => void;
  pick: (n: number) => void;
}

export function useFilmAudio(o: {
  videoRef: RefObject<HTMLVideoElement | null>;
  audioRef: RefObject<HTMLAudioElement | null>;
  /** The film's address; null where its file can't be read here (YouTube, live streams, someone else's share). */
  src: string | null;
  sidecars: Array<{ label: string; src: string }>;
  /** Set while the <video> plays an MP4 prepared on this device. */
  preparedUrlRef: RefObject<string | null>;
  /** The original's track numbers in that MP4; null when it doesn't say (then it has just the main one). */
  preparedTracksRef: RefObject<number[] | null>;
}): FilmAudio {
  const { videoRef, audioRef, src, sidecars, preparedUrlRef, preparedTracksRef } = o;
  const [active, setActive] = useState(0);
  const [separate, setSeparate] = useState(false);
  const [tracks, setTracks] = useState<FileAudioTrack[]>([]);
  const [usual, setUsual] = useState<number | null>(null);
  const [status, setStatus] = useState<FilmAudio['status']>('idle');
  const srcRef = useRef(src);
  const statusRef = useRef(status);
  srcRef.current = src;
  statusRef.current = status;
  const sidecarCount = useRef(0);
  sidecarCount.current = sidecars.length;
  const asked = useRef(false);

  useEffect(() => {
    setActive(0);
    setTracks([]);
    setUsual(null);
    setStatus('idle');
    statusRef.current = 'idle';
    asked.current = false;
  }, [src]);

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
      const i = list.filter((t) => t.number !== main).indexOf(wanted);
      setActive((now) => now || sidecarCount.current + i + 1);
    }
  }, [localFile, preparedTracksRef, preparedUrlRef, videoRef]);

  // By content: every message from the room brings a new list, and that mustn't restart the sound.
  const sidecarKey = JSON.stringify(sidecars);
  const choices = useMemo<AudioChoice[]>(
    () => [...(JSON.parse(sidecarKey) as Array<{ label: string; src: string }>), ...tracks.filter((t) => t.number !== usual).map((t) => ({ label: t.label, track: t }))],
    [sidecarKey, tracks, usual],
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

  const pick = useCallback((n: number) => {
    setActive(n);
    wantLanguage(n > 0 ? choices[n - 1]?.track?.language ?? null : null);
  }, [choices]);

  const choice = active > 0 ? choices[active - 1] : undefined;
  useEffect(() => {
    const alt = audioRef.current;
    const vid = videoRef.current;
    if (!alt || !vid || !choice) return;
    if (choice.src) {
      alt.src = choice.src;
      alt.currentTime = vid.currentTime;
      alt.playbackRate = vid.playbackRate;
      if (!vid.paused) void alt.play().catch(() => {});
      setSeparate(true);
      return () => {
        setSeparate(false);
        alt.pause();
        alt.removeAttribute('src');
      };
    }

    const track = choice.track!;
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
      alt.currentTime = vid.currentTime;
      player = playAudioTrack(alt, {
        source,
        number: file ? here + 1 : track.number,
        duration: vid.duration,
        onReady: () => {
          if (gone) return;
          alt.currentTime = vid.currentTime;
          alt.playbackRate = vid.playbackRate;
          if (!vid.paused) void alt.play().catch(() => {});
          setSeparate(true); // until now the usual sound went on
        },
        onFail: (err) => {
          console.warn('Audio track:', err);
          if (gone) return;
          toast.error(`Couldn’t play ${track.label} on this device`);
          setActive(0);
        },
      });
    })();
    return () => {
      gone = true;
      player?.stop();
      setSeparate(false);
    };
  }, [choice, tracks, usual, audioRef, videoRef, localFile, preparedTracksRef, preparedUrlRef]);

  // Between the player's own checks, follow the film when it waits, jumps or changes speed.
  useEffect(() => {
    const vid = videoRef.current;
    const alt = audioRef.current;
    if (!separate || !vid || !alt) return;
    const follow = () => followFilm(alt, vid);
    const hold = () => alt.pause();
    for (const e of ['playing', 'seeked', 'ratechange']) vid.addEventListener(e, follow);
    for (const e of ['waiting', 'pause', 'seeking', 'ended']) vid.addEventListener(e, hold);
    return () => {
      for (const e of ['playing', 'seeked', 'ratechange']) vid.removeEventListener(e, follow);
      for (const e of ['waiting', 'pause', 'seeking', 'ended']) vid.removeEventListener(e, hold);
    };
  }, [separate, audioRef, videoRef]);

  const usualTrack = tracks.find((t) => t.number === usual);
  return {
    choices,
    active: choice ? active : 0,
    defaultLabel: usualTrack && tracks.length > 1 && usualTrack.language !== 'und' ? `Default (${usualTrack.label})` : 'Default',
    status: src ? status : 'none',
    separate: separate && Boolean(choice),
    look: () => void look(),
    pick,
  };
}

/** Keeps the separate audio on the film's second: a jump when far off, else a touch faster or slower. */
export function followFilm(alt: HTMLAudioElement, vid: HTMLVideoElement): void {
  if (!alt.getAttribute('src')) return;
  const off = vid.currentTime - alt.currentTime;
  if (Math.abs(off) > 0.3) alt.currentTime = vid.currentTime;
  const rate = vid.playbackRate * (Math.abs(off) > 0.03 && Math.abs(off) <= 0.3 ? 1 + Math.max(-0.08, Math.min(0.08, off)) : 1);
  if (Math.abs(alt.playbackRate - rate) > 0.001) alt.playbackRate = rate;
  const going = !vid.paused && !vid.seeking && vid.readyState >= 3;
  if (going && alt.paused) void alt.play().catch(() => {});
  else if (!going && !alt.paused) alt.pause();
}
