import { describe, expect, it } from 'vitest';
import { defaultTrack, labelTracks, switchNative, trackForLanguage } from '../audioTracks';
import { followFilm } from '../useFilmAudio';

const t = (number: number, language = 'und', name: string | null = null) => ({ number, language, name });

describe('names for audio tracks', () => {
  it('uses the language, and the file’s own name when it says more', () => {
    expect(labelTracks([t(1, 'eng'), t(2, 'hin'), t(3, 'jpn', 'Commentary')])).toEqual(['English', 'Hindi', 'Japanese (Commentary)']);
    expect(labelTracks([t(1, 'eng', 'English 5.1')])).toEqual(['English 5.1']);
  });
  it('numbers tracks the file says nothing about, and ones that read the same', () => {
    expect(labelTracks([t(1), t(2, 'und', 'Director')])).toEqual(['Track 1', 'Director']);
    expect(labelTracks([t(1, 'eng'), t(2, 'eng')])).toEqual(['English, track 1', 'English, track 2']);
  });
});

describe('which track plays', () => {
  it('the usual one is the first this browser can play', () => {
    const list = [{ number: 1, codec: 'ac3', codecString: 'ac-3' }, { number: 2, codec: 'aac', codecString: 'mp4a.40.2' }];
    expect(defaultTrack(list, (c) => c !== 'ac-3')).toBe(2);
    expect(defaultTrack(list, () => false)).toBe(null);
  });
  it('an earlier language carries over only when this film has it', () => {
    expect(trackForLanguage([t(1, 'eng'), t(2, 'hin')], 'hin')?.number).toBe(2);
    expect(trackForLanguage([t(1, 'eng')], 'hin')).toBe(null);
    expect(trackForLanguage([t(1)], 'und')).toBe(null);
  });
  it('switches in the video itself only when its list matches the file', () => {
    const audioTracks = [{ enabled: true }, { enabled: false }];
    const vid = { audioTracks } as unknown as HTMLVideoElement;
    expect(switchNative(vid, 1, 3)).toBe(false);
    expect(switchNative(vid, 1, 2)).toBe(true);
    expect(audioTracks.map((a) => a.enabled)).toEqual([false, true]);
    expect(switchNative({} as HTMLVideoElement, 0, 1)).toBe(false);
  });
});

describe('keeping the separate sound on the film’s second', () => {
  const pair = (film: object, sound: object) => {
    const calls: string[] = [];
    const vid = { currentTime: 10, playbackRate: 1, paused: false, seeking: false, readyState: 4, ...film };
    const alt = { currentTime: 10, playbackRate: 1, paused: false, getAttribute: () => 'blob:x', play: async () => { calls.push('play'); }, pause: () => { calls.push('pause'); }, ...sound };
    followFilm(alt as unknown as HTMLAudioElement, vid as unknown as HTMLVideoElement);
    return { alt, calls };
  };
  it('jumps when far off, and eases when near', () => {
    expect(pair({}, { currentTime: 8 }).alt.currentTime).toBe(10);
    const near = pair({}, { currentTime: 9.95 }).alt;
    expect(near.currentTime).toBe(9.95);
    expect(near.playbackRate).toBeCloseTo(1.05);
    expect(pair({ playbackRate: 2 }, {}).alt.playbackRate).toBe(2);
  });
  it('waits when the film waits', () => {
    expect(pair({ paused: true }, {}).calls).toEqual(['pause']);
    expect(pair({ readyState: 2 }, {}).calls).toEqual(['pause']);
    expect(pair({}, { paused: true }).calls).toEqual(['play']);
  });
});
