// How a mic is opened, so the film keeps its sound during a call.
//
// Any of the browser's three effects on a mic makes Android Chrome switch the
// phone to its call sound, and the film goes flat with it. So with Sang's own noise
// cancelling, or none, and nothing for the mic to hear the film from (headphones, or
// Bluetooth buds with this device's own mic), all three are off. On the speaker the
// echo one stays on, or everyone would hear this film twice.

/** 'clear': Sang's own (clear-voice.ts). 'standard': the browser's. 'original': none. */
export type NoiseCancel = 'clear' | 'standard' | 'original';

export interface SoundChoices {
  noise: NoiseCancel;
  /** Wired headphones: the mic can't hear the film. */
  headphones: boolean;
  /** Bluetooth buds, with the mic of the device itself, so they stay in stereo. */
  ownMic: boolean;
}

const BLUETOOTH = /bluetooth|hands-free|hfp|sco|buds|airpods/i;
const BUILT_IN = /speakerphone|built-in|internal|microphone|bottom|top|phone/i;
const WIRED = /headset earpiece|wired headset|headphones/i;
const ALIAS = new Set(['default', 'communications']);

type Devices = Pick<MediaDeviceInfo, 'kind' | 'label' | 'deviceId'>[];

const mics = (devices: Devices) => devices.filter((d) => d.kind === 'audioinput');

/** The device's own mic, when there is a Bluetooth one to stay away from. */
export function ownMicId(devices: Devices): string | null {
  const list = mics(devices);
  if (!list.some((d) => BLUETOOTH.test(d.label))) return null;
  const others = list.filter((d) => !ALIAS.has(d.deviceId) && !BLUETOOTH.test(d.label));
  return (others.find((d) => BUILT_IN.test(d.label)) ?? others[0])?.deviceId || null;
}

export function micConstraints(sound: SoundChoices, devices: Devices): MediaTrackConstraints {
  const own = sound.ownMic ? ownMicId(devices) : null;
  const browsers = sound.noise === 'standard';
  return {
    ...(own ? { deviceId: { ideal: own } } : {}),
    echoCancellation: !sound.headphones && !(sound.ownMic && !browsers),
    noiseSuppression: browsers,
    autoGainControl: browsers && !sound.headphones,
  };
}

export interface MicHardware {
  bluetoothMic: boolean;
  wiredHeadset: boolean;
}

export function micHardware(devices: Devices): MicHardware {
  const list = mics(devices);
  return {
    bluetoothMic: list.some((d) => BLUETOOTH.test(d.label)),
    wiredHeadset: list.some((d) => WIRED.test(d.label)),
  };
}

export async function listDevices(): Promise<MediaDeviceInfo[]> {
  try {
    return await navigator.mediaDevices.enumerateDevices();
  } catch {
    return [];
  }
}
