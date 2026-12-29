// Films for tests, made once by ffmpeg and kept in e2e/.cache.
//
// Each picture shows its own time and number, so a screenshot says where the film was. There is a
// short click at each full second.
import { execFileSync } from 'node:child_process';
import { createHash, randomInt } from 'node:crypto';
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
  /** The kind of file. */
  box?: 'mp4' | 'mkv' | 'ts';
  /** H.264, or HEVC, which many browsers can't show. */
  picture?: 'libx264' | 'libx265';
  /** AAC, or what discs and televisions have, which browsers don't play. */
  sound?: 'aac' | 'ac3' | 'dca' | 'truehd';
  /** With five of them, only the one in the middle says something. */
  channels?: 1 | 5;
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
  'MKV with AC-3': { ...usual, seconds: 60, box: 'mkv', sound: 'ac3' },
  'heavy MKV with five channels': { ...usual, seconds: 20, kbps: 4_000, box: 'mkv', sound: 'ac3', channels: 5 },
  'MKV with DTS': { ...usual, seconds: 30, box: 'mkv', sound: 'dca' },
  'MKV with TrueHD': { ...usual, seconds: 30, box: 'mkv', sound: 'truehd' },
  'MKV with HEVC': { ...usual, seconds: 8, box: 'mkv', picture: 'libx265' },
  'MP4 with AC-3': { ...usual, seconds: 30, sound: 'ac3' },
  /** As recorded from a television. */
  'TS file': { ...usual, seconds: 30, box: 'ts' },
} satisfies Record<string, Shape>;
export type FilmName = keyof typeof FILMS;

/** One of them, made if it isn't there. */
export function makeFilm(name: FilmName): Shape & { file: string } {
  const shape: Shape = FILMS[name];
  const { box = 'mp4' } = shape;
  const args = ffmpegArgs(shape);
  const hash = createHash('sha256').update(args.join('\n')).digest('hex').slice(0, 16);
  const file = path.join(CACHE, `${hash}.${box}`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(CACHE, { recursive: true });
    // Under another name first: a run that is stopped halfway leaves no broken film behind.
    const part = path.join(CACHE, `${hash}.${process.pid}.part.${box}`);
    execFileSync('ffmpeg', [...args, part], { stdio: ['ignore', 'ignore', 'pipe'] });
    fs.renameSync(part, file);
  }
  return { ...shape, file };
}

/** The same to look at, but of a length nobody else's has: Sang keeps the same film only once. */
export function ownFilm(name: FilmName, into: string): string {
  // A box that every player skips.
  const free = Buffer.alloc(randomInt(8, 100_000));
  free.writeUInt32BE(free.length);
  free.write('free', 4);
  fs.writeFileSync(into, Buffer.concat([fs.readFileSync(makeFilm(name).file), free]));
  return into;
}

// `pnpm --filter @sang/e2e films`
if (import.meta.main) for (const name of Object.keys(FILMS)) makeFilm(name as FilmName);

function ffmpegArgs(shape: Shape): string[] {
  const { seconds, fps, width, height, kbps, box, picture = 'libx264', sound = 'aac', channels = 1 } = shape;
  const click = "'if(lt(mod(t,1),0.03),0.6*sin(2*PI*1000*t),0)'";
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
    `aevalsrc=${channels === 5 ? `0|0|${click}|0|0:c=5.0` : click}:s=48000:d=${seconds}`,
    '-c:v',
    picture,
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
    sound,
    ...(sound === 'aac' ? ['-b:a', '64k'] : ['-strict', '-2']),
    ...(box ? [] : ['-movflags', '+faststart']),
  ];
}
