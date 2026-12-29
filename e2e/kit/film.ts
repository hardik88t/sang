// Films for tests, made once by ffmpeg and kept in e2e/.cache.
//
// Each picture shows its own time and number, so a screenshot says where the film was. There is a
// short click at each full second.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE } from './cache.ts';

export interface FilmShape {
  seconds: number;
  fps?: number;
  width?: number;
  height?: number;
  /** Kilobits a second. Raise it to make a film that a slow line can't keep up with. */
  kbps?: number;
}

export interface Film extends Required<FilmShape> {
  file: string;
  bytes: number;
}

export function makeFilm(shape: FilmShape): Film {
  const film = { fps: 30, width: 640, height: 360, kbps: 400, ...shape };
  const args = ffmpegArgs(film);
  const name = createHash('sha256').update(args.join('\n')).digest('hex').slice(0, 16);
  const file = path.join(CACHE, `${name}.mp4`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(CACHE, { recursive: true });
    // Under another name first: a run that is stopped halfway leaves no broken film behind.
    const part = path.join(CACHE, `${name}.${process.pid}.part.mp4`);
    execFileSync('ffmpeg', [...args, part], { stdio: ['ignore', 'ignore', 'pipe'] });
    fs.renameSync(part, file);
  }
  return { ...film, file, bytes: fs.statSync(file).size };
}

function ffmpegArgs({ seconds, fps, width, height, kbps }: Required<FilmShape>): string[] {
  return [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=${width}x${height}:rate=${fps}:duration=${seconds}`,
    '-f',
    'lavfi',
    '-i',
    `aevalsrc='if(lt(mod(t,1),0.03),0.6*sin(2*PI*1000*t),0)':s=48000:d=${seconds}`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-g',
    String(fps * 2),
    '-b:v',
    `${kbps}k`,
    '-maxrate',
    `${kbps}k`,
    '-bufsize',
    `${kbps * 2}k`,
    '-c:a',
    'aac',
    '-b:a',
    '64k',
    '-movflags',
    '+faststart',
  ];
}
