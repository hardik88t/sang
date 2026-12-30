import type { FailureCode } from '@sang/film-jobs';
import type { Said } from '@sang/words';

/** What went wrong with a film, for whoever asked for it. */
export const WORDS: Record<FailureCode, Said> = {
  link_gone: 'The link doesn’t open any more',
  link_silent: 'The link kept dropping. Try again later',
  link_changed: 'The link gives a different file now',
  link_whole_only: 'The link doesn’t send part of a file, and a zip needs that',
  not_https: 'Only a link that starts with https can be kept',
  not_video: 'The link doesn’t send a video',
  film_too_big: 'The film is too big: Sang keeps films of 20 GB at most',
  empty: 'The link sent an empty file',
  drive_limited: 'Google won’t send this file any more today: too many people opened it. Try again tomorrow',
  drive_closed: 'Google Drive doesn’t give Sang this file. Is it shared with anyone who has the link?',
  stream_live: 'A live stream can’t be kept',
  stream_locked: 'This stream is locked, so only its own site can play it',
  stream_holes: 'Pieces of this stream are missing',
  zip_broken: 'The zip is broken',
  zip_too_big: 'The zip is too big',
  zip_empty: 'There is no film in the zip',
  no_picture: 'There is no picture in this file',
  picture_unplayable: 'Nothing here can read this film’s picture',
  converter_off: 'Sang can’t convert films yet, so it keeps only MP4 and WebM',
  converter_down: 'Converting it kept going wrong. Try again later',
  budget_spent: 'Sang’s time for converting films is used up this month',
  no_smaller: 'It wouldn’t get any smaller',
  too_long_to_fit: 'The film is too long to fit in that size',
  no_length: 'The file doesn’t say how long the film is',
  colours_unknown: 'Its colours can’t be converted',
  storage_full: 'Sang’s storage is full. The admin can clear some space',
  storage_trouble: 'Sang’s storage didn’t answer. Try again later',
  film_gone: 'The film was deleted',
};
