import { useEffect, useState } from 'react';
import { DEFAULT_EMOJIS, oneEmoji } from '@sang/core';

export type ThemeChoice = 'system' | 'dark' | 'light';
export type DataMode = 'auto' | 'full' | 'buffer' | 'stream';

export interface Prefs {
  theme: ThemeChoice;
  toasts: boolean;
  reactions: boolean;
  cinema: boolean;
  duck: boolean;
  headphones: boolean;
  dataMode: DataMode;
  emojis: string[] | null;
}

const KEY = 'wp-prefs';

export const DEFAULT_PREFS: Prefs = {
  theme: 'system',
  toasts: true,
  reactions: true,
  cinema: false,
  duck: false,
  headphones: false,
  dataMode: 'auto',
  emojis: null,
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
  if (meta) meta.setAttribute('content', light ? '#f8f8fa' : '#0b0b0f');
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

export function deviceSaveData(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
  const c = nav.connection;
  return Boolean(c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g');
}

export function effectiveDataMode(p: Prefs = current): 'full' | 'buffer' | 'stream' {
  if (p.dataMode === 'full' || p.dataMode === 'buffer' || p.dataMode === 'stream') return p.dataMode;
  return deviceSaveData() ? 'buffer' : 'full';
}
