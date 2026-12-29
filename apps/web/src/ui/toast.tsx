import { lazy, Suspense, useEffect, useState } from 'react';
import { whenQuiet } from './quiet.ts';

export interface Said {
  text: string;
  action?: { label: string; onClick: () => void };
  bad?: boolean;
  /** Until somebody presses it or closes it. */
  stay?: boolean;
}

const ToastList = lazy(async () => ({ default: (await import('./toast-list.tsx')).ToastList }));

// Said before the list is there: it waits here, and the list is fetched at once.
const waiting: Said[] = [];
let show = (said: Said): void => {
  waiting.push(said);
  hurry();
};
let hurry = (): void => {};
/** The list says when it can show things. */
export function showWith(add: (said: Said) => void): void {
  show = add;
  for (const said of waiting.splice(0)) add(said);
}

/** Only for what can't be seen on the page already: something undone, something that failed elsewhere. */
export const say = (text: string, more: Omit<Said, 'text'> = {}): void => show({ text, ...more });

/** Beside the app, once. One message at a time, above the bar at the bottom. It comes after the page
    itself, and before anything is said: a screen reader only hears a place that was there already. */
export function Toasts() {
  const [ready, setReady] = useState(waiting.length > 0);
  useEffect(() => {
    hurry = () => setReady(true);
    if (waiting.length) hurry();
    return whenQuiet(hurry);
  }, []);
  return ready ? (
    <Suspense>
      <ToastList />
    </Suspense>
  ) : null;
}
