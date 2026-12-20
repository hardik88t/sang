// Notes that pop up (the banner over the video, Undo in the library, the
// home page's note): each can be put away with its × or by swiping it off,
// sideways or up.
const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';

// Give `el` a × (appended, unless it already has a .toast-x) and swipe to
// dismiss; `onDismiss` runs after it slides away.
export function dismissable(el, onDismiss) {
  let x = el.querySelector('.toast-x');
  if (!x) {
    x = document.createElement('button');
    x.type = 'button';
    x.className = 'toast-x';
    el.append(x);
  }
  x.innerHTML = X;
  x.setAttribute('aria-label', 'Dismiss');
  x.title = 'Dismiss';
  const away = (dx = 0, dy = -12) => {
    el.style.transition = 'transform .16s ease-out, opacity .16s ease-out';
    el.style.translate = `${dx}px ${dy}px`;
    el.style.opacity = '0';
    setTimeout(() => {
      el.style.transition = el.style.translate = el.style.opacity = '';
      onDismiss();
    }, 160);
  };
  x.onclick = (e) => { e.stopPropagation(); away(); };

  let drag = null;
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();                 // not a tap on the video underneath
    if (e.target.closest('button')) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    el.setPointerCapture(e.pointerId);
    el.style.transition = 'none';
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.dx = e.clientX - drag.x;
    drag.dy = Math.min(0, e.clientY - drag.y);
    el.style.translate = `${drag.dx}px ${drag.dy}px`;
    el.style.opacity = String(Math.max(0.2, 1 - Math.max(Math.abs(drag.dx) / 160, -drag.dy / 60)));
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { dx, dy } = drag;
    drag = null;
    if (Math.abs(dx) > 70 || dy < -28) return away(Math.abs(dx) > 70 ? Math.sign(dx) * 240 : 0, dy < -28 ? -40 : 0);
    el.style.transition = 'translate .15s ease-out, opacity .15s ease-out';
    el.style.translate = '';
    el.style.opacity = '';
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('click', (e) => e.stopPropagation());
}
