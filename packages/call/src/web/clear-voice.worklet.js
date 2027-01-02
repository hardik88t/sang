// Runs beside the mic during a call: RNNoise takes the noise out of each 10 ms,
// and quiet speech is brought up to an even level (the browser's own levelling
// is off with this on). clear-voice.ts puts it on the mic.
//
// With earphones in, nothing takes the film out of the mic, and a little of it gets in from them. To RNNoise a film's
// words are speech like any other, and levelled they'd come out as loud as the person: everyone else hears the film a
// second time. So speech far below the person's own is never turned up, and is held down while they say nothing.
const FRAME = 480; // 10 ms at 48 kHz, what RNNoise was trained on
const LEVEL = 0.09; // how loud speech should come out
const MOST = 6; // the most it's turned up
const FAR = 0.06; // how much softer than the person speech is when it isn't theirs: 24 dB, and a whisper is 20
const OWN = 0.05; // how loud they're taken to be until they've spoken
const OWN_MOST = 0.12; // and at most, so one shout makes nobody too soft
const DOWN = 0.1; // what is left of what isn't theirs
const HOLD = 50; // frames it stays open after their last sound

class ClearVoice extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    const { exports: x } = new WebAssembly.Instance(new WebAssembly.Module(processorOptions.wasm), {
      a: {
        a: () => 0, // more memory: it needs none
        b: (to, from, n) => {
          this.heap.copyWithin(to, from, from + n);
        }, // memcpy
      },
    });
    this.heap = new Uint8Array(x.c.buffer);
    x.d(); // its start-up
    this.state = x.f();
    this.at = x.g(FRAME * 4);
    this.frame = new Float32Array(x.c.buffer, this.at, FRAME);
    this.clean = x.j;
    this.read = new Float32Array(FRAME);
    this.n = 0;
    this.out = new Float32Array(FRAME * 2);
    this.head = 0;
    this.ready = FRAME; // one frame of silence, so there's always something to give
    this.gain = 1;
    this.own = OWN;
    this.open = HOLD;
    this.pass = 1;
    this.stopped = false;
    this.port.onmessage = () => {
      this.stopped = true;
    };
  }

  filter() {
    const { frame, read } = this;
    for (let i = 0; i < FRAME; i++) frame[i] = read[i] * 32768;
    const speech = this.clean(this.state, this.at, this.at);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < FRAME; i++) {
      const v = frame[i] / 32768;
      sum += v * v;
      peak = Math.max(peak, Math.abs(v));
    }
    const loud = Math.sqrt(sum / FRAME);
    let to = this.gain;
    const theirs = loud > this.own * FAR;
    this.open = theirs ? HOLD : Math.max(0, this.open - 1);
    if (speech > 0.8 && theirs) {
      this.own += (Math.min(OWN_MOST, loud) - this.own) * (loud > this.own ? 0.05 : 0.0005);
      const want = Math.min(MOST, Math.max(0.5, LEVEL / loud));
      to += (want - to) * (want < to ? 0.15 : 0.02);
    }
    if (peak * to > 0.95) to = 0.95 / peak;
    const pass = this.pass + (this.open ? (1 - this.pass) * 0.5 : (DOWN - this.pass) * 0.1);
    const from = this.gain * this.pass;
    const step = (to * pass - from) / FRAME;
    const { out } = this;
    let w = (this.head + this.ready) % out.length;
    for (let i = 0; i < FRAME; i++) {
      out[w] = Math.max(-1, Math.min(1, (frame[i] / 32768) * (from + step * i)));
      w = (w + 1) % out.length;
    }
    this.gain = to;
    this.pass = pass;
    this.ready += FRAME;
  }

  process([input], [output]) {
    if (this.stopped) return false;
    const from = input[0];
    const to = output[0];
    // The mic rests. What was said before isn't heard after.
    if (!from) {
      this.read.fill(0);
      this.out.fill(0);
      return true;
    }
    for (let i = 0; i < to.length; i++) {
      this.read[this.n++] = from[i];
      if (this.n === FRAME) {
        this.n = 0;
        this.filter();
      }
      to[i] = this.out[this.head];
      this.head = (this.head + 1) % this.out.length;
      this.ready--;
    }
    return true;
  }
}

registerProcessor('sang-clear-voice', ClearVoice);
