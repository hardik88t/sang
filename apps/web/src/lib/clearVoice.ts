// Clear Voice: Sang's own noise cancelling, in the page (RNNoise). With the
// browser's own off, Android Chrome has no reason to switch the phone to its
// call sound, so the film can stay in full quality. Fetched the first time a
// mic opens with it on, about 100 KB.
import wasmUrl from '@jitsi/rnnoise-wasm/dist/rnnoise.wasm?url';
import workletUrl from './clearVoice.worklet.js?url&no-inline';

export const VOICE_RATE = 48_000;
let wasm: Promise<ArrayBuffer> | null = null;
const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

const fetched = async () => {
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
};

/** Get it ready in this audio context. Throws where it can't work. */
export async function loadClearVoice(ctx: AudioContext): Promise<void> {
  if (!ctx.audioWorklet || typeof WebAssembly === 'undefined' || ctx.sampleRate !== VOICE_RATE) throw new Error('Not here');
  wasm ??= fetched();
  if (!loaded.has(ctx)) loaded.set(ctx, ctx.audioWorklet.addModule(workletUrl));
  try {
    await Promise.all([wasm, loaded.get(ctx)]);
  } catch (err) {
    wasm = null;                      // asked for again the next time
    loaded.delete(ctx);
    throw err;
  }
}

/** The filter, once loaded. `stop` ends it. */
export async function clearVoiceNode(ctx: AudioContext): Promise<{ node: AudioWorkletNode; stop: () => void }> {
  const node = new AudioWorkletNode(ctx, 'sang-clear-voice', {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit',
    processorOptions: { wasm: (await wasm)!.slice(0) },
  });
  return { node, stop: () => { node.port.postMessage('stop'); node.disconnect(); } };
}
