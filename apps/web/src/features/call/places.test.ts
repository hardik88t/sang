import { describe, expect, it } from 'vitest';
import { type Box, type Place, placeKeys, shareOf, smallSpots, spots, usualDiameter } from './places.ts';

const desk = { w: 1440, h: 900 };
const film: Box = { left: 24, top: 69, right: 996, bottom: 616 };
const phone = { w: 412, h: 839 };

describe('circles', () => {
  it('are 14% of the short side, from 60 to 96 px', () => {
    expect([desk, phone, { w: 915, h: 412 }, { w: 600, h: 600 }].map(usualDiameter)).toEqual([96, 60, 60, 84]);
  });

  // Measured on the app this was made after: 96 px at 676, 782 and 888.
  it('hang in a row from the film’s top right corner, the last one at the edge', () => {
    const row = spots([null, null, null], desk, film, film);
    expect(row.map((s) => [s.cx - s.d / 2, s.cy - s.d / 2, s.d, s.overFilm])).toEqual([
      [676, 81, 96, true],
      [782, 81, 96, true],
      [888, 81, 96, true],
    ]);
  });

  it('stay put when another one is moved or made bigger', () => {
    const before = spots([null, null, null], desk, film, film);
    const big: Place = { x: 0.5, y: 0.5, d: 180 };
    const after = spots([null, big, null], desk, film, film);
    expect([after[0], after[2]]).toEqual([before[0], before[2]]);
    expect(after[1]).toEqual({ cx: 720, cy: 450, d: 180, overFilm: true });
  });

  it('keep the corner of the last full-size film in the mini player, and aren’t over it', () => {
    expect(spots([null], desk, film, null)).toEqual([{ cx: 936, cy: 129, d: 96, overFilm: false }]);
  });

  it('lie along the small film on a phone, away from the buttons of the page', () => {
    const stage: Box = { left: 0, top: 0, right: 412, bottom: 232 };
    const low: Box = { left: 220, top: 640, right: 400, bottom: 741 };
    const high: Box = { ...low, top: 70, bottom: 171 };
    const at = (small: Box) => spots([null, null], phone, stage, null, small).map(({ cx, cy }) => [cx, cy]);
    expect(at(low)).toEqual([
      [306, 600],
      [376, 600],
    ]);
    expect(at(high)).toEqual([
      [306, 211],
      [376, 211],
    ]);
    // One that somebody put somewhere stays there, and on a laptop nothing changes.
    const own: Place = { x: 0.25, y: 0.5, d: 60 };
    expect(spots([own], phone, stage, null, low)[0]).toMatchObject({ cx: 103, cy: 419.5 });
    expect(spots([null], desk, film, null, low)).toEqual(spots([null], desk, film, null));
  });

  it('are never off the screen, whatever was kept', () => {
    for (const win of [phone, desk, { w: 320, h: 200 }]) {
      for (const place of [
        { x: 0.98, y: 0.02, d: 180 },
        { x: -4, y: 9, d: 48 },
        { x: 0.5, y: 0.98, d: 96 },
      ]) {
        const { cx, cy, d } = spots([place], win, null, null)[0] ?? { cx: 0, cy: 0, d: 0 };
        expect(cx - d / 2).toBeGreaterThanOrEqual(6);
        expect(cy - d / 2).toBeGreaterThanOrEqual(6);
        expect(cx + d / 2).toBeLessThanOrEqual(win.w - 6);
        expect(cy + d / 2).toBeLessThanOrEqual(win.h - 6);
      }
    }
  });

  it('keep the place as a share of the window, by person, one for each of their devices', () => {
    expect(shareOf(720, 1_000, desk)).toEqual({ x: 0.5, y: 0.98 });
    expect(placeKeys(['Asha', 'Ben', 'Asha'])).toEqual(['u:Asha', 'u:Ben', 'u:Asha:2']);
  });

  it('all fit in the small window over other apps, as big as they can be when there is no film', () => {
    const win = { w: 228, h: 128 };
    for (const over of ['film', 'faces'] as const)
      for (let n = 1; n <= 8; n++) {
        const all = smallSpots(n, win, over);
        expect(all).toHaveLength(n);
        for (const { cx, cy, d } of all) {
          expect(d).toBeGreaterThan(over === 'faces' ? 40 : 20);
          expect(Math.min(cx - d / 2, cy - d / 2, win.w - cx - d / 2, win.h - cy - d / 2)).toBeGreaterThanOrEqual(1);
        }
        const [a, b] = all;
        if (a && b) expect(Math.hypot(a.cx - b.cx, a.cy - b.cy)).toBeGreaterThan(a.d + 3);
      }
    expect(smallSpots(1, win, 'faces')[0]).toMatchObject({ cx: 114, cy: 64 });
    expect(new Set(smallSpots(5, win, 'faces').map((spot) => spot.cy)).size).toBe(2);
  });
});
