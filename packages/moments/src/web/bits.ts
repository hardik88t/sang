// What the special effects are made of: one element for each bit, gone by itself when its move is over.
export const make = (cls: string, text = '') => {
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = text;
  return el;
};

/** Puts a bit on the layer at this place, and moves it. */
export function drop(
  layer: HTMLElement,
  el: HTMLElement,
  [x, y]: readonly [number, number],
  frames: Keyframe[],
  how: KeyframeAnimationOptions,
) {
  layer.appendChild(el);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  void el.animate(frames, { fill: 'both', ...how }).finished.finally(() => el.remove());
}
