import { describe, expect, it } from 'vitest';
import { isMoment, pieces, typingText, videoLink } from './text.ts';

describe('a message', () => {
  it('finds the moments in it', () => {
    expect(pieces('at 1:23 and 1:02:03!')).toEqual([
      { from: 0, text: 'at ' },
      { from: 3, text: '1:23', seconds: 83 },
      { from: 7, text: ' and ' },
      { from: 12, text: '1:02:03', seconds: 3_723 },
      { from: 19, text: '!' },
    ]);
    expect(pieces('0:42')).toEqual([{ from: 0, text: '0:42', seconds: 42 }]);
  });

  it('leaves what only looks like one alone', () => {
    for (const text of ['1:75', '1:70:10', '12:3', 'score 2-1', '123:45'])
      expect(
        pieces(text).some((p) => p.seconds !== undefined),
        text,
      ).toBe(false);
    expect(pieces('90:30')).toEqual([{ from: 0, text: '90:30', seconds: 5_430 }]);
  });

  it('knows a link Sang can play', () => {
    const yes = [
      'see https://youtu.be/abc',
      'https://www.youtube.com/watch?v=x&t=1',
      'https://drive.google.com/file/d/1/view',
      'https://example.com/a.mp4?x=1',
      'https://example.com/live/a.M3U8',
    ];
    const no = [
      'hello',
      'https://example.com/',
      'https://example.com/?next=youtube.com',
      'https://notyoutube.com/watch',
      'ftp://example.com/a.mp4',
      'https://[',
    ];
    expect(yes.map((t) => videoLink(t) !== null)).toEqual(yes.map(() => true));
    expect(no.map(videoLink)).toEqual(no.map(() => null));
  });

  it('"." is this moment, ".5" is not', () => {
    expect(['.', '. look', '.5', '..', 'a .'].map(isMoment)).toEqual([true, true, false, false, false]);
  });

  it('says who is typing', () => {
    expect([[], ['A'], ['A', 'B'], ['A', 'B', 'C']].map(typingText)).toEqual([
      '',
      'A is typing…',
      'A and B are typing…',
      'Several people are typing…',
    ]);
  });
});
