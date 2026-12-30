import { createStore, type Readable } from '@sang/kit';
import type { RouteOutput, routes } from '@sang/protocol';
import { t } from '@sang/words';
import type { VideoData } from '@/screens/video/Video.tsx';
import { bytes, fetched, type JobView, say } from '@/ui';

// The sound tracks people bring to a video, as its page shows them.

/** One on its way there. It goes on while its page is left for another. */
export interface Sending {
  id: number;
  /** The video. */
  key: string;
  name: string;
  job: JobView;
}
const store = createStore<readonly Sending[]>([]);
export const sending: Readable<readonly Sending[]> = store;
/** For the part that sends them. */
export const tellSending = store.update;

/** Sends files, one after another. What does it comes when someone adds one. */
export async function addSounds(key: string, files: readonly File[]): Promise<void> {
  const part = await fetched(() => import('./sendSound.ts')).catch((error: Error) => say(error.message, { bad: true }));
  if (part) await part.sendSounds(key, files);
}

export const soundsOf = (
  { sounds, add }: RouteOutput<typeof routes.sounds.get>,
  coming: readonly Sending[],
): VideoData['sound'] => ({
  add,
  tracks: sounds.map(({ id, label, bytes: size, by }) => ({
    id,
    label,
    note: by ? t('From {by}', { by }) : bytes(size),
    mine: !by,
  })),
  coming: coming.map(({ id, name, job }) => ({ id, label: name, job })),
});
