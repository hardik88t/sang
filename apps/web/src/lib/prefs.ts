import { useEffect, useState } from 'react';
import { DEFAULT_EMOJIS, EXTRA_EMOJIS, oneEmoji } from '@sang/core';

export type ThemeChoice = 'system' | 'dark' | 'light';
export type CaptionSize = 'small' | 'normal' | 'large' | 'huge';
/** 'clear': Sang's own (clearVoice.ts). 'standard': the browser's. 'original': none. */
export type NoiseCancel = 'clear' | 'standard' | 'original';
export type EmojiBarSize = 'sm' | 'md' | 'lg';
export type EmojiBarOpacity = 'subtle' | 'medium' | 'solid';
export type EmojiBarStyle = 'compact' | 'expanded';

export interface Prefs {
  theme: ThemeChoice;
  toasts: boolean;
  reactions: boolean;
  /** Special effects: the glow at the edges (EMOJI_FX) and lib/emojiFx.ts. */
  emojiEffects: boolean;
  emojiBarSize: EmojiBarSize;
  emojiBarOpacity: EmojiBarOpacity;
  emojiBarStyle: EmojiBarStyle;
  /** The reactions row in fullscreen: beside the video, or in its chat when that's open. */
  emojiRow: boolean;
  cinema: boolean;
  duck: boolean;
  headphones: boolean;
  avoidBluetoothMic: boolean;
  noiseCancel: NoiseCancel;
  audioOffsetMs: number;
  /** Delete films not watched in 7 days: lib/tidy.ts. (`autoCleanDownloads`, before this, was off unless turned on.) */
  tidyDownloads: boolean;
  ccSize: CaptionSize;
  /** Your reactions: see myBar. null = the built-in ones. */
  emojis: string[] | null;
  extraEmojis: string[] | null;
}

export const EFFECTS_NOTE = 'A glow at the edges, and more when people tap fast or together: try ❤️ 😂 🔥 👏 😭';

const KEY = 'wp-prefs';

export const DEFAULT_PREFS: Prefs = {
  theme: 'system',
  toasts: true,
  reactions: true,
  emojiEffects: true,
  emojiBarSize: 'md',
  emojiBarOpacity: 'medium',
  emojiBarStyle: 'expanded',
  emojiRow: true,
  cinema: false,
  duck: false,
  headphones: false,
  avoidBluetoothMic: false,
  noiseCancel: 'clear',
  audioOffsetMs: 0,
  tidyDownloads: true,
  ccSize: 'normal',
  emojis: null,
  extraEmojis: null,
};

function readPrefs(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let current: Prefs = readPrefs();
const listeners = new Set<() => void>();

export function applyTheme(theme: ThemeChoice = current.theme): void {
  const light = theme === 'light' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.classList.toggle('dark', !light);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', light ? '#ffffff' : '#0f0f0f');
}

if (typeof window !== 'undefined') {
  applyTheme(current.theme);
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (current.theme === 'system') applyTheme('system');
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    current = readPrefs();
    applyTheme(current.theme);
    listeners.forEach((fn) => fn());
  });
}

export function getPrefs(): Prefs {
  return current;
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]): void {
  current = { ...current, [key]: value };
  localStorage.setItem(KEY, JSON.stringify(current));
  if (key === 'theme') applyTheme(value as ThemeChoice);
  listeners.forEach((fn) => fn());
}

export function usePrefs(): [Prefs, typeof setPref] {
  const [snap, setSnap] = useState<Prefs>(current);
  useEffect(() => {
    const fn = () => setSnap(current);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);
  return [snap, setPref];
}

const emojiList = (list: string[] | null, builtIn: readonly string[]): readonly string[] => (
  Array.isArray(list) && list.every((e) => oneEmoji(e) === e) ? list : builtIn
);

/** Your reactions, in order, each once: the bar over the video and the row in the chat. */
export function myBar(p: Prefs = current): string[] {
  const all = [...new Set([...emojiList(p.emojis, DEFAULT_EMOJIS), ...emojiList(p.extraEmojis, EXTRA_EMOJIS)])];
  return all.length ? all : [...DEFAULT_EMOJIS];
}

/** Any number of them. (`extraEmojis` is from when the bar had two parts.) */
export function setBar(list: string[]): void {
  setPref('emojis', list);
  setPref('extraEmojis', []);
}

export function resetBar(): void {
  setPref('emojis', null);
  setPref('extraEmojis', null);
}

/** How the bar looks, docked or floating: even "Subtle" stays readable over a bright film. */
export const emojiBarLook = (p: Prefs) => ({
  back: p.emojiBarOpacity === 'solid'
    ? 'bg-[#181818]/95'
    : p.emojiBarOpacity === 'subtle'
      ? 'bg-black/55 opacity-90 hover:opacity-100 focus-within:opacity-100'
      : 'bg-black/72',
  size: p.emojiBarSize === 'sm' ? 'h-8 w-8 text-lg' : p.emojiBarSize === 'lg' ? 'h-11 w-11 text-2xl' : 'h-9 w-9 text-xl',
});

/** Data Saver is on, or the connection is very slow. */
export function deviceSaveData(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  const c = nav.connection;
  return Boolean(c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g');
}
