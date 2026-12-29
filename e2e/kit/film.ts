// Films for tests, made once by ffmpeg and kept in e2e/.cache.
//
// Each picture shows its own time and number, so a screenshot says where the film was. There is a
// short click at each full second.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE } from './cache.ts';

interface Shape {
  seconds: number;
  fps: number;
  width: number;
  height: number;
  /** Kilobits a second. */
  kbps: number;
}

const usual = { fps: 30, width: 640, height: 360, kbps: 400 };
/** All there are. GitHub makes them when this file changes, and has them at hand for every other run. */
const FILMS = {
  'eight seconds': { ...usual, seconds: 8 },
  'half a minute': { ...usual, seconds: 30 },
  'one minute': { ...usual, seconds: 60 },
  'two minutes': { ...usual, seconds: 120 },
  /** Its end isn't there yet when it starts. */
  'two heavy minutes': { ...usual, seconds: 120, kbps: 4_000 },
  /** As high as an old television. */
  'one narrow minute': { ...usual, seconds: 60, height: 480 },
} satisfies Record<string, Shape>;
export type FilmName = keyof typeof FILMS;

/** One of them, made if it isn't there. */
export function makeFilm(name: FilmName): Shape & { file: string } {
  const shape = FILMS[name];
  const args = ffmpegArgs(shape);
  const hash = createHash('sha256').update(args.join('\n')).digest('hex').slice(0, 16);
  const file = path.join(CACHE, `${hash}.mp4`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(CACHE, { recursive: true });
    // Under another name first: a run that is stopped halfway leaves no broken film behind.
    const part = path.join(CACHE, `${hash}.${process.pid}.part.mp4`);
    execFileSync('ffmpeg', [...args, part], { stdio: ['ignore', 'ignore', 'pipe'] });
    fs.renameSync(part, file);
  }
  return { ...shape, file };
}

// `pnpm --filter @sang/e2e films`
if (import.meta.main) for (const name of Object.keys(FILMS)) makeFilm(name as FilmName);

function ffmpegArgs({ seconds, fps, width, height, kbps }: Shape): string[] {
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
