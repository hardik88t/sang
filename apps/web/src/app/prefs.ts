import { createStore, type Readable } from '@sang/kit';
import { LANGUAGES, type Language } from '@sang/words';

/** What someone set for themselves on this device. The server never hears of it. */
export interface Prefs {
  theme: 'system' | 'dark' | 'light';
  /** What Sang says itself in. `system`: the first of the device's languages that Sang speaks. */
  language: 'system' | Language;
  /** New messages over the film while the chat is closed. */
  toasts: boolean;
  /** Emoji that float over the film. */
  reactions: boolean;
  effects: boolean;
  /** Lower the film while people talk. */
  duck: boolean;
  /** Wired headphones: no echo cancelling. */
  wired: boolean;
  /** This device's own mic, so Bluetooth stays in stereo. */
  bluetooth: boolean;
  noise: 'clear' | 'standard' | 'original';
  /** Films nobody watched for 7 days leave this device by themselves. */
  tidy: boolean;
  /** Save films only over Wi-Fi. */
  wifiOnly: boolean;
}
export type SetPref = <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;

const FIRST: Prefs = {
  theme: 'system',
  language: 'system',
  toasts: true,
  reactions: true,
  effects: true,
  duck: false,
  wired: false,
  bluetooth: false,
  noise: 'clear',
  tidy: true,
  wifiOnly: false,
};
// early.js reads the same place before the first paint.
const PLACE = 'sang:prefs';

/** Only what we know and only of the right kind: an old or a broken value falls back to the first one. */
export function readPrefs(saved: string | null): Prefs {
  let kept: Record<string, unknown> = {};
  try {
    kept = Object(JSON.parse(saved ?? '{}'));
  } catch {}
  const choices: Partial<Record<keyof Prefs, readonly unknown[]>> = {
    theme: ['system', 'dark', 'light'],
    language: ['system', ...LANGUAGES],
    noise: ['clear', 'standard', 'original'],
  };
  const good = Object.entries(FIRST).filter(([key, first]) => {
    const value = kept[key];
    return choices[key as keyof Prefs]?.includes(value) ?? typeof value === typeof first;
  });
  return { ...FIRST, ...Object.fromEntries(good.map(([key]) => [key, kept[key]])) };
}

const saved = () => {
  try {
    return localStorage.getItem(PLACE);
  } catch {
    return null; // a browser that keeps nothing: the first values, for this visit
  }
};
const store = createStore<Prefs>(readPrefs(typeof localStorage === 'undefined' ? null : saved()));
export const prefs: Readable<Prefs> = store;
export const setPref: SetPref = (key, value) => {
  store.update((now) => ({ ...now, [key]: value }));
  try {
    localStorage.setItem(PLACE, JSON.stringify(store.get()));
  } catch {}
};

/** Keeps the look of the page with the choice, and with the device when that is the choice. */
export function watchTheme() {
  const light = window.matchMedia('(prefers-color-scheme: light)');
  const show = () => {
    const { theme } = store.get();
    const now = theme === 'system' ? (light.matches ? 'light' : 'dark') : theme;
    document.documentElement.dataset.theme = now;
    for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]'))
      tag.content = getComputedStyle(document.documentElement).getPropertyValue('--bg');
  };
  show();
  store.subscribe(show);
  light.addEventListener('change', show);
  // Changed in another tab.
  window.addEventListener('storage', (event) => event.key === PLACE && store.set(readPrefs(event.newValue)));
}
