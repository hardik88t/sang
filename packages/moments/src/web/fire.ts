import { rand } from './rand.ts';

const BURN_MS = 1200;
const FRAME_MS = 33;

/**
 * Fire on a small canvas, stretched along the bottom edge: each dot takes the heat of one below it, less a
 * little. With nothing feeding it, it dies down.
 */
export function createFire(layer: HTMLElement) {
  let flame: { until: number; frame: number } | null = null;

  function burn() {
    const until = performance.now() + BURN_MS;
    if (flame) {
      flame.until = Math.max(flame.until, until);
      return;
    }
    const dot = Math.max(3, layer.clientWidth / 170);
    const W = Math.ceil(layer.clientWidth / dot);
    const H = Math.ceil((layer.clientHeight * 0.42) / dot);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx || !W || !H) return;
    canvas.className = 'sang-fx-flame';
    canvas.width = W;
    canvas.height = H;
    layer.append(canvas);
    const heat = new Float32Array(W * H);
    const img = ctx.createImageData(W, H);
    const me = { until, frame: 0 };
    flame = me;
    let fuel = 0;
    let then = 0;
    const draw = (now: number) => {
      me.frame = requestAnimationFrame(draw);
      if (now - then < FRAME_MS) return;
      then = now;
      fuel = now < me.until ? Math.min(1, fuel + 0.12) : Math.max(0, fuel - 0.012);
      if (!fuel) {
        cancelAnimationFrame(me.frame);
        canvas.remove();
        if (flame === me) flame = null;
        return;
      }
      spread(heat, W, H, fuel, now);
      paint(heat, img.data);
      ctx.putImageData(img, 0, 0);
    };
    me.frame = requestAnimationFrame(draw);
  }

  return {
    burn,
    stop() {
      if (flame) cancelAnimationFrame(flame.frame);
      flame = null;
    },
  };
}

function spread(heat: Float32Array, W: number, H: number, fuel: number, now: number) {
  // Hotter and cooler places drift along the edge: the tongues of the flame.
  for (let x = 0; x < W; x++) {
    const wave =
      Math.sin(x * 0.21 + now / 310) + Math.sin(x * 0.083 - now / 470) + Math.sin(x * 0.47 + now / 190) * 0.6;
    heat[(H - 1) * W + x] = fuel * Math.min(1, Math.max(0.3, 0.72 + wave * 0.17) * rand(0.85, 1.1));
  }
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W; x++) {
      const from = (y + 1) * W + Math.min(W - 1, Math.max(0, x + Math.round(rand(-1.2, 1.2))));
      heat[y * W + x] = Math.max(0, (heat[from] ?? 0) - Math.random() * (1.9 / H));
    }
  }
}

function paint(heat: Float32Array, to: Uint8ClampedArray) {
  heat.forEach((h, i) => {
    to[i * 4] = 255;
    to[i * 4 + 1] = Math.min(235, h * h * 260 + 24);
    to[i * 4 + 2] = h > 0.8 ? (h - 0.8) * 600 : 10;
    to[i * 4 + 3] = Math.min(225, h * 330);
  });
}
