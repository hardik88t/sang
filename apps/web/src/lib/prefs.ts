import { useEffect, useState } from 'react';
import { DEFAULT_EMOJIS, EXTRA_EMOJIS, oneEmoji } from '@sang/core';

export type ThemeChoice = 'system' | 'dark' | 'light';
export type DataMode = 'auto' | 'full' | 'buffer' | 'stream';
export type CaptionSize = 'small' | 'normal' | 'large' | 'huge';
export type EmojiBarSize = 'sm' | 'md' | 'lg';
export type EmojiBarOpacity = 'subtle' | 'medium' | 'solid';
export type EmojiBarStyle = 'compact' | 'expanded';

export interface Prefs {
  theme: ThemeChoice;
  toasts: boolean;
  reactions: boolean;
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
  audioOffsetMs: number;
  dataMode: DataMode;
  autoCleanDownloads: boolean;
  ccSize: CaptionSize;
  emojis: string[] | null;
  /** The on-screen bar's extra emojis after the reaction row (null = built-in set). */
  extraEmojis: string[] | null;
}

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
  audioOffsetMs: 0,
  dataMode: 'full',
  autoCleanDownloads: false,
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

export function myEmojis(p: Prefs = current): string[] {
  const list = p.emojis;
  if (Array.isArray(list) && list.length === DEFAULT_EMOJIS.length && list.every((e) => oneEmoji(e) === e)) {
    return list;
  }
  return [...DEFAULT_EMOJIS];
}

export function myExtraEmojis(p: Prefs = current): string[] {
  const list = p.extraEmojis;
  if (Array.isArray(list) && list.length === EXTRA_EMOJIS.length && list.every((e) => oneEmoji(e) === e)) {
    return list;
  }
  return [...EXTRA_EMOJIS];
}

/** Number of emoji slots you can set: the reaction row, then the bar's extras. */
export const EMOJI_SLOT_COUNT = DEFAULT_EMOJIS.length + EXTRA_EMOJIS.length;

/** Every slot in order: reaction row first (slots 0-7), then the on-screen bar's extras. */
export function allEmojiSlots(p: Prefs = current): string[] {
  return [...myEmojis(p), ...myExtraEmojis(p)];
}

/** What the on-screen bar shows: every slot, each emoji once. */
export function railEmojis(p: Prefs = current): string[] {
  return [...new Set(allEmojiSlots(p))];
}

/**
 * Put `emoji` in `slot` (0-based over allEmojiSlots). If it already sits in
 * another slot, the two swap, so no emoji shows twice.
 */
export function placeEmoji(p: Prefs, slot: number, emoji: string): { emojis: string[]; extraEmojis: string[] } {
  const all = allEmojiSlots(p);
  if (slot < 0 || slot >= all.length) {
    return { emojis: myEmojis(p), extraEmojis: myExtraEmojis(p) };
  }
  const existing = all.indexOf(emoji);
  if (existing !== -1 && existing !== slot) all[existing] = all[slot]!;
  all[slot] = emoji;
  return { emojis: all.slice(0, DEFAULT_EMOJIS.length), extraEmojis: all.slice(DEFAULT_EMOJIS.length) };
}

/** Save placeEmoji's result. */
export function saveEmojiSlot(slot: number, emoji: string): void {
  const next = placeEmoji(current, slot, emoji);
  setPref('emojis', next.emojis);
  setPref('extraEmojis', next.extraEmojis);
}

export function deviceSaveData(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  const c = nav.connection;
  return Boolean(c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g');
}

export function effectiveDataMode(p: Prefs = current): 'full' | 'buffer' | 'stream' {
  if (p.dataMode === 'full' || p.dataMode === 'buffer' || p.dataMode === 'stream') return p.dataMode;
  return deviceSaveData() ? 'buffer' : 'full';
}

export const DATA_MODE_OPTIONS: ReadonlyArray<{ value: DataMode; label: string; desc: (saveData: boolean) => string }> = [
  {
    value: 'auto',
    label: 'Auto (follow device)',
    desc: (sd) => (sd ? 'Data Saver is on, so it keeps a few minutes ready ahead' : 'Saves the whole film while you watch'),
  },
  {
    value: 'full',
    label: 'Save full film',
    desc: () => 'Saves the whole film while you watch, to play offline and skip around instantly',
  },
  {
    value: 'buffer',
    label: 'Save a little ahead',
    desc: () => 'Keeps a few minutes ready ahead of where you are (about 200 MB for Drive films)',
  },
  {
    value: 'stream',
    label: 'Stream only',
    desc: () => 'Saves nothing by itself (Drive films still keep about 200 MB ahead, so Drive doesn’t block you)',
  },
];
