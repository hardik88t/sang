// What's in a film that came out, seen by ffmpeg.
import { words } from '../src/run.ts';
import { sh } from './kit.ts';

interface Probed {
  streams: {
    codec_type: string;
    codec_name: string;
    codec_tag_string: string;
    width?: number;
    height?: number;
    channels?: number;
    pix_fmt?: string;
    start_time: string;
    tags?: Record<string, string>;
  }[];
  format: { duration: string; start_time: string };
}
export const about = async (file: string) =>
  JSON.parse((await sh('ffprobe', [...words('-v error -show_streams -show_format -of json'), file])).stdout) as Probed;

/** What a player that minds everything complains about, from start to end. */
export const complaints = async (file: string) =>
  (
    await sh('ffmpeg', [...words('-nostdin -v error -xerror -i'), file, ...words('-fps_mode passthrough -f null -')])
  ).stderr.trim();

const numbers = (text: string, found: RegExp) => [...text.matchAll(found)].map((m) => Number(m[1]));

/** When each frame is shown. */
export async function frames(file: string): Promise<number[]> {
  const args = words('-v error -select_streams v -show_entries frame=best_effort_timestamp_time -of csv=p=0');
  const { stdout } = await sh('ffprobe', [...args, file]);
  return numbers(stdout, /^([\d.-]+)/gm).sort((a, b) => a - b);
}

/** When the picture turns white. */
export async function flashes(file: string): Promise<number[]> {
  const light = 'scale=16:16,format=yuv420p,signalstats,metadata=mode=print:key=lavfi.signalstats.YAVG:file=-';
  const args = ['-i', file, '-an', '-vf', light, ...words('-fps_mode passthrough -f null -')];
  const { stdout } = await sh('ffmpeg', [...words('-nostdin -v quiet'), ...args]);
  const times = numbers(stdout, /pts_time:([\d.-]+)/g);
  const white = numbers(stdout, /YAVG=([\d.]+)/g).map((y) => y > 200);
  return times.filter((_, i) => white[i] && !white[i - 1]);
}

/** When the sound of a track starts again after `quiet` seconds of silence or more. */
export async function beeps(file: string, track = 0, quiet = 0.3): Promise<number[]> {
  const args = ['-i', file, '-map', `0:a:${track}`, '-af', `silencedetect=n=-30dB:d=${quiet}`, ...words('-f null -')];
  return numbers((await sh('ffmpeg', [...words('-nostdin -hide_banner'), ...args])).stderr, /silence_end: ([\d.]+)/g);
}

/** The names of an MP4's outermost boxes, in order. */
export function boxes(bytes: Buffer): string[] {
  const out: string[] = [];
  for (let at = 0; at + 8 <= bytes.length; ) {
    const size = bytes.readUInt32BE(at);
    out.push(bytes.toString('latin1', at + 4, at + 8));
    at += size === 1 ? Number(bytes.readBigUInt64BE(at + 8)) : size || bytes.length;
  }
  return out;
}
