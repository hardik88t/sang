import { expect, it } from 'vitest';
import { besides, biggest, heldSize } from '../../src/web/size.ts';

it('a held one goes from a tap’s size to half the film’s height, and never past 170 px', () => {
  expect([0, 0.5, 1].map((held) => heldSize(held, 412))).toEqual([30, 100, 170]);
  expect(heldSize(1, 232)).toBe(116);
  expect([biggest(232), biggest(1080)]).toEqual([116, 170]);
  // In a small player a tap's is smaller too.
  expect(heldSize(0, 100)).toBe(15);
});

it('a big one flies at the sides, and all of it is in the picture', () => {
  for (const [width, height] of [
    [412, 232],
    [412, 839],
    [839, 412],
    [1280, 720],
  ] as const) {
    const size = heldSize(1, height);
    for (let at = 0; at < 1; at += 0.05) {
      const left = besides(at, size, width);
      expect(left).toBeGreaterThanOrEqual(40);
      expect(left + size * 1.3).toBeLessThanOrEqual(width - 39);
    }
  }
});
