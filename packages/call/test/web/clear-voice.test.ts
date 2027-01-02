// Clear Voice itself, run here as the page runs it: what it does with the film that earphones let into the mic.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { speech } from '../../browser/speech.ts';

const RATE = 48_000;
const read = (path: string) => readFileSync(new URL(path, import.meta.url));

interface Filter {
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}
function filter(): Filter {
  let Made: (new (options: unknown) => Filter) | undefined;
  class AudioWorkletProcessor {
    port = {};
  }
  new Function('AudioWorkletProcessor', 'registerProcessor', `${read('../../src/web/clear-voice.worklet.js')}`)(
    AudioWorkletProcessor,
    (_: string, it: typeof Made) => {
      Made = it;
    },
  );
  const wasm = readFileSync(createRequire(import.meta.url).resolve('@jitsi/rnnoise-wasm/dist/rnnoise.wasm'));
  if (!Made) throw new Error('It didn’t register');
  return new Made({ processorOptions: { wasm } });
}

/** A voice as loud as `level` (root mean square), and another one for the film, which speaks at other times. */
function voice(seconds: number, level: number, from = 0): Float32Array {
  const file = speech(seconds + from);
  const all = Float32Array.from({ length: seconds * RATE }, (_, i) => file.readInt16LE(44 + (i + from * RATE) * 2));
  const now = loudness(all);
  return all.map((v) => (v * level) / now);
}
const loudness = (of: Float32Array) => Math.sqrt(of.reduce((sum, v) => sum + v * v, 0) / of.length);
const dB = (ratio: number) => 20 * Math.log10(ratio);

/** `mic` through the filter: how loud each second came out. */
function heard(mic: Float32Array): number[] {
  const it = filter();
  const out = new Float32Array(mic.length);
  for (let i = 0; i + 128 <= mic.length; i += 128) {
    const to = new Float32Array(128);
    it.process([[mic.subarray(i, i + 128)]], [[to]]);
    out.set(to, i);
  }
  return Array.from({ length: Math.floor(out.length / RATE) }, (_, s) =>
    loudness(out.subarray(s * RATE, (s + 1) * RATE)),
  );
}
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

/** They talk for five seconds and listen for fifteen, while the film goes on, `under` dB softer than they are. */
function call(mine: number, under: number) {
  const film = voice(20, mine * 10 ** (-under / 20), 3);
  const talk = voice(5, mine);
  const out = heard(film.map((v, i) => v + (talk[i] ?? 0)));
  return dB(mean(out.slice(2, 5)) / mean(out.slice(8)));
}

describe('the film that earphones let into the mic', () => {
  it.each([
    [0.08, 28],
    [0.08, 36],
    [0.03, 30],
  ])('a voice of %f and a film %d dB under it: others hear the film at least 15 dB softer still', (mine, under) => {
    expect(call(mine, under)).toBeGreaterThan(under + 15);
  });
});

it('a whisper, and someone who talks softly from the start, get through', () => {
  const whisper = new Float32Array(10 * RATE);
  whisper.set(voice(5, 0.08));
  whisper.set(voice(5, 0.008), 5 * RATE);
  const out = heard(whisper);
  expect(mean(out.slice(6)) / mean(out.slice(2, 5))).toBeGreaterThan(0.09);
  expect(mean(heard(voice(8, 0.006)).slice(3))).toBeGreaterThan(0.006);
});
