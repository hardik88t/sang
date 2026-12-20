// The frame every page shares: the top bar (menu button, logo, search, your
// buttons) and the side menu. On a wide home page the menu is a column, full
// or a narrow rail (the ☰ button switches, remembered); elsewhere ☰ slides it
// in over the page, and a tap outside, Escape or picking something closes it.
import { icon } from './icons.js';

const $ = (s) => document.querySelector(s);
const body = document.body;
const wide = matchMedia('(min-width: 1312px)');
const railed = () => body.classList.contains('home') && matchMedia('(min-width: 800px)').matches;

export function setupShell({ onSearch, searchLive = false } = {}) {
  const guide = $('#guide');
  const btns = document.querySelectorAll('.guide-btn');
  if (localStorage.getItem('wp-guide-mini') === '1') body.classList.add('guide-mini');

  const close = () => {
    body.classList.remove('guide-open');
    for (const b of btns) b.setAttribute('aria-expanded', 'false');
  };
  const open = () => {
    body.classList.add('guide-open');
    for (const b of btns) b.setAttribute('aria-expanded', 'true');
    guide.querySelector('a, button')?.focus({ preventScroll: true });
  };
  for (const b of btns) {
    icon(b, 'menu');
    b.onclick = () => {
      if (railed() && wide.matches) {
        const mini = body.classList.toggle('guide-mini');
        localStorage.setItem('wp-guide-mini', mini ? '1' : '0');
      } else if (body.classList.contains('guide-open')) close();
      else open();
    };
  }
  $('#scrim').onclick = close;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && body.classList.contains('guide-open')) close(); });
  guide.addEventListener('click', (e) => { if (e.target.closest('a, button')) close(); });
  wide.addEventListener('change', close);
  for (const el of document.querySelectorAll('[data-icon]')) icon(el, el.dataset.icon);

  // Search: on a phone the box opens over the bar (the ← closes it).
  const form = $('#search-form');
  const input = $('#search');
  if (form && input) {
    form.onsubmit = (e) => { e.preventDefault(); onSearch?.(input.value.trim(), true); input.blur(); };
    if (searchLive) input.addEventListener('input', () => onSearch?.(input.value.trim(), false));
    $('#search-open')?.addEventListener('click', () => { body.classList.add('searching'); input.focus(); });
    $('#search-back')?.addEventListener('click', () => {
      body.classList.remove('searching');
      if (input.value) { input.value = ''; onSearch?.('', false); }
    });
    // "/" goes to search, as on YouTube.
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      if (getComputedStyle(form).display === 'none') body.classList.add('searching');
      input.focus();
      input.select();
    });
  }
  return { close, open };
}
