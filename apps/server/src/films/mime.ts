import type { VideoInfo } from '../db/schema/library.ts';

const MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  ts: 'video/mp2t',
};
const PLAIN = ['video/mp4', 'video/webm'];

/** From what its first bytes say, what its site calls it, or its name. */
export const mimeOf = ({ type, format, file }: VideoInfo): string | null =>
  MIME[format ?? ''] ??
  (type?.startsWith('video/') ? type : null) ??
  MIME[file?.split('.').at(-1)?.toLowerCase() ?? ''] ??
  null;

/** Every browser opens these, if what's inside suits them. The player finds that out by itself. */
export const playsAsIs = (info: VideoInfo): boolean => PLAIN.includes(mimeOf(info) ?? '');

/** Changes when the file does. A stream and a YouTube video have nothing to go by. */
export const versionOf = ({ info }: { info: string }): string => (JSON.parse(info) as VideoInfo).version ?? '1';
