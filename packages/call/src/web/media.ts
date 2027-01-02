// What a mic and a camera are opened with, and what is done to the sound before it's sent.
import { clearVoice, VOICE_RATE, type VoiceFilter } from './clear-voice.ts';
import { DeviceError, type Opened } from './device.ts';
import { listDevices, micConstraints, type NoiseCancel, type SoundChoices } from './sound.ts';

const VIDEO = {
  width: { ideal: 320 },
  height: { ideal: 240 },
  frameRate: { ideal: 15, max: 15 },
  facingMode: 'user',
} satisfies MediaTrackConstraints;

/** In stops, so 1 is twice as light. With more a face loses its features. */
const LIGHTER = 1;
/** TypeScript doesn't know of it. */
interface Exposure {
  max: number;
}
/** The camera at so many pictures a second; null is as many as a call ever sends. `camera`, once it's open, can say what it's able to. */
export function cameraAt(fps: number | null, lighter = false, camera?: MediaStreamTrack): MediaTrackConstraints {
  const usual = fps ? { ...VIDEO, frameRate: { ideal: fps, max: fps } } : VIDEO;
  const can = (camera?.getCapabilities?.() as { exposureCompensation?: Exposure } | undefined)?.exposureCompensation;
  if (!can?.max) return usual;
  const exposure = { exposureCompensation: { ideal: lighter ? Math.min(can.max, LIGHTER) : 0 } };
  return { ...usual, ...exposure };
}

/** The page's one place to work on sound. Asleep while no mic is open: waking it for each word could be heard. */
export class Workbench {
  #ctx: AudioContext | null = null;

  get(): AudioContext {
    if (!this.#ctx) {
      try {
        this.#ctx = new AudioContext({ sampleRate: VOICE_RATE });
      } catch {
        this.#ctx = new AudioContext();
      }
    }
    this.wake();
    return this.#ctx;
  }

  /** The system can put it to sleep, and only we can wake it. */
  wake(): void {
    if (this.#ctx && this.#ctx.state !== 'running') void this.#ctx.resume().catch(() => {});
  }
  sleep(): void {
    if (this.#ctx?.state === 'running') void this.#ctx.suspend().catch(() => {});
  }
}

/** Turned off for this site, in the browser or on the phone: only its settings help. */
const BLOCKED = 'blocked in browser site settings';
export const isBlocked = (error: string) => error.includes(BLOCKED);

async function ask(kind: 'audio' | 'video', constraints: MediaTrackConstraints): Promise<MediaStreamTrack> {
  const name = kind === 'audio' ? 'Microphone' : 'Camera';
  if (!navigator.mediaDevices?.getUserMedia) throw new DeviceError(`${name} not available in this browser`);
  let track: MediaStreamTrack | undefined;
  try {
    [track] = (await navigator.mediaDevices.getUserMedia({ [kind]: constraints })).getTracks();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotAllowedError') throw new DeviceError(`${name} ${BLOCKED}`);
  }
  if (!track) throw new DeviceError(kind === 'audio' ? 'No microphone found' : 'No camera found');
  return track;
}

export async function openCamera(fps: number | null, lighter: boolean): Promise<Omit<Opened, 'setup'>> {
  const raw = await ask('video', cameraAt(fps));
  if (lighter) await raw.applyConstraints(cameraAt(fps, true, raw)).catch(() => {});
  return { raw, track: raw, close: () => {} };
}

/** What a mic would be opened with now. */
export async function micSetup(sound: SoundChoices): Promise<string> {
  return JSON.stringify([sound.noise, micConstraints(sound, sound.ownMic ? await listDevices() : [])]);
}

export async function openMic(sound: SoundChoices, bench: Workbench): Promise<Omit<Opened, 'setup'>> {
  let noise = sound.noise;
  let voice: VoiceFilter | null = null;
  if (noise === 'clear') {
    // Where Sang's own can't work, the browser's does.
    try {
      voice = await clearVoice(bench.get());
    } catch {
      noise = 'standard';
    }
  }
  let raw: MediaStreamTrack;
  try {
    raw = await ask('audio', micConstraints({ ...sound, noise }, sound.ownMic ? await listDevices() : []));
  } catch (err) {
    voice?.stop();
    bench.sleep();
    throw err;
  }
  return { raw, ...filtered(raw, noise, voice, bench) };
}

function filtered(
  raw: MediaStreamTrack,
  noise: NoiseCancel,
  voice: VoiceFilter | null,
  bench: Workbench,
): Omit<Opened, 'setup' | 'raw'> {
  const hear = (on: boolean) => {
    raw.enabled = on;
  };
  const plain = { track: raw, rest: (on: boolean) => hear(!on), close: () => {} };
  if (noise === 'original') return plain;
  try {
    const ctx = bench.get();
    const source = ctx.createMediaStreamSource(new MediaStream([raw]));
    const rumble = ctx.createBiquadFilter();
    rumble.type = 'highpass';
    rumble.frequency.value = 85;
    rumble.Q.value = 0.7;
    const out = ctx.createMediaStreamDestination();
    out.channelCount = 1;
    source.connect(rumble);
    if (voice) {
      rumble.connect(voice.node).connect(out);
      // It broke: the mic goes on without it.
      voice.node.onprocessorerror = () => {
        try {
          rumble.connect(out);
        } catch {
          /* closed */
        }
      };
    } else rumble.connect(out);
    const track = out.stream.getAudioTracks()[0];
    if (!track) return plain;
    return {
      track,
      // Nothing goes in either, so there's nothing to work out meanwhile.
      rest: (on) => {
        hear(!on);
        if (on) return source.disconnect();
        source.connect(rumble);
        bench.wake();
      },
      close: () => {
        source.disconnect();
        rumble.disconnect();
        voice?.stop();
        bench.sleep();
      },
    };
  } catch {
    voice?.stop();
    return plain;
  }
}
