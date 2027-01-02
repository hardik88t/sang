import { SPECIAL } from '@sang/moments/emojis';
import { describe, expect, it, vi } from 'vitest';
import { weave } from './arrange.ts';
import { specialOf, worksHere } from './special.ts';

vi.mock('@/app/native.ts', () => ({ native: () => ({ torch: null, levels: null }) }));

describe('emojis that do something', () => {
  it('each of them has something to do, with or without the picture sign', () => {
    expect(SPECIAL.map(specialOf)).not.toContain(null);
    expect([specialOf('🗣'), specialOf('🗣️'), specialOf('😂')]).toEqual(['hear', 'hear', null]);
  });

  it('a browser shows all but the light and the brightness', () => {
    expect(SPECIAL.filter((e) => !worksHere(e))).toEqual(['🔦', '🔅', '🔆']);
  });

  it('the ones that can’t be seen here keep their place behind the one they came after', () => {
    const unseen = (e: string) => e === 'x' || e === 'y';
    expect(weave(['c', 'a', 'b'], ['a', 'x', 'y', 'b', 'c'], unseen).join('')).toBe('caxyb');
    expect(weave(['b', 'a'], ['x', 'a', 'b'], unseen).join('')).toBe('xba');
    expect(weave(['a', 'b'], ['a', 'b'], unseen).join('')).toBe('ab');
  });
});
