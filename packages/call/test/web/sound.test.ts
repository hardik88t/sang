import { describe, expect, it } from 'vitest';
import { micConstraints, micHardware, ownMicId, type SoundChoices } from '../../src/web/sound.ts';

const mic = (deviceId: string, label: string) => ({ kind: 'audioinput' as const, deviceId, label });
const phone = [
  mic('default', 'Default'),
  mic('bt', 'Galaxy Buds (Bluetooth)'),
  mic('spk', 'Speakerphone'),
  { kind: 'videoinput' as const, deviceId: 'v', label: 'Bluetooth cam' },
];
const sound = (over: Partial<SoundChoices> = {}): SoundChoices => ({
  noise: 'clear',
  headphones: false,
  ownMic: false,
  ...over,
});
const effects = (s: SoundChoices) => {
  const c = micConstraints(s, phone);
  return [c.echoCancellation, c.noiseSuppression, c.autoGainControl];
};

describe('how a mic is opened [Q-318]', () => {
  // Any effect of the browser's makes Android switch the phone to its call sound.
  it.each([
    ['on the speaker, only the echo one', sound(), [true, false, false]],
    ['with headphones, none', sound({ headphones: true }), [false, false, false]],
    ['buds with this device’s mic, none', sound({ ownMic: true }), [false, false, false]],
    ['the browser’s own noise cancelling', sound({ noise: 'standard' }), [true, true, true]],
    ['the same with headphones', sound({ noise: 'standard', headphones: true }), [false, true, false]],
    ['original sound', sound({ noise: 'original' }), [true, false, false]],
  ])('%s', (_name, choice, want) => {
    expect(effects(choice)).toEqual(want);
  });

  it('stays off the Bluetooth mic only when asked and there is one', () => {
    expect(micConstraints(sound({ ownMic: true }), phone).deviceId).toEqual({ ideal: 'spk' });
    expect(micConstraints(sound(), phone).deviceId).toBeUndefined();
    expect(ownMicId([mic('default', 'Default'), mic('x', 'USB mic')])).toBe(null);
    expect(ownMicId([mic('bt', 'AirPods'), mic('x', 'USB thing')])).toBe('x');
  });

  it('sees what is plugged in', () => {
    expect(micHardware(phone)).toEqual({ bluetoothMic: true, wiredHeadset: false });
    expect(micHardware([mic('w', 'Wired headset')])).toEqual({ bluetoothMic: false, wiredHeadset: true });
  });
});
