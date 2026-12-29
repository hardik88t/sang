// Draws the special effects (effects.ts) over the film, in a layer of their own that
// takes no taps. Only transform and opacity move, so the film underneath isn't drawn
// again. They play even with the device's animations off: "Special effects" in
// Settings is what turns them off. The look was made by hand; change it with care.
import { HEARTS_QUIET, type Effect } from './effects';

/** The two things outside the layer that move with an effect. */
export interface StageHooks {
  /** The film itself, whatever plays it. */
  film: () => Iterable<HTMLElement>;
  /** The call's circles. */
  circles: () => Iterable<HTMLElement>;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
// The most emojis in one burst, so a phone keeps up.
const MOST = 44;
const BURN_MS = 1200;

const make = (cls: string, text = '') => {
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = text;
  return el;
};

export function createStage(layer: HTMLElement, hooks: StageHooks) {
  let bubble: HTMLElement | null = null;
  let hearts: string[] = [];
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let flame: { until: number; canvas: HTMLCanvasElement; frame: number } | null = null;

  // Emojis flying out of a point, and one big one there first.
  function burst(emojis: string[], count: number, x: number, y: number, big?: string) {
    const { width, height } = layer.getBoundingClientRect();
    if (big) {
      const el = layer.appendChild(make('sang-fx-emoji', big));
      el.style.cssText = `left:${x}px;top:${y}px;font-size:${Math.min(height * 0.42, 200)}px`;
      void el.animate(
        [{ transform: 'translate(-50%,-50%) scale(0)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.35, easing: 'ease-in' }, { transform: 'translate(-50%,-50%) scale(1.7)', opacity: 0 }],
        { duration: 900, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.3)', fill: 'forwards' },
      ).finished.finally(() => el.remove());
    }
    const n = Math.min(MOST, count);
    for (let i = 0; i < n; i++) {
      const el = layer.appendChild(make('sang-fx-emoji', emojis[i % emojis.length]));
      const angle = (i / n) * Math.PI * 2 + rand(-0.25, 0.25);
      const far = rand(0.3, 1);
      const dx = Math.cos(angle) * far * width * 0.62;
      const dy = Math.sin(angle) * far * height * 0.8 - height * 0.12;
      const end = i % 7 === 0 ? 3.2 : rand(0.9, 1.7); // a few come right at you
      const turn = rand(-70, 70);
      el.style.cssText = `left:${x}px;top:${y}px;font-size:${rand(22, 34)}px`;
      void el.animate(
        [
          { transform: 'translate(-50%,-50%) scale(0.3)', opacity: 1 },
          { transform: `translate(calc(-50% + ${dx * 0.75}px), calc(-50% + ${dy * 0.85}px)) scale(${end * 0.8}) rotate(${turn * 0.6}deg)`, opacity: 1, offset: 0.45, easing: 'ease-out' },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy + height * 0.14}px)) scale(${end}) rotate(${turn}deg)`, opacity: 0 },
        ],
        { duration: rand(1100, 1900), delay: big ? 260 : 0, easing: 'cubic-bezier(0.15, 0.8, 0.4, 1)', fill: 'both' },
      ).finished.finally(() => el.remove());
    }
  }

  function pop() {
    if (!bubble) return;
    const box = bubble.getBoundingClientRect();
    const at = layer.getBoundingClientRect();
    const [x, y] = [box.x - at.x + box.width / 2, box.y - at.y + box.height / 2];
    const old = bubble;
    bubble = null;
    void old.animate([{ transform: 'translateX(-50%) scale(1)', opacity: 1 }, { transform: 'translateX(-50%) scale(1.9)', opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }).finished.finally(() => old.remove());
    burst(hearts, 10 + hearts.length * 1.5, x, y);
    hearts = [];
  }

  function collect(more: string[]) {
    clearTimeout(quiet);
    quiet = setTimeout(pop, HEARTS_QUIET);
    hearts.push(...more);
    if (!bubble) {
      bubble = layer.appendChild(make('sang-fx-bubble'));
      void bubble.animate([{ transform: 'translateX(-50%) scale(0)' }, { transform: 'translateX(-50%) scale(1)' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.4)' });
    }
    // Grows with every heart, quickly at first.
    const most = Math.min(layer.clientHeight * 0.46, 190);
    const size = 56 + (most - 56) * (1 - Math.exp(-(hearts.length - 4) / 16));
    bubble.style.width = bubble.style.height = `${size}px`;
    void bubble.animate([{ scale: '1' }, { scale: '1.09' }, { scale: '1' }], { duration: 180, easing: 'ease-out' });
    for (const emoji of more) {
      const i = bubble.childElementCount;
      if (i >= 26) break;
      const el = bubble.appendChild(make('sang-fx-emoji', emoji));
      // Packed from the middle out, like seeds in a sunflower.
      const r = 40 * Math.sqrt((i + 0.4) / 26);
      el.style.cssText = `left:${50 + r * Math.cos(i * 2.4)}%;top:${50 + r * Math.sin(i * 2.4)}%;font-size:22px`;
      void el.animate([{ transform: 'translate(-50%, 90px) scale(0.4)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }], { duration: 240, easing: 'ease-out' });
    }
  }

  // Fire on a small canvas, stretched along the bottom edge: each dot takes the
  // heat of one below it, less a little. With nothing feeding it, it dies down.
  function burn() {
    const until = performance.now() + BURN_MS;
    if (flame) { flame.until = Math.max(flame.until, until); return; }
    const dot = Math.max(3, layer.clientWidth / 170);
    const W = Math.ceil(layer.clientWidth / dot);
    const H = Math.ceil((layer.clientHeight * 0.42) / dot);
    const canvas = layer.appendChild(document.createElement('canvas'));
    canvas.className = 'sang-fx-flame';
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    const heat = new Float32Array(W * H);
    const img = ctx.createImageData(W, H);
    let fuel = 0;
    let then = 0;
    const me = flame = { until, canvas, frame: 0 };
    const draw = (now: number) => {
      me.frame = requestAnimationFrame(draw);
      if (now - then < 33) return;
      then = now;
      fuel = now < me.until ? Math.min(1, fuel + 0.12) : Math.max(0, fuel - 0.012);
      if (!fuel) { cancelAnimationFrame(me.frame); canvas.remove(); if (flame === me) flame = null; return; }
      // Hotter and cooler places drift along the edge: the tongues of the flame.
      for (let x = 0; x < W; x++) {
        const wave = Math.sin(x * 0.21 + now / 310) + Math.sin(x * 0.083 - now / 470) + Math.sin(x * 0.47 + now / 190) * 0.6;
        heat[(H - 1) * W + x] = fuel * Math.min(1, Math.max(0.3, 0.72 + wave * 0.17) * rand(0.85, 1.1));
      }
      for (let y = 0; y < H - 1; y++) {
        for (let x = 0; x < W; x++) {
          const from = (y + 1) * W + Math.min(W - 1, Math.max(0, x + Math.round(rand(-1.2, 1.2))));
          heat[y * W + x] = Math.max(0, heat[from]! - Math.random() * (1.9 / H));
        }
      }
      for (let i = 0; i < heat.length; i++) {
        const h = heat[i]!;
        img.data[i * 4] = 255;
        img.data[i * 4 + 1] = Math.min(235, h * h * 260 + 24);
        img.data[i * 4 + 2] = h > 0.8 ? (h - 0.8) * 600 : 10;
        img.data[i * 4 + 3] = Math.min(225, h * 330);
      }
      ctx.putImageData(img, 0, 0);
    };
    me.frame = requestAnimationFrame(draw);
  }

  function shake() {
    const hop = (x: number, y: number, r: number) => ({ transform: `translate(${x}px, ${y}px) rotate(${r}deg) scale(1.025)` });
    const steps = [{ transform: 'none' }, hop(-6, 2, -0.5), hop(6, -3, 0.5), hop(-5, -2, -0.4), hop(5, 3, 0.4), hop(-3, 1, -0.2), hop(2, -1, 0.1), { transform: 'none' }];
    for (const el of hooks.film()) el.animate(steps, { duration: 520, composite: 'add' });
  }

  // A hop along the call circles, left to right. Where they sit, and their size, stay.
  function applaud() {
    const circles = [...hooks.circles()].sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x);
    circles.forEach((el, i) => {
      for (let round = 0; round < 2; round++) {
        el.animate([{ transform: 'none' }, { transform: 'translateY(-12px) scale(1.06)', easing: 'ease-in' }, { transform: 'none' }], { duration: 420, delay: i * 110 + round * 440, easing: 'ease-out', composite: 'add' });
      }
    });
  }

  function dim(sad: boolean) {
    const el = layer.insertBefore(make('sang-fx-dim'), layer.firstChild);
    if (sad) el.style.background = 'rgba(4, 12, 32, 0.92)';
    void el.animate([{ opacity: 0 }, { opacity: 0.6, offset: sad ? 0.3 : 0.08 }, { opacity: 0.6, offset: 0.6 }, { opacity: 0 }], { duration: sad ? 1900 : 1300, easing: 'ease-in-out' }).finished.finally(() => el.remove());
  }

  // Bits thrown up from the bottom edge, or falling from the top.
  const drop = (el: HTMLElement, x: number, y: number, frames: Keyframe[], opts: KeyframeAnimationOptions) => {
    layer.appendChild(el);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    void el.animate(frames, { fill: 'both', ...opts }).finished.finally(() => el.remove());
  };

  function popcorn() {
    const { clientWidth: w, clientHeight: h } = layer;
    for (let i = 0; i < 22; i++) {
      const up = rand(0.25, 0.6) * h;
      const side = rand(-0.12, 0.12) * w;
      const turn = rand(-300, 300);
      drop(make('sang-fx-kernel'), rand(0.04, 0.96) * w, h + 12, [
        { transform: 'translate(0, 0) scale(0.4)', easing: 'cubic-bezier(0.15, 0.7, 0.4, 1)' },
        { transform: `translate(${side * 0.6}px, ${-up}px) scale(1.1) rotate(${turn * 0.6}deg)`, offset: 0.45, easing: 'cubic-bezier(0.6, 0, 0.9, 0.5)' },
        { transform: `translate(${side}px, 24px) scale(1) rotate(${turn}deg)` },
      ], { duration: rand(1000, 1500), delay: rand(0, 900) });
    }
  }

  function confetti() {
    const { clientWidth: w, clientHeight: h } = layer;
    const colors = ['#f43f5e', '#facc15', '#22c55e', '#38bdf8', '#a855f7', '#fb923c'];
    for (let i = 0; i < 40; i++) {
      const el = make('sang-fx-confetti');
      el.style.background = colors[i % colors.length]!;
      const left = i % 2 === 0;
      const far = rand(0.05, 0.48) * w * (left ? 1 : -1);
      const turn = rand(360, 1080);
      drop(el, left ? 0 : w, h * 0.35, [
        { transform: 'translate(0, 0) rotate3d(1, 1, 0.4, 0deg)', opacity: 1, easing: 'cubic-bezier(0.1, 0.8, 0.4, 1)' },
        { transform: `translate(${far * 0.8}px, ${-rand(0.1, 0.42) * h}px) rotate3d(1, 1, 0.4, ${turn * 0.4}deg)`, opacity: 1, offset: 0.3, easing: 'ease-in' },
        { transform: `translate(${far}px, ${h * 0.7}px) rotate3d(1, 1, 0.4, ${turn}deg)`, opacity: 0.6 },
      ], { duration: rand(1500, 2300), delay: rand(0, 160) });
    }
  }

  // Lip prints left at the sides, clear of the middle.
  function kisses() {
    const { clientWidth: w, clientHeight: h } = layer;
    for (let i = 0; i < 6; i++) {
      const el = make('sang-fx-emoji', '💋');
      el.style.fontSize = `${Math.min(h * 0.22, rand(44, 76))}px`;
      const lean = `translate(-50%, -50%) rotate(${rand(-28, 28)}deg)`;
      drop(el, w * (i % 2 ? rand(0.78, 0.94) : rand(0.06, 0.22)), h * rand(0.15, 0.8), [
        { transform: `${lean} scale(2.2)`, opacity: 0, easing: 'ease-in' },
        { transform: `${lean} scale(0.92)`, opacity: 0.95, offset: 0.1, easing: 'ease-out' },
        { transform: `${lean} scale(1)`, opacity: 0.9, offset: 0.6 },
        { transform: `${lean} scale(1)`, opacity: 0 },
      ], { duration: 1900, delay: i * 130 });
    }
  }

  // One big one floats across, half see-through.
  function ghost(emoji: string) {
    const { clientWidth: w, clientHeight: h } = layer;
    const el = make('sang-fx-emoji', emoji);
    const size = Math.min(h * 0.5, 170);
    el.style.fontSize = `${size}px`;
    const at = (x: number, y: number, r: number, opacity: number, offset: number) => ({ transform: `translate(${x * (w + size * 2)}px, calc(-50% + ${y}px)) rotate(${r}deg)`, opacity, offset, easing: 'ease-in-out' });
    drop(el, -size * 1.5, h * 0.4, [at(0, 0, -8, 0, 0), at(0.25, -h * 0.12, 6, 0.6, 0.25), at(0.5, h * 0.08, -6, 0.6, 0.5), at(0.75, -h * 0.1, 8, 0.6, 0.75), at(1, 0, 0, 0, 1)], { duration: 3600 });
  }

  return {
    play(fx: Effect): void {
      switch (fx.kind) {
        case 'collect': return collect(fx.emojis);
        case 'together': return burst([fx.emoji], 40, layer.clientWidth / 2, layer.clientHeight / 2, fx.emoji);
        case 'flame': return burn();
        case 'shake': return shake();
        case 'applause': return applaud();
        case 'dim': return dim(fx.sad);
        case 'popcorn': return popcorn();
        case 'confetti': return confetti();
        case 'kisses': return kisses();
        case 'ghost': return ghost(fx.emoji);
      }
    },
    stop() {
      clearTimeout(quiet);
      if (flame) cancelAnimationFrame(flame.frame);
      flame = null;
      bubble = null;
      hearts = [];
      layer.replaceChildren();
    },
  };
}
