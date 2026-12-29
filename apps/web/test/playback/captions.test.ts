import { describe, expect, it } from 'vitest';
import { type CaptionState, createCaptions } from '../../src/features/playback/player/captions/captions.ts';
import { createCueFinder, readCaptions } from '../../src/features/playback/player/captions/read.ts';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('reading caption files', () => {
  it('.srt, with tags, commas and Windows line ends', () => {
    expect(
      readCaptions(
        bytes(
          '\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i> there\r\n- General\r\n\r\n2\r\n00:01:00,000 --> 00:01:02,040\r\nBye &amp; thanks\r\n',
        ),
      ),
    ).toEqual([
      { from: 1.5, to: 3, text: 'Hello there\n- General' },
      { from: 60, to: 62.04, text: 'Bye & thanks' },
    ]);
  });
  it('.srt with no empty lines between captions', () => {
    expect(
      readCaptions('1\n00:00:01,000 --> 00:00:02,000\nOne\n2\n00:00:02,000 --> 00:00:03,000\nTwo\n').map((c) => c.text),
    ).toEqual(['One', 'Two']);
  });
  it('.vtt with notes, names, settings and short times', () => {
    const vtt =
      'WEBVTT - made by hand\n\nNOTE this isn’t shown\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.000 --> 00:02.500 line:0 align:start\n<v Asha>Look &lt;there&gt;</v>\n\n01:00:00.000 --> 01:00:01.000\n<00:00:01.000>Late';
    expect(readCaptions(vtt)).toEqual([
      { from: 1, to: 2.5, text: 'Look <there>' },
      { from: 3600, to: 3601, text: 'Late' },
    ]);
  });
  it('.ass: the words, not the styling or the drawings', () => {
    const ass =
      '[Script Info]\nTitle: x\n\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:05.10,0:00:06.00,Main,{\\an8}Wait, what?\\NNo.\nDialogue: 0,0:00:01.00,0:00:02.00,Main,{\\p1}m 0 0 l 10 10\nComment: 0,0:00:01.00,0:00:02.00,Main,Hidden\n';
    expect(readCaptions(ass)).toEqual([{ from: 5.1, to: 6, text: 'Wait, what?\nNo.' }]);
  });
  it('old encodings', () => {
    const latin = new Uint8Array([...bytes('1\n00:00:01,000 --> 00:00:02,000\nCaf'), 0xe9]);
    expect(readCaptions(latin)[0]?.text).toBe('Café');
    const wide = '1\n00:00:01,000 --> 00:00:02,000\nनमस्ते';
    const utf16 = new Uint8Array(2 + wide.length * 2);
    utf16.set([0xff, 0xfe]);
    [...wide].forEach((c, i) => {
      utf16[2 + i * 2] = c.charCodeAt(0) & 255;
      utf16[3 + i * 2] = c.charCodeAt(0) >> 8;
    });
    expect(readCaptions(utf16)[0]?.text).toBe('नमस्ते');
  });
  it('something else entirely', () => {
    expect(readCaptions('<html><body>Not found</body></html>')).toEqual([]);
    expect(readCaptions('')).toEqual([]);
    expect(readCaptions('00:00:05,000 --> 00:00:01,000\nBackwards')).toEqual([]);
  });
});

describe('what’s said at a moment', () => {
  const f = createCueFinder([
    { from: 1, to: 10, text: 'sign' },
    { from: 2, to: 3, text: 'a' },
    { from: 4, to: 5, text: 'b' },
  ]);
  it('shows all that overlap, and knows when that changes', () => {
    expect([0, 1, 2.5, 3, 4.2, 9.9, 10].map((t) => f.at(t))).toEqual([
      [],
      ['sign'],
      ['sign', 'a'],
      ['sign'],
      ['sign', 'b'],
      ['sign'],
      [],
    ]);
    expect([0, 1, 2.5, 3, 4.2, 9.9, 10].map((t) => f.next(t))).toEqual([1, 2, 3, 4, 5, 10, Infinity]);
  });
});

describe('choosing captions', () => {
  function setup(files: Record<string, string> = {}) {
    const states: CaptionState[] = [];
    const failed: string[] = [];
    const yt: Array<string | null> = [];
    const app: Array<[number | null, number]> = [];
    const c = createCaptions({
      changed: (s) => states.push(s),
      failed: (l) => failed.push(l),
      youtube: (l) => yt.push(l),
      app: (track, delay) => app.push([track, delay]),
      load: async (url) => {
        if (!(url in files)) throw new Error('404');
        return bytes(files[url] ?? '');
      },
    });
    return { c, states, failed, yt, app };
  }
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nHi\n';

  it('loads a film’s file when it’s picked, and moves it by the delay', async () => {
    const { c } = setup({ '/en.srt': srt });
    c.reset([{ label: 'English', url: '/en.srt', language: 'en' }]);
    await c.pick('file-0');
    expect(c.tick(0)).toBe(1);
    expect(c.tick(1.2)).toBe(2);
    expect(c.state().lines).toEqual(['Hi']);
    c.setDelay(0.5);
    expect(c.tick(1.2)).toBe(1.5);
    expect(c.state().lines).toEqual([]);
  });
  it('says when one can’t be read, and turns it off', async () => {
    const { c, failed } = setup({ '/bad': '<html>' });
    c.reset([
      { label: 'Gone', url: '/gone' },
      { label: 'Bad', url: '/bad' },
    ]);
    await c.pick('file-0');
    await c.pick('file-1');
    expect(failed).toEqual(['Gone', 'Bad']);
    expect(c.state()).toMatchObject({ on: null, loading: false });
  });
  it('a slow file that’s no longer wanted changes nothing', async () => {
    const { c } = setup({ '/en.srt': srt });
    c.reset([{ label: 'English', url: '/en.srt' }]);
    const slow = c.pick('file-0');
    c.addOwn('mine.srt', bytes(srt.replace('Hi', 'Mine')));
    await slow;
    c.tick(1.5);
    expect(c.state().lines).toEqual(['Mine']);
  });
  it('lets YouTube draw its own', async () => {
    const { c, yt } = setup();
    c.reset([]);
    c.found('yt', [{ label: 'Hindi', language: 'hi' }]);
    await c.pick('yt-hi');
    await c.pick(null);
    expect(yt).toEqual([null, 'hi', null]);
  });
  it('shows words the app reads from the film’s file, ahead of their time and in any order', async () => {
    const { c, app } = setup();
    c.reset([]);
    c.found('app', [{ label: 'Hindi', language: 'hi', app: 2 }]);
    await c.pick('app-2');
    c.setDelay(1);
    expect(app.slice(1)).toEqual([
      [2, 0],
      [2, 1],
    ]);
    c.setDelay(0);
    c.heard({ track: 2, from: 10, to: 12, text: '<i>Later</i>' });
    c.heard({ track: 2, from: 1, text: 'Until the next' });
    c.heard({ track: 2, from: 4, to: 5, text: 'Then' });
    c.heard({ track: 2, from: 4, to: 5, text: 'Then' }); // again, after a jump back
    c.heard({ track: 1, from: 1, to: 9, text: 'Another track' });
    const seen = [0, 1.5, 3.9, 4.5, 6, 11].map((at) => {
      c.tick(at);
      return c.state().lines;
    });
    expect(seen).toEqual([[], ['Until the next'], ['Until the next'], ['Then'], [], ['Later']]);
  });
  it('refuses a file that holds no captions', () => {
    expect(setup().c.addOwn('photo.jpg', new Uint8Array([1, 2, 3, 255]))).toBe(false);
  });
});
