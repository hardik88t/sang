import { afterEach, expect, test, vi } from 'vitest';
import { lastSwitches } from './switches.ts';

afterEach(() => vi.unstubAllGlobals());

test('joins as they left their mic and camera; the first time, with the mic on and the camera off [Q-305]', () => {
  let kept: string | null = null;
  vi.stubGlobal('localStorage', { getItem: () => kept });
  expect(lastSwitches()).toEqual({ mic: true, cam: false });
  kept = JSON.stringify({ mic: false, cam: true });
  expect(lastSwitches()).toEqual({ mic: false, cam: true });
  kept = 'broken';
  expect(lastSwitches()).toEqual({ mic: true, cam: false });
});
