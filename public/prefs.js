// Your own settings, kept on this device: they change nothing for anyone else.
//   theme       'system' (follow the device), 'light' or 'dark'
//   toasts      a small note over the film for each chat message while the chat is hidden
//   reactions   others' reactions float up over the film
//   cinema      dim everything around the film
//   duck        lower the film while people on voice or in the call talk
//   headphones  turn off browser echo-cancellation during calls for cleaner film audio
//   dataMode    'auto' (follows device Data Saver), 'full', 'buffer' (20 MiB ahead), 'stream'
//   emojis      your own reactions bar: eight emojis, in order (null: the usual ones)

const KEY = 'wp-prefs';
export const DEFAULTS = {
  theme: 'system',
  toasts: true,
  reactions: true,
  cinema: false,
  duck: false,
  headphones: false,
  dataMode: 'auto',
  emojis: null,
};

export const DEFAULT_EMOJIS = ['😂', '😍', '😱', '😭', '🔥', '👏', '❤️', '🍿'];
export const EMOJI_CHOICES = ['😂', '🤣', '😍', '🥰', '😘', '💋', '😊', '😁', '😎', '🤩', '🥳', '😮', '😱', '😨', '😳', '🤯', '😭',
  '😢', '🥺', '😡', '🤬', '😴', '🥱', '🤔', '🙄', '😬', '🤮', '💀', '👻', '👀', '🙈', '🙌', '👏', '👍', '👎', '🙏', '💪',
  '🤝', '✌️', '❤️', '💔', '🫶', '💯', '🔥', '✨', '⭐', '🎉', '🍿', '🥤', '🍕', '🎬', '🏆', '⚽', '🏏', '🐐', '🤡', '💩'];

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

export function deviceSaveData() {
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!conn) return false;
  return Boolean(conn.saveData || conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g');
}

export function effectiveDataMode() {
  const m = pref('dataMode') || 'auto';
  if (m === 'full' || m === 'buffer' || m === 'stream') return m;
  return deviceSaveData() ? 'buffer' : 'full';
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
const DATA_MODES = [
  ['auto', 'Auto (follows device Data Saver)', () => deviceSaveData() ? 'Device Data Saver is on → buffering 20 MiB ahead' : 'Normal connection → saving full film offline'],
  ['full', 'Save full film', 'Download entire film in background for offline & smooth seek'],
  ['buffer', 'Buffer ahead only (20 MiB)', 'Uses less mobile data; fetches just ahead of playback'],
  ['stream', 'Stream only', 'No background downloading'],
];
const TOGGLES = [
  ['toasts', 'Chat pop-ups', 'Show new messages over the film while the chat is hidden'],
  ['reactions', 'Floating reactions', 'Reactions and subtle edge effects over the film'],
  ['cinema', 'Cinema mode', 'Dim everything around the film (t)'],
  ['duck', 'Lower the film while people talk', 'On voice or in the call'],
  ['headphones', 'Using headphones (cleaner call audio)', 'Turns off browser echo-cancellation so film sound stays crisp'],
];

export function prefRows(row, redraw, { cinema = true } = {}) {
  const out = [];
  const makeLabel = (t) => { const d = document.createElement('div'); d.className = 'sheet-label'; d.textContent = t; return d; };

  out.push(makeLabel('Appearance'));
  for (const [v, text] of THEMES) {
    out.push(row('check', text, '', () => { setPref('theme', v); redraw(); }, 'choice' + (pref('theme') === v ? ' on' : '')));
  }

  out.push(makeLabel('While watching'));
  for (const [k, title, sub] of TOGGLES) {
    if (k === 'cinema' && !cinema) continue;
    const r = row(null, title, sub, () => { setPref(k, !pref(k)); redraw(); }, 'toggle');
    r.setAttribute('role', 'switch');
    r.setAttribute('aria-checked', String(Boolean(pref(k))));
    out.push(r);
  }

  out.push(makeLabel('Data & offline saving'));
  for (const [v, text, sub] of DATA_MODES) {
    const subText = typeof sub === 'function' ? sub() : sub;
    out.push(row('check', text, subText, () => { setPref('dataMode', v); redraw(); }, 'choice' + ((pref('dataMode') || 'auto') === v ? ' on' : '')));
  }
  return out;
}
