import { describe, expect, it } from 'vitest';
import {
  allLinks,
  byPath,
  nameOfLink,
  pageOf,
  placeBetween,
  placesAfter,
  readLink,
  thumbOf,
  tidy,
} from '../src/index.ts';

const DRIVE = '1UC3XK-7QpazzwKdSIh-a8SYsh49X-YQH';
const YT = 'dQw4w9WgXcQ';
const drive = { is: 'film', kind: 'drive', ref: DRIVE };
const youTube = { is: 'film', kind: 'youtube', ref: YT };

describe('what a link is', () => {
  it.each([
    [`https://drive.google.com/file/d/${DRIVE}/view?usp=sharing`],
    [`https://drive.google.com/file/d/${DRIVE}`],
    [`https://drive.google.com/file/u/1/d/${DRIVE}/preview`],
    [`https://drive.google.com/open?id=${DRIVE}`],
    [`https://drive.google.com/uc?id=${DRIVE}&export=download`],
    [`https://docs.google.com/file/d/${DRIVE}/edit`],
    [`https://drive.usercontent.google.com/download?id=${DRIVE}`],
    [`Watch this: https://drive.google.com/file/d/${DRIVE}/view?usp=sharing tonight`],
  ])('a Drive file: %s [Q-151]', (link) => expect(readLink(link)).toEqual(drive));

  it.each([
    [`https://drive.google.com/drive/folders/${DRIVE}?usp=sharing`],
    [`https://drive.google.com/drive/u/0/folders/${DRIVE}`],
    [`https://drive.google.com/embeddedfolderview?id=${DRIVE}#list`],
  ])('a Drive folder: %s [Q-482]', (link) =>
    expect(readLink(link)).toEqual({ is: 'source', kind: 'drive_folder', ref: DRIVE }),
  );

  it.each([
    [`https://www.youtube.com/watch?v=${YT}`, 0],
    [`https://m.youtube.com/watch?v=${YT}&t=90`, 90],
    [`https://youtu.be/${YT}?t=1m30s`, 90],
    [`https://youtu.be/${YT}?si=abc`, 0],
    [`https://www.youtube.com/shorts/${YT}`, 0],
    [`https://www.youtube.com/live/${YT}?feature=share`, 0],
    [`https://www.youtube.com/embed/${YT}?start=12`, 12],
    [`https://www.youtube-nocookie.com/embed/${YT}`, 0],
    [`https://music.youtube.com/watch?v=${YT}&list=RD`, 0],
    [`Check this out https://youtu.be/${YT} lol`, 0],
    [`https://www.youtube.com/watch?v=${YT}#t=1h2m3s`, 3723],
  ])('a YouTube video: %s [Q-153]', (link, from) =>
    expect(readLink(link)).toEqual(from ? { ...youTube, from } : youTube),
  );

  it('a YouTube playlist, but a video’s link that names one is the video [Q-195]', () => {
    expect(readLink('https://www.youtube.com/playlist?list=PLabc-123')).toEqual({
      is: 'source',
      kind: 'youtube_playlist',
      ref: 'PLabc-123',
    });
    expect(readLink(`https://www.youtube.com/watch?v=${YT}&list=PLabc-123`)).toEqual({ ...youTube, list: 'PLabc-123' });
    // A mix is made up for whoever looks, and Watch later is only its owner's.
    for (const list of ['RDabcdefghijk', 'WL']) {
      expect(readLink(`https://www.youtube.com/watch?v=${YT}&list=${list}`)).toEqual(youTube);
      expect(readLink(`https://www.youtube.com/playlist?list=${list}`)).toMatchObject({ kind: 'link' });
    }
  });

  it('a zip, and anything else is a plain link [Q-152, Q-154, Q-259]', () => {
    expect(readLink('https://example.com/a/Show.ZIP?k=1')).toEqual({
      is: 'source',
      kind: 'zip',
      ref: 'https://example.com/a/Show.ZIP?k=1',
    });
    for (const link of [
      'https://example.com/v.mp4',
      'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
      `https://example.com/file/d/${DRIVE}/view`,
      'https://drive.google.com/file/d/short/view',
      'https://www.youtube.com/@channel',
    ])
      expect(readLink(link)).toEqual({ is: 'film', kind: 'link', ref: link });
  });

  it('nothing, without a web link', () => {
    for (const text of ['no link here', '', 'ftp://example.com/a.mp4', 'https://', 'javascript:alert(1)'])
      expect(readLink(text)).toBeNull();
    expect(readLink(`https://example.com/${'a'.repeat(2100)}`)).toBeNull();
  });

  it('many in one text, each once', () => {
    expect(allLinks('1. https://a.example/x.mp4\n2. https://b.example/y.mkv, https://a.example/x.mp4')).toEqual([
      'https://a.example/x.mp4',
      'https://b.example/y.mkv',
    ]);
  });

  it('has a page and a picture, where its site has one', () => {
    expect(pageOf('drive', DRIVE)).toBe(`https://drive.google.com/file/d/${DRIVE}/view`);
    expect(pageOf('youtube', YT)).toBe(`https://www.youtube.com/watch?v=${YT}`);
    expect(pageOf('zip', 'x/1')).toBeNull();
    expect(thumbOf('youtube', YT)).toContain(YT);
    expect(thumbOf('link', 'https://example.com/v.mp4')).toBeNull();
  });
});

describe('names', () => {
  it('fit on a line', () => {
    expect(tidy('  a\n\tb\u0000  c ', 100)).toBe('a b c');
    expect(tidy('abc def', 4)).toBe('abc');
  });

  it('of a link come from its file, else its site', () => {
    expect(nameOfLink('https://example.com/films/My.Holiday%20Film_2.mkv?x=1')).toBe('My Holiday Film 2');
    expect(nameOfLink('https://example.com/live/index.m3u8')).toBe('example.com');
    expect(nameOfLink('https://example.com/')).toBe('example.com');
    expect(nameOfLink('https://example.com/%E0%A4%A.mp4')).toBe('%E0%A4%A');
    expect(nameOfLink('nothing')).toBe('Video link');
  });

  it('put episode 2 before 10, and a folder’s own videos first', () => {
    const paths = ['Season 10/1.mkv', 'Season 2/Episode 10.mkv', 'Season 2/Episode 2.mkv', 'z.mkv', 'a.mkv'];
    expect([...paths].sort(byPath)).toEqual([
      'a.mkv',
      'z.mkv',
      'Season 2/Episode 2.mkv',
      'Season 2/Episode 10.mkv',
      'Season 10/1.mkv',
    ]);
  });
});

describe('places in a playlist', () => {
  it('leave room between them, until there’s none', () => {
    expect(placesAfter(null, 3)).toEqual([1024, 2048, 3072]);
    expect(placesAfter(3072, 1)).toEqual([4096]);
    expect(placeBetween(null, null)).toBe(1024);
    expect(placeBetween(null, 1024)).toBe(0);
    expect(placeBetween(2048, null)).toBe(3072);
    expect(placeBetween(1024, 2048)).toBe(1536);
    let [low, moves] = [1024, 0];
    for (let next = placeBetween(low, 2048); next !== null; next = placeBetween(low, 2048)) {
      low = next;
      moves++;
    }
    expect(moves).toBeGreaterThan(25);
  });
});
