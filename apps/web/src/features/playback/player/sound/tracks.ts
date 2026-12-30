// The sound tracks inside a film's own file, and names to tell them apart by.
import { locale, t } from '@sang/words';

export interface FileTrack {
  /** 1 for the file's first sound track, 2 for the second… */
  number: number;
  /** Three letters, or 'und' when the file doesn't say. */
  language: string;
  name: string | null;
  codec: string;
  label: string;
}

function languageName(code: string): string {
  if (!code || code === 'und') return '';
  try {
    return new Intl.DisplayNames(locale(), { type: 'language', fallback: 'none' }).of(code) || '';
  } catch {
    return '';
  }
}

/** The language, then the file's own name for the track. */
export function labelTracks(tracks: ReadonlyArray<Pick<FileTrack, 'number' | 'language' | 'name'>>): string[] {
  const base = tracks.map((track) => {
    const lang = languageName(track.language);
    const name = track.name?.trim() || '';
    if (!lang) return name || t('Track {number}', { number: track.number });
    return name && !name.toLowerCase().includes(lang.toLowerCase()) ? `${lang} (${name})` : name || lang;
  });
  return base.map((label, i) =>
    base.filter((l) => l === label).length > 1
      ? t('{label}, track {number}', { label, number: tracks[i]?.number ?? i + 1 })
      : label,
  );
}

/** The track heard when nobody picked one: the first this browser can play. */
export const usualTrack = (
  tracks: ReadonlyArray<Pick<FileTrack, 'number' | 'codec'>>,
  plays: (codec: string) => boolean,
): number | null => tracks.find((t) => t.codec && plays(t.codec))?.number ?? null;

/** Files say eng, phones say en. */
export function isSameLanguage(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b || a === 'und' || b === 'und') return false;
  const short = (code: string) => {
    try {
      return new Intl.Locale(code).language;
    } catch {
      return code;
    }
  };
  return a === b || short(a) === short(b);
}
/** The track in a language picked on an earlier film. */
export const trackIn = <T extends Pick<FileTrack, 'language'>>(
  tracks: readonly T[],
  language: string | null,
): T | null => tracks.find((t) => isSameLanguage(t.language, language)) ?? null;

export const canPlaySound = (codec: string): boolean => {
  const probe = document.createElement('audio');
  return ['audio/mp4', 'audio/webm'].some((type) => probe.canPlayType(`${type}; codecs="${codec}"`) !== '');
};

// ---------- Browsers that switch by themselves (Safari) ----------

interface NativeTracks {
  length: number;
  [i: number]: { enabled: boolean };
}

/** Turns on the nth track in the <video> itself. false: this browser can't. */
export function switchNative(el: HTMLVideoElement, index: number, count: number): boolean {
  const list = (el as unknown as { audioTracks?: NativeTracks }).audioTracks;
  if (!list || list.length !== count || index < 0 || index >= count) return false;
  for (let i = 0; i < list.length; i++) {
    const track = list[i];
    if (track) track.enabled = i === index;
  }
  return true;
}
