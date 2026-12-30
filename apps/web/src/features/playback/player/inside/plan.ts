// What to do with a film, from what's in it and what this browser can play.
import { t } from '@sang/words';
import type { AudioCodec } from 'mediabunny';
import { isSameLanguage } from '../sound/tracks.ts';
import type { Inside, SoundInside } from './look.ts';

/** What this browser plays by itself. */
export interface Can {
  /** A whole file, given to the <video>. */
  play(type: string): boolean;
  /** Pieces, handed to it one by one. */
  take(type: string): boolean;
}

/** Sound made from a film's own. */
export type Made = 'aac' | 'opus';

/** A sound track, to be handed over in pieces. */
export interface SoundPieces {
  /** Its number in the file, from 1. */
  number: number;
  /** What it goes as when nothing has to be made of it. */
  as: string | null;
  /** What can be made of it otherwise, and what that goes as. */
  made: Partial<Record<Made, string>>;
}

export type Plan =
  /** The <video> plays the file by itself. `mute`: what its sound is, when nothing here can play it. */
  | { do: 'play'; sound: number | null; mute: string | null }
  /** Its pieces are handed to the <video>: the picture as it is, the sound as it is or made into another kind. */
  | { do: 'feed'; picture: string; sound: SoundPieces | null; mute: string | null }
  /** Nothing here can show its picture. */
  | { do: 'nothing'; picture: string };

/** What a browser may lack, and what's here to read it with. */
const READ_HERE: ReadonlySet<AudioCodec | null> = new Set<AudioCodec>(['ac3', 'eac3', 'dts']);

const NAMES: Record<string, string> = {
  avc: 'H.264',
  hevc: 'H.265 (HEVC)',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1',
  prores: 'ProRes',
  aac: 'AAC',
  ac3: 'Dolby Digital (AC-3)',
  eac3: 'Dolby Digital Plus (E-AC-3)',
  dts: 'DTS',
  truehd: 'Dolby TrueHD',
};
/** What people call a kind of picture or sound. */
export const nameOf = (codec: string | null): string =>
  NAMES[codec ?? ''] ?? codec?.toUpperCase() ?? t('an unknown kind');

/** Files call the same HEVC picture by two names, and browsers may know only one. */
const spellings = (exact: string) => (exact.startsWith('hev1') ? [exact, exact.replace('hev1', 'hvc1')] : [exact]);
const extra = ({ name }: SoundInside) => /comment|descri/i.test(name);

const typeOf = (box: string, ...codecs: (string | undefined)[]) =>
  `${box}; codecs="${codecs.filter(Boolean).join(',')}"`;

/** How a sound track can be handed over. null: in no way. */
export function soundPieces({ number, exact }: Pick<SoundInside, 'number' | 'exact'>, can: Can): SoundPieces | null {
  const taken = (codec: string) =>
    ['audio/mp4', 'audio/webm'].map((box) => typeOf(box, codec)).find((type) => codec !== '' && can.take(type));
  const [as = null, aac, opus] = [taken(exact), taken('mp4a.40.2'), taken('opus')];
  if (!as && !aac && !opus) return null;
  return { number, as, made: { ...(aac ? { aac } : {}), ...(opus ? { opus } : {}) } };
}

/** `language`: what they picked on an earlier film. */
export function planFor(inside: Inside, can: Can, language: string | null = null): Plan {
  const { picture, sounds, type } = inside;
  if (!picture) return { do: 'play', sound: null, mute: null }; // music, or a file that doesn't say
  const names = picture.exact ? spellings(picture.exact) : [];
  if (!names.some((name) => can.play(typeOf('video/mp4', name)) || can.take(typeOf('video/mp4', name))))
    return { do: 'nothing', picture: nameOf(picture.codec) };

  // The track that is meant to be heard, of those that can be.
  const itself = ({ exact }: SoundInside) => exact !== '' && can.play(typeOf('video/mp4', names[0], exact));
  const heard = sounds.filter((s) => itself(s) || READ_HERE.has(s.codec));
  const meant =
    heard.find((s) => isSameLanguage(s.language, language) && !extra(s)) ||
    heard.find((s) => s.first) ||
    heard.find((s) => !extra(s)) ||
    heard[0];
  const mute = sounds[0] && !meant ? nameOf(sounds[0].codec) : null;

  // By itself the browser plays the first track it can. That will do when it says the same.
  const its = sounds.find(itself);
  const same = its === meant || (its && meant && its.language === meant.language && !extra(its));
  if (same && names.some((name) => can.play(typeOf(type, name, its?.exact))))
    return { do: 'play', sound: its?.number ?? null, mute };

  const as = names.map((name) => typeOf('video/mp4', name)).find(can.take);
  const chosen = same ? its : meant;
  const sound = chosen ? soundPieces(chosen, can) : null;
  if (as && (sound || !chosen)) return { do: 'feed', picture: as, sound, mute };
  // It can't be handed over in pieces here: the file itself is the best there is.
  return { do: 'play', sound: its?.number ?? null, mute: chosen && !its ? nameOf(chosen.codec) : mute };
}

export const browserCan = (): Can => {
  const probe = document.createElement('video');
  const Pieces =
    (globalThis as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource ??
    (typeof MediaSource === 'undefined' ? null : MediaSource);
  return {
    play: (type) => probe.canPlayType(type) !== '',
    take: (type) => Pieces?.isTypeSupported(type) ?? false,
  };
};
