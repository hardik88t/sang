import { sentence } from '@/app/api.ts';
import { fetched, say } from '@/ui';
import { refresh } from './queries.ts';

/** True when it was done. The person is told when it wasn't. */
export async function doIt(work: () => Promise<unknown>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    say(sentence(error), { bad: true });
    return false;
  } finally {
    refresh();
  }
}

type Changes = typeof import('./changes.ts');
/** Does one of changes.ts, which comes when a page is quiet: nobody changes anything before that. */
export async function change(what: (changes: Changes) => unknown): Promise<void> {
  const part = await fetched(() => import('./changes.ts')).catch((error: Error) => say(error.message, { bad: true }));
  if (part) await what(part);
}
