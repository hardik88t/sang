import { describe, expect, it } from 'vitest';
import { toStereo } from '../../src/features/playback/player/pieces/stereo.ts';

/** What is heard left and right when only one of so many channels says something. */
const heard = (channel: number, channels: number) => {
  const moment = Array.from({ length: channels }, (_, i) => (i === channel ? 1 : 0));
  return Array.from(toStereo(new Float32Array(moment), channels), (x) => Math.round(x * 100) / 100);
};

describe('a film’s sound in two channels', () => {
  it('one channel is heard on both sides, and two stay as they are', () => {
    expect(heard(0, 1)).toEqual([1, 1]);
    expect([heard(0, 2), heard(1, 2)]).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });

  it.each([3, 4, 5, 6, 7, 8, 12])('of %i channels, the voices in the middle are heard on both sides', (channels) => {
    expect(heard(0, channels)).toEqual([1, 0]);
    expect(heard(1, channels)).toEqual([0, 1]);
    expect(heard(2, channels)).toEqual([0.71, 0.71]);
  });

  it.each([5, 6, 7])('of %i channels, the last two are to the left and the right', (channels) => {
    expect(heard(channels - 2, channels)).toEqual([0.71, 0]);
    expect(heard(channels - 1, channels)).toEqual([0, 0.71]);
  });

  it('keeps one moment after the other', () => {
    const two = toStereo(new Float32Array([0.5, 0, 0, 0, 0, 0, 0, 0.25, 0, 1, 0, 0]), 6);
    expect(Array.from(two)).toEqual([0.5, 0, 0, 0.25]);
  });
});
