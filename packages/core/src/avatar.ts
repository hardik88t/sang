// Deterministic offline DiceBear SVG avatars:
// - Users: DiceBear 'glyphs' style (clean geometric glyphs)
// - Rooms: Geometric pattern style (room-pfp.json)
// Zero network requests, works 100% offline in PWA mode, served as Data URIs
// so multiple instances on a page never collide on SVG DOM ids.
import { Avatar, Style, type StyleDefinition } from '@dicebear/core';
import glyphsStyle from '@dicebear/styles/glyphs.json';
import roomPfpStyle from './room-pfp.json';

const userStyleInstance = new Style(glyphsStyle as unknown as StyleDefinition);
const roomStyleInstance = new Style(roomPfpStyle as unknown as StyleDefinition);

const userSvgCache = new Map<string, string>();
const userUriCache = new Map<string, string>();
const roomSvgCache = new Map<string, string>();
const roomUriCache = new Map<string, string>();

function normalizeSeed(name: string, fallback: string): string {
  return String(name || '').trim().toLowerCase() || fallback;
}

export function avatarSvg(name: string): string {
  const seed = normalizeSeed(name, 'user');
  const hit = userSvgCache.get(seed);
  if (hit) return hit;
  const svg = new Avatar(userStyleInstance, { seed }).toString();
  userSvgCache.set(seed, svg);
  return svg;
}

export function avatarDataUri(name: string): string {
  const seed = normalizeSeed(name, 'user');
  const hit = userUriCache.get(seed);
  if (hit) return hit;
  const uri = new Avatar(userStyleInstance, { seed }).toDataUri();
  userUriCache.set(seed, uri);
  return uri;
}

export function roomAvatarSvg(name: string): string {
  const seed = normalizeSeed(name, 'room');
  const hit = roomSvgCache.get(seed);
  if (hit) return hit;
  const svg = new Avatar(roomStyleInstance, { seed }).toString();
  roomSvgCache.set(seed, svg);
  return svg;
}

export function roomAvatarDataUri(name: string): string {
  const seed = normalizeSeed(name, 'room');
  const hit = roomUriCache.get(seed);
  if (hit) return hit;
  const uri = new Avatar(roomStyleInstance, { seed }).toDataUri();
  roomUriCache.set(seed, uri);
  return uri;
}
