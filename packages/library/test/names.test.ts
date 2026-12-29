import { expect, it } from 'vitest';
import { filmName, nameOfLink } from '../src/index.ts';

it.each([
  ['Some.Show.S01E02.1080p.WEB-DL.x264.mkv', 'Some Show S01E02'],
  ['A_Quiet_Garden_2019_[720p]_[BluRay].mp4', 'A Quiet Garden 2019'],
  ['Mr. Nobody.2009.H.264.mp4', 'Mr. Nobody 2009'],
  ['Holiday in the hills.mov', 'Holiday in the hills'],
  // Nothing would be left of it.
  ['1080p test.mp4', '1080p test'],
  ['HDR.mp4', 'HDR'],
])(
  'a file’s name loses what a release adds, and an episode keeps its number: %s [Q-148] [Q-149] [Q-433]',
  (file, name) => {
    expect(filmName(file)).toBe(name);
  },
);

it('a link is called what its file is, and by its site when that says nothing', () => {
  expect(nameOfLink('https://films.example/a/The.Harbour.2024.1080p.WEB-DL.x264.mp4?key=1')).toBe('The Harbour 2024');
  expect(nameOfLink('https://films.example/a/master.m3u8')).toBe('films.example');
});
