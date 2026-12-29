// A film's sound has up to eight channels, and what's made of it has two. The media tools can mix it as well, but they
// gather five seconds of it first, for which a jump would wait, and they drop the voices when there are five channels.

const LESS = Math.SQRT1_2;
/** How loud a channel is on the left and on the right. */
const GAINS = {
  left: [1, 0],
  right: [0, 1],
  only: [1, 1],
  middle: [LESS, LESS],
  leftSide: [LESS, 0],
  rightSide: [0, LESS],
  /** The deep rumble of a cinema, which small speakers can't make. */
  none: [0, 0],
} as const;
type Place = keyof typeof GAINS;

const FRONT: Place[] = ['left', 'right', 'middle'];
const SIDES: Place[] = ['leftSide', 'rightSide'];
/** The order in which they lie in a file, by how many there are. Of more than eight, the first eight are taken. */
const PLACES: Record<number, Place[]> = {
  1: ['only'],
  2: ['left', 'right'],
  3: FRONT,
  4: [...FRONT, 'middle'],
  5: [...FRONT, ...SIDES],
  6: [...FRONT, 'none', ...SIDES],
  7: [...FRONT, 'none', 'middle', ...SIDES],
  8: [...FRONT, 'none', ...SIDES, ...SIDES],
};

/** `sound`: the channels' numbers side by side, one moment after the other. The same comes back, with two channels. */
export function toStereo(sound: Float32Array, channels: number): Float32Array<ArrayBuffer> {
  const gains = (PLACES[Math.min(channels, 8)] ?? []).map((place) => GAINS[place]);
  const mixed = new Float32Array((sound.length / channels) * 2);
  for (const [channel, [left, right]] of gains.entries())
    for (let from = channel, to = 0; from < sound.length; from += channels, to += 2) {
      const now = sound[from] ?? 0;
      mixed[to] = (mixed[to] ?? 0) + left * now;
      mixed[to + 1] = (mixed[to + 1] ?? 0) + right * now;
    }
  return mixed;
}
