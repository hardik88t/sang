import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidy, parseItem, clock, epLabel, folderOf } from '../public/names.js';

test('film names lose their release clutter', () => {
  assert.equal(tidy('Some.Film.2010.1080p.WEB-DL.x264-site.is'), 'Some Film 2010');
  assert.equal(parseItem({ path: 'Some.Film.2010.1080p.mkv' }).title, 'Some Film (2010)');
});

test('episodes are read from their names', () => {
  const it = parseItem({ path: 'Planet Tour/Planet.Tour.S01E03.Earth.720p.mp4' });
  assert.deepEqual(it, { show: 'Planet Tour', season: 1, episode: 3, title: 'Earth' });
  assert.equal(epLabel(it), 'S01E03');
  assert.equal(folderOf('Planet Tour/x.mp4'), 'Planet Tour');
});

test('durations read like a video site’s', () => {
  assert.equal(clock(65), '1:05');
  assert.equal(clock(3725), '1:02:05');
  assert.equal(clock(NaN), '0:00');
});
