import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTube } from '../youtube.js';

test('YouTube links of every shape', () => {
  const id = 'dQw4w9WgXcQ';
  for (const [url, start] of [
    [`https://www.youtube.com/watch?v=${id}`, 0],
    [`https://m.youtube.com/watch?v=${id}&t=90`, 90],
    [`https://youtu.be/${id}?t=1m30s`, 90],
    [`https://youtu.be/${id}?si=abc`, 0],
    [`https://www.youtube.com/shorts/${id}`, 0],
    [`https://www.youtube.com/live/${id}?feature=share`, 0],
    [`https://www.youtube.com/embed/${id}?start=12`, 12],
    [`https://music.youtube.com/watch?v=${id}&list=RD`, 0],
    [`Check this out https://youtu.be/${id} lol`, 0],
    [`https://www.youtube.com/watch?v=${id}#t=1h2m3s`, 3723],
  ]) assert.deepEqual(parseYouTube(url), { id, start }, url);
});

test('not YouTube, or not a video', () => {
  for (const url of ['https://example.com/v.mp4', 'https://www.youtube.com/', 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/@channel', 'no link here', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ']) {
    assert.equal(parseYouTube(url), null, url);
  }
});
