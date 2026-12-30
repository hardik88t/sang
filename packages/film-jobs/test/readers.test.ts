import { describe, expect, it } from 'vitest';
import { countOf, evenly, keysOf, slices } from '../src/file.ts';
import { bestOf, piecesOf, undress } from '../src/hls.ts';
import { indexAfter, sniff } from '../src/sniff.ts';
import { sure } from '../src/sure.ts';

const text = (s: string) => new TextEncoder().encode(s.padEnd(600, ' '));

describe('what a file is', () => {
  it.each([
    ['mp4', [0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]],
    ['mkv', [0x1a, 0x45, 0xdf, 0xa3]],
    ['zip', [0x50, 0x4b, 3, 4]],
    ['flv', [0x46, 0x4c, 0x56, 1]],
    ['mpeg', [0, 0, 1, 0xba]],
    ['wmv', [0x30, 0x26, 0xb2, 0x75]],
  ] as const)('%s, by its first bytes', (format, first) => {
    const bytes = new Uint8Array(600);
    bytes.set(first);
    expect(sniff(bytes)).toBe(format);
  });

  it('knows a stream, a sign-in page, and two kinds of TS', () => {
    expect(sniff(text('#EXTM3U\n#EXT-X-VERSION:3'))).toBe('hls');
    expect(sniff(text('\n  <!DOCTYPE html><html>'))).toBe('page');
    const ts = new Uint8Array(600);
    ts[0] = ts[188] = 0x47;
    expect(sniff(ts)).toBe('ts');
    const disc = new Uint8Array(600);
    disc[4] = disc[196] = 0x47;
    expect(sniff(disc)).toBe('ts');
    expect(sniff(text('hello'))).toBe(null);
  });

  it('finds an MP4’s index behind the picture, also when that’s over 4 GB', () => {
    const bytes = new Uint8Array(100);
    const view = new DataView(bytes.buffer);
    const name = (at: number, s: string) => bytes.set(new TextEncoder().encode(s), at);
    view.setUint32(0, 24);
    name(4, 'ftyp');
    view.setUint32(24, 1);
    name(28, 'mdat');
    view.setBigUint64(32, 5_000_000_000n);
    expect(indexAfter(bytes)).toBe(5_000_000_024);
    name(28, 'moov');
    expect(indexAfter(bytes)).toBe(0);
  });
});

describe('a film in a row of objects', () => {
  it('says which objects hold a stretch of it, when the first is another size', () => {
    const file = { base: 'f', size: 100, head: 30, chunk: 20 };
    expect(countOf(file)).toBe(5);
    expect(keysOf(file).at(-1)).toBe('f/00004');
    expect(slices(file, 25, 55)).toEqual([
      { key: 'f/00000', offset: 25, length: 5 },
      { key: 'f/00001', offset: 0, length: 20 },
      { key: 'f/00002', offset: 0, length: 6 },
    ]);
    expect(slices(file, 99, 99)).toEqual([{ key: 'f/00004', offset: 9, length: 1 }]);
    expect(countOf(evenly('f', 40, 20))).toBe(2);
    expect(countOf(evenly('f', 0, 20))).toBe(1);
  });

  it('or is one object by itself', () => {
    const file = { base: 'f/film.mp4', size: 100, head: 100, chunk: 100, one: true as const };
    expect([countOf(file), keysOf(file)]).toEqual([1, ['f/film.mp4']]);
    expect(slices(file, 25, 99)).toEqual([{ key: 'f/film.mp4', offset: 25, length: 75 }]);
    expect(slices(file, 0, -1)).toEqual([]);
  });
});

describe('a stream', () => {
  const at = 'https://site.test/a/list.m3u8?key=1';
  it('comes in its best size that plays, with the sound that belongs to it', () => {
    const best = bestOf(
      `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="hi",NAME="English, original",LANGUAGE="en",DEFAULT=YES,URI="en.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="lo",NAME="Low",URI="lo.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=1280x720,CODECS="avc1.64001f,mp4a.40.2",AUDIO="lo"
720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="hi"
/b/1080.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=9000000,RESOLUTION=3840x2160,CODECS="dvh1.05.06,ec-3",AUDIO="hi"
dv.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=90000,CODECS="mp4a.40.2"
sound-only.m3u8`,
      at,
    );
    expect(best).toEqual({
      picture: 'https://site.test/b/1080.m3u8',
      height: 1080,
      sound: [{ url: 'https://site.test/a/en.m3u8', language: 'en', title: 'English, original' }],
    });
  });

  it('is one row of pieces, with keys, parts of files, and its start once', () => {
    const [run, ...more] = piecesOf(
      `#EXTM3U
#EXT-X-MEDIA-SEQUENCE:7
#EXT-X-MAP:URI="init.mp4"
#EXT-X-KEY:METHOD=AES-128,URI="key"
#EXTINF:4.5,
#EXT-X-BYTERANGE:100@50
all.m4s
#EXTINF:4,
#EXT-X-BYTERANGE:80
all.m4s
#EXT-X-MAP:URI="init.mp4"
#EXT-X-KEY:METHOD=NONE
#EXTINF:3,
last.m4s
#EXT-X-ENDLIST`,
      at,
    );
    expect(more).toEqual([]);
    expect(sure(sure(run).head).url).toBe('https://site.test/a/init.mp4');
    expect(sure(run).pieces).toEqual([
      {
        url: 'https://site.test/a/all.m4s',
        range: { from: 50, size: 100 },
        key: { url: 'https://site.test/a/key', iv: '7'.padStart(32, '0') },
        seconds: 4.5,
      },
      {
        url: 'https://site.test/a/all.m4s',
        range: { from: 150, size: 80 },
        key: { url: 'https://site.test/a/key', iv: '8'.padStart(32, '0') },
        seconds: 4,
      },
      { url: 'https://site.test/a/last.m4s', range: null, key: null, seconds: 3 },
    ]);
  });

  it.each([
    ['stream_live', '#EXTM3U\n#EXTINF:4,\na.ts'],
    [
      'stream_locked',
      '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://x",KEYFORMAT="com.apple.streamingkeydelivery"\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST',
    ],
    ['stream_holes', '#EXTM3U\n#EXT-X-ENDLIST'],
    ['not_video', 'hello'],
  ])('is refused with %s', (code, list) => {
    expect(() => piecesOf(list, at)).toThrow(expect.objectContaining({ code }) as Error);
  });

  it('takes off the picture some sites hide a piece in', () => {
    const bytes = new Uint8Array(2000).fill(1);
    for (let i = 70; i < 2000; i += 188) bytes[i] = 0x47;
    expect(undress(bytes).length).toBe(1930);
  });
});
