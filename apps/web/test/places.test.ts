import { expect, it } from 'vitest';
import { placeOf } from '../src/shell/places.ts';

it('every page belongs to a place, so one is always lit', () => {
  const where = {
    '/': 'home',
    '/rooms/x': 'rooms',
    '/r/x': 'rooms',
    '/library': 'library',
    '/playlist/x': 'library',
    '/video/x': 'library',
    '/you/settings': 'you',
    '/admin/storage': 'you',
  };
  for (const [path, place] of Object.entries(where)) expect(placeOf(path), path).toBe(place);
  expect(placeOf('/nowhere')).toBe(null);
});
