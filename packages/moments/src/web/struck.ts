// A heart that breaks in two, and a ball hit across the film.
import { drop, make } from './bits.ts';

/** Where the heart breaks: down its middle in a zigzag, in % of its width. */
const CRACK = [50, 58, 43, 57, 44, 50];
const half = (side: 'left' | 'right') => {
  const down = CRACK.map((x, i) => `${x}% ${-20 + (i * 140) / (CRACK.length - 1)}%`);
  const edge = side === 'left' ? '-20%' : '120%';
  return `polygon(${edge} -20%, ${down.join(', ')}, ${edge} 120%)`;
};

/** It comes whole, trembles, and its halves tip over and fall away from each other. */
export function heartbreak(layer: HTMLElement) {
  const { clientWidth: w, clientHeight: h } = layer;
  const size = Math.min(h * 0.42, 180);
  for (const side of ['left', 'right'] as const) {
    const out = side === 'left' ? -1 : 1;
    const el = make('sang-fx-emoji', '💔');
    el.style.fontSize = `${size}px`;
    el.style.clipPath = half(side);
    el.style.transformOrigin = '50% 90%';
    const at = (
      offset: number,
      x: number,
      y: number,
      turn: number,
      scale: number,
      opacity: number,
      easing = 'ease-out',
    ) => ({
      transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) rotate(${turn}deg) scale(${scale})`,
      opacity,
      offset,
      easing,
    });
    drop(
      layer,
      el,
      [w / 2, h * 0.45],
      [
        at(0, 0, 0, 0, 0.3, 0),
        at(0.14, 0, 0, 0, 1.08, 1),
        at(0.2, 0, 0, -3, 1, 1),
        at(0.26, 0, 0, 3, 1, 1),
        at(0.32, 0, 0, 0, 1, 1),
        at(0.5, out * size * 0.16, 0, out * 14, 1, 1, 'ease-in'),
        at(1, out * size * 0.55, h * 0.45, out * 55, 0.9, 0),
      ],
      { duration: 1800 },
    );
  }
}

const BAT_MS = 1300;
/** In the middle of its swing it hits the ball, which lies waiting until then. */
const HIT_MS = 270;
const STEPS = 12;

/** A bat swings in the corner, and the ball flies over the film in a high curve and out at the other side. */
export function six(layer: HTMLElement) {
  const { clientWidth: w, clientHeight: h } = layer;
  const bat = make('sang-fx-emoji', '🏏');
  const size = Math.min(h * 0.3, 110);
  bat.style.fontSize = `${size}px`;
  const [x, y] = [size * 0.7, h - size * 0.65];
  const at = (offset: number, turn: number, opacity: number) => ({
    transform: `translate(-50%, -50%) rotate(${turn}deg)`,
    opacity,
    offset,
    easing: 'ease-in-out',
  });
  const swing = [at(0, 30, 0), at(0.12, 45, 1), at(0.3, -50, 1), at(0.75, -50, 1), at(1, -50, 0)];
  drop(layer, bat, [x, y], swing, { duration: BAT_MS });

  const ball = make('sang-fx-ball');
  const wide = Math.min(h * 0.13, 46);
  ball.style.width = ball.style.height = `${wide}px`;
  const far = w - x + wide * 2;
  // It's at its highest past the middle, still in the picture, and on its way down when it leaves.
  const up = y - h * 0.16;
  const path = Array.from({ length: STEPS + 1 }, (_, i) => {
    const part = i / STEPS;
    const rise = 1 - ((part - 0.6) / 0.6) ** 2;
    return {
      transform: `translate(${part * far}px, ${-up * rise}px) rotate(${part * 900}deg) scale(${0.6 + 0.8 * Math.sin(part * Math.PI)})`,
    };
  });
  drop(layer, ball, [x - wide / 2, y - wide / 2], path, { duration: 1300, delay: HIT_MS });
}
