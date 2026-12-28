import { describe, expect, it } from 'vitest';
import { linkIn } from '../playLink';
import { mayPullToReload } from '../reload';

describe('pull to reload', () => {
  it('stays where loading again loses nothing', () => {
    for (const p of ['/', '/library', '/saved', '/settings', '/admin', '/rooms', '/rooms/us-two-abc', '/playlist/films', '/video/abc123', '/video/k~eXQ6YWJj']) expect(mayPullToReload(p, false)).toBe(true);
  });
  it('is off in a room, the solo player and sign-in, and while a room plays in the mini player', () => {
    for (const p of ['/r/us-two-abc', '/solo', '/login', '/invite/abc']) expect(mayPullToReload(p, false)).toBe(false);
    expect(mayPullToReload('/', true)).toBe(false);
  });
});

it('finds the link in pasted text', () => {
  expect(linkIn('look: https://example.com/a.mp4 now')).toBe('https://example.com/a.mp4');
  expect(linkIn('no link here')).toBeNull();
});
