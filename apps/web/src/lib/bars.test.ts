import { test, expect } from 'vitest';
import { barsAround } from './bars';

test('the blank bars beside a fitted video', () => {
  expect(barsAround({ w: 1600, h: 900 }, { w: 640, h: 480 })).toEqual({ side: 200, top: 0 });
  expect(barsAround({ w: 1600, h: 900 }, { w: 2000, h: 800 })).toEqual({ side: 0, top: 130 });
  expect(barsAround({ w: 1600, h: 900 }, { w: 1920, h: 1080 })).toEqual({ side: 0, top: 0 });
  expect(barsAround({ w: 1604, h: 900 }, { w: 1920, h: 1080 })).toEqual({ side: 0, top: 0 });
  expect(barsAround({ w: 1600, h: 900 }, { w: 0, h: 0 })).toEqual({ side: 0, top: 0 });
});
