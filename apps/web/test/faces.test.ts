import { expect, it } from 'vitest';
import { draw } from '../src/ui/avatars/draw.ts';

it('a name has one picture, the same on every device and with no server asked [Q-435]', () => {
  for (const kind of ['face', 'room'] as const) {
    expect(draw(kind, 'asha')).toMatch(/^data:image\/svg\+xml/);
    expect(draw(kind, 'asha')).toBe(draw(kind, 'asha'));
    expect(draw(kind, 'asha')).not.toBe(draw(kind, 'mira'));
  }
  expect(draw('face', 'asha')).not.toBe(draw('room', 'asha'));
});
