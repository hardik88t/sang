// Your own settings, kept on this device: they change nothing for anyone else.
//   theme      'system' (follow the device), 'light' or 'dark'
//   toasts     a small note over the film for each chat message while the chat is hidden
//   reactions  others' reactions float up over the film
//   cinema     dim everything around the film
//   duck       lower the film while people on voice or in the call talk
//   emojis     your own reactions bar: eight emojis, in order (null: the usual ones)

const KEY = 'wp-prefs';
export const DEFAULTS = { theme: 'system', toasts: true, reactions: true, cinema: false, duck: false, emojis: null };

// Reactions: each person picks their own eight.
export const DEFAULT_EMOJIS = ['😂', '😍', '😱', '😭', '🔥', '👏', '❤️', '🍿'];
export const EMOJI_CHOICES = ['😂', '🤣', '😍', '🥰', '😘', '😊', '😁', '😎', '🤩', '🥳', '😮', '😱', '😨', '😳', '🤯', '😭',
  '😢', '🥺', '😡', '🤬', '😴', '🥱', '🤔', '🙄', '😬', '🤮', '💀', '👻', '👀', '🙈', '🙌', '👏', '👍', '👎', '🙏', '💪',
  '🤝', '✌️', '❤️', '💔', '🫶', '💯', '🔥', '✨', '⭐', '🎉', '🍿', '🥤', '🍕', '🎬', '🏆', '⚽', '🏏', '🐐', '🤡', '💩'];
// One emoji, or null: a single grapheme that is a picture (or a flag).
const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
export function oneEmoji(text) {
  const s = typeof text === 'string' ? text.trim() : '';
  if (!s || s.length > 32 || /[\p{L}\p{N}]/u.test(s.replace(/[#*0-9]\uFE0F?\u20E3/gu, ''))) return null;
  if (graphemes && [...graphemes.segment(s)].length !== 1) return null;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(s) ? s : null;
}
export function myEmojis() {
  const v = prefs.emojis;
  return Array.isArray(v) && v.length === DEFAULT_EMOJIS.length && v.every((e) => oneEmoji(e) === e) ? v : DEFAULT_EMOJIS;
}
const listeners = new Set();

function read() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return { ...DEFAULTS }; }
}
let prefs = read();
window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  prefs = read();
  for (const fn of listeners) fn(prefs);
});

export const pref = (k) => prefs[k];
export function setPref(k, v) {
  prefs = { ...prefs, [k]: v };
  localStorage.setItem(KEY, JSON.stringify(prefs));
  if (k === 'theme') window.__sangTheme?.(v);
  for (const fn of listeners) fn(prefs);
}
export const onPrefs = (fn) => listeners.add(fn);

const THEMES = [['system', 'Use device theme'], ['dark', 'Dark'], ['light', 'Light']];
const TOGGLES = [
  ['toasts', 'Chat pop-ups', 'Show new messages over the film while the chat is hidden'],
  ['reactions', 'Floating reactions', 'Reactions drift up over the film'],
  ['cinema', 'Cinema mode', 'Dim everything around the film (t)'],
  ['duck', 'Lower the film while people talk', 'On voice or in the call'],
];

// The rows of the settings sheet: the theme as three choices, then switches.
// `row(icon, title, sub, onclick, cls)` makes one row (each page draws its own).
export function prefRows(row, redraw, { cinema = true } = {}) {
  const out = [];
  const label = document.createElement('div');
  label.className = 'sheet-label';
  label.textContent = 'Appearance';
  out.push(label);
  for (const [v, text] of THEMES) {
    out.push(row('check', text, '', () => { setPref('theme', v); redraw(); }, 'choice' + (pref('theme') === v ? ' on' : '')));
  }
  const label2 = label.cloneNode();
  label2.textContent = 'While watching';
  out.push(label2);
  for (const [k, title, sub] of TOGGLES) {
    if (k === 'cinema' && !cinema) continue;
    const r = row(null, title, sub, () => { setPref(k, !pref(k)); redraw(); }, 'toggle');
    r.setAttribute('role', 'switch');
    r.setAttribute('aria-checked', String(Boolean(pref(k))));
    out.push(r);
  }
  return out;
}
