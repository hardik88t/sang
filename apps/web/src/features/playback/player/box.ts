/** What the film is shown in. The page puts `box` where it likes, and moves it without a cut in picture or sound. */
export function createBox() {
  const box = document.createElement('div');
  const video = document.createElement('video');
  const youtube = document.createElement('div');
  /** Makes only sound: a track the browser can't pick by itself. */
  const sound = document.createElement('audio');
  // `data-on` says which of them is seen, `data-fill` that the picture reaches every edge. The app's own picture is none
  // of them: it lies under the page, which is clear there.
  box.className = 'group/box absolute inset-0';
  video.className =
    'absolute inset-0 size-full object-contain group-data-[on=app]/box:invisible group-data-[on=youtube]/box:invisible group-data-fill/box:object-cover';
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

export interface Size {
  width: number;
  height: number;
}

/** The whole picture on the page. It's bigger than its box when it reaches every edge. null: its size isn't known. */
export function wholePicture(box: HTMLElement, own: Size | null, fill: boolean): Rect | null {
  const r = box.getBoundingClientRect();
  if (!own || !r.width || !r.height) return null;
  const scale = (fill ? Math.max : Math.min)(r.width / own.width, r.height / own.height);
  const [width, height] = [own.width * scale, own.height * scale];
  return { x: r.x + (r.width - width) / 2, y: r.y + (r.height - height) / 2, width, height };
}

/** What of it is seen in its box, without the bars beside it. */
export function seenPicture(box: HTMLElement, own: Size | null, fill: boolean): Rect | null {
  const all = wholePicture(box, own, fill);
  if (!all) return null;
  const r = box.getBoundingClientRect();
  const [x, y] = [Math.max(r.x, all.x), Math.max(r.y, all.y)];
  return { x, y, width: Math.min(r.width, all.width), height: Math.min(r.height, all.height) };
}
