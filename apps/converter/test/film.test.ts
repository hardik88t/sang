import fs from 'node:fs/promises';
import type { Input } from '@sang/film-jobs/converter';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { words } from '../src/run.ts';
import { type Lab, lab, picture, TONE, X264 } from './kit.ts';
import { about, boxes, complaints, frames } from './seen.ts';

let on: Lab;
let mkv: Input;

const CAPTIONS = `1
00:00:01,000 --> 00:00:03,000
Hello — <i>you</i>

2
00:00:08,500 --> 00:00:09,000
Bye
`;
const NO_LINES = `[Script Info]
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize
Style: Default,Arial,20

[Events]
Format: Layer, Start, End, Style, Text
`;
const CHAPTERS = `;FFMETADATA1
[CHAPTER]
TIMEBASE=1/1000
START=0
END=5000
title=The start
[CHAPTER]
TIMEBASE=1/1000
START=5000
END=12000
title=The end
`;

/** The first `size` bytes of a film, or what's `at` some place in it. */
const span = (input: Input, size: number, at = 0) => input.spans.slice(0, 1).map((s) => ({ ...s, size, at }));

beforeAll(async () => {
  on = await lab();
  await fs.writeFile(on.at('en.srt'), CAPTIONS);
  await fs.writeFile(on.at('none.ass'), NO_LINES);
  await fs.writeFile(on.at('chapters.txt'), CHAPTERS);
  mkv = await on.film('film.mkv', [
    ...[...picture(), ...TONE, '-i', on.at('en.srt'), '-i', on.at('none.ass'), '-i', on.at('chapters.txt')],
    ...words('-map 0:v -map 1:a -map 1:a -map 2:s -map 3:s -map_metadata 4 -t 12'),
    ...X264,
    ...words('-c:a:0 ac3 -ac:a:0 6 -c:a:1 aac -c:s:0 srt -c:s:1 ass'),
    ...words('-metadata:s:a:0 language=eng -metadata:s:a:1 language=hin -metadata:s:a:1 title=Dubbed'),
    ...words('-metadata:s:s:0 language=eng -disposition:s:0 default'),
  ]);
});
afterAll(() => on.stop());

describe('looking at a film', () => {
  it('finds its picture, sound, captions and chapters', async () => {
    const { look } = await on.make({ do: 'look', in: mkv });
    expect(look).toMatchObject({
      container: 'matroska,webm',
      picture: { codec: 'h264', width: 640, height: 360, fps: 24, hdr: false, profile5: false },
      audio: [
        { n: 0, codec: 'ac3', channels: 6, language: 'eng' },
        { n: 1, codec: 'aac', language: 'hin', title: 'Dubbed' },
      ],
      captions: [
        { n: 0, codec: 'subrip', language: 'eng', isDefault: true, isText: true },
        { n: 1, isText: true },
      ],
      chapters: [
        { at: 0, title: 'The start' },
        { at: 5, title: 'The end' },
      ],
    });
    expect(look?.seconds).toBeCloseTo(12, 1);
  });

  it('says why it can’t', async () => {
    const sound = await on.film('sound.mp4', words('-f lavfi -i sine -t 3'));
    expect((await on.make({ do: 'look', in: sound })).look?.picture).toBe(null);
    const film = on.make({ do: 'film', in: sound, out: 'films/none', captions: [], partial: false });
    await expect(film).rejects.toMatchObject({ code: 'no_picture' });
  });
});

