import type { NativePlayer } from '@sang/bridge/web';
import './under.css';

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** More pixels than this nobody sees in a corner, and fewer do for what is blurred anyway. */
const CORNER = 640;
const GLASS_WIDE = 320;
/** In the same place for so many pictures of the screen: it has arrived. */
const ARRIVED = 3;
/** What blurs the film behind it. */
const GLASS = '.sang-bar, .sang-bar-zone';

/**
 * Films the app plays by itself lie under the page (docs/android.md). This clears the page for them and tells the app
 * where the film is, each time it moves. Everything else on the page goes on lying over it.
 *
 * In two places the page has to have the picture itself, so there the app sends it, small, and it is drawn here:
 * - In a corner of another page. That page moves behind it, and a clear place in it would always come too late.
 * - Behind the emoji bar, whose glass can only blur what is on the page.
 */
export function createUnder(app: NativePlayer) {
  const page = document.documentElement;
  const canvas = document.createElement('canvas');
  canvas.className = 'absolute inset-0 size-full object-contain group-data-fill/box:object-cover';
  let box: HTMLElement | null = null;
  let picture: () => Rect | null = () => null;
  let stage: HTMLElement | null = null;
  let corner = false;
  let clear = true; // the page, where the film is
  let glass: HTMLElement[] = [];
  let said = '';
  let same = 0;
  let asked = 0;
  let drawing = false;
  let last: number | undefined;
  let ends = new AbortController();

  const soon = () => {
    same = 0;
    asked ||= requestAnimationFrame(look);
  };
  const size = new ResizeObserver(soon);
  // At once, before the change is drawn: or the page would be clear, or not, one picture too long.
  const frame = new MutationObserver(look);

  function look() {
    cancelAnimationFrame(asked);
    asked = 0;
    const now = box?.closest<HTMLElement>('[data-stage]') ?? null;
    if (now !== stage) {
      stage = now;
      frame.disconnect();
      const room = stage?.closest('section');
      const attributeFilter = ['class', 'style', 'data-corner', 'data-fill'];
      if (room) frame.observe(room, { subtree: true, childList: true, attributeFilter });
    }
    corner = stage?.dataset.corner !== undefined;
    glass = stage && !corner ? [...stage.querySelectorAll<HTMLElement>(GLASS)] : [];
    page.toggleAttribute('data-under', clear && Boolean(stage) && !corner);
    canvas.hidden = !clear || (!corner && !glass.length);
    canvas.style.clipPath = box && glass.length ? cut(box, glass) : '';
    if (!canvas.hidden) void draw();

    const place = stage ? placeOf(stage, picture()) : {};
    const text = JSON.stringify(place);
    same = text === said ? same + 1 : 0;
    // In a corner it lies anywhere under the page, only not nowhere: without a place there are no pictures.
    if (same === 0 && !(corner && said.includes('stage'))) app.place(place);
    said = text;
    if (same < ARRIVED) asked = requestAnimationFrame(look);
  }

  async function draw() {
    if (drawing) return;
    drawing = true;
    try {
      while (!canvas.hidden) {
        const shape = picture();
        if (!shape) break;
        const w = Math.min(corner ? CORNER : GLASS_WIDE, Math.round(shape.width * devicePixelRatio));
        const h = Math.round((w * shape.height) / shape.width);
        const next = await app.picture({ w, h, after: last });
        const image = new Image();
        image.src = `data:image/jpeg;base64,${next.jpeg}`;
        await image.decode();
        last = next.n;
        if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
        canvas.getContext('2d')?.drawImage(image, 0, 0);
      }
    } catch {
      // The film is gone. What the app says of the next one starts this again.
    } finally {
      drawing = false;
    }
  }

  function hide() {
    if (!box) return;
    ends.abort();
    size.disconnect();
    canvas.remove();
    box = null;
    look();
    cancelAnimationFrame(asked);
    asked = 0;
  }

  return {
    /** The app's film is in `where` from now on, wherever the page puts that. `whole`: all of the picture, on the page,
        which is bigger than its box when it's zoomed. null: nobody knows its size yet. `seen`: or it only lies there,
        under a page that still draws the film itself. */
    show(where: HTMLElement, whole: () => Rect | null, seen = true) {
      if (box === where && seen && !clear) {
        clear = true;
        look();
        return;
      }
      hide();
      clear = seen;
      box = where;
      picture = whole;
      box.append(canvas);
      size.observe(box);
      ends = new AbortController();
      const { signal } = ends;
      const mine = (event: Event) => box && event.target instanceof Node && event.target.contains(box) && soon();
      document.addEventListener('transitionrun', mine, { signal });
      // An effect that shakes the picture (features/reactions/FilmReactions.tsx).
      document.addEventListener('film-moves', soon, { signal });
      window.addEventListener('resize', soon, { signal });
      // By then whoever knows the picture's size has heard it too.
      signal.addEventListener('abort', app.onState(soon));
      look();
    },
    hide,
  };
}
export type Under = ReturnType<typeof createUnder>;

function placeOf(stage: HTMLElement, picture: Rect | null) {
  const behind = getComputedStyle(stage).getPropertyValue('--behind').trim();
  return {
    stage: rounded(stage.getBoundingClientRect()),
    ...(picture && { picture: rounded(picture) }),
    ...(behind && { behind }),
  };
}

function rounded(r: Rect) {
  const tenth = (n: number) => Math.round(n * 10) / 10;
  return { x: tenth(r.x), y: tenth(r.y), w: tenth(r.width), h: tenth(r.height) };
}

/** Only behind these, in the box's own measure, which may be zoomed. */
function cut(box: HTMLElement, parts: HTMLElement[]): string {
  const all = box.getBoundingClientRect();
  const zoom = all.width / box.clientWidth || 1;
  const shapes = parts.map((part) => {
    const r = part.getBoundingClientRect();
    const [x, y, w, h] = [(r.x - all.x) / zoom, (r.y - all.y) / zoom, r.width / zoom, r.height / zoom];
    const round = Math.min(Number.parseFloat(getComputedStyle(part).borderTopLeftRadius) / zoom || 0, w / 2, h / 2);
    const turn = (dx: number, dy: number) => `a${round} ${round} 0 0 1 ${dx * round} ${dy * round}`;
    return (
      `M${x + round} ${y}h${w - 2 * round}${turn(1, 1)}v${h - 2 * round}${turn(-1, 1)}` +
      `h${2 * round - w}${turn(-1, -1)}v${2 * round - h}${turn(1, -1)}z`
    );
  });
  return `path("${shapes.join('')}")`;
}
