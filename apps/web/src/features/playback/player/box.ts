import type { VideoScreen } from './video.ts';

/** What the film is shown in. The page puts `box` where it likes, and moves it without a cut in picture or sound. */
export function createBox() {
  const box = document.createElement('div');
  const video = document.createElement('video');
  const youtube = document.createElement('div');
  /** Makes only sound: a track the browser can't pick by itself. */
  const sound = document.createElement('audio');
  // `data-on` says which of them is seen, `data-fill` that the picture reaches every edge.
  box.className = 'group/box absolute inset-0';
  video.className =
    'absolute inset-0 size-full object-contain group-data-[on=youtube]/box:invisible group-data-fill/box:object-cover';
  youtube.className = 'pointer-events-none invisible absolute inset-0 *:size-full group-data-[on=youtube]/box:visible';
  video.playsInline = true;
  video.preload = 'auto';
  video.disableRemotePlayback = true; // Sang casts by itself
  box.append(video, youtube, sound);
  return { box, video, youtube, sound };
}
export type Box = ReturnType<typeof createBox>;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The film's own picture on the page, without the bars beside it. null: it isn't known. */
export function pictureOnPage(on: string, parts: Box, screen: VideoScreen): Rect | null {
  if (on !== 'video' && on !== 'youtube') return null;
  const el = on === 'video' ? parts.video : parts.youtube;
  const r = el.getBoundingClientRect();
  const own = on === 'video' ? screen.picture() : { width: 16, height: 9 };
  if (!own || !r.width || !r.height) return null;
  const fill = on === 'video' && getComputedStyle(el).objectFit === 'cover';
  const scale = (fill ? Math.max : Math.min)(r.width / own.width, r.height / own.height);
  const width = Math.min(r.width, own.width * scale);
  const height = Math.min(r.height, own.height * scale);
  return { x: r.x + (r.width - width) / 2, y: r.y + (r.height - height) / 2, width, height };
}
