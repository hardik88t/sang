// A finger or a mouse on one circle: drag it, tap it for its buttons, and hold your own
// while muted to talk. Each circle has its own, so touching another one ends nothing.

/** Still for this long is a hold. Once live, a small wiggle is still a hold. */
const TALK_AFTER_MS = 300;
const DRAG_AFTER = 7;
const DRAG_AFTER_TALK = 24;

export interface CircleMoves {
  /** The centre now, in px of the window. */
  centre: () => { x: number; y: number };
  /** Whether holding it talks: your own, and muted. */
  canTalk: () => boolean;
  drag: (x: number, y: number) => void;
  drop: () => void;
  tap: () => void;
  talk: (on: boolean) => void;
}

/** Listens until the returned function is called. */
export function circleGestures(el: HTMLElement, moves: CircleMoves): () => void {
  let press: { id: number; x: number; y: number; dx: number; dy: number; state: 'still' | 'talk' | 'drag' } | null =
    null;
  let hold: ReturnType<typeof setTimeout> | undefined;

  const end = (tapped: boolean) => {
    const was = press;
    press = null;
    clearTimeout(hold);
    if (was?.state === 'talk') moves.talk(false);
    else if (was?.state === 'drag') moves.drop();
    else if (was && tapped) moves.tap();
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || press) return;
    el.setPointerCapture(e.pointerId);
    const { x, y } = moves.centre();
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - x, dy: e.clientY - y, state: 'still' };
    if (moves.canTalk()) {
      hold = setTimeout(() => {
        if (press?.state !== 'still') return;
        press.state = 'talk';
        moves.talk(true);
      }, TALK_AFTER_MS);
    }
  };
  const move = (e: PointerEvent) => {
    if (press?.id !== e.pointerId) return;
    if (press.state !== 'drag') {
      if (
        Math.hypot(e.clientX - press.x, e.clientY - press.y) < (press.state === 'talk' ? DRAG_AFTER_TALK : DRAG_AFTER)
      )
        return;
      clearTimeout(hold);
      if (press.state === 'talk') moves.talk(false);
      press.state = 'drag';
    }
    moves.drag(e.clientX - press.dx, e.clientY - press.dy);
  };
  const up = (e: PointerEvent) => {
    if (press?.id === e.pointerId) end(true);
  };
  const lost = (e: PointerEvent) => {
    if (press?.id === e.pointerId) end(false);
  };
  // Whatever takes the page away also lets go: a mic never stays on by itself.
  const gone = () => {
    if (document.hidden) end(false);
  };
  const blur = () => end(false);
  // Its buttons come as the finger leaves, and the click after that would press the one that is under it by now.
  const noClick = (e: TouchEvent) => e.preventDefault();

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', lost);
  el.addEventListener('lostpointercapture', lost);
  el.addEventListener('touchend', noClick);
  document.addEventListener('visibilitychange', gone);
  window.addEventListener('blur', blur);
  return () => {
    end(false);
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', lost);
    el.removeEventListener('lostpointercapture', lost);
    el.removeEventListener('touchend', noClick);
    document.removeEventListener('visibilitychange', gone);
    window.removeEventListener('blur', blur);
  };
}
