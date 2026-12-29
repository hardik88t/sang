// The two ends of a voice that goes through the room (through-room.ts): what cuts the mic's sound into
// pieces, and what plays the pieces that come, evenly, though they arrive in fits and starts.
const PIECE = 960; // 20 ms at 48 kHz

class Cut extends AudioWorkletProcessor {
  constructor() {
    super();
    this.piece = new Float32Array(PIECE);
    this.n = 0;
    this.on = true;
    this.port.onmessage = () => {
      this.on = false;
    };
  }

  process([input]) {
    const sound = input?.[0];
    if (sound) {
      for (const value of sound) {
        this.piece[this.n++] = value;
        if (this.n < PIECE) continue;
        this.port.postMessage(this.piece, [this.piece.buffer]);
        this.piece = new Float32Array(PIECE);
        this.n = 0;
      }
    }
    return this.on;
  }
}

const LEAST = 0.12 * sampleRate; // what's kept in hand before it plays
const MOST = 0.4 * sampleRate;
const TOO_LATE = 0.3 * sampleRate; // more than this over what's kept in hand is skipped

class Play extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pieces = [];
    this.at = 0; // in the first of them
    this.have = 0;
    this.hold = LEAST;
    this.playing = false;
    this.ranDry = false;
    this.waited = 0; // times asked for sound since there was some again
    this.on = true;
    this.port.onmessage = ({ data }) => {
      if (data) this.take(data);
      else this.on = false;
    };
  }

  // `next`: it follows the piece before it. If that ran out already, this one is late: keep more in hand.
  take({ sound, next }) {
    if (this.ranDry && next) this.hold = Math.min(MOST, this.hold * 1.5);
    this.ranDry = false;
    this.pieces.push(sound);
    this.have += sound.length;
    if (this.have <= this.hold + TOO_LATE) return;
    while (this.pieces.length > 1 && this.have > this.hold) {
      this.have -= this.pieces.shift().length - this.at;
      this.at = 0;
    }
  }

  process(_inputs, [output]) {
    const out = output[0];
    if (!this.playing && this.have >= this.hold) this.playing = true;
    // The last words are shorter than what is kept in hand: they play too, once nothing more comes.
    if (!this.playing && this.have && ++this.waited * out.length > this.hold) this.playing = true;
    if (this.playing) {
      this.waited = 0;
      for (let i = 0; i < out.length && this.have; i++) {
        out[i] = this.pieces[0][this.at++];
        this.have--;
        if (this.at < this.pieces[0].length) continue;
        this.pieces.shift();
        this.at = 0;
      }
      if (!this.have) {
        this.playing = false;
        this.ranDry = true;
      }
    }
    return this.on;
  }
}

registerProcessor('sang-cut', Cut);
registerProcessor('sang-play', Play);
