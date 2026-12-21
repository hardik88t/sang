import { describe, it, expect } from 'vitest';
import {
  avatarDataUri,
  avatarSvg,
  EMOJI_FX,
  epLabel,
  formatClock,
  MeSchema,
  oneEmoji,
  parseItem,
  roomAvatarDataUri,
  roomAvatarSvg,
} from '../index.js';

describe('@sang/core', () => {
  it('parses series/episodes and movie titles cleanly', () => {
    const ep = parseItem('Planet.Tour.S01E02.1080p.WEB-DL.x264.mp4');
    expect(ep.show).toBe('Planet Tour');
    expect(ep.season).toBe(1);
    expect(ep.episode).toBe(2);
    expect(epLabel(ep.season, ep.episode)).toBe('S01E02');

    const film = parseItem('Sintel.2010.1080p.HEVC.mkv');
    expect(film.show).toBeNull();
    expect(film.title).toBe('Sintel 2010');
  });

  it('formats playback timestamps accurately', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(328)).toBe('5:28');
    expect(formatClock(3665)).toBe('1:01:05');
  });

  it('generates deterministic offline SVG avatars for users and rooms', () => {
    const a1 = avatarSvg('Asha');
    const a2 = avatarSvg('asha ');
    const b = avatarSvg('Ravi');
    expect(a1).toBe(a2);
    expect(a1).not.toBe(b);
    expect(a1.startsWith('<svg ')).toBe(true);
    expect(avatarDataUri('Asha').startsWith('data:image/svg+xml')).toBe(true);

    const r1 = roomAvatarSvg('Movie night');
    const r2 = roomAvatarSvg('movie night ');
    const r3 = roomAvatarSvg('Weekend Show');
    expect(r1).toBe(r2);
    expect(r1).not.toBe(r3);
    expect(r1.startsWith('<svg ')).toBe(true);
    expect(roomAvatarDataUri('Movie night').startsWith('data:image/svg+xml')).toBe(true);
  });

  it('validates single emojis and special FX mapping', () => {
    expect(oneEmoji('❤️')).toBe('❤️');
    expect(oneEmoji('hello')).toBeNull();
    expect(EMOJI_FX['❤️']).toBe('heart');
    expect(EMOJI_FX['😘']).toBe('kiss');
  });

  it('parses /api/me responses safely', () => {
    const me = MeSchema.parse({ hosted: true, accountOnly: true, user: { name: 'owner', admin: true } });
    expect(me.user?.admin).toBe(true);
  });
});
