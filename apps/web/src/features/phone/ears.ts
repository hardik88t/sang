import type { AudioState } from '@sang/bridge';

// Android says "Bluetooth" for both, so a speaker is known by its name only.
const SPEAKER = /speaker|soundbar|boom|echo|home|nest|jbl (go|flip|charge|clip|xtreme|party)|stone|car\b|tv\b/i;

/** Whether the sound goes into somebody's ears, where their mic can't hear the film. A browser doesn't know: null. */
export const inEars = (sound: AudioState | null): boolean =>
  sound !== null && sound.out !== 'speaker' && !SPEAKER.test(sound.name ?? '');
