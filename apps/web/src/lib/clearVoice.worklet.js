// Runs beside the mic during a call: RNNoise takes the noise out of each 10 ms,
// and quiet speech is brought up to an even level (the browser's own levelling
// is off with this on). lib/clearVoice.ts puts it on the mic.
const FRAME = 480;                  // 10 ms at 48 kHz, what RNNoise was trained on
const LEVEL = 0.09;                 // how loud speech should come out
const MOST = 6;                     // the most it's turned up

class ClearVoice extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    const { exports: x } = new WebAssembly.Instance(new WebAssembly.Module(processorOptions.wasm), {
      a: {
        a: () => 0,                                                           // more memory: it needs none
        b: (to, from, n) => { this.heap.copyWithin(to, from, from + n); },    // memcpy
      },
    });
    this.heap = new Uint8Array(x.c.buffer);
    x.d();                                                                    // its start-up
    this.state = x.f();
    this.at = x.g(FRAME * 4);
    this.frame = new Float32Array(x.c.buffer, this.at, FRAME);
    this.clean = x.j;
    this.read = new Float32Array(FRAME);
    this.n = 0;
    this.out = new Float32Array(FRAME * 2);
    this.head = 0;
    this.ready = FRAME;                 // one frame of silence, so there's always something to give
    this.gain = 1;
    this.stopped = false;
    this.port.onmessage = () => { this.stopped = true; };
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
    if (speech > 0.8 && loud > 0.003) {
      const want = Math.min(MOST, Math.max(0.5, LEVEL / loud));
      to += (want - to) * (want < to ? 0.15 : 0.02);
    }
    if (peak * to > 0.95) to = 0.95 / peak;
    const step = (to - this.gain) / FRAME;
    const { out } = this;
    let w = (this.head + this.ready) % out.length;
    for (let i = 0; i < FRAME; i++) {
      out[w] = Math.max(-1, Math.min(1, (frame[i] / 32768) * (this.gain + step * i)));
      w = (w + 1) % out.length;
    }
    this.gain = to;
    this.ready += FRAME;
  }

  process([input], [output]) {
    if (this.stopped) return false;
    const from = input[0];
    const to = output[0];
    for (let i = 0; i < to.length; i++) {
      this.read[this.n++] = from ? from[i] : 0;
      if (this.n === FRAME) { this.n = 0; this.filter(); }
      to[i] = this.out[this.head];
      this.head = (this.head + 1) % this.out.length;
      this.ready--;
    }
    return true;
  }
}

registerProcessor('sang-clear-voice', ClearVoice);
