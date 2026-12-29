import { expect, it } from 'vitest';
import { pausedWords } from '@/features/playback/view/paused.ts';

const asha = { id: 'a1', name: 'asha', away: false };
const ravi = { id: 'r1', name: 'ravi', away: false };

it('says who is gone, and no longer once they are back', () => {
  expect(pausedWords('ravi', [asha], 'a1')).toBe('Paused: ravi lost the connection');
  expect(pausedWords('ravi', [asha, { ...ravi, away: true }], 'a1')).toBe('Paused: ravi lost the connection');
  expect(pausedWords('ravi', [asha, ravi], 'a1')).toBe('ravi is back');
});

it('never tells someone that they themselves are gone', () => {
  expect(pausedWords('ravi', [asha, ravi], 'r1')).toBe('Paused while you were away');
});
