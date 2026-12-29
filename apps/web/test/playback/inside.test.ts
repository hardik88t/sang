import { describe, expect, it } from 'vitest';
import type { Inside, SoundInside } from '../../src/features/playback/player/inside/look.ts';
import { type Can, nameOf, planFor, soundPieces } from '../../src/features/playback/player/inside/plan.ts';

/** What Chromium answers on a computer without HEVC, measured. */
const PLAYS = /^(avc1|vp09|av01|mp4a\.40|opus|flac|mp3)/;
const codecs = (type: string) => /codecs="(.*)"/.exec(type)?.[1]?.split(',').filter(Boolean) ?? [];
const boxed = (type: string) => type.split(';')[0] ?? '';
const chromium: Can = {
  play: (type) => /mp4|webm|matroska/.test(boxed(type)) && codecs(type).every((c) => PLAYS.test(c)),
  take: (type) => /mp4|webm/.test(boxed(type)) && codecs(type).every((c) => PLAYS.test(c)),
};
const withHevc: Can = {
  play: (type) => chromium.play(type.replace(/hvc1[^,"]*/, 'avc1.64001f')),
  take: (type) => chromium.take(type.replace(/hvc1[^,"]*/, 'avc1.64001f')),
};
/** Plays no MKV, and AC-3 by itself. */
const safari: Can = {
  play: (type) => /mp4/.test(boxed(type)) && codecs(type).every((c) => PLAYS.test(c) || /^(ac-3|ec-3|hvc1)/.test(c)),
  take: (type) => /mp4/.test(boxed(type)) && codecs(type).every((c) => PLAYS.test(c) || /^(ac-3|ec-3|hvc1)/.test(c)),
};

const MKV = 'video/x-matroska';
const EXACT = { aac: 'mp4a.40.2', ac3: 'ac-3', eac3: 'ec-3', dts: 'dtsc', truehd: '', opus: 'opus' } as const;
let number = 0;
const sound = (codec: keyof typeof EXACT, more: Partial<SoundInside> = {}): SoundInside => {
  number += 1;
  return {
    number,
    codec: codec as SoundInside['codec'],
    exact: EXACT[codec],
    language: 'und',
    name: '',
    first: false,
    ...more,
  };
};
function film(type: string, picture: 'avc' | 'hevc' | 'mpeg4', ...sounds: SoundInside[]): Inside {
  const exact = { avc: 'avc1.64001f', hevc: 'hev1.1.6.L93.B0', mpeg4: '' }[picture];
  const codec = picture === 'mpeg4' ? null : picture;
  number = 0;
  return { type, picture: { codec, exact }, sounds };
}

describe('how a film is played here', () => {
  it('leaves a film alone that the browser plays', () => {
    expect(planFor(film(MKV, 'avc', sound('aac')), chromium)).toEqual({ do: 'play', sound: 1, mute: null });
    expect(planFor(film('video/mp4', 'avc'), chromium)).toEqual({ do: 'play', sound: null, mute: null });
  });

  it.each(['ac3', 'eac3', 'dts'] as const)('makes AAC of %s sound, and hands the picture over as it is', (codec) => {
    expect(planFor(film(MKV, 'avc', sound(codec)), chromium)).toEqual({
      do: 'feed',
      picture: 'video/mp4; codecs="avc1.64001f"',
      sound: {
        number: 1,
        as: null,
        made: { aac: 'audio/mp4; codecs="mp4a.40.2"', opus: 'audio/mp4; codecs="opus"' },
      },
      mute: null,
    });
  });

  it('hands sound over as it is when only the kind of file is unknown', () => {
    const plan = planFor(film('video/mp2t', 'avc', sound('aac')), chromium);
    expect(plan).toMatchObject({ do: 'feed', sound: { as: 'audio/mp4; codecs="mp4a.40.2"' } });
    expect(planFor(film(MKV, 'avc', sound('ac3')), safari)).toMatchObject({
      do: 'feed',
      sound: { as: 'audio/mp4; codecs="ac-3"' },
    });
  });

  it('says which picture can’t be shown, and shows it where it can', () => {
    const hevc = film(MKV, 'hevc', sound('aac'));
    expect(planFor(hevc, chromium)).toEqual({ do: 'nothing', picture: 'H.265 (HEVC)' });
    expect(planFor(hevc, withHevc)).toMatchObject({ do: 'play' });
    // The same picture goes by two names, and this browser knows one of them.
    expect(planFor(film('video/mp2t', 'hevc', sound('aac')), withHevc)).toMatchObject({
      do: 'feed',
      picture: 'video/mp4; codecs="hvc1.1.6.L93.B0"',
    });
    expect(planFor(film('video/x-msvideo', 'mpeg4'), chromium)).toEqual({ do: 'nothing', picture: 'an unknown kind' });
  });

  it('plays the picture when nothing here can play the sound, and says what it is', () => {
    expect(planFor(film(MKV, 'avc', sound('truehd')), chromium)).toEqual({
      do: 'play',
      sound: null,
      mute: 'Dolby TrueHD',
    });
  });

  it('takes the track beside one it can’t play', () => {
    const plan = planFor(film(MKV, 'avc', sound('truehd', { first: true }), sound('ac3')), chromium);
    expect(plan).toMatchObject({ do: 'feed', sound: { number: 2 }, mute: null });
  });

  it('doesn’t let the browser play the commentary because the film’s own sound is AC-3', () => {
    const plan = planFor(
      film(
        MKV,
        'avc',
        sound('ac3', { first: true, language: 'eng' }),
        sound('aac', { language: 'eng', name: 'Commentary' }),
      ),
      chromium,
    );
    expect(plan).toMatchObject({ do: 'feed', sound: { number: 1 } });
  });

  it('leaves the film to the browser when it plays the same language by itself', () => {
    const plan = planFor(
      film(MKV, 'avc', sound('ac3', { first: true, language: 'eng' }), sound('aac', { language: 'eng' })),
      chromium,
    );
    expect(plan).toEqual({ do: 'play', sound: 2, mute: null });
  });

  it('starts with the language they picked on an earlier film', () => {
    const two = film(MKV, 'avc', sound('ac3', { first: true, language: 'eng' }), sound('ac3', { language: 'hin' }));
    expect(planFor(two, chromium, 'hin')).toMatchObject({ do: 'feed', sound: { number: 2 } });
    expect(planFor(two, chromium, 'fra')).toMatchObject({ do: 'feed', sound: { number: 1 } });
  });

  it('lets the file play, mute, where nothing can be handed over in pieces', () => {
    const none: Can = { play: chromium.play, take: () => false };
    expect(planFor(film(MKV, 'avc', sound('ac3')), none)).toEqual({
      do: 'play',
      sound: null,
      mute: 'Dolby Digital (AC-3)',
    });
    expect(soundPieces({ number: 1, exact: 'ac-3' }, none)).toBeNull();
  });

  it('has a name for every kind', () => {
    expect([nameOf('dts'), nameOf('pcm-s16'), nameOf(null)]).toEqual(['DTS', 'PCM-S16', 'an unknown kind']);
  });
});
