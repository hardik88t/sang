import { describe, expect, it } from 'vitest';
import { edgeAt, floatStyle, inside, readPlace, shareOf } from './barPlace.ts';

const film = { w: 1000, h: 560 };
const bar = { w: 302, h: 40 };

describe('the reactions bar', () => {
  it('attaches to the edge it is let go near', () => {
    expect(
      [
        [51, 300],
        [52, 300],
        [893, 300],
        [892, 300],
        [400, 465],
        [400, 464],
      ].map(([x = 0, y = 0]) => edgeAt(x, y, film)),
    ).toEqual(['left', null, 'right', null, 'bottom', null]);
  });

  it('is always all in the picture', () => {
    expect(inside(900, -20, bar, film)).toEqual({ x: 690, y: 8 });
    expect(inside(300, 200, bar, film)).toEqual({ x: 300, y: 200 });
    expect(inside(50, 50, bar, { w: 200, h: 30 })).toEqual({ x: 8, y: 8 });
  });

  it('keeps its place as a share, the same again on a film of any size', () => {
    const place = shareOf(690, 260, bar, film);
    expect(place).toEqual({ side: 'float', x: 1, y: 0.5 });
    expect(floatStyle(place)).toEqual({
      left: 'calc(8px + 1 * (100% - 16px))',
      top: 'calc(8px + 0.5 * (100% - 16px))',
      translate: '-100% -50%',
    });
    expect(floatStyle({ side: 'left' })).toBeUndefined();
  });

  it('goes to the right when what was stored makes no sense', () => {
    for (const odd of [null, 'left', {}, { side: 'top' }, { side: 'float', x: 40, y: 0.5 }])
      expect(readPlace(odd)).toEqual({ side: 'right' });
    expect(readPlace({ side: 'bottom', x: 1 })).toEqual({ side: 'bottom' });
  });
});
