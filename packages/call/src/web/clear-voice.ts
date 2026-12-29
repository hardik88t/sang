// Clear Voice: Sang's own noise cancelling, in the page (RNNoise). With the
// browser's own off, Android Chrome has no reason to switch the phone to its call
// sound, so the film can stay in full quality. Fetched the first time a mic opens
// with it on, about 100 KB.
import wasmUrl from '@jitsi/rnnoise-wasm/dist/rnnoise.wasm?url';
import workletUrl from './clear-voice.worklet.js?url&no-inline';

export const VOICE_RATE = 48_000;
let wasm: Promise<ArrayBuffer> | null = null;
const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

async function fetched(): Promise<ArrayBuffer> {
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
}

export interface VoiceFilter {
  node: AudioWorkletNode;
  stop: () => void;
}

/** The filter, for this audio context. Throws where it can't work. */
export async function clearVoice(ctx: AudioContext): Promise<VoiceFilter> {
  if (!ctx.audioWorklet || typeof WebAssembly === 'undefined' || ctx.sampleRate !== VOICE_RATE)
    throw new Error('Not here');
  wasm ??= fetched();
  if (!loaded.has(ctx)) loaded.set(ctx, ctx.audioWorklet.addModule(workletUrl));
  let bytes: ArrayBuffer;
  try {
    [bytes] = await Promise.all([wasm, loaded.get(ctx)]);
  } catch (err) {
    wasm = null; // asked for again the next time
    loaded.delete(ctx);
    throw err;
  }
  const node = new AudioWorkletNode(ctx, 'sang-clear-voice', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: 'explicit',
    processorOptions: { wasm: bytes.slice(0) },
  });
  return {
    node,
    stop: () => {
      node.port.postMessage('stop');
      node.disconnect();
    },
  };
}
