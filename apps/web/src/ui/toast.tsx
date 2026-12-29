import { lazy, Suspense, useEffect, useState } from 'react';
import { whenQuiet } from './quiet.ts';

export interface Said {
  text: string;
  action?: { label: string; onClick: () => void };
  bad?: boolean;
}

const fetchList = () => import('./toast-list.tsx');
const ToastList = lazy(async () => ({ default: (await fetchList()).ToastList }));

/** Only for what can't be seen on the page already: something undone, something that failed elsewhere. */
export function say(text: string, more: Omit<Said, 'text'> = {}): void {
  void fetchList().then((list) => list.add({ text, ...more }));
}

/** Beside the app, once. One message at a time, above the bar at the bottom. It comes after the page
    itself, and before anything is said: a screen reader only hears a place that was there already. */
export function Toasts() {
  const [ready, setReady] = useState(false);
  useEffect(() => whenQuiet(() => setReady(true)), []);
  return ready ? (
    <Suspense>
      <ToastList />
    </Suspense>
  ) : null;
}