describe('making an MP4', () => {
  it('keeps every sound track and caption, with its index in front and nothing left over [Q-175]', async () => {
    const captions = [0, 1].map((n) => ({ n, key: `films/a-${n}.vtt` }));
    const far: number[] = [];
    const at = (seconds: number, of: number | null) => far.push(seconds / (of ?? 0));
    const made = await on.make({ do: 'film', in: mkv, out: 'films/a', captions, partial: false }, { at });
    const file = await on.save(made.file, 'a.mp4');
    expect(made.file?.head).toBeGreaterThan(on.settings.chunk);
    expect(boxes(await fs.readFile(file)).slice(0, 2)).toEqual(['ftyp', 'moov']);
    expect((await about(file)).streams.map((s) => [s.codec_name, s.channels, s.tags?.language])).toEqual([
      ['h264', undefined, 'und'],
      ['aac', 6, 'eng'],
      ['aac', 1, 'hin'],
    ]);
    // Every frame can be read: the index points at the right places.
    expect(await complaints(file)).toBe('');
    expect(far.at(-1)).toBeCloseTo(1, 1);

    // The sound an encoder starts with, before the film does, moves neither the picture nor the captions.
    const shown = await frames(file);
    expect(shown.length).toBe(12 * 24);
    expect(shown[0]).toBe(0);
    // The second track has no lines in it, so it isn't there.
    expect(made.captions).toEqual(captions.slice(0, 1));
    const text = Buffer.from(on.bucket.memory.files.get('films/a-0.vtt') ?? []).toString();
    expect(text).toContain('00:01.000 --> 00:03.000\nHello — <i>you</i>');

    // No object is left of the index where it was before.
    const { size = 0, head = 0 } = made.file ?? {};
    const objects = [...on.bucket.memory.files.keys()].filter((k) => k.startsWith('films/a/'));
    expect(objects.length).toBe(1 + Math.ceil((size - head) / on.settings.chunk));
    expect(await on.left()).toEqual([]);
  });

  it('has an index that’s bigger than a part of it, as a film of many hours does [Q-167]', async () => {
    const tiny = await lab({ chunk: 4096 });
    const long = await tiny.film('long.mkv', [...picture('64x64'), ...TONE, ...words('-t 60'), ...X264]);
    const made = await tiny.make({ do: 'film', in: long, out: 'films/long', captions: [], partial: false });
    const file = await tiny.save(made.file, 'long.mp4');
    const top = (await fs.readFile(file)).subarray(0, made.file?.head);
    expect(top.length).toBeGreaterThan(3 * 4096);
    expect(await complaints(file)).toBe('');
    expect((await frames(file)).length).toBe(60 * 24);
    await tiny.stop();
  });

  it('gets by when the storage fails now and then', async () => {
    on.bucket.failing = 3;
    const made = await on.make({ do: 'film', in: mkv, out: 'films/b', captions: [], partial: false });
    expect((await frames(await on.save(made.file, 'b.mp4'))).length).toBe(12 * 24);
  });

  it('tries for long when a part of the film is gone, and never says that it moves', async () => {
    const gone = { size: mkv.size, spans: mkv.spans.map((s) => ({ ...s, base: 'films/nothing' })) };
    const stop = new AbortController();
    let asked = 0;
    let moved = 0;
    on.bucket.before = () => {
      if (++asked === 3) stop.abort(new Error('Enough'));
    };
    const film = on.make(
      { do: 'film', in: gone, out: 'films/c', captions: [], partial: false },
      { signal: stop.signal, moved: () => moved++ },
    );
    await expect(film).rejects.toThrow('Enough');
    on.bucket.before = () => {};
    expect(moved).toBe(0);
    expect(await on.left()).toEqual([]);
  });

  it('makes what it can of half a film: an MKV that ends, and an MP4 with a hole and its index', async () => {
    const { chunk } = on.settings;
    const half = (size: number) => Math.floor(size / chunk / 2) * chunk;
    const started = { size: half(mkv.size), spans: span(mkv, half(mkv.size)) };
    const one = await on.make({ do: 'film', in: started, out: 'films/d', captions: [], partial: true });
    expect(one.seconds).toBeGreaterThan(4);
    expect(one.seconds).toBeLessThan(8);

    const mp4 = await on.film('late.mp4', [...picture(), ...TONE, '-t', '12', ...X264, '-c:a', 'aac']);
    const bytes = await fs.readFile(on.at('late.mp4'));
    const index = bytes.lastIndexOf('moov') - 4;
    await fs.writeFile(on.at('tail'), bytes.subarray(index));
    const tail = await on.put('tail');
    const holed = { size: mp4.size, spans: [...span(mp4, half(mp4.size)), ...span(tail, tail.size, index)] };
    const two = await on.make({ do: 'film', in: holed, out: 'films/e', captions: [], partial: true });
    expect(two.seconds).toBeGreaterThan(4);
    expect(two.seconds).toBeLessThan(8);
    expect((await frames(await on.save(two.file, 'e.mp4'))).length).toBeGreaterThan(90);
  });

  it('plays HEVC on Apple devices too, which want it named their way', async () => {
    const hevc = await on.film('hevc.mkv', [
      ...picture(),
      ...words('-t 1 -c:v libx265 -preset ultrafast -x265-params log-level=none'),
    ]);
    const made = await on.make({ do: 'film', in: hevc, out: 'films/h', captions: [], partial: false });
    expect((await about(await on.save(made.file, 'h.mp4'))).streams[0]?.codec_tag_string).toBe('hvc1');
  });
});

