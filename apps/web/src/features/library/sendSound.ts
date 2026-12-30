import { realTimers } from '@sang/kit';
import { routes } from '@sang/protocol';
import { t } from '@sang/words';
import { ApiError, api, sentence } from '@/app/api.ts';
import { type JobView, say } from '@/ui';
import { refresh } from './queries.ts';
import { tellSending } from './sounds.ts';
import { passes, Upload } from './upload.ts';

const { sounds } = routes;
let last = 0;
/** One file at a time: two would only make each other slower. */
let line: Promise<void> = Promise.resolve();

/** Closing the page would stop it, so the browser asks first. */
const stay = (event: BeforeUnloadEvent) => event.preventDefault();

export function sendSounds(key: string, files: readonly File[]): void {
  for (const file of files) send(key, file);
}

function send(key: string, file: File) {
  const id = ++last;
  const name = file.name.replace(/\.\w+$/, '');
  const stopped = new AbortController();
  const upload = new Upload(
    file,
    {
      add: (called, size, signal) => api(sounds.add, { key, name: called, size }, signal),
      piece: (sound, n, body, signal) => api(sounds.piece, { id: sound, n: String(n), body }, signal),
      done: (sound, signal) => api(sounds.done, { id: sound }, signal),
      remove: (sound) => api(sounds.remove, { id: sound }),
    },
    realTimers,
  );

  const off = () => tellSending((all) => all.filter((one) => one.id !== id));
  const onCancel = () => {
    stopped.abort();
    off();
    void upload.forget();
  };
  const show = (job: Pick<JobView, 'state' | 'part' | 'why' | 'onRetry'>) =>
    tellSending((all) =>
      all.map((one) => (one.id === id ? { ...one, job: { doing: t('Sending'), onCancel, ...job } } : one)),
    );

  const run = async () => {
    if (stopped.signal.aborted) return;
    show({ state: 'running', part: 0 });
    window.addEventListener('beforeunload', stay);
    try {
      await upload.go(stopped.signal, (part) => show({ state: 'running', part }));
      off();
      refresh();
      say(t('Sound track added. Pick it in Film settings while the video plays'));
    } catch (error) {
      if (stopped.signal.aborted) return;
      const again = passes(error) || (error instanceof ApiError && error.code === 'gone');
      if (again) return show({ state: 'failed', why: sentence(error), onRetry: queue });
      onCancel();
      say(sentence(error), { bad: true });
    } finally {
      window.removeEventListener('beforeunload', stay);
    }
  };
  const queue = () => {
    show({ state: 'queued' });
    line = line.then(run);
  };
  tellSending((all) => [...all, { id, key, name, job: { state: 'queued', doing: t('Sending') } }]);
  queue();
}
