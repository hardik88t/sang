import { describe, it, expect } from 'vitest';
import type { MovieItem } from '@sang/core';
import { downloadJobFor, sizeOf } from '../downloads';

const film = (over: Partial<MovieItem>): MovieItem => ({ path: 'Movies/a.mp4', name: 'a', playable: true, ...over });

describe('download jobs', () => {
  it('downloads PC films and playable Drive films by their room key', () => {
    expect(downloadJobFor(film({ size: 10, duration: 60 }), 'A')).toEqual({ movie: 'Movies/a.mp4', title: 'A', duration: 60, size: 10 });
    expect(downloadJobFor(film({ path: 'drive:abcdefghijklmnopqrstuv', drive: true }))?.movie).toBe('drive:abcdefghijklmnopqrstuv');
  });

  it('uses the converted copy of a film that needs converting, and nothing without one', () => {
    expect(downloadJobFor(film({ path: 'Movies/b.mkv', playable: false, size: 99, convertedTo: 'Sang/b.mp4' }))).toEqual({ movie: 'Sang/b.mp4', title: 'a' });
    expect(downloadJobFor(film({ path: 'Movies/b.mkv', playable: false }))).toBeNull();
  });

  it('never offers YouTube, links, live streams or Drive videos a room remuxes', () => {
    expect(downloadJobFor(film({ path: 'yt:xyz', yt: true }))).toBeNull();
    expect(downloadJobFor(film({ path: 'url:https://x.test/v.mp4', link: 'https://x.test/v.mp4' }))).toBeNull();
    expect(downloadJobFor(film({ path: 'live/stream.m3u8' }))).toBeNull();
    expect(downloadJobFor(film({ path: 'drive:abcdefghijklmnopqrstuv', drive: true, playable: false }))).toBeNull();
  });

  it('adds up sizes for Download all', () => {
    expect(sizeOf([{ movie: 'a', title: 'a', size: 5 }, { movie: 'b', title: 'b', size: 7 }])).toEqual({ bytes: 12, known: true });
    expect(sizeOf([{ movie: 'a', title: 'a' }]).known).toBe(false);
  });
});
