import { describe, expect, it } from 'vitest';
import { languageIn, soundName, soundType } from '../src/index.ts';

const text = (words: string) => [...words].map((letter) => letter.charCodeAt(0));
const file = (...bytes: number[]) => Uint8Array.from([...bytes, ...new Array<number>(64).fill(0)]);
/** What music files start with: titles, and a picture of `size` bytes. */
const titled = (size: number, ...then: number[]) =>
  file(...text('ID3'), 4, 0, 0, 0, 0, size >> 7, size & 127, ...new Array<number>(size).fill(9), ...then);

describe('what kind of sound a file is [Q-274]', () => {
  it.each([
    ['an mp3', file(0xff, 0xfb, 0x90), 'audio/mpeg'],
    ['an mp3 with titles', titled(300, 0xff, 0xfb), 'audio/mpeg'],
    ['an mp3 whose picture is longer than its first piece', file(...text('ID3'), 4, 0, 0, 9, 9, 9, 9), 'audio/mpeg'],
    ['aac', file(0xff, 0xf1, 0x50), 'audio/aac'],
    ['aac with titles', titled(20, 0xff, 0xf9), 'audio/aac'],
    ['m4a', file(0, 0, 0, 32, ...text('ftypM4A ')), 'audio/mp4'],
    ['wav', file(...text('RIFF'), 1, 2, 3, 4, ...text('WAVEfmt ')), 'audio/wav'],
    ['ogg and opus', file(...text('OggS')), 'audio/ogg'],
    ['flac', file(...text('fLaC')), 'audio/flac'],
  ])('knows %s by its first bytes', (_name, bytes, type) => {
    expect(soundType(bytes)).toBe(type);
  });

  it.each([
    ['a page', file(...text('<!doctype html><script>'))],
    ['a drawing with a script in it', file(...text('<svg onload='))],
    ['another film', file(0x1a, 0x45, 0xdf, 0xa3)],
    ['a wave of pictures', file(...text('RIFF'), 1, 2, 3, 4, ...text('AVI LIST'))],
    ['letters that nearly look like sound', file(0xff, 0xfe, 0x3c, 0)],
    ['nothing', new Uint8Array()],
  ])('says no to %s, whatever it’s called', (_name, bytes) => {
    expect(soundType(bytes)).toBeNull();
  });
});

it('is called what its file is, in one short line', () => {
  expect(soundName('Harbour_Lights.Hindi.m4a')).toBe('Harbour Lights Hindi');
  expect(soundName('  a\n name .opus')).toBe('a name');
  expect(soundName('.mp3')).toBe('Sound track');
  expect(soundName(`${'long '.repeat(40)}.flac`).length).toBeLessThanOrEqual(60);
});

it('finds the language in a name, so the next episode has it by itself', () => {
  expect(languageIn('Harbour Lights Hindi')).toBe('hin');
  expect(languageIn('BENGALI dub')).toBe('ben');
  expect(languageIn('français (French)')).toBe('fra');
  expect(languageIn('Harbour Lights')).toBeNull();
  // Not a part of a word.
  expect(languageIn('Thailand')).toBeNull();
});
