// What falls over the film: snow, rain and stars. As short and as light as the popcorn.
import { drop, make } from './bits.ts';
import { rand } from './rand.ts';

/** On a device that asks for less motion far fewer of them fall. */
const some = (n: number) => (matchMedia('(prefers-reduced-motion: reduce)').matches ? Math.ceil(n / 4) : n);

// Each flake sways on its way down. A few are real ones, near enough to see their shape.
export function snow(layer: HTMLElement) {
  const { clientWidth: w, clientHeight: h } = layer;
  const n = some(32);
  for (let i = 0; i < n; i++) {
    const near = i % 4 === 0;
    const el = near ? make('sang-fx-emoji', '❄️') : make('sang-fx-flake');
    const size = near ? rand(16, 28) : rand(5, 10);
    if (near) el.style.fontSize = `${size}px`;
    else el.style.width = el.style.height = `${size}px`;
    const sway = rand(14, 34) * (i % 2 ? 1 : -1);
    const turn = rand(-120, 120);
    const at = (part: number, x: number, opacity: number) => ({
      transform: `translate(${x}px, ${part * (h + size * 2)}px) rotate(${turn * part}deg)`,
      opacity,
      offset: part,
      easing: 'ease-in-out',
    });
    drop(
      layer,
      el,
      [rand(0, 1) * w, -size * 1.5],
      [at(0, 0, 1), at(0.33, sway, 1), at(0.67, -sway, 1), at(1, sway * 0.5, 0.2)],
      { duration: rand(1500, 2300), delay: rand(0, 700) },
    );
  }
}

/** How far the rain leans, in degrees. */
const LEAN = 10;

export function rain(layer: HTMLElement) {
  const { clientWidth: w, clientHeight: h } = layer;
  const aside = Math.tan((LEAN * Math.PI) / 180) * h;
  const n = some(44);
  for (let i = 0; i < n; i++) {
    const el = make('sang-fx-rain');
    const long = rand(18, 34);
    el.style.height = `${long}px`;
    drop(
      layer,
      el,
      [rand(0, w + aside), -long],
      [
        { transform: `translate(0, 0) rotate(${LEAN}deg)` },
        { transform: `translate(${-aside}px, ${h + long}px) rotate(${LEAN}deg)` },
      ],
      { duration: rand(480, 760), delay: rand(0, 1200), easing: 'linear' },
    );
  }
}

// From the top right to the left, each with its tail behind it, and gone before it lands.
export function stars(layer: HTMLElement) {
  const { clientWidth: w, clientHeight: h } = layer;
  const n = some(10);
  for (let i = 0; i < n; i++) {
    const el = make('sang-fx-star', '⭐');
    const size = i % 3 === 0 ? rand(24, 32) : rand(13, 20);
    el.style.fontSize = `${size}px`;
    const far = rand(0.35, 0.6) * w;
    const down = rand(0.45, 0.8) * h;
    // The tail lies to the star's right, so that's turned to where it came from.
    const lean = -Math.atan2(down, far) * (180 / Math.PI);
    const at = (part: number, opacity: number) => ({
      transform: `translate(${-far * part}px, ${down * part}px) rotate(${lean}deg)`,
      opacity,
      offset: part,
    });
    drop(
      layer,
      el,
      // Shared out over the width, so they don't all fall in one place.
      [w * (0.3 + (0.75 * (i + rand(0, 1))) / n), rand(-0.1, 0.12) * h],
      [at(0, 0), at(0.15, 1), at(0.7, 1), at(1, 0)],
      { duration: rand(750, 1100), delay: i * 110 + rand(0, 90), easing: 'ease-in' },
    );
  }
}
