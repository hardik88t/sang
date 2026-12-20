import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDrive } from '../drive.js';

const ID = '1UC3XK-7QpazzwKdSIh-a8SYsh49X-YQH';

test('Google Drive links of every shape', () => {
  for (const link of [
    `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
    `https://drive.google.com/file/d/${ID}/view?usp=drive_link`,
    `https://drive.google.com/file/d/${ID}`,
    `https://drive.google.com/file/u/1/d/${ID}/preview`,
    `https://drive.google.com/open?id=${ID}`,
    `https://drive.google.com/uc?id=${ID}&export=download`,
    `https://docs.google.com/file/d/${ID}/edit`,
    `https://drive.usercontent.google.com/download?id=${ID}`,
    `Watch this: https://drive.google.com/file/d/${ID}/view?usp=sharing tonight`,
  ]) assert.deepEqual(parseDrive(link), { id: ID }, link);
});

test('not a Drive file link', () => {
  for (const text of [
    'https://drive.google.com/drive/folders',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://example.com/file/d/1UC3XK-7QpazzwKdSIh-a8SYsh49X-YQH/view',
    'https://drive.google.com/file/d/short/view',
    'no link here',
  ]) assert.equal(parseDrive(text), null, text);
});
