import { type ComponentType, useEffect, useState } from 'react';
import { whenQuiet } from './quiet.ts';

export interface Said {
  text: string;
  action?: { label: string; onClick: () => void };
  bad?: boolean;
  /** Until somebody presses it or closes it. */
  stay?: boolean;
}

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
  const [List, setList] = useState<ComponentType | null>(null);
  useEffect(() => {
    let asked = false;
    hurry = () => {
      if (asked) return;
      asked = true;
      import('./toast-list.tsx').then(
        ({ ToastList }) => setList(() => ToastList),
        () => {
          // Nothing can say so. The next thing that's said asks again, and so does the connection coming back.
          asked = false;
          window.addEventListener('online', hurry, { once: true });
        },
      );
    };
    if (waiting.length) hurry();
    return whenQuiet(hurry);
  }, []);
  return List && <List />;
}
