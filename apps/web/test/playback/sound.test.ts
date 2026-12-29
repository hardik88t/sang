import { describe, expect, it } from 'vitest';
import { type FilmClock, followFilm } from '../../src/features/playback/player/sound/follow.ts';
import { labelTracks, switchNative, trackIn, usualTrack } from '../../src/features/playback/player/sound/tracks.ts';

const track = (number: number, language = 'und', name: string | null = null) => ({ number, language, name });

describe('names of sound tracks', () => {
  it('are the language, and the file’s own name when that says more [Q-279]', () => {
    expect(labelTracks([track(1, 'eng'), track(2, 'hin'), track(3, 'jpn', 'Commentary')])).toEqual([
      'English',
      'Hindi',
      'Japanese (Commentary)',
    ]);
    expect(labelTracks([track(1, 'eng', 'English 5.1')])).toEqual(['English 5.1']);
  });
  it('have a number when the file says nothing, or the same twice [Q-280]', () => {
    expect(labelTracks([track(1), track(2, 'und', 'Director')])).toEqual(['Track 1', 'Director']);
    expect(labelTracks([track(1, 'eng'), track(2, 'eng')])).toEqual(['English, track 1', 'English, track 2']);
  });
});

describe('which sound track plays', () => {
  it('is the first one this browser can play [Q-281]', () => {
    const both = [
      { number: 1, codec: 'ac-3' },
      { number: 2, codec: 'mp4a.40.2' },
    ];
    expect(usualTrack(both, (codec) => codec !== 'ac-3')).toBe(2);
    expect(usualTrack(both, () => false)).toBeNull();
  });
  it('is the language picked on an earlier film, only when this film has it [Q-282]', () => {
    expect(trackIn([track(1, 'eng'), track(2, 'hin')], 'hin')?.number).toBe(2);
    expect(trackIn([track(1, 'eng')], 'hin')).toBeNull();
    expect(trackIn([track(1)], 'und')).toBeNull();
    // Files say it with three letters, phones with two.
    expect(trackIn([track(1, 'eng'), track(2, 'hi')], 'hin')?.number).toBe(2);
    expect(trackIn([track(1, 'eng')], null)).toBeNull();
  });
  it('is switched in the film itself only when its list is the file’s [Q-283]', () => {
    const audioTracks = [{ enabled: true }, { enabled: false }];
    const film = { audioTracks } as unknown as HTMLVideoElement;
    expect(switchNative(film, 1, 3)).toBe(false);
    expect(audioTracks.map((t) => t.enabled)).toEqual([true, false]);
    expect(switchNative(film, 1, 2)).toBe(true);
    expect(audioTracks.map((t) => t.enabled)).toEqual([false, true]);
    expect(switchNative({} as HTMLVideoElement, 0, 1)).toBe(false);
  });
});

describe('a second player that only makes the sound', () => {
  const follow = (film: Partial<FilmClock>, sound: object = {}, later = 0) => {
    const did: string[] = [];
    const alt = {
      currentTime: 10,
      duration: 120,
      playbackRate: 1,
      paused: false,
      getAttribute: (): string | null => 'blob:sound',
      play: async () => did.push('play'),
      pause: () => did.push('pause'),
      ...sound,
    };
    followFilm(alt as unknown as HTMLAudioElement, { time: 10, rate: 1, going: true, ...film }, later);
    return { at: alt.currentTime, rate: alt.playbackRate, did };
  };

  it('is left alone while it has nothing to play [Q-286]', () => {
    const nothing = { getAttribute: () => null, currentTime: 2, playbackRate: 1.07 };
    expect(follow({ going: false }, nothing)).toEqual({ at: 2, rate: 1.07, did: [] });
  });
  it('plays and waits with the film [Q-285, Q-287, Q-288]', () => {
    expect(follow({}, { paused: true }).did).toEqual(['play']);
    expect(follow({}).did).toEqual([]);
    expect(follow({ going: false }, { currentTime: 5, playbackRate: 1.05 })).toEqual({
      at: 5,
      rate: 1,
      did: ['pause'],
    });
    expect(follow({ going: false }, { paused: true }).did).toEqual([]);
  });
  it.each([
    ['far behind', 9.5, 10, 1],
    ['far ahead', 10.6, 10, 1],
    ['a little behind', 9.95, 9.95, 1.05],
    ['a little ahead', 10.05, 10.05, 0.95],
    ['behind, but not far', 9.75, 9.75, 1.08],
    ['ahead, but not far', 10.25, 10.25, 0.92],
    ['as good as there', 9.98, 9.98, 1],
  ])('%s: jumps, eases or stays [Q-284, Q-289, Q-290, Q-291]', (_, currentTime, at, rate) => {
    const now = follow({}, { currentTime, playbackRate: 1.04 });
    expect(now.at).toBe(at);
    expect(now.rate).toBeCloseTo(rate);
  });
  it('keeps a delay either way [Q-292]', () => {
    // Half a second later in the film: the film's 10 is the sound's 9.5.
    expect(follow({}, {}, 0.5).at).toBe(9.5);
    expect(follow({}, {}, -0.5).at).toBe(10.5);
    expect(follow({}, { currentTime: 9.9 }, 0.1)).toMatchObject({ at: 9.9, rate: 1 });
  });
  it.each([
    [1.5, 10.01, 1.5],
    [1.5, 9.95, 1.5 * 1.05],
    [0.5, 10.05, 0.5 * 0.95],
    [2, 8, 2],
  ])('does all that at the film’s speed: %s× [Q-293]', (rate, currentTime, runs) => {
    expect(follow({ rate }, { currentTime, playbackRate: 1.6 }).rate).toBeCloseTo(runs);
  });
  it('waits at its start until it’s due, and is quiet after its end [Q-294, Q-295]', () => {
    expect(follow({ time: 0.2, rate: 1.5 }, { currentTime: 1 }, 0.5)).toEqual({ at: 0, rate: 1.5, did: ['pause'] });
    expect(follow({ time: 120 }, { currentTime: 119.5 }, -0.2)).toMatchObject({ rate: 1, did: ['pause'] });
  });
});