describe('the rest of a film', () => {
  it('its captions alone, and a poster', async () => {
    const captions = [{ n: 0, key: 'films/only.vtt' }];
    expect((await on.make({ do: 'captions', in: mkv, captions })).captions).toEqual(captions);
    expect((await on.make({ do: 'poster', in: mkv, key: 'films/poster.jpg', at: 6 })).poster).toBe('films/poster.jpg');
    expect([...(on.bucket.memory.files.get('films/poster.jpg') ?? [])].slice(0, 3)).toEqual([0xff, 0xd8, 0xff]);
  });

  it('a poster in plain colours of a film in HDR', async () => {
    const hdr = await on.film('hdr.mkv', [
      ...picture(),
      ...words('-t 3 -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le'),
      ...words('-x265-params log-level=none:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc'),
      ...words('-color_primaries bt2020 -color_trc smpte2084 -colorspace bt2020nc'),
    ]);
    expect((await on.make({ do: 'look', in: hdr })).look?.picture).toMatchObject({ hdr: true, codec: 'hevc' });
    expect((await on.make({ do: 'poster', in: hdr, key: 'films/hdr.jpg', at: 1 })).poster).toBe('films/hdr.jpg');
  });
});

describe('a stream', () => {
  it('joins its picture with the sound that came apart, in time with it', async () => {
    const mpegts = (start: number) => words(`-output_ts_offset ${start} -f mpegts`);
    const video = await on.film('v.ts', [...picture(), '-t', '8', ...X264, ...mpegts(100)]);
    const audio = await on.film('a.ts', [...TONE, ...words('-t 7 -c:a aac'), ...mpegts(100.4)]);
    const sound = [{ files: [audio], language: 'eng', title: 'Main' }];
    const made = await on.make({ do: 'stream', picture: [video], sound, out: 'films/s' });
    expect(made.look).toMatchObject({ picture: { codec: 'h264' }, audio: [{ codec: 'aac', language: 'eng' }] });
    const file = await on.save(made.file, 's.mp4');
    const [first, second] = (await about(file)).streams.map((s) => Number(s.start_time));
    expect((second ?? 0) - (first ?? 0)).toBeCloseTo(0.4, 1);
    expect((await frames(file)).length).toBe(8 * 24);
  });

  it('has sound of its own, which another takes the place of, and stays in time with that', async () => {
    const mpegts = words('-output_ts_offset 100 -f mpegts');
    const both = await on.film('both.ts', [
      ...['-itsoffset', '0.4', ...picture(), ...TONE, '-t', '3', ...X264, '-c:a', 'aac', ...mpegts],
    ]);
    const other = await on.film('other.ts', [...TONE, ...words('-t 3 -c:a aac'), ...mpegts]);
    const sound = [{ files: [other], language: 'eng', title: null }];
    const made = await on.make({ do: 'stream', picture: [both], sound, out: 'films/o' });
    const { streams } = await about(await on.save(made.file, 'o.mp4'));
    expect(Number(streams[0]?.start_time) - Number(streams[1]?.start_time)).toBeCloseTo(0.4, 1);
  });

  it('that starts anew partway is one film', async () => {
    const mp4 = words('-c:a aac -movflags frag_keyframe+empty_moov+default_base_moof');
    const files = [];
    for (const seconds of [3, 4])
      files.push(await on.film(`${seconds}.mp4`, [...picture(), ...TONE, '-t', String(seconds), ...X264, ...mp4]));
    const made = await on.make({ do: 'stream', picture: files, sound: [], out: 'films/t' });
    expect(made.seconds).toBeCloseTo(7, 0);
    expect((await frames(await on.save(made.file, 't.mp4'))).length).toBe(7 * 24);
  });
});
