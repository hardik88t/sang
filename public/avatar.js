// Deterministic DiceBear-style SVG avatars from a username/name.
// Generated 100% locally as tiny data-URI / inline SVGs: instant, offline-safe,
// and never leaks usernames to third-party avatar servers.
const BG = [
  ['#f59e0b', '#b45309'], ['#3b82f6', '#1d4ed8'], ['#10b981', '#047857'],
  ['#ec4899', '#be185d'], ['#8b5cf6', '#5b21b6'], ['#f97316', '#c2410c'],
  ['#06b6d4', '#0e7490'], ['#ef4444', '#b91c1c'], ['#14b8a6', '#0f766e'],
  ['#6366f1', '#4338ca'],
];

function hash(str) {
  let h = 2166136261;
  const s = String(str || '?').trim().toLowerCase();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const EYES = [
  // round
  `<circle cx="15" cy="18" r="2.3" fill="#141218"/><circle cx="25" cy="18" r="2.3" fill="#141218"/><circle cx="15.7" cy="17.3" r=".7" fill="#fff"/><circle cx="25.7" cy="17.3" r=".7" fill="#fff"/>`,
  // happy arcs
  `<path d="M12.5 18.5 Q15 15.2 17.5 18.5" fill="none" stroke="#141218" stroke-width="2.2" stroke-linecap="round"/><path d="M22.5 18.5 Q25 15.2 27.5 18.5" fill="none" stroke="#141218" stroke-width="2.2" stroke-linecap="round"/>`,
  // glasses
  `<rect x="11" y="14.8" width="7.5" height="6" rx="2.2" fill="rgba(255,255,255,.25)" stroke="#141218" stroke-width="1.8"/><rect x="21.5" y="14.8" width="7.5" height="6" rx="2.2" fill="rgba(255,255,255,.25)" stroke="#141218" stroke-width="1.8"/><line x1="18.5" y1="17.8" x2="21.5" y2="17.8" stroke="#141218" stroke-width="1.8"/><circle cx="14.8" cy="17.8" r="1.4" fill="#141218"/><circle cx="25.2" cy="17.8" r="1.4" fill="#141218"/>`,
  // wink
  `<circle cx="15" cy="18" r="2.3" fill="#141218"/><path d="M22.5 18.5 Q25 15.5 27.5 18.5" fill="none" stroke="#141218" stroke-width="2.2" stroke-linecap="round"/>`,
  // wide
  `<circle cx="15" cy="18" r="3" fill="#fff"/><circle cx="25" cy="18" r="3" fill="#fff"/><circle cx="15.5" cy="18" r="1.5" fill="#141218"/><circle cx="25.5" cy="18" r="1.5" fill="#141218"/>`,
];

const MOUTHS = [
  `<path d="M15.5 24.5 Q20 28.5 24.5 24.5" fill="none" stroke="#141218" stroke-width="2.1" stroke-linecap="round"/>`,
  `<path d="M15 24 Q20 29.5 25 24 Z" fill="#141218"/>`,
  `<path d="M16.5 25.5 Q20 27 23.5 25.5" fill="none" stroke="#141218" stroke-width="2" stroke-linecap="round"/>`,
  `<circle cx="20" cy="25.5" r="2.2" fill="#141218"/>`,
  `<path d="M15.5 25 Q18 27.5 20 25 Q22 27.5 24.5 25" fill="none" stroke="#141218" stroke-width="2" stroke-linecap="round"/>`,
];

const TOPS = [
  '',
  `<path d="M10 13 Q20 4 30 13" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="3.2" stroke-linecap="round"/>`,
  `<circle cx="20" cy="7.5" r="2.6" fill="rgba(255,255,255,.4)"/>`,
  `<path d="M12 10 L15 6 L19 10 L23 6 L28 10" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
];

const cache = new Map();

export function avatarSvg(name) {
  const key = String(name || '?').trim().toLowerCase() || '?';
  if (cache.has(key)) return cache.get(key);
  const h = hash(key);
  const [c1, c2] = BG[h % BG.length];
  const eyes = EYES[(h >>> 4) % EYES.length];
  const mouth = MOUTHS[(h >>> 8) % MOUTHS.length];
  const top = TOPS[(h >>> 12) % TOPS.length];
  const blush = (h & 1) ? `<circle cx="11.5" cy="22" r="2" fill="rgba(255,107,107,.45)"/><circle cx="28.5" cy="22" r="2" fill="rgba(255,107,107,.45)"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="g${h}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="40" height="40" rx="20" fill="url(#g${h})"/><circle cx="20" cy="21" r="11.5" fill="rgba(255,255,255,.88)"/>${top}${blush}${eyes}${mouth}</svg>`;
  cache.set(key, svg);
  return svg;
}

export function setAvatar(el, name) {
  if (!el) return;
  el.innerHTML = avatarSvg(name);
  el.classList.add('avatar-svg');
  el.style.removeProperty('--av');
  el.setAttribute('title', String(name || ''));
}
