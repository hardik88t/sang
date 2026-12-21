// Deterministic offline DiceBear ('micah') SVG avatars from a username.
// Zero network requests, works offline in PWA mode, never leaks usernames,
// and served via data URI so multiple avatars never collide on SVG DOM ids.
import { createAvatar } from '@dicebear/core';
import { micah } from '@dicebear/collection';

const BG_COLORS = ['b6e3f4', 'c0aede', 'd1d4f9', 'ffd5dc', 'ffdfbf', 'c7f0db', 'fde68a', 'fbcfe8'];

const svgCache = new Map<string, string>();
const uriCache = new Map<string, string>();

export function avatarSvg(name: string): string {
  const seed = String(name || '?').trim().toLowerCase() || '?';
  const hit = svgCache.get(seed);
  if (hit) return hit;
  const svg = createAvatar(micah, {
    seed,
    size: 64,
    radius: 50,
    backgroundColor: BG_COLORS,
  }).toString();
  svgCache.set(seed, svg);
  return svg;
}

export function avatarDataUri(name: string): string {
  const seed = String(name || '?').trim().toLowerCase() || '?';
  const hit = uriCache.get(seed);
  if (hit) return hit;
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(avatarSvg(seed))}`;
  uriCache.set(seed, uri);
  return uri;
}
