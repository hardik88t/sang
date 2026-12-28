import { describe, expect, it } from 'vitest';
import { defaultTrack, labelTracks, switchNative, trackForLanguage } from '../audioTracks';
import { followClock, followFilm, type AudioClock } from '../useFilmAudio';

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

describe('followClock', () => {
  const sync = (clock: Partial<AudioClock>, sound: object = {}, offsetMs = 0) => {
    const calls: string[] = [];
    const c: AudioClock = { currentTime: 10, playbackRate: 1, paused: false, buffering: false, seeking: false, ...clock };
    const alt = {
      currentTime: 10,
      duration: 120,
      playbackRate: 1,
      paused: false,
      getAttribute: () => 'blob:local',
      play: async () => { calls.push('play'); },
      pause: () => { calls.push('pause'); },
      ...sound,
    };
    followClock(alt as unknown as HTMLAudioElement, c, offsetMs);
    return { alt, calls };
  };

  it('does nothing when no audio src is attached', () => {
    const { alt, calls } = sync({ paused: true }, { currentTime: 2, playbackRate: 1.07, getAttribute: () => null });
    expect(alt.currentTime).toBe(2);
    expect(alt.playbackRate).toBe(1.07);
    expect(calls).toEqual([]);
  });

  it('plays paused audio when clock is playing, and leaves playing audio alone', () => {
    expect(sync({}, { paused: true }).calls).toEqual(['play']);
    expect(sync({}, { paused: false }).calls).toEqual([]);
  });

  it('pauses and resets rate when clock is paused, buffering, or seeking', () => {
    for (const state of [{ paused: true }, { buffering: true }, { seeking: true }]) {
      const { alt, calls } = sync(state, { currentTime: 5, playbackRate: 1.05 });
      expect(calls).toEqual(['pause']);
      expect(alt.currentTime).toBe(5);
      expect(alt.playbackRate).toBe(1);
    }
  });

  it('hard jumps when drift exceeds 0.3s and resets rate to base rate', () => {
    const behind = sync({ currentTime: 10 }, { currentTime: 9.5, playbackRate: 1.06 });
    expect(behind.alt.currentTime).toBe(10);
    expect(behind.alt.playbackRate).toBe(1);

    const ahead = sync({ currentTime: 10 }, { currentTime: 10.6, playbackRate: 0.94 });
    expect(ahead.alt.currentTime).toBe(10);
    expect(ahead.alt.playbackRate).toBe(1);
  });

  it('nudges playbackRate smoothly for drift between 0.03s and 0.3s', () => {
    const behind = sync({ currentTime: 10 }, { currentTime: 9.95 });
    expect(behind.alt.currentTime).toBe(9.95);
    expect(behind.alt.playbackRate).toBeCloseTo(1.05);

    const ahead = sync({ currentTime: 10 }, { currentTime: 10.05 });
    expect(ahead.alt.currentTime).toBe(10.05);
    expect(ahead.alt.playbackRate).toBeCloseTo(0.95);

    const clampedBehind = sync({ currentTime: 10 }, { currentTime: 9.75 });
    expect(clampedBehind.alt.currentTime).toBe(9.75);
    expect(clampedBehind.alt.playbackRate).toBeCloseTo(1.08);

    const clampedAhead = sync({ currentTime: 10 }, { currentTime: 10.25 });
    expect(clampedAhead.alt.currentTime).toBe(10.25);
    expect(clampedAhead.alt.playbackRate).toBeCloseTo(0.92);
  });

  it('holds base playbackRate inside the <0.03s deadband', () => {
    const slight = sync({ currentTime: 10 }, { currentTime: 9.98, playbackRate: 1.04 });
    expect(slight.alt.currentTime).toBe(9.98);
    expect(slight.alt.playbackRate).toBe(1);
  });

  it('applies positive and negative offsetMs relative to the clock', () => {
    const posJump = sync({ currentTime: 10 }, { currentTime: 10 }, 500);
    expect(posJump.alt.currentTime).toBeCloseTo(10.5);

    const negJump = sync({ currentTime: 10 }, { currentTime: 10 }, -500);
    expect(negJump.alt.currentTime).toBeCloseTo(9.5);

    const posAligned = sync({ currentTime: 10 }, { currentTime: 10.1 }, 100);
    expect(posAligned.alt.currentTime).toBe(10.1);
    expect(posAligned.alt.playbackRate).toBe(1);

    const negNudge = sync({ currentTime: 10 }, { currentTime: 10 }, -100);
    expect(negNudge.alt.currentTime).toBe(10);
    expect(negNudge.alt.playbackRate).toBeCloseTo(0.92);
  });

  it('scales deadband, nudges, and jump resets by non-1x base playbackRate', () => {
    const deadband = sync({ playbackRate: 1.5 }, { currentTime: 10.01, playbackRate: 1.6 });
    expect(deadband.alt.playbackRate).toBe(1.5);

    const nudgeBehind = sync({ playbackRate: 1.5 }, { currentTime: 9.95, playbackRate: 1.5 });
    expect(nudgeBehind.alt.playbackRate).toBeCloseTo(1.5 * 1.05);

    const nudgeAhead = sync({ playbackRate: 0.5 }, { currentTime: 10.05, playbackRate: 0.5 });
    expect(nudgeAhead.alt.playbackRate).toBeCloseTo(0.5 * 0.95);

    const jump = sync({ playbackRate: 2 }, { currentTime: 8, playbackRate: 2.16 });
    expect(jump.alt.currentTime).toBe(10);
    expect(jump.alt.playbackRate).toBe(2);
  });

  it('pauses and parks at 0 when targetTime is negative', () => {
    const { alt, calls } = sync({ currentTime: 0.2, playbackRate: 1.5 }, { currentTime: 1, playbackRate: 1.6 }, -500);
    expect(calls).toEqual(['pause']);
    expect(alt.currentTime).toBe(0);
    expect(alt.playbackRate).toBe(1.5);
  });

  it('pauses when targetTime is past audio duration', () => {
    const { alt, calls } = sync({ currentTime: 120, playbackRate: 1 }, { currentTime: 119.5, duration: 120 }, 200);
    expect(calls).toEqual(['pause']);
    expect(alt.playbackRate).toBe(1);
  });
});
