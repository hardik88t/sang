// A made-up voice for the fake mic: vowels at a speaking pace, which noise
// cancelling takes for speech, unlike Chromium's own beep.
const RATE = 48_000;
const VOWELS = [
  [730, 1090, 2440],
  [270, 2290, 3010],
  [300, 870, 2240],
  [530, 1840, 2480],
  [570, 840, 2410],
] as const;

export function speech(seconds: number): Buffer {
  const n = RATE * seconds;
  const out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + n * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(n * 2, 40);
  /** The last two values out of each of the three filters. */
  const past = [0, 0, 0].map(() => ({ one: 0, two: 0 }));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const at = i / RATE;
    const syllable = at * 4; // four a second
    const vowel = VOWELS[Math.floor(syllable) % VOWELS.length] ?? VOWELS[0];
    const loud = Math.max(0, Math.sin(Math.PI * (syllable % 1))) ** 0.7;
    phase += (125 + 20 * Math.sin(at * 2.1) + 3 * Math.sin(at * 34)) / RATE;
    let source = 0;
    if (phase >= 1) {
      phase -= 1;
      source = 1;
    }
    let sum = 0;
    vowel.forEach((hz, f) => {
      const width = Math.exp((-Math.PI * (60 + f * 40)) / RATE);
      const p = past[f] ?? { one: 0, two: 0 };
      const y = source + 2 * width * Math.cos((2 * Math.PI * hz) / RATE) * p.one - width * width * p.two;
      p.two = p.one;
      p.one = y;
      sum += y / (f + 1);
    });
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sum * 0.12 * loud)) * 32_000), 44 + i * 2);
  }
  return out;
}
