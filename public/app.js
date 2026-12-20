// Sang (the watch party) client. The server owns the clock; this page follows it.
// Buttons send intents ("play", "seek to 1:02:10"), the server answers with
// the room state, and every player (this one included) applies that state.

import { createVoice } from './voice.js';
import { createCall } from './call.js';
import { installButton } from './install.js';
import { YouTubeMedia } from './yt.js';
import { createSaver, canSave, prime } from './saver.js';
import { dismissable } from './toast.js';
import { savedFilms, renderSaved as renderSavedList, canList, soloPosition, setSoloPosition } from './saved.js';

const $ = (s) => document.querySelector(s);
const videoEl = $('#video');
// A YouTube pick plays in YouTube's embedded player, which stands in for the
// <video> while it's on: `video` is the <video>, or YouTube for the parts both
// have (time, speed, play/pause, volume). Event listeners go to both.
const youtube = new YouTubeMedia(videoEl);
window.__sangYouTube = youtube;   // for debugging from the console
const YT_KEYS = new Set(['currentTime', 'duration', 'paused', 'ended', 'seeking', 'readyState', 'playbackRate',
  'volume', 'muted', 'play', 'pause', 'videoWidth', 'videoHeight', 'requestPictureInPicture']);
let ytOn = false;
const video = new Proxy(videoEl, {
  get(el, k) {
    if (k === 'addEventListener') return (...a) => { el.addEventListener(...a); youtube.addEventListener(...a); };
    const from = ytOn && YT_KEYS.has(k) ? youtube : el;
    const v = from[k];
    return typeof v === 'function' ? v.bind(from) : v;
  },
  set(el, k, v) { (ytOn && YT_KEYS.has(k) ? youtube : el)[k] = v; return true; },
});
const stage = $('#stage');
const EMOJIS = ['😂', '😍', '😱', '😭', '🔥', '👏', '❤️', '🍿'];

let ws = null;
let myId = null;
let state = null;              // last state from the server
let stateAt = 0;               // performance.now() when it arrived
let movies = [];
let currentMovie = null;       // movie path loaded into <video>
let reportedLoading = null;    // last loading flag sent to the server
let needsTap = false;          // the browser refused to autoplay
let seeking = false;           // user is dragging the seek bar
let unread = 0;
let hls = null;                // hls.js instance for .m3u8 streams
let pendingLink = null;        // a link waiting for the connection to open
let libraryDir = '';
let libraryFolders = [];      // [{ id, name, where }]: the movies folder (id ''), added ones, the converted copies ('sang')
let libBrowse = null;         // picking a folder to add: { path, where, dirs, parent, problem, note }

// ------------------------------------------------------------------ helpers

// Material icons (Apache 2.0), as paths.
const ICONS = {
  fastForward: 'M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z',
  play: 'M8 5v14l11-7z',
  pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
  back: 'M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z',
  fs: 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
  fsExit: 'M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z',
  pip: 'M19 7h-8v6h8V7zm2-4H3c-1.1 0-2 .9-2 2v14c0 1.1.9 1.98 2 1.98h18c1.1 0 2-.88 2-1.98V5c0-1.1-.9-2-2-2zm0 16.01H3V4.98h18v14.03z',
  cc: 'M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm-8 7H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1z',
  vol: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54z',
  mute: 'M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12a9 9 0 0 0-7-8.77v2.06A7 7 0 0 1 19 12zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a9 9 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z',
  send: 'M2.01 21 23 12 2.01 3 2 10l15 2-15 2z',
  smile: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm3.5-9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm-7 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  refresh: 'M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
  library: 'M4 6H2v14a2 2 0 0 0 2 2h14v-2H4V6zm16-4H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-8 12.5v-9l6 4.5-6 4.5z',
  upload: 'M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z',
  link: 'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7a5 5 0 0 0 0 10h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4a5 5 0 0 0 0-10z',
  rotate: 'M16.48 2.52c3.27 1.55 5.61 4.72 5.97 8.48h1.5C23.44 4.84 18.29 0 12 0l-.66.03 3.81 3.81 1.33-1.32zm-6.25-.77a1.49 1.49 0 0 0-2.12 0L1.75 8.11a1.49 1.49 0 0 0 0 2.12l12.02 12.02c.59.59 1.54.59 2.12 0l6.36-6.36c.59-.59.59-1.54 0-2.12L10.23 1.75zm4.6 19.44L2.81 9.17l6.36-6.36 12.02 12.02-6.36 6.36zm-7.31.29A10.5 10.5 0 0 1 1.55 13H.05C.56 19.16 5.71 24 12 24l.66-.03-3.81-3.81-1.33 1.32z',
  chat: 'M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z',
  chatOff: 'M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm0 14H5.17L4 17.17V4h16v12z',
  home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
  lockOpen: 'M12 17a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6-9h-1V6A5 5 0 0 0 7.1 5h1.9A3.1 3.1 0 0 1 15.1 6v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm0 12H6V10h12v10z',
  trash: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  logout: 'M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8v-2H4V5z',
  share: 'M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11A2.99 2.99 0 0 0 21 5a3 3 0 1 0-5.91.7L8.04 9.81A3 3 0 1 0 6 15c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65A2.92 2.92 0 1 0 18 16.08z',
  mic: 'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5.3-3a5.3 5.3 0 0 1-10.6 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-1.7z',
  videocam: 'M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z',
  videocamOff: 'M21 6.5l-4 4V7a1 1 0 0 0-1-1H9.82L21 17.18V6.5zM3.27 2 2 3.27 4.73 6H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12c.21 0 .39-.08.54-.18L19.73 21 21 19.73 3.27 2z',
  callEnd: 'M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28a1 1 0 0 1-.71-.29L.29 13.08a.96.96 0 0 1-.29-.7c0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71s-.11.53-.29.71l-2.48 2.48a1 1 0 0 1-.71.29c-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85 1 1 0 0 1-.56-.9v-3.1A15 15 0 0 0 12 9z',
  micOff: 'M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5a3 3 0 0 0-6 0v.18l5.98 5.99zM4.27 3 3 4.27l6.01 6.01V11a3 3 0 0 0 3 3c.22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52a5.3 5.3 0 0 1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28a6.96 6.96 0 0 0 2.54-.9L19.73 21 21 19.73 4.27 3z',
  settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z',
  speed: 'M20.38 8.57l-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z',
  audio: 'M12 3v9.28a4.39 4.39 0 0 0-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h4V3h-7z',
  textsize: 'M9 4v3h5v12h3V7h5V4H9zm-6 8h3v7h3v-7h3V9H3v3z',
  lock: 'M18 8h-1V6A5 5 0 0 0 7 6v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0v2z',
  check: 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  install: 'M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z',
  arrowBack: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
  zoomIn: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  zoomOut: 'M19 13H5v-2h14v2z',
  fit: 'M19 12h-2v3h-3v2h5v-5zM7 9h3V7H5v5h2V9zm14-6H3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 16.01H3V4.99h18v14.02z',
};
function icon(target, name, flip = false, label = '') {
  const el = typeof target === 'string' ? $(target) : target;
  const extra = label ? `<text x="12" y="15.5" text-anchor="middle" font-size="6.5" font-weight="700" font-family="Roboto, Arial, sans-serif">${label}</text>` : '';
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"${flip ? ' style="transform:scaleX(-1)"' : ''}><path d="${ICONS[name]}"/>${flip && label ? '' : extra}</svg>`;
  return el;
}
// The skip buttons: a circular arrow with "10" in it (the number unmirrored).
function skipIcon(target, forward) {
  $(target).innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><g${forward ? ' transform="translate(24 0) scale(-1 1)"' : ''}><path d="${ICONS.back}"/></g>` +
    '<text x="12" y="16.2" text-anchor="middle" font-size="6.5" font-weight="700" font-family="Roboto, Arial, sans-serif">10</text></svg>';
}

// A round initial in a colour that stays the same for a name.
function avatar(name, cls = '') {
  const el = document.createElement('span');
  el.className = 'avatar' + (cls ? ' ' + cls : '');
  paintAvatar(el, name);
  return el;
}
function paintAvatar(el, name) {
  let h = 0;
  for (const c of name || '?') h = (h * 31 + c.codePointAt(0)) % 360;
  el.style.setProperty('--av', `hsl(${h} 45% 42%)`);
  el.textContent = [...(name || '?').trim()][0] || '?';
}

const fmt = (s) => {
  if (!Number.isFinite(s)) s = 0;
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? h + ':' : ''}${mm}:${String(sec).padStart(2, '0')}`;
};


function send(msg) {
  if (solo && SOLO_LOCAL.has(msg.type)) return soloControl(msg);
  if (solo && (msg.type === 'select' || msg.type === 'link')) leaveSolo();   // picking for the room: back in it
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function myName() {
  return localStorage.getItem('wp-name') || '';
}

// Where the room says playback should be right now.
function expectedPos() {
  if (!state) return 0;
  let p = state.pos + (state.running ? ((performance.now() - stateAt) / 1000) * (state.rate || 1) : 0);
  if (Number.isFinite(video.duration)) p = Math.min(p, video.duration);
  return p;
}

// ---------------------------------------------------------------- websocket

// Shown as a ring on your picture (none when all is well) and a line in the menu.
function setConn(c) {
  $('#menu-open').className = 'avatar-btn ' + c;
  const el = $('#conn');
  el.className = 'conn ' + c;
  el.textContent = { on: 'Connected', connecting: 'Connecting…', off: 'Disconnected: trying again…' }[c];
}

let retry = 0;
let connected = false;
let offline = false;           // no connection for a few seconds: saved films are offered
let offlineTimer = null;
// A phone that loses its network often doesn't see the connection close, so
// each page pings every 5 s and gives up on a connection it hasn't heard from
// in 12 s: it then plays on alone (from the saved copy) and keeps trying.
// Only against a server that answers pings (pongSeen), so an older server
// doesn't get dropped every 12 s while the room is quiet.
let heardAt = Date.now();
let pongSeen = false;
setInterval(() => {
  if (ws?.readyState !== WebSocket.OPEN) return;
  if (pongSeen && Date.now() - heardAt > 12_000) {
    const dead = ws, closed = dead.onclose;
    dead.onclose = dead.onmessage = null;
    try { dead.close(); } catch {}
    return closed?.({ code: 4000 });
  }
  ws.send(JSON.stringify({ type: 'ping' }));
}, 5_000);
// A tab coming back from the background was asleep, not cut off.
document.addEventListener('visibilitychange', () => { if (!document.hidden) heardAt = Date.now(); });

// The network coming back: try now rather than at the next retry.
let reconnectTimer = 0;
window.addEventListener('online', () => {
  if (ws?.readyState === WebSocket.OPEN || ws?.readyState === WebSocket.CONNECTING || !reconnectTimer) return;
  clearTimeout(reconnectTimer);
  reconnectTimer = 0;
  retry = 0;
  connect();
});

function connect() {
  reconnectTimer = 0;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws?room=${encodeURIComponent(ROOM)}`);
  setConn('connecting');
  if (!offline && !offlineTimer) offlineTimer = setTimeout(goneOffline, 3500);
  ws.onopen = () => {
    heardAt = Date.now();
    retry = 0;
    connected = true;
    offline = false;
    clearTimeout(offlineTimer);
    offlineTimer = null;
    renderBanner();
    reportedLoading = null;
    setConn('on');
    if (myName()) send({ type: 'hello', name: myName() });
    if (pendingLink && myName()) { send(pendingLink); pendingLink = null; }
  };
  ws.onclose = (e) => {
    myId = null;
    connected = false;
    if (!offline && !offlineTimer) offlineTimer = setTimeout(goneOffline, 3500);
    voice.setRoom(null, []);
    call.setRoom(null, []);
    if (e.code === 4404) return location.replace('/?gone=' + encodeURIComponent(ROOM));
    if (e.code === 4401) {
      // We changed the password ourselves: our new cookie is already set.
      if (expectKick) { expectKick = false; return connect(); }
      setConn('off');
      return askPassword('The password changed: type the new one.');
    }
    setConn('off');
    reconnectTimer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 5000));
  };
  ws.onmessage = (e) => {
    heardAt = Date.now();
    const msg = JSON.parse(e.data);
    if (msg.type === 'pong') pongSeen = true;
    else if (msg.type === 'state') applyState(msg);
    else if (msg.type === 'welcome') {
      myId = msg.id;
      $('#messages').replaceChildren();
      msg.chat.forEach((m) => addMessage(m, false));
      reportedLoading = null;               // anything sent before hello was ignored
      reportLoading();
    } else if (msg.type === 'chat') addMessage(msg, true);
    else if (msg.type === 'rtc') voice.signal(msg);
    else if (msg.type === 'call-rtc') call.signal(msg);
    else if (msg.type === 'call-full') call.full(msg.max);
    else if (msg.type === 'react') floatEmoji(msg.emoji, msg.from);
    else if (msg.type === 'error') {
      if (libBrowse && $('#library-dialog').open) { libBrowse.note = msg.text; renderLibrary(); }
      else addMessage({ system: true, text: msg.text }, false);
    } else if (msg.type === 'browse') { if (libBrowse) { libBrowse = { ...msg, note: '' }; renderLibrary(); } }
    else if (msg.type === 'link-status') linkStatus(msg);
    else if (msg.type === 'convert') convertUpdate(msg);
    else if (msg.type === 'library') loadMovies();
    else if (msg.type === 'recent') { recent = msg.recent || []; renderLibrary(); }
  };
}

// ------------------------------------------------------------------ syncing

function applyState(s) {
  if (s.room) { roomInfo = s.room; renderRoom(); }
  if (solo) {
    // Back online after the connection dropped: rejoin the room straight
    // away, wherever it is (sync() nudges the speed for a small gap and jumps
    // for a bigger one). A saved film picked on purpose waits for Rejoin.
    if (solo.auto) solo = null;
    else {
      roomState = s;
      roomStateAt = performance.now();
      if (myId !== null && s.users?.some((u) => u.id === myId)) { voice.setRoom(myId, s.users); call.setRoom(myId, s.users); }
      return renderBanner();
    }
  }
  if (state && s.movie === state.movie && (s.rate || 1) !== (state.rate || 1) && !s.boost && !state.boost) note(`Speed ${rateLabel(s.rate)}`);
  showBoost(s.boost);
  state = s;
  stateAt = performance.now();
  if (s.movie !== currentMovie) loadMovie(s.movie, s.media);
  render();
  sync();
  if (myId !== null && s.users?.some((u) => u.id === myId)) { voice.setRoom(myId, s.users); call.setRoom(myId, s.users); }
}

// ------------------------------------------------- watching on your own
// With no connection to Sang, a film saved on this device still plays, here
// alone: the buttons then move this player only, the way the server would
// move the room. That happens by itself when the connection drops mid-film
// (the film plays on from the device as far as it's saved), or on purpose
// from Saved films. When a dropped connection comes back, it rejoins the room
// by itself; a film picked from Saved films waits behind a Rejoin button.
const SOLO_LOCAL = new Set(['play', 'pause', 'seek', 'rate', 'boost', 'release', 'force', 'loading', 'hold']);
let solo = null;               // { key, info, auto, touched } while watching on your own
let roomState = null;          // the room's latest state meanwhile
let roomStateAt = 0;

function setLocalState(s) {
  // Like the room: the clock waits while this player is still loading.
  s.running = Boolean(s.movie && s.playing && !s.hold && !s.waiting?.length);
  showBoost(s.boost);
  state = s;
  stateAt = performance.now();
  if (s.movie !== currentMovie) loadMovie(s.movie, s.media);
  render();
  sync();
}

// The server's handling of a button, for this player alone.
function soloControl(msg) {
  if (!state) return;
  const s = { ...state, pos: expectedPos() };
  if (msg.type === 'loading') {
    if (msg.movie !== state.movie || Boolean(s.waiting?.length) === msg.loading) return;
    s.waiting = msg.loading ? [myName()] : [];
    return setLocalState(s);
  }
  const at = Number.isFinite(msg.pos) ? Math.max(0, msg.pos) : null;
  switch (msg.type) {
    case 'play': if (at !== null) s.pos = at; s.playing = true; s.hold = null; break;
    case 'pause': if (at !== null) s.pos = at; s.playing = false; break;
    case 'seek': if (at === null) return; s.pos = at; break;
    case 'rate': s.rate = msg.rate; s.boost = null; break;
    case 'boost':
      if (msg.on) {
        if (s.boost) return;
        s.boost = { id: myId, name: myName(), prev: s.rate || 1 };
        s.rate = 2;
      } else {
        if (!s.boost) return;
        s.rate = s.boost.prev;
        s.boost = null;
      }
      break;
    case 'release': s.hold = null; s.playing = true; break;
    case 'force': s.waiting = []; break;
    case 'hold': break;
    default: return;
  }
  // Only your own taps count as taking over; the player pausing by itself
  // (stalled, or at the end) doesn't keep you out of the room.
  if (msg.type !== 'boost' && (navigator.userActivation ? navigator.userActivation.isActive : true)) solo.touched = true;
  setLocalState(s);
}

// The connection has been gone a few seconds.
function goneOffline() {
  offlineTimer = null;
  if (connected) return;
  offline = true;
  if (!solo && state?.movie) {
    solo = { key: saver.key, info: null, auto: true, touched: false };
    setLocalState({ ...state, pos: expectedPos(), waiting: reportedLoading ? [myName()] : [], hold: null, boost: null, users: [] });
  }
  renderBanner();
}

// Play a film saved on this device, here alone.
function playSaved(f) {
  $('#saved-dialog').close();
  $('#menu').close();
  if (!solo && connected && state) { roomState = state; roomStateAt = stateAt; }
  solo = { key: f.key, info: f.info, auto: false, touched: true };
  // Alternative audio tracks aren't saved: the film's own audio plays.
  const media = { ...f.info.media, audioTracks: [] };
  const pos = soloPosition(f.key);
  setLocalState({ movie: f.info.movie, media, playing: true, pos: pos > 5 ? pos - 3 : 0, hold: null, rate: 1, boost: null, waiting: [myName()], users: [], room: roomInfo });
}

// Back to what the room is doing.
function leaveSolo() {
  const s = roomState;
  const at = roomStateAt;
  solo = null;
  roomState = null;
  reportedLoading = null;
  if (s) {
    // Its clock has moved on since it arrived.
    const late = s.running ? ((performance.now() - at) / 1000) * (s.rate || 1) : 0;
    applyState({ ...s, pos: s.pos + late });
  } else {
    renderBanner();
  }
  reportLoading();
}

// For troubleshooting from the browser console.

let soloSavedAt = 0;
video.addEventListener('timeupdate', () => {
  if (!solo?.key || video.currentTime < 1 || performance.now() - soloSavedAt < 5000) return;
  soloSavedAt = performance.now();
  setSoloPosition(solo.key, video.currentTime);
});

// The list of films on this device: play one alone, or delete it.
function openSaved() {
  $('#menu').close();
  $('#saved-dialog').showModal();
  renderSavedList($('#saved-list'), { onPlay: playSaved, current: solo?.key || saver.key, onDeleted: (f) => { if (f.key === saver.key) saver.stop(); savedCount(); } });
}
async function savedCount() {
  if (!canList()) { $('#menu-saved').hidden = true; return; }
  const films = await savedFilms().catch(() => []);
  const whole = films.filter((f) => f.whole).length;
  $('#menu-saved-sub').textContent = films.length
    ? `${films.length} ${films.length === 1 ? 'film' : 'films'}${whole < films.length ? `, ${whole} complete` : ''}: watch on your own, even offline, or free up space`
    : 'Films save themselves while they play here, for watching offline';
}

// Saving the film onto this device while it plays (saver.js).
const saver = createSaver(renderSaved);
let saveWhenLoaded = null;     // the film to start saving once it has begun playing
const mb = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
function renderSaved(st) {
  const chip = $('#saved');
  chip.hidden = !st || st.state === 'off' || st.state === 'starting';
  if (chip.hidden) return;
  const pct = `${Math.floor(st.pct)}%`;
  const where = matchMedia('(pointer: coarse)').matches ? 'this phone' : 'this device';
  const [text, title] = {
    saving: [`↓ ${pct}`, `Saving the film on ${where} (${pct} of ${mb(st.size)}): once it's all here, nothing can make it stop to load`],
    waiting: [`↓ ${pct} ⏸`, `No connection: the saving goes on from ${pct} when it's back`],
    saved: ['✓ Saved', `The whole film is on ${where}: it plays from here`],
    nospace: ['Not saved', `Not enough free space on ${where} to save the film (${mb(st.size)}); it plays over the network`],
    error: ['Not saved', `Couldn't save the film: ${st.error || 'unknown error'}`],
  }[st.state] || ['', ''];
  chip.textContent = text;
  chip.title = title;
  chip.classList.toggle('done', st.state === 'saved');
}
videoEl.addEventListener('loadeddata', () => {
  if (!saveWhenLoaded || saveWhenLoaded.movie !== currentMovie) return;
  saver.start(saveWhenLoaded.src, saveWhenLoaded.info);
  saveWhenLoaded = null;
  saverHint();
});
// Without a service worker in charge (the very first visit) the saver
// guesses where the player is reading from the time.
function saverHint() {
  if (!navigator.serviceWorker?.controller && Number.isFinite(videoEl.duration) && videoEl.duration) saver.at(videoEl.currentTime / videoEl.duration);
}
videoEl.addEventListener('seeked', saverHint);

function loadMovie(key, media) {
  currentMovie = key;
  saveWhenLoaded = null;
  saver.stop();
  reportedLoading = null;
  needsTap = false;
  if (hls) { hls.destroy(); hls = null; }
  if (ytOn && media?.kind !== 'youtube') { ytOn = false; youtube.unload(); applyAudio(); }
  video.querySelectorAll('track').forEach((t) => t.remove());
  $('#empty').hidden = Boolean(key);
  if (!key || !media) {
    video.removeAttribute('src');
    video.load();
    return;
  }
  setAltAudio(null);
  if (media.kind === 'youtube') {
    videoEl.removeAttribute('src');
    videoEl.load();
    ytOn = true;
    renderCc();
    youtube.load(media.videoId, Math.max(0, expectedPos()));
    applyAudio();
    document.title = `${media.title} · Sang`;
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: media.title, artist: 'YouTube · Sang', artwork: [{ src: media.thumb, sizes: '320x180', type: 'image/jpeg' }] });
    return;
  }
  const subs = media.subtitleTracks?.length ? media.subtitleTracks
    : media.subtitles ? [{ label: 'Subtitles', src: media.subtitles }] : [];
  const want = localStorage.getItem('wp-cc-label');
  const pick = want === 'off' ? -1 : Math.max(0, subs.findIndex((t) => t.label === want));
  subs.forEach((t, i) => {
    const track = document.createElement('track');
    Object.assign(track, { kind: 'subtitles', label: t.label, src: t.src, default: i === pick });
    video.append(track);
  });
  renderCc();

  // What playing it from the device later takes, with no server to ask.
  const info = solo?.info || { movie: key, room: ROOM, media: { ...media } };

  // HLS (.m3u8): Safari and newer Android Chrome play it natively; elsewhere hls.js does.
  const native = video.canPlayType('application/vnd.apple.mpegurl');
  if (media.kind === 'hls' && !native && window.Hls?.isSupported()) {
    let retries = 0;
    hls = new window.Hls({ maxBufferLength: 60, backBufferLength: 60 });
    hls.on(window.Hls.Events.ERROR, (_, d) => {
      if (!d.fatal) return;
      if (d.type === window.Hls.ErrorTypes.NETWORK_ERROR && retries++ < 3) return hls.startLoad();
      if (d.type === window.Hls.ErrorTypes.MEDIA_ERROR && retries++ < 3) return hls.recoverMediaError();
      linkBroke();
    });
    hls.loadSource(media.src);
    hls.attachMedia(videoEl);
  } else if ((media.kind === 'drive' || media.kind === 'file') && media.size && media.version && canSave()) {
    // The service worker learns the film's size and version here, before the
    // player asks for the first piece: Drive's answers don't carry them, and
    // a copy saved earlier of a file that has since changed (converted again,
    // say) is dropped now rather than played as if it were current.
    prime(media.src, { size: media.size, etag: media.version, type: media.type })
      .catch(() => {})
      .then(() => {
        if (currentMovie !== key) return;
        video.src = media.src;
        saveWhenLoaded = { movie: key, src: media.src, info };
      });
  } else {
    video.src = media.src;
    // Start saving once it plays, so the first seconds come in at full speed.
    if ((media.kind === 'file' || media.kind === 'drive') && canSave()) saveWhenLoaded = { movie: key, src: media.src, info };
  }
  document.title = `${media.title} · Sang`;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: media.title, artist: 'Sang' });
  }
}

function linkBroke() {
  if (!currentMovie?.startsWith('link:')) return;
  addMessage({ system: true, text: 'The video stopped loading. The link may have expired: share a fresh one from CloudStream.' }, false);
}
video.addEventListener('error', linkBroke);
youtube.addEventListener('yterror', () => {
  if (ytOn) addMessage({ system: true, text: youtube.error }, false);
});

// Bring the local player in line with the room.
function sync() {
  if (!state?.movie || video.readyState === 0) return;
  const target = expectedPos();
  const drift = video.currentTime - target;
  const atEnd = Number.isFinite(video.duration) && target >= video.duration - 0.3;

  // Up to 2 s off (after a short drop, say), speed up or slow down a little
  // until caught up; further off, jump.
  const rate = state.rate || 1;
  if (Math.abs(drift) > (state.running ? 2 : 0.15)) {
    video.currentTime = target;
    video.playbackRate = rate;
  } else if (state.running && Math.abs(drift) > 0.25) {
    const k = Math.abs(drift) > 1 ? 0.1 : 0.05;
    video.playbackRate = rate * (drift > 0 ? 1 - k : 1 + k);  // catch up gently, no jump
  } else {
    video.playbackRate = rate;
  }

  if (state.running && video.paused && !atEnd) {
    video.play().then(() => setNeedsTap(false), (err) => {
      if (err.name === 'NotAllowedError') setNeedsTap(true);
    });
  } else if (!state.running && !video.paused) {
    selfPaused = true;               // ours, not the viewer's (see the 'pause' listener)
    video.pause();
  }
}

function setNeedsTap(v) {
  needsTap = v;
  $('#tap').hidden = !v;
  reportLoading();
}

// Tell the server whether this player can keep up, so the room waits for it.
function reportLoading() {
  if (!currentMovie) return;
  const atEnd = video.ended || (Number.isFinite(video.duration) && video.currentTime >= video.duration - 0.5);
  const loading = !atEnd && (needsTap || video.readyState < 3 || video.seeking);
  if (loading === reportedLoading) return;
  reportedLoading = loading;
  send({ type: 'loading', movie: currentMovie, loading });
}

['loadstart', 'loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough', 'waiting',
 'seeking', 'seeked', 'playing', 'stalled', 'progress'].forEach((ev) => video.addEventListener(ev, reportLoading));
video.addEventListener('loadedmetadata', () => { sync(); renderTime(); });
video.addEventListener('timeupdate', renderTime);
video.addEventListener('durationchange', renderTime);
video.addEventListener('ended', () => send({ type: 'pause', pos: video.duration }));

// Play / pause from outside this page's buttons (the PiP window, media keys,
// a headset). Pauses this page makes itself only happen while the room is not
// running, so anything else is the viewer's wish.
let selfPaused = false;
video.addEventListener('pause', () => {
  if (selfPaused) { selfPaused = false; return; }
  if (state?.running && !video.ended && !video.seeking) send({ type: 'pause', pos: video.currentTime });
});
video.addEventListener('play', () => {
  if (!state || state.running) return;
  if (state.hold) send({ type: 'release' });
  else if (!state.playing) send({ type: 'play', pos: video.currentTime });
  else video.pause();                       // still waiting for someone to load
});

// ---------------------------------------------------------------- rendering

function render() {
  const s = state;
  icon('#play', s?.playing ? 'pause' : 'play');
  $('#play').setAttribute('aria-label', s?.playing ? 'Pause' : 'Play');
  stage.classList.toggle('has-movie', Boolean(s?.movie));
  if (!s?.playing) stage.classList.remove('idle');   // always show controls when paused
  else if (!render.wasPlaying) wake();                 // just started: hide them in a moment
  render.wasPlaying = Boolean(s?.playing);

  renderTitle();
  renderPeople();
  renderBanner();
  renderTime();
}

// Who is here: a line under the title, the chat header, and the menu.
function renderPeople() {
  const s = state;
  const users = s?.users || [];
  const waiting = s?.waiting || [];
  for (const el of [$('#me-avatar'), $('#me-avatar-2')]) paintAvatar(el, myName());
  const names = users.map((u) => (u.id === myId ? 'You' : u.name));
  $('#chat-people').textContent = users.length > 1 ? names.join(', ') : '';
  $('#chat-count').textContent = users.length ? String(users.length) : '';
  $('#chat-count').title = `${users.length} ${users.length === 1 ? 'person' : 'people'} in the room`;
  $('#people').replaceChildren(...users.map((u) => {
    const li = document.createElement('li');
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = u.id === myId ? `${u.name} (you)` : u.name;
    const st = document.createElement('small');
    const loading = waiting.includes(u.name);
    st.textContent = !s?.movie ? 'Here' : loading ? 'Loading…' : 'Watching';
    if (loading) st.className = 'waiting';
    who.append(st);
    li.append(avatar(u.name), who);
    if (u.id === myId) {
      const b = document.createElement('button');
      b.className = 'pill';
      b.textContent = 'Rename';
      b.onclick = () => { $('#menu').close(); askName(); };
      li.append(b);
    }
    return li;
  }));
}

// The title under the video: "The Long Night", then "Some Show · S1 E1".
function titleInfo() {
  const s = state;
  if (!s?.movie || !s.media) return { title: 'Nothing playing', line: '' };
  if (s.movie.startsWith('link:')) return { title: s.media.title, line: 'Shared link' };
  if (s.media.kind === 'youtube') return { title: s.media.title, line: 'YouTube' };
  if (s.media.kind === 'drive') return { title: s.media.title, line: 'Google Drive' };
  const it = parseItem({ path: s.movie });
  if (it.show) return { title: it.title || `Episode ${it.episode}`, line: `${it.show} · S${it.season} E${it.episode}` };
  return { title: it.title, line: '' };
}
function renderTitle() {
  const { title, line } = titleInfo();
  $('#ctl-title').textContent = line ? `${line} · ${title}` : title;
  document.title = state?.movie ? `${title} · Sang` : 'Sang';
}

// One note at a time over the video: someone asked to hold on, the room is
// waiting for someone, you're watching on your own, or there's no connection.
// Each can be dismissed (× or a swipe); it then stays away until what it's
// about changes.
let bannerTimer = null;
let bannerKey = null;           // what the note on screen is about
let bannerDismissed = null;     // the one put away
function bannerFor(s) {
  if (s?.hold) {
    return { key: `hold:${s.hold.id}`, icon: '✋', text: s.hold.id === myId ? 'You asked to hold on' : `${s.hold.name} says hold on`, act: 'Resume', run: () => send({ type: 'release' }) };
  }
  if (s?.playing && s.waiting?.length) {
    const others = s.waiting.filter((n) => n !== myName());
    return { key: `wait:${others.join(',')}`, icon: '⏳', text: others.length ? `Waiting for ${others.join(', ')}…` : 'Loading…', act: 'Play anyway', run: () => send({ type: 'force' }), delay: 700 };
  }
  if (solo && connected) {
    const r = roomState;
    const what = !r ? '' : !r.movie ? 'Nothing is playing in the room.' : `The room is ${r.playing ? 'watching' : 'paused on'} ${r.media?.title || 'a film'}.`;
    return { key: `rejoin:${r?.movie || ''}`, icon: '↩', text: (solo.auto ? 'Connected again. ' : 'Watching on your own. ') + what, act: 'Rejoin', run: leaveSolo, soft: true };
  }
  if (offline && canList()) {
    return { key: `offline:${solo ? 'solo' : ''}`, icon: '⚡', text: solo ? 'Offline: playing from this device' : 'Can’t reach Sang', act: 'Saved films', run: openSaved, soft: true };
  }
  return null;
}
function renderBanner() {
  clearTimeout(bannerTimer);
  const banner = $('#banner');
  const b = bannerFor(state);
  bannerKey = b?.key || null;
  if (bannerKey !== bannerDismissed) bannerDismissed = null;   // something new: show it again
  if (!b || bannerDismissed) { banner.hidden = true; return; }
  // Notes about watching alone step aside with the controls, off the picture.
  banner.classList.toggle('soft', Boolean(b.soft));
  $('#banner-icon').textContent = b.icon;
  $('#banner-text').textContent = b.text;
  const btn = $('#banner-btn');
  btn.textContent = b.act;
  btn.onclick = (e) => { e.stopPropagation(); b.run(); };
  if (b.delay) bannerTimer = setTimeout(() => { banner.hidden = false; }, b.delay);
  else banner.hidden = false;
}
dismissable($('#banner'), () => { bannerDismissed = bannerKey; $('#banner').hidden = true; });
dismissable($('#lib-undo'), () => { clearTimeout(forgetRecent.t); $('#lib-undo').hidden = true; });

function renderTime() {
  const d = video.duration;
  const seek = $('#seek');
  if (Number.isFinite(d)) seek.max = d;
  if (!seeking) seek.value = video.currentTime;
  const shown = seeking ? Number(seek.value) : video.currentTime;
  $('#time').textContent = `${fmt(shown)} / ${fmt(d)}`;
  const pct = Number.isFinite(d) && d ? (shown / d) * 100 + '%' : '0%';
  seek.style.setProperty('--pct', pct);
  $('#mini-progress').style.setProperty('--pct', pct);
}

// ------------------------------------------------------------------ actions

function togglePlay() {
  if (!state?.movie) return;
  if (state.hold) return send({ type: 'release' });
  send({ type: state.playing ? 'pause' : 'play', pos: video.currentTime });
}

function seekTo(pos) {
  if (!state?.movie) return;
  const d = Number.isFinite(video.duration) ? video.duration : Infinity;
  send({ type: 'seek', pos: Math.max(0, Math.min(pos, d)) });
}

async function toggleFullscreen() {
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  }
  // Fullscreen the whole stage, not just the <video>, so reactions and the
  // chat overlay stay on screen. iPhone Safari can only fullscreen a video.
  if (stage.requestFullscreen) return stage.requestFullscreen().catch(() => {});
  if (stage.webkitRequestFullscreen) return stage.webkitRequestFullscreen();
  if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
}

async function togglePip() {
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else if (document.pictureInPictureEnabled) await video.requestPictureInPicture();
    else if (video.webkitSetPresentationMode) {
      video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
    }
  } catch { /* no movie loaded yet, or the browser said no */ }
}

function setChat(on) {
  stage.classList.toggle('chat-on', on);
  // Filled while the chat is showing, an outline while it's hidden.
  icon('#chat-toggle-icon', on ? 'chat' : 'chatOff');
  $('#chat-toggle').setAttribute('aria-pressed', String(on));
  localStorage.setItem('wp-chat', on ? 'on' : 'off');
  if (on) { unread = 0; $('#unread').hidden = true; }
}

function react(emoji) {
  send({ type: 'react', emoji });
}

function floatEmoji(emoji, from) {
  const el = document.createElement('div');
  el.className = 'float';
  el.style.left = 8 + Math.random() * 74 + '%';
  el.style.setProperty('--drift', (Math.random() * 60 - 30).toFixed(0) + 'px');
  el.innerHTML = '<span class="e"></span><span class="who"></span>';
  el.querySelector('.e').textContent = emoji;
  el.querySelector('.who').textContent = from;
  el.addEventListener('animationend', () => el.remove());
  $('#reactions').append(el);
}

function addMessage(m, live) {
  const li = document.createElement('li');
  if (m.system) {
    // Comings and goings are in the menu's people list; the chat keeps to what matters.
    if (/ (joined|left)$| is now /.test(m.text)) return;
    li.className = 'sys';
    li.textContent = m.text;
  } else {
    li.className = m.fromId === myId ? 'mine' : '';
    const who = document.createElement('b');
    who.textContent = m.from;
    const body = document.createElement('span');
    body.append(who, m.text);
    li.append(avatar(m.from, 'sm'), body);
    if (live && !stage.classList.contains('chat-on') && m.fromId !== myId) {
      unread++;
      $('#unread').hidden = false;
    }
  }
  if (m.ts) li.title = new Date(m.ts).toLocaleTimeString();
  const list = $('#messages');
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  list.append(li);
  while (list.children.length > 200) list.firstChild.remove();
  if (nearBottom || m.fromId === myId) list.scrollTop = list.scrollHeight;
}

async function loadMovies() {
  try {
    const res = await fetch('/api/movies', { signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    movies = data.movies;
    libraryDir = data.dir;
    libraryFolders = data.folders || [];
    // Just added the folder being looked at: back to the library.
    if (libBrowse?.where && libraryFolders.some((f) => f.where === libBrowse.where)) libBrowse = null;
    recent = data.recent || [];
  } catch { movies = []; }
  renderLibrary();
  libraryBadge();
  renderTitle();
  renderPeople();
}

function askName() {
  const dlg = $('#name-dialog');
  $('#name-input').value = myName();
  dlg.showModal();
}

// ------------------------------------------------------------------- wiring

$('#play').onclick = togglePlay;
$('#back').onclick = () => skip(-1);
$('#fwd').onclick = () => skip(1);
$('#fs').onclick = toggleFullscreen;
$('#pip').onclick = togglePip;
$('#chat-toggle').onclick = () => setChat(!stage.classList.contains('chat-on'));
$('#tap').onclick = () => { setNeedsTap(false); sync(); };
$('#menu-open').onclick = () => $('#menu').showModal();
$('#menu-library').onclick = () => { $('#menu').close(); openLibrary(); };
$('#menu-saved').onclick = openSaved;
$('#menu-open').addEventListener('click', savedCount);
$('#saved-close').onclick = () => $('#saved-dialog').close();
$('#menu-link').onclick = () => { $('#menu').close(); openLinkDialog(); };
$('#menu-device').onclick = () => {
  $('#menu').close();
  if (upload) return note('A video is already on its way');
  $('#device-file').value = '';
  $('#device-file').click();
};
$('#device-file').onchange = (e) => { const f = e.target.files[0]; if (f) sendFromDevice(f); };
$('#upload-cancel').onclick = () => upload?.abort();
$('#empty-library').onclick = () => openLibrary();
$('#convert-chip').onclick = () => openLibrary();
// Tap outside a sheet (on its backdrop) to close it.
for (const d of document.querySelectorAll('dialog.sheet')) {
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}
$('#emoji-toggle').onclick = () => {
  const bar = $('#emojis');
  bar.hidden = !bar.hidden;
  $('#emoji-toggle').classList.toggle('on', !bar.hidden);
};

// The video: a mouse click plays or pauses; a tap shows or hides the controls;
// a double tap on the left or right skips 10 s, a double click goes fullscreen.
// ---------------------------------------------------------------- gestures
// Mouse: click plays or pauses, double click goes fullscreen.
// Touch, like the phone video apps:
//   tap               show or hide the controls
//   double tap a side skip 10 s; keep tapping to add 10 s more each time
//   drag sideways     scrub, then let go to jump there for everyone
//   swipe up / down   fullscreen / back
//   pinch             fill the screen (crop) or fit it again
let pointerKind = 'mouse';
let ghostUntil = 0;
const touches = new Map();          // pointerId -> {x, y}
let gesture = null;                 // the current touch gesture
let lastTap = { t: 0, side: 0 };
let streak = null;                  // a run of skips: { side, amount, base, timer, until }

const player = $('#player');
// (By the path at the time of the click: a button may redraw its icon while
// handling it, leaving e.target outside any button.)
const onControl = (e) => (e.composedPath ? e.composedPath().some((n) => n.matches?.('button, input')) : e.target.closest('button, input'));

// Press and hold the video (finger or mouse) for 2×, like YouTube. Speed is
// the room's, so it's 2× for everyone until you let go.
const HOLD_MS = 450;
let boosting = false;
let swallowClick = false;
let mouseHold = null;
function startBoost() {
  if (boosting || !state?.movie || !state.playing || locked) return false;
  boosting = true;
  send({ type: 'boost', on: true });
  navigator.vibrate?.(15);
  return true;
}
function endBoost() {
  if (!boosting) return;
  boosting = false;
  send({ type: 'boost', on: false });
}
function showBoost(b) {
  const el = $('#boost');
  el.hidden = !b;
  if (!b) return;
  el.textContent = '2×';
  el.append(icon(document.createElement('span'), 'fastForward'));
  if (b.id !== myId) el.append(Object.assign(document.createElement('small'), { textContent: b.name }));
}
player.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || e.button !== 0 || onControl(e) || locked) return;
  clearTimeout(mouseHold);
  mouseHold = setTimeout(() => { if (startBoost()) swallowClick = true; }, HOLD_MS);
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
  player.addEventListener(ev, (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(mouseHold);
    if (boosting) { endBoost(); if (ev !== 'pointerup') swallowClick = false; }
  });
}
// A long press would otherwise open the browser's menu for the video.
player.addEventListener('contextmenu', (e) => { if (pointerKind !== 'mouse' || boosting) e.preventDefault(); });
window.addEventListener('blur', () => { clearTimeout(mouseHold); endBoost(); });

for (const el of [$('#controls'), video]) {
  el.addEventListener('click', (e) => {
    if (swallowClick) { swallowClick = false; return; }     // the end of a hold, not a click
    if (pointerKind === 'mouse' && !onControl(e) && !locked) { flash(state?.playing ? 'pause' : 'play'); togglePlay(); }
  });
  el.addEventListener('dblclick', (e) => { if (pointerKind === 'mouse' && !onControl(e) && !locked) toggleFullscreen(); });
}
$('#controls').addEventListener('click', (e) => {
  // The click after a tap that just showed the controls would land on the
  // button that appeared under the finger: swallow it.
  if (performance.now() < ghostUntil) { e.stopPropagation(); e.preventDefault(); }
}, true);

player.addEventListener('pointerdown', (e) => {
  pointerKind = e.pointerType;
  if (locked) { if (!e.target.closest('#unlock')) showUnlock(); return; }
  if (e.pointerType === 'mouse' || onControl(e)) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture?.kind === 'hold') { touches.delete(e.pointerId); return; }   // a second finger doesn't end a hold
  if (touches.size === 2) {
    if (gesture?.holdTimer) clearTimeout(gesture.holdTimer);
    const [a, b] = [...touches.values()];
    gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) };
  } else if (touches.size === 1) {
    const g = gesture = { kind: 'maybe', x0: e.clientX, y0: e.clientY, t0: performance.now(), time0: video.currentTime };
    g.holdTimer = setTimeout(() => {
      if (gesture === g && g.kind === 'maybe' && touches.size === 1 && startBoost()) g.kind = 'hold';
    }, HOLD_MS);
  }
});

player.addEventListener('pointermove', (e) => {
  if (!touches.has(e.pointerId) || !gesture) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture.kind === 'pinch' && touches.size === 2) {
    const [a, b] = [...touches.values()];
    const r = Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0;
    if (r > 1.15) zoom(true); else if (r < 0.87) zoom(false);
    return;
  }
  const dx = e.clientX - gesture.x0, dy = e.clientY - gesture.y0;
  if (gesture.kind === 'maybe' && Math.hypot(dx, dy) > 16) {
    gesture.kind = Math.abs(dx) > Math.abs(dy) && state?.movie && Number.isFinite(video.duration) ? 'scrub' : 'swipe';
  }
  if (gesture.kind === 'scrub') {
    // The width of the player covers three minutes (or the whole thing if shorter).
    const span = Math.min(video.duration, 180);
    gesture.to = Math.max(0, Math.min(video.duration, gesture.time0 + (dx / player.clientWidth) * span));
    const delta = gesture.to - gesture.time0;
    pill(`${fmt(gesture.to)}  ·  ${delta < 0 ? '−' : '+'}${fmt(Math.abs(delta))}`);
    $('#mini-progress').style.setProperty('--pct', (gesture.to / video.duration) * 100 + '%');
  }
});

function endTouch(e) {
  if (!touches.delete(e.pointerId) || !gesture) return;
  const g = gesture;
  clearTimeout(g.holdTimer);
  if (g.kind === 'pinch') { if (!touches.size) gesture = null; return; }
  gesture = null;
  if (g.kind === 'hold') { endBoost(); ghostUntil = performance.now() + 400; return; }
  const dy = e.clientY - g.y0;
  if (g.kind === 'scrub') { pill(''); if (g.to !== undefined) seekTo(g.to); return; }
  if (g.kind === 'swipe') {
    const full = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (dy < -50 && !full) toggleFullscreen();
    else if (dy > 50 && full) toggleFullscreen();
    return;
  }
  if (e.type === 'pointerup' && performance.now() - g.t0 < 350) tap(e);
}
player.addEventListener('pointerup', endTouch);
player.addEventListener('pointercancel', endTouch);

function tap(e) {
  if (onControl(e)) return;
  const rect = player.getBoundingClientRect();
  const x = (e.clientX - rect.left) / rect.width;
  const now = performance.now();
  const side = x < 0.35 ? -1 : x > 0.65 ? 1 : 0;
  // Mid-streak, every tap on that side adds another 10 s.
  if (streak && side === streak.side && now < streak.until) return skip(side);
  if (side && side === lastTap.side && now - lastTap.t < 300) { lastTap = { t: 0, side: 0 }; return skip(side); }
  lastTap = { t: now, side };
  if (stage.classList.contains('idle')) {
    ghostUntil = now + 450;
    wake();
  } else if (state?.playing) stage.classList.add('idle');
}

// Skips add up while you keep tapping, and go to the room once you stop.
function skip(side) {
  if (!state?.movie) return;
  if (!streak || streak.side !== side) {
    if (streak) clearTimeout(streak.timer);
    streak = { side, amount: 0, base: video.currentTime };
  }
  streak.amount += 10;
  streak.until = performance.now() + 700;
  ripple(side, streak.amount);
  clearTimeout(streak.timer);
  const s = streak;
  s.timer = setTimeout(() => { seekTo(s.base + s.side * s.amount); if (streak === s) streak = null; }, 550);
}


// ---------------------------------------------------------------- settings
// The gear on the player: speed (for everyone), captions, caption size,
// audio track, fit or fill, and a screen lock against stray touches.
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const CC_SIZES = { small: 'Small', normal: 'Normal', large: 'Large', huge: 'Extra large' };
const rateLabel = (r) => (!r || r === 1 ? 'Normal' : `${r}×`);
let ccSize = localStorage.getItem('wp-cc-size') || 'normal';
let locked = false;
let userMuted = false;
let baseVolume = 1;                 // the volume you set
let duck = 1;                       // 1, or lower while someone on voice talks
let altAudio = null;                // src of a second-language audio file playing with the video
const alt = $('#alt-audio');

function note(text) {
  pill(text);
  clearTimeout(note.t);
  note.t = setTimeout(() => pill(''), 1200);
}

// Captions
const captionTracks = () => [...video.textTracks].filter((t) => t.kind === 'subtitles' || t.kind === 'captions');
function setCaption(i) {
  const tracks = captionTracks();
  tracks.forEach((t, j) => { t.mode = j === i ? 'showing' : 'disabled'; });
  localStorage.setItem('wp-cc-label', i < 0 ? 'off' : tracks[i].label);
  if (i >= 0) localStorage.setItem('wp-cc-last', tracks[i].label);
  renderCc();
}
function renderCc() {
  const tracks = captionTracks();
  for (const k of Object.keys(CC_SIZES)) video.classList.toggle(`cc-${k}`, k === ccSize);
}
video.textTracks.addEventListener('addtrack', () => setTimeout(renderCc));
video.textTracks.addEventListener('change', renderCc);

// Audio: hls.js and some browsers know a stream's own tracks; a file can also
// have "Film.<language>.m4a" next to it, played here in step with the video.
function audioOptions() {
  if (hls?.audioTracks?.length > 1) {
    return hls.audioTracks.map((t, i) => ({ label: t.name || t.lang || `Track ${i + 1}`, on: hls.audioTrack === i, pick: () => { hls.audioTrack = i; } }));
  }
  const at = video.audioTracks;
  if (at && at.length > 1) {
    return [...at].map((t, i) => ({ label: t.label || t.language || `Track ${i + 1}`, on: t.enabled, pick: () => { for (const x of at) x.enabled = x === t; } }));
  }
  const side = state?.media?.audioTracks || [];
  if (!side.length) return [];
  return [{ label: 'Original', on: !altAudio, pick: () => setAltAudio(null) },
    ...side.map((t) => ({ label: t.label, on: altAudio === t.src, pick: () => setAltAudio(t.src) }))];
}
function setAltAudio(src) {
  if (src === altAudio) return;
  altAudio = src;
  if (src) { alt.src = src; alt.load(); } else { alt.pause(); alt.removeAttribute('src'); alt.load(); }
  applyAudio();
}
function applyAudio() {
  const v = Math.max(0, Math.min(1, baseVolume * duck));
  video.volume = v;
  video.muted = userMuted || Boolean(altAudio);
  alt.muted = userMuted;
  alt.volume = v;
  icon('#mute', userMuted || baseVolume === 0 ? 'mute' : 'vol');
}
function syncAlt(jump) {
  if (!altAudio || alt.readyState === 0) return;
  alt.playbackRate = video.playbackRate;
  if (jump === true || Math.abs(alt.currentTime - video.currentTime) > 0.3) alt.currentTime = video.currentTime;
  if (video.paused && !alt.paused) alt.pause();
  else if (!video.paused && alt.paused) alt.play().catch(() => {});
}
for (const ev of ['play', 'pause', 'ratechange', 'waiting', 'playing']) video.addEventListener(ev, syncAlt);
video.addEventListener('seeked', () => syncAlt(true));
alt.addEventListener('loadedmetadata', () => syncAlt(true));
setInterval(syncAlt, 1000);

// Lock
let unlockTimer = null;
function setLock(on) {
  locked = on;
  stage.classList.toggle('locked', on);
  if (on) { stage.classList.add('idle'); showUnlock(); } else { $('#unlock').hidden = true; wake(); }
}
function showUnlock() {
  $('#unlock').hidden = false;
  clearTimeout(unlockTimer);
  unlockTimer = setTimeout(() => { $('#unlock').hidden = true; }, 2500);
}
$('#unlock').addEventListener('click', (e) => { e.stopPropagation(); setLock(false); note('Unlocked'); });

// The sheet
const settings = $('#settings-dialog');
function openSettings(page = 'main') {
  const body = $('#settings-body');
  body.replaceChildren();
  const row = (ic, title, value, fn, cls = '') => {
    const b = document.createElement('button');
    b.className = 'sheet-row ' + cls;
    b.innerHTML = '<span class="ico"></span><span class="grow"><b></b></span><span class="val"></span>';
    icon(b.querySelector('.ico'), ic);
    b.querySelector('b').textContent = title;
    b.querySelector('.val').textContent = value;
    b.onclick = fn;
    body.append(b);
    return b;
  };
  const done = (fn) => () => { fn(); settings.close(); };
  const choice = (label, on, fn) => row('check', label, '', done(fn), 'choice' + (on ? ' on' : ''));
  const back = (title) => row('arrowBack', title, '', () => openSettings());
  const tracks = captionTracks();
  const showing = tracks.findIndex((t) => t.mode === 'showing');
  const audio = audioOptions();

  if (page === 'main') {
    if (state?.movie && state.rate) row('speed', 'Playback speed', rateLabel(state.rate), () => openSettings('speed'));
    if (tracks.length) row('cc', 'Captions', showing < 0 ? 'Off' : tracks[showing].label, () => openSettings('cc'));
    if (tracks.length) row('textsize', 'Caption size', CC_SIZES[ccSize], () => openSettings('size'));
    if (audio.length) row('audio', 'Audio track', (audio.find((a) => a.on) || audio[0]).label, () => openSettings('audio'));
    row('fit', 'Picture', stage.classList.contains('fill') ? 'Fill the screen' : 'Fit', done(() => zoom(!stage.classList.contains('fill'))));
    row('lock', 'Lock screen', 'Stops stray touches', done(() => setLock(true)));
  } else if (page === 'speed') {
    back('Playback speed');
    const n = document.createElement('div');
    n.className = 'sheet-note';
    n.textContent = 'Changes it for everyone watching.';
    body.append(n);
    for (const r of SPEEDS) choice(rateLabel(r), (state?.rate || 1) === r, () => send({ type: 'rate', rate: r }));
  } else if (page === 'cc') {
    back('Captions');
    choice('Off', showing < 0, () => setCaption(-1));
    tracks.forEach((t, i) => choice(t.label || `Track ${i + 1}`, i === showing, () => setCaption(i)));
  } else if (page === 'size') {
    back('Caption size');
    for (const [k, label] of Object.entries(CC_SIZES)) {
      choice(label, k === ccSize, () => { ccSize = k; localStorage.setItem('wp-cc-size', k); renderCc(); });
    }
  } else if (page === 'audio') {
    back('Audio track');
    for (const a of audio) choice(a.label, a.on, a.pick);
  }
  if (!settings.open) settings.showModal();
}
$('#settings').onclick = () => openSettings();



// ------------------------------------------------------------------ the room
// This page is one room: /r/<id>. The home page (/) lists them all.
const ROOM = (location.pathname.match(/^\/r\/([a-z0-9-]+)/) || [])[1] || '';
if (!ROOM) location.replace('/');
else localStorage.setItem('wp-last-room', ROOM);
let roomInfo = null;                // { id, name, locked }
let expectKick = false;             // we just changed the password; the server will reconnect us

const postJson = async (url, body = {}) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  return { ok: res.ok, status: res.status, ...data };
};

// Before connecting: does the room exist, and does this device need its password?
async function checkRoom() {
  let res;
  try { res = await fetch(`/api/rooms/${ROOM}`, { signal: AbortSignal.timeout(8000) }); } catch { return true; }   // offline: let the socket retry
  if (res.status === 404) { location.replace('/?gone=' + encodeURIComponent(ROOM)); return false; }
  roomInfo = await res.json();
  renderRoom();
  if (roomInfo.locked && !roomInfo.access) { askPassword(); return false; }
  return true;
}

function askPassword(why = '') {
  $('#pass-room').textContent = roomInfo?.name || ROOM;
  $('#pass-input').value = '';
  const st = $('#pass-status');
  st.textContent = why;
  st.hidden = !why;
  if (!$('#pass-dialog').open) $('#pass-dialog').showModal();
}
$('#pass-dialog').addEventListener('cancel', (e) => e.preventDefault());   // no way in without it
$('#pass-form').onsubmit = async (e) => {
  e.preventDefault();
  const st = $('#pass-status');
  $('#pass-go').disabled = true;
  const r = await postJson(`/api/rooms/${ROOM}/join`, { password: $('#pass-input').value }).catch(() => ({ error: 'Can’t reach the watch party' }));
  $('#pass-go').disabled = false;
  if (!r.ok) {
    st.textContent = r.error || 'That didn’t work';
    st.hidden = false;
    $('#pass-input').select();
    return;
  }
  $('#pass-dialog').close();
  connect();
};

function renderRoom() {
  if (!roomInfo) return;
  $('#room-name').textContent = roomInfo.name;
  $('#room-sub').textContent = `${location.host}/r/${roomInfo.id}`;
  icon('#room-password-icon', roomInfo.locked ? 'lock' : 'lockOpen');
  $('#room-password-title').textContent = roomInfo.locked ? 'Change or remove the password' : 'Add a password';
  $('#room-password-sub').textContent = roomInfo.locked ? 'Only people who know it can join' : 'Now anyone with the link can join';
  $('#room-signout').hidden = !roomInfo.locked;
  if (!state?.movie) document.title = `${roomInfo.name} · Sang`;
}

$('#room-share').onclick = async () => {
  const url = `${location.origin}/r/${ROOM}`;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: roomInfo?.name || 'Sang', url });
    else { await navigator.clipboard.writeText(url); note('Link copied'); }
  } catch (err) {
    if (err?.name !== 'AbortError') prompt('Copy the room link:', url);
  }
};
$('#room-password').onclick = () => {
  $('#menu').close();
  $('#setpass-input').value = '';
  $('#setpass-note').textContent = roomInfo?.locked
    ? 'A new password signs everyone else out of the room; they type the new one once. Leave it empty to remove the password.'
    : 'People joining type it once per device. You stay in.';
  $('#setpass-status').hidden = true;
  $('#setpass-dialog').showModal();
};
$('#setpass-cancel').onclick = () => $('#setpass-dialog').close();
$('#setpass-form').onsubmit = async (e) => {
  e.preventDefault();
  const password = $('#setpass-input').value;
  if (!password && !roomInfo?.locked) return $('#setpass-dialog').close();
  expectKick = Boolean(password);
  const r = await postJson(`/api/rooms/${ROOM}/password`, { password }).catch(() => ({ error: 'Can’t reach the watch party' }));
  if (!r.ok) {
    expectKick = false;
    $('#setpass-status').textContent = r.error || 'That didn’t work';
    $('#setpass-status').hidden = false;
    return;
  }
  $('#setpass-dialog').close();
  note(password ? 'Password set' : 'Password removed');
};
// Leave: back to the room list. The socket closes with the page, so the
// others see you go; you stay signed in to a locked room.
$('#room-leave').onclick = () => { location.href = '/'; };
$('#room-signout').onclick = async () => {
  await postJson(`/api/rooms/${ROOM}/leave`).catch(() => {});
  location.href = '/';
};
$('#room-delete').onclick = async () => {
  if (!confirm(`Delete “${roomInfo?.name || ROOM}”? Everyone in it goes back to the room list.`)) return;
  const r = await postJson(`/api/rooms/${ROOM}/delete`).catch(() => ({}));
  if (r.ok) location.href = '/';
};

// -------------------------------------------------------------- voice chat
// The mic in the chat header turns your voice on or off. The bar under it
// shows who's on voice (a green ring while they talk) and your talk button:
// hold it in push-to-talk, or tap to mute in open-mic. The film dips while
// someone else is talking.
const voice = createVoice({ send, onChange: renderVoice });
if (localStorage.getItem('wp-debug')) window.wpVoice = voice;
const DUCK = 0.25;
let duckTarget = 1;
let duckFrame = 0;

function setDuck(on) {
  const target = on ? DUCK : 1;
  if (target === duckTarget) return;
  duckTarget = target;
  cancelAnimationFrame(duckFrame);
  const from = duck, t0 = performance.now(), ms = on ? 150 : 600;
  const step = (now) => {
    const k = Math.max(0, Math.min(1, (now - t0) / ms));
    duck = from + (target - from) * k;
    applyAudio();
    if (k < 1) duckFrame = requestAnimationFrame(step);
  };
  duckFrame = requestAnimationFrame(step);
}

function renderVoice(st = voice.status()) {
  const users = state?.users || [];
  const onVoice = users.filter((u) => u.voice || (u.id === myId && st.joined));
  const btn = $('#voice-btn');
  icon(btn, st.joined ? 'mic' : 'micOff');
  btn.classList.toggle('on', st.joined);
  btn.classList.toggle('live', st.joined && st.live);
  btn.setAttribute('aria-pressed', String(st.joined));
  btn.title = st.joined ? 'Leave voice chat' : 'Voice chat (hold V to talk)';

  $('#voice-bar').hidden = !st.joined && !onVoice.length && !st.error;
  $('#voice-people').replaceChildren(...onVoice.map((u) => {
    const a = avatar(u.name, 'sm' + (st.speaking.has(u.id) ? ' speaking' : ''));
    a.title = u.id === myId ? 'You' : u.name;
    return a;
  }));
  const note = $('#voice-note');
  const others = onVoice.filter((u) => u.id !== myId).map((u) => u.name);
  note.textContent = st.error
    || (st.connecting ? 'Connecting…' : '')
    || (!st.joined ? `${others.join(', ')} ${others.length === 1 ? 'is' : 'are'} on voice` : '')
    || (st.mode === 'open' && st.muted ? 'You’re muted' : '');
  note.classList.toggle('error', Boolean(st.error));

  const mode = $('#voice-mode');
  mode.hidden = !st.joined;
  mode.textContent = st.mode === 'ptt' ? 'Push to talk' : 'Open mic';
  mode.title = 'Switch between push to talk and open mic';
  const talk = $('#voice-talk');
  talk.textContent = !st.joined ? 'Join' : st.mode === 'ptt' ? (st.held ? 'Talking…' : 'Hold to talk') : st.muted ? 'Unmute' : 'Mute';
  talk.classList.toggle('live', st.joined && st.live);
  setDuck(st.othersTalking);
}

$('#voice-btn').onclick = async () => {
  if (voice.status().joined) return voice.leave();
  if (call.status().joined) call.leave();     // the call already carries your voice
  await voice.join();
  if (voice.status().joined && !localStorage.getItem('wp-voice-tip')) {
    localStorage.setItem('wp-voice-tip', '1');
    addMessage({ system: true, text: 'Voice is on. Headphones keep the film’s sound out of your mic; the film also gets quieter while someone talks.' }, false);
  }
};
$('#voice-mode').onclick = () => voice.setMode(voice.status().mode === 'ptt' ? 'open' : 'ptt');
const talkBtn = $('#voice-talk');
talkBtn.addEventListener('pointerdown', (e) => {
  const st = voice.status();
  if (!st.joined || st.mode !== 'ptt') return;
  e.preventDefault();
  talkBtn.setPointerCapture(e.pointerId);
  voice.talk(true);
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) talkBtn.addEventListener(ev, () => voice.talk(false));
talkBtn.addEventListener('contextmenu', (e) => e.preventDefault());
talkBtn.addEventListener('click', () => {
  const st = voice.status();
  if (!st.joined) $('#voice-btn').click();
  else if (st.mode === 'open') voice.toggleMute();
});
document.addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'v') voice.talk(false); });
window.addEventListener('blur', () => voice.talk(false));
document.addEventListener('pointerdown', () => voice.resume(), { capture: true });

// -------------------------------------------------------------- video call
// Up to four people see and hear each other in round bubbles. They start in
// the film's top right; each can be dragged anywhere on the screen, and dims
// while it sits over the film. During the film they're just faces: tapping
// one opens its card, which says whether that person's mic and camera are on
// and has the buttons (mute or hide them on this device, or your own mic and
// camera; make the bubble bigger or smaller; end the call). Where each bubble
// sits and how big it is are remembered on this device.
//
// The camera button in the chat header starts or joins the call and shows how
// many are in it; while you're out of a call that's going, a small "Join"
// chip shows over the film too, so it can be joined in fullscreen.
const call = createCall({ send, onChange: renderCall });
if (localStorage.getItem('wp-debug')) window.wpCall = call;
const callBox = $('#call-bubbles');
const callLayer = $('#call-layer');
const bubbles = new Map();          // id -> bubble (see bubble())
const SIZES = [0.7, 1, 1.35, 1.75];
let callNoteTimer = 0;
let bubbleMenu = null;              // the bubble whose card is open

const bubbleKey = (x) => (x.me ? 'me' : 'u:' + x.name);
function bubbleSaved(key) {
  try { return JSON.parse(localStorage.getItem('wp-bubble:' + key)) || {}; } catch { return {}; }
}
function saveBubble(b) {
  localStorage.setItem('wp-bubble:' + b.key, JSON.stringify({ x: b.x, y: b.y, s: b.size }));
}

function bubble(x) {
  let b = bubbles.get(x.id);
  if (b) return b;
  const el = document.createElement('div');
  el.className = 'bubble';
  const v = document.createElement('video');
  v.autoplay = true;
  v.playsInline = true;
  v.muted = Boolean(x.me);                     // never hear yourself
  const av = avatar('?', 'bubble-av');
  el.append(av, v);
  const saved = bubbleSaved(bubbleKey(x));
  b = { id: x.id, key: bubbleKey(x), el, video: v, av, stream: null, x: saved.x, y: saved.y,
    size: SIZES.includes(saved.s) ? saved.s : 1, mute: false, hide: false, info: x };
  bubbles.set(x.id, b);
  dragBubble(b);
  callLayer.append(el);                        // added once: moving a video in the page pauses it
  return b;
}

const baseBubble = () => Math.min(104, Math.max(54, 0.14 * Math.min(innerWidth, innerHeight)));

// Put each bubble where it was left (kept as a share of the screen, so a
// turn of the phone keeps it on screen), or by default in a row along the
// top right of the film, yours last.
function placeBubbles() {
  const pr = player.getBoundingClientRect();
  const list = [...bubbles.values()].sort((a, b) => a.order - b.order);
  list.forEach((b, i) => {
    const d = baseBubble() * b.size;
    let cx, cy;
    if (b.x === undefined) {
      const fromRight = list.slice(i + 1).reduce((w, o) => w + baseBubble() * o.size + 8, 0);
      cx = pr.right - 10 - fromRight - d / 2;
      cy = pr.top + 10 + d / 2;
    } else {
      cx = b.x * innerWidth;
      cy = b.y * innerHeight;
    }
    cx = Math.min(innerWidth - d / 2 - 4, Math.max(d / 2 + 4, cx));
    cy = Math.min(innerHeight - d / 2 - 4, Math.max(d / 2 + 4, cy));
    Object.assign(b.el.style, { width: d + 'px', height: d + 'px', left: cx - d / 2 + 'px', top: cy - d / 2 + 'px' });
    b.el.classList.toggle('over', cx > pr.left && cx < pr.right && cy > pr.top && cy < pr.bottom);
  });
  if (bubbleMenu) placeMenu();
}
window.addEventListener('resize', placeBubbles);
document.addEventListener('fullscreenchange', () => requestAnimationFrame(placeBubbles));

function dragBubble(b) {
  let drag = null;
  b.el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const r = b.el.getBoundingClientRect();
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2), moved: false };
    try { b.el.setPointerCapture(e.pointerId); } catch {}
  });
  b.el.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
    drag.moved = true;
    b.el.classList.add('dragging');
    b.x = (e.clientX - drag.dx) / innerWidth;
    b.y = (e.clientY - drag.dy) / innerHeight;
    placeBubbles();
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved } = drag;
    drag = null;
    b.el.classList.remove('dragging');
    if (moved) saveBubble(b);
    else if (e.type === 'pointerup') openBubbleMenu(bubbleMenu === b ? null : b);
  };
  b.el.addEventListener('pointerup', end);
  b.el.addEventListener('pointercancel', end);
  for (const ev of ['click', 'dblclick']) b.el.addEventListener(ev, (e) => e.stopPropagation());
}

// The card for one bubble.
function openBubbleMenu(b) {
  bubbleMenu = b;
  for (const o of bubbles.values()) o.el.classList.toggle('open', o === b);
  const menu = $('#bubble-menu');
  menu.hidden = !b;
  if (!b) return;
  const st = call.status();
  const x = b.info;
  const mic = x.me ? st.mic : x.media?.mic !== false;
  const cam = x.me ? st.cam : Boolean(x.media?.cam);
  // Icon-only buttons. Each icon shows how things are now (a crossed-out mic
  // means muted); what pressing it does is in its tooltip and label.
  const btn = (iconName, label, run, { off = false, cls = '', disabled = false } = {}) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'bm-btn' + (off ? ' off' : '') + (cls ? ' ' + cls : '');
    el.title = label;
    el.setAttribute('aria-label', label);
    el.disabled = disabled;
    icon(el, iconName);
    el.onclick = (e) => { e.stopPropagation(); run(); };
    return el;
  };
  const head = document.createElement('div');
  head.className = 'bm-head';
  head.textContent = x.me ? 'You' : x.name;
  const step = (d) => {
    const i = Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(b.size) + d));
    b.size = SIZES[i];
    saveBubble(b);
    placeBubbles();
    openBubbleMenu(b);
  };
  const again = () => { renderCall(); openBubbleMenu(b); };
  const who = x.me ? 'Your' : `${x.name}’s`;
  let micBtn, camBtn;
  if (x.me) {
    micBtn = btn(mic ? 'mic' : 'micOff', mic ? 'Your mic is on: mute it' : 'Your mic is muted: unmute it',
      () => { call.toggleMic(); again(); }, { off: !mic });
    camBtn = btn(cam ? 'videocam' : 'videocamOff', !st.hasCam ? 'No camera found' : cam ? 'Your camera is on: turn it off' : 'Your camera is off: turn it on',
      () => { call.toggleCam(); again(); }, { off: !cam, disabled: !st.hasCam });
  } else {
    // What you hear and see of them: their own mute shows as a crossed mic too.
    const heard = mic && !b.mute;
    micBtn = btn(heard ? 'vol' : 'mute',
      b.mute ? `${x.name} is muted for you: unmute` : !mic ? `${x.name} muted their mic` + ' (tap to mute for you too)' : `You hear ${x.name}: mute them for you`,
      () => { b.mute = !b.mute; again(); }, { off: !heard });
    if (!mic && !b.mute) icon(micBtn, 'micOff');
    const seen = cam && !b.hide;
    camBtn = btn(seen ? 'videocam' : 'videocamOff',
      b.hide ? `${who} video is hidden for you: show it` : !cam ? `${x.name} turned their camera off` + ' (tap to hide for you too)' : `You see ${x.name}: hide their video for you`,
      () => { b.hide = !b.hide; again(); }, { off: !seen });
  }
  micBtn.setAttribute('aria-pressed', String(x.me ? !mic : b.mute));
  camBtn.setAttribute('aria-pressed', String(x.me ? !cam : b.hide));
  const row = document.createElement('div');
  row.className = 'bm-btns';
  row.append(micBtn, camBtn,
    btn('zoomOut', `Make ${x.me ? 'your' : who} bubble smaller`, () => step(-1), { disabled: b.size === SIZES[0] }),
    btn('zoomIn', `Make ${x.me ? 'your' : who} bubble bigger`, () => step(1), { disabled: b.size === SIZES.at(-1) }),
    btn('callEnd', 'Leave the call', () => { openBubbleMenu(null); call.leave(); }, { cls: 'end' }));
  menu.replaceChildren(head, row);
  placeMenu();
}
function placeMenu() {
  const menu = $('#bubble-menu');
  const r = bubbleMenu.el.getBoundingClientRect();
  const w = menu.offsetWidth, h = menu.offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  let top = r.bottom + 8;
  if (top + h > innerHeight - 6) top = r.top - h - 8;
  left = Math.max(6, Math.min(innerWidth - w - 6, left));
  top = Math.max(6, Math.min(innerHeight - h - 6, top));
  Object.assign(menu.style, { left: left + 'px', top: top + 'px' });
}
document.addEventListener('pointerdown', (e) => {
  if (bubbleMenu && !e.target.closest('#bubble-menu, .bubble')) openBubbleMenu(null);
}, { capture: true });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bubbleMenu) openBubbleMenu(null); });
for (const ev of ['pointerdown', 'pointerup', 'click', 'dblclick']) $('#bubble-menu').addEventListener(ev, (e) => e.stopPropagation());

function renderCall(st = call.status()) {
  const users = state?.users || roomState?.users || [];
  const max = state?.callMax || roomState?.callMax || 4;
  const inCall = users.filter((u) => u.call && u.id !== myId);
  const count = inCall.length + (st.joined ? 1 : 0);
  const full = !st.joined && inCall.length >= max;

  // The header button.
  const btn = $('#call-btn');
  icon($('#call-btn-icon'), 'videocam');             // in the call: lit up (.on)
  $('#call-count').textContent = count ? `${count}/${max}` : '';
  $('#call-count').hidden = !count;
  btn.classList.toggle('on', st.joined);
  btn.classList.toggle('busy', !st.joined && count > 0);
  btn.setAttribute('aria-pressed', String(st.joined));
  btn.disabled = full || st.joining;
  btn.title = st.joined ? 'Leave the video call'
    : full ? `The call is full (${max} people at most)`
    : count ? `Join the video call (${count} of ${max} in it)` : `Start a video call (up to ${max} people)`;
  btn.setAttribute('aria-label', btn.title);

  // The bubbles: everyone in the call, you last.
  const shown = st.joined ? [...inCall.map((u) => ({ id: u.id, name: u.name, media: u.call, stream: st.remote.get(u.id)?.stream, state: st.remote.get(u.id)?.state })),
    { id: myId, name: myName(), media: { cam: st.cam, mic: st.mic }, stream: st.local, me: true }] : [];
  for (const [id, b] of bubbles) {
    if (!shown.some((x) => x.id === id)) {
      if (bubbleMenu === b) openBubbleMenu(null);
      b.video.srcObject = null; b.el.remove(); bubbles.delete(id);
    }
  }
  for (const x of shown) {
    const b = bubble(x);
    b.info = x;
    b.order = shown.indexOf(x);
    if (b.stream !== x.stream) {
      b.stream = x.stream;
      b.video.srcObject = x.stream || null;
      if (x.stream) b.video.play().catch(() => { if (!x.me) callNote('Tap anywhere to hear the call'); });
    }
    if (!x.me) b.video.muted = b.mute;
    paintAvatar(b.av, x.name);
    const camOn = !b.hide && Boolean(x.media?.cam && x.stream?.getVideoTracks().some((t) => t.readyState === 'live'));
    b.el.classList.toggle('cam-off', !camOn);
    b.el.classList.toggle('me', Boolean(x.me));
    b.el.classList.toggle('connecting', !x.me && x.state !== 'connected');
    b.el.title = x.me ? 'You' : x.name;
    if (b.stream && b.video.paused) b.video.play().catch(() => {});
  }
  placeBubbles();

  const join = $('#call-join');
  join.hidden = st.joined || !count || full;
  icon(join, 'videocam');
  join.title = `Join the video call (${count} of ${max} in it)`;
  join.setAttribute('aria-label', join.title);

  if (st.error) callNote(st.error);
  callBox.hidden = join.hidden && $('#call-note').hidden;
}

function callNote(text) {
  const n = $('#call-note');
  n.textContent = text;
  n.hidden = !text;
  callBox.hidden = !text && $('#call-join').hidden;
  clearTimeout(callNoteTimer);
  if (text) callNoteTimer = setTimeout(() => { n.hidden = true; call.clearError(); renderCall(); }, 6000);
}

async function joinCall() {
  callNote('');
  if (voice.status().joined) voice.leave();    // the call carries your voice
  await call.join();
  if (call.status().joined && !localStorage.getItem('wp-call-tip')) {
    localStorage.setItem('wp-call-tip', '1');
    addMessage({ system: true, text: 'You’re in the call. Tap a face for its buttons; drag it anywhere. Headphones keep the film’s sound out of your mic.' }, false);
  }
}
$('#call-btn').onclick = () => (call.status().joined ? call.leave() : joinCall());
$('#call-join').onclick = joinCall;
for (const ev of ['pointerdown', 'pointerup', 'click', 'dblclick']) callBox.addEventListener(ev, (e) => e.stopPropagation());
document.addEventListener('pointerdown', () => {
  for (const b of bubbles.values()) if (b.video.paused && b.stream) b.video.play().catch(() => {});
}, { capture: true });
window.addEventListener('pagehide', () => call.leave());

// ------------------------------------------- fullscreen: a chat you can move
// Drag the chat's header to float it anywhere over the film; drop it on the
// right edge to dock it as a column again. Remembered on this device.
const chatEl = $('#chat');
let chatPos = null;
try { chatPos = JSON.parse(localStorage.getItem('wp-chat-pos')); } catch { chatPos = null; }
const isFull = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);

const sideways = matchMedia('(orientation: landscape)');
function placeChat() {
  // Floating is for fullscreen held sideways; upright, the chat sits under the video.
  const float = isFull() && Boolean(chatPos) && sideways.matches;
  stage.classList.toggle('chat-float', float);
  if (!float) { chatEl.style.left = chatEl.style.top = ''; return; }
  const W = stage.clientWidth, H = stage.clientHeight;
  const w = chatEl.offsetWidth || 320, h = chatEl.offsetHeight || 300;
  chatEl.style.left = Math.max(8, Math.min(W - w - 8, chatPos.x * W)) + 'px';
  chatEl.style.top = Math.max(8, Math.min(H - h - 8, chatPos.y * H)) + 'px';
}
document.addEventListener('fullscreenchange', placeChat);
window.addEventListener('resize', placeChat);
sideways.addEventListener('change', placeChat);

let chatDrag = null;
$('.chat-head').addEventListener('pointerdown', (e) => {
  if (!isFull() || !sideways.matches || e.target.closest('button') || e.button > 0) return;
  const r = chatEl.getBoundingClientRect(), sr = stage.getBoundingClientRect();
  chatDrag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, sr, moved: false, x0: e.clientX, y0: e.clientY };
  e.currentTarget.setPointerCapture(e.pointerId);
});
$('.chat-head').addEventListener('pointermove', (e) => {
  if (!chatDrag || e.pointerId !== chatDrag.id) return;
  if (!chatDrag.moved && Math.hypot(e.clientX - chatDrag.x0, e.clientY - chatDrag.y0) < 8) return;
  chatDrag.moved = true;
  stage.classList.add('dragging-chat');
  const { sr } = chatDrag;
  if (!stage.classList.contains('chat-float')) { chatPos = { x: 0, y: 0 }; stage.classList.add('chat-float'); }
  const x = e.clientX - sr.left - chatDrag.dx, y = e.clientY - sr.top - chatDrag.dy;
  chatPos = { x: x / sr.width, y: y / sr.height };
  placeChat();
  stage.classList.toggle('dock-hint', e.clientX > sr.right - 48);
});
function endChatDrag(e) {
  if (!chatDrag || e.pointerId !== chatDrag.id) return;
  const { moved, sr } = chatDrag;
  chatDrag = null;
  stage.classList.remove('dragging-chat', 'dock-hint');
  if (!moved) return;
  if (e.clientX > sr.right - 48) chatPos = null;      // dropped on the right edge: dock it
  if (chatPos) localStorage.setItem('wp-chat-pos', JSON.stringify(chatPos));
  else localStorage.removeItem('wp-chat-pos');
  placeChat();
}
$('.chat-head').addEventListener('pointerup', endChatDrag);
$('.chat-head').addEventListener('pointercancel', endChatDrag);
renderVoice();
renderCall();

// ---------------------------------------------------------------- effects
// The double-tap ripple: a lit half-circle on that side, arrows and a count.
function ripple(side, amount) {
  const r = $('#ripple');
  r.className = 'ripple ' + (side < 0 ? 'left' : 'right');
  r.querySelector('.arrows').textContent = side < 0 ? '◀◀◀' : '▶▶▶';
  r.querySelector('.amount').textContent = `${amount} seconds`;
  void r.offsetWidth;                          // restart the animation
  r.classList.add('show');
}
// A big play or pause sign that pops in the middle and fades.
function flash(name) {
  const f = $('#flash');
  icon(f, name);
  f.classList.remove('show');
  void f.offsetWidth;
  f.classList.add('show');
}
// ------------------------------------------------------------ play from this device
// The file goes to the PC (into "From phones" in the movies folder) and the
// server starts it for everyone once it's all there. Plain XHR, for upload
// progress.
let upload = null;
const MB = 1024 * 1024;
const sizeText = (b) => (b >= 1024 * MB ? `${(b / 1024 / MB).toFixed(1)} GB` : `${Math.max(1, Math.round(b / MB))} MB`);
function showUpload(text, frac) {
  $('#upload').hidden = text === null;
  if (text === null) return;
  $('#upload-text').textContent = text;
  $('#upload-progress').value = frac;
}
function sendFromDevice(file) {
  const q = new URLSearchParams({ name: file.name, by: myName() || '' });
  const xhr = new XMLHttpRequest();
  upload = xhr;
  const started = Date.now();
  xhr.open('PUT', `/api/rooms/${ROOM}/upload?${q}`);
  xhr.setRequestHeader('Content-Type', file.type && file.type.startsWith('video/') ? file.type : 'application/octet-stream');
  xhr.upload.onprogress = (e) => {
    if (!e.lengthComputable) return;
    const secs = (Date.now() - started) / 1000;
    const rate = e.loaded / Math.max(secs, 0.5);
    const left = rate > 0 ? Math.round((e.total - e.loaded) / rate) : 0;
    const eta = secs > 3 && left > 0 ? ` · ${left >= 90 ? `${Math.round(left / 60)} min` : `${left} s`} left` : '';
    showUpload(`Sending ${sizeText(e.loaded)} of ${sizeText(e.total)}${eta}`, e.loaded / e.total);
  };
  xhr.upload.onload = () => showUpload('Almost there…', 1);
  const done = (text) => {
    upload = null;
    showUpload(null);
    if (text) note(text);
  };
  xhr.onload = () => {
    let body = {};
    try { body = JSON.parse(xhr.responseText); } catch {}
    done(xhr.status < 300 ? `Playing ${body.title || file.name} for everyone` : body.error || 'The PC didn’t take that file');
  };
  xhr.onerror = () => done('The upload stopped: check the connection and try again');
  xhr.onabort = () => done('Stopped sending');
  showUpload(`Sending ${file.name} (${sizeText(file.size)})`, 0);
  xhr.send(file);
}
window.addEventListener('beforeunload', (e) => { if (upload) e.preventDefault(); });

// Short notes in the middle (a seek time, the speed): gone by themselves, or at a tap.
$('#pill').addEventListener('pointerdown', (e) => { e.stopPropagation(); pill(''); });
function pill(text) {
  const p = $('#pill');
  p.textContent = text;
  p.hidden = !text;
}
function zoom(fill) {
  if (stage.classList.contains('fill') === fill) return;
  stage.classList.toggle('fill', fill);
  pill(fill ? 'Zoomed to fill' : 'Original');
  clearTimeout(zoom.t);
  zoom.t = setTimeout(() => pill(''), 900);
}

// ------------------------------------------------- fullscreen and rotation
// Fullscreen on a phone turns to landscape even with auto-rotate off; the
// rotate button flips between landscape and portrait while there.
let lockedTo = null;
async function lockOrientation(kind) {
  try { await screen.orientation.lock(kind); lockedTo = kind; return true; } catch { return false; }
}
document.addEventListener('fullscreenchange', async () => {
  const full = Boolean(document.fullscreenElement);
  icon('#fs', full ? 'fsExit' : 'fs');
  if (full && pointerKind !== 'mouse' && !(video.videoHeight > video.videoWidth)) {
    $('#rotate').hidden = !(await lockOrientation('landscape'));
  } else if (!full) {
    try { screen.orientation.unlock(); } catch { /* not supported */ }
    lockedTo = null;
    $('#rotate').hidden = true;
    stage.classList.remove('fill');
  }
});
$('#rotate').onclick = () => lockOrientation(lockedTo === 'landscape' ? 'portrait' : 'landscape');

const seek = $('#seek');
seek.oninput = () => { seeking = true; renderTime(); pill(fmt(Number(seek.value))); };
seek.onchange = () => { seeking = false; pill(''); seekTo(Number(seek.value)); };

const vol = $('#volume');
vol.value = localStorage.getItem('wp-volume') ?? 1;
baseVolume = Number(vol.value);
applyAudio();
vol.oninput = () => { baseVolume = Number(vol.value); userMuted = false; applyAudio(); localStorage.setItem('wp-volume', vol.value); };
$('#mute').onclick = () => { userMuted = !userMuted; applyAudio(); };


// The c key: captions off, or back on with the last ones used. (Picking
// which is in the settings sheet.)
function toggleCaptions() {
  const tracks = captionTracks();
  if (!tracks.length) return;
  if (tracks.some((t) => t.mode === 'showing')) return setCaption(-1);
  const want = localStorage.getItem('wp-cc-last');
  setCaption(Math.max(0, tracks.findIndex((t) => t.label === want)));
  note(tracks.some((t) => t.mode === 'showing') ? 'Captions on' : 'Captions off');
}

$('#emojis').replaceChildren(...EMOJIS.map((e) => {
  const b = document.createElement('button');
  b.className = 'emoji';
  b.textContent = e;
  b.title = `Send ${e}`;
  b.onclick = () => react(e);
  return b;
}));

// Typing: browsers that slide the page up for the keyboard would push the video
// off the top; put it back.
$('#chat-input').addEventListener('focus', () => {
  const keep = () => { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; };
  keep(); setTimeout(keep, 120); setTimeout(keep, 400);
});
window.visualViewport?.addEventListener('resize', () => { if (document.activeElement === $('#chat-input')) window.scrollTo(0, 0); });

// Enter sends (the box is a textarea only to keep the autofill strip away).
$('#chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#chat-form').requestSubmit(); }
});
// Some Android keyboards send Enter only as a line break, not as a key.
$('#chat-input').addEventListener('beforeinput', (e) => {
  if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); $('#chat-form').requestSubmit(); }
});
// After sending, the keyboard stays up, as in any chat app: the Enter key is
// a plain one (an action key like "send" makes Android's keyboard close
// itself), the Send button doesn't take the focus, and if the box lost it
// anyway it gets it straight back.
$('#chat-form').onsubmit = (e) => {
  e.preventDefault();
  const input = $('#chat-input');
  const typing = document.activeElement === input || Date.now() - (input.lastBlur || 0) < 600;
  const text = input.value.replace(/\s+/g, ' ').trim();
  if (text) send({ type: 'chat', text });
  input.value = '';
  if (typing) {
    input.focus({ preventScroll: true });
    setTimeout(() => { if (document.activeElement !== input) input.focus({ preventScroll: true }); }, 60);
  }
};
$('#chat-input').addEventListener('blur', (e) => { e.target.lastBlur = Date.now(); });
$('#send').addEventListener('pointerdown', (e) => { if (document.activeElement === $('#chat-input')) e.preventDefault(); });

$('#name-form').onsubmit = () => {
  const name = $('#name-input').value.trim();
  if (!name) return;
  localStorage.setItem('wp-name', name);
  send({ type: 'hello', name });
  if (pendingLink && ws?.readyState === WebSocket.OPEN) { send(pendingLink); pendingLink = null; }
  render();
};

// ------------------------------------------------------------------ library
// Folder by folder, as it is on disk. Names are tidied ("Some Show S01E03
// The Long Night" from "Some.Show.S01E03.The.Long.Night-site.is.mkv"),
// a converted copy stands in for its original, and search looks everywhere.

let libPath = [];              // folder names from the movies folder down
let libQuery = '';
let recent = [];

const minutes = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`);

// Release clutter: quality, codec, source and site tags.
const JUNK = /\b(2160p|1080p|720p|480p|4k|uhd|10bit|8bit|hdr\d*|dv|web[- ]?dl|webrip|bluray|brrip|bdrip|hdrip|dvdrip|amzn|nf|dsnp|hmax|hulu|x26[45]|h\.?26[45]|hevc|avc|aac\d?(\.\d)?|ddp?\d?(\.\d)?|dts|ac3|eac3|atmos|\d\.1|hindi|english|dual[- ]audio|multi|esub|proper|repack)\b.*$/i;
function tidy(s) {
  return s
    .replace(/\s*[-–]\s*[a-z0-9]+\.(is|com|org|net|in|to|xyz|cc|me|co|lol|nl|vip|site|pw)\b/gi, '')   // "-somesite.is"
    .replace(/^\s*\[?www\.[^\s\]]+\]?\s*[-–]?/i, '')                                        // "www.site.com - "
    .replace(/[._]+/g, ' ')
    .replace(/\[[^\]]*\]|\([^)]*(rip|web|1080|720|x26)[^)]*\)/gi, '')
    .replace(JUNK, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–·]+|[\s\-–·]+$/g, '');
}

function parseItem(m) {
  const base = m.path.split('/').pop().replace(/\.[^.]+$/, '');
  const ep = /^(.*?)[\s._-]*S(\d{1,2})[\s._-]*E(\d{1,3})(?:[\s._-]*E\d{1,3})?(.*)$/i.exec(base);
  if (ep) {
    const folder = m.path.includes('/') ? m.path.split('/').slice(-2, -1)[0] : '';
    const show = tidy(ep[1]) || tidy(folder.replace(/S\d{1,2}.*$/i, '')) || 'Unknown show';
    return { show, season: Number(ep[2]), episode: Number(ep[3]), title: tidy(ep[4]) };
  }
  const year = /^(.*?)[\s._(]+((?:19|20)\d\d)\b/.exec(base);
  return { title: year ? `${tidy(year[1])} (${year[2]})` : tidy(base) || base };
}

const folderOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

// Can this browser play the file as it is? Asks for the codecs inside.
const CODEC = { hevc: 'hvc1.1.6.L120.90', h264: 'avc1.640028', av1: 'av01.0.08M.08', vp9: 'vp09.00.40.08',
  aac: 'mp4a.40.2', mp3: 'mp4a.6B', opus: 'opus', ac3: 'ac-3', eac3: 'ec-3', flac: 'flac' };
const canHere = new Map();
function playsHere(m) {
  const c = m.codecs;
  if (!c?.container || !CODEC[c.video] || (c.audio && !CODEC[c.audio])) return false;
  const v = c.tenBit && c.video === 'hevc' ? 'hvc1.2.4.L120.90' : CODEC[c.video];
  if (c.tenBit && c.video === 'h264') return false;
  const type = `video/mp4; codecs="${[v, c.audio && CODEC[c.audio]].filter(Boolean).join(', ')}"`;
  if (!canHere.has(type)) canHere.set(type, video.canPlayType(type) !== '');
  return canHere.get(type);
}
// Converting: if this browser plays the video's codec inside an MP4 (HEVC on
// Chrome for Android, say), the server copies the video as it is, so the copy
// keeps the original's quality and size; otherwise it encodes to H.264.
function keepsVideo(m) {
  const c = m.codecs;
  if (!c?.video || !CODEC[c.video] || (c.tenBit && c.video === 'h264')) return false;
  const v = c.tenBit && c.video === 'hevc' ? 'hvc1.2.4.L120.90' : CODEC[c.video];
  return video.canPlayType(`video/mp4; codecs="${v}"`) !== '';
}
const convert = (m) => send({ type: 'convert', path: m.path, keep: keepsVideo(m) });
const reasonText = (m) => (m.reason ? m.reason.replace(/\bHEVC\b/, 'HEVC (H.265)') : 'a format browsers can’t play');

// One entry per thing to watch.
function libraryItems() {
  const convertedCopies = new Set(movies.filter((m) => m.convertedTo).map((m) => m.convertedTo));
  const byKey = new Map();
  for (const m of movies) {
    if (convertedCopies.has(m.path)) continue;       // shown through its original
    const info = parseItem(m);
    // A file the server isn't sure of (HEVC in an MP4, say) may still play in
    // this browser: then it can be played as it is, and converting is optional.
    const here = !m.playable && !m.convertedTo && playsHere(m);
    const it = { ...info, m, dir: folderOf(m.path), here, playPath: m.playable ? m.path : m.convertedTo || (here ? m.path : null) };
    const key = info.show ? `${it.dir}|${info.show.toLowerCase()}|${info.season}|${info.episode}` : `file|${m.path}`;
    const had = byKey.get(key);
    // Same episode twice (a loose copy and one in a folder): keep the one that plays, or that's converting.
    const score = (x) => (x.playPath ? 2 : 0) + (x.m.job ? 1 : 0);
    if (!had || score(it) > score(had)) byKey.set(key, it);
  }
  return [...byKey.values()];
}

function button(text, cls, onclick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  b.onclick = onclick;
  return b;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const epLabel = (it) => `S${String(it.season).padStart(2, '0')}E${String(it.episode).padStart(2, '0')}`;

function playItem(path, pos) {
  send({ type: 'select', movie: path, play: true, ...(pos ? { pos } : {}) });
  $('#library-dialog').close();
}

// A row for one episode or movie: Play, Convert, or progress.
function itemRow(it, { label, resume } = {}) {
  const m = it.m;
  const row = el('div', 'lib-row' + (it.playPath && it.playPath === currentMovie ? ' now' : ''));
  const name = el('div', 'lib-name');
  if (label) name.append(el('span', 'ep', label));
  name.append(it.title || (it.show ? `Episode ${it.episode}` : m.name));
  const meta = el('div', 'lib-meta');
  const act = el('div', 'lib-act');
  const bits = [];
  if (m.duration) bits.push(minutes(m.duration));
  const job = m.job && ['queued', 'running', 'failed'].includes(m.job.state) ? m.job : null;

  if (it.playPath) {
    const nowPlaying = it.playPath === currentMovie;
    act.append(button(nowPlaying ? 'Playing' : resume ? '▶ Resume' : '▶ Play', 'btn', () => playItem(it.playPath, resume)));
    if (resume) meta.append(el('span', 'resume', `at ${fmt(resume)}`), ' ');
    if (it.here) {
      // Plays on this device, maybe not on everyone's: converting is there if needed.
      meta.append(el('span', 'warn soft', `${reasonText(m)}: plays here, some devices may need a converted copy`), ' ');
      act.append(button('Convert', 'btn ghost', () => convert(m)));
    }
  } else if (job?.state === 'running' || job?.state === 'queued') {
    const pct = job.pct || 0;
    bits.push(job.state === 'queued' ? 'Waiting to convert'
      : `Converting ${Math.floor(pct)}%${job.eta ? ` · about ${minutes(job.eta)} left` : ''}`);
    act.append(button('Cancel', 'btn ghost', () => send({ type: 'cancel-convert', path: m.path })));
    const bar = el('div', 'progress');
    const fill = el('i');
    fill.style.width = pct + '%';
    bar.append(fill);
    meta.append(bits.join(' · '));
    row.append(name, act, meta, bar);
    return row;
  } else {
    const failed = job?.state === 'failed';
    meta.append(el('span', 'warn', failed ? `Conversion failed: ${job.error}` : `Needs converting: ${reasonText(m)}`), ' ');
    act.append(button(failed ? 'Retry' : 'Convert', 'btn', () => convert(m)));
  }
  meta.append(bits.join(' · '));
  row.append(name, act, meta);
  return row;
}

function folderRow(icon, title, sub, onclick) {
  const b = el('button', 'lib-folder-row');
  b.type = 'button';
  b.onclick = onclick;
  b.append(el('span', 'ico', icon), el('span', '', title), el('span', 'chev', '›'), el('span', 'sub', sub));
  return b;
}

const needConvert = (items) => items.filter((i) => !i.playPath && !(i.m.job && ['queued', 'running'].includes(i.m.job.state)));
function countLine(items, noun) {
  const n = items.length, todo = needConvert(items).length;
  const busy = items.filter((i) => i.m.job && ['queued', 'running'].includes(i.m.job.state)).length;
  return [`${n} ${noun}${n === 1 ? '' : 's'}`, busy && `${busy} converting`, todo && `${todo} to convert`].filter(Boolean).join(' · ');
}

function section(title, action) {
  const s = el('div', 'lib-section');
  s.append(el('span', '', title), el('span', 'spacer'));
  if (action) s.append(action);
  return s;
}

function convertAll(items) {
  const todo = needConvert(items);
  if (!todo.length) return null;
  return button(`Convert all ${todo.length}`, 'btn ghost', () => todo.forEach((i) => convert(i.m)));
}

// A YouTube video in Recently played: its picture, title and where you were.
function youtubeRow(r) {
  const row = el('div', 'lib-row yt' + (r.movie === currentMovie ? ' now' : ''));
  const id = r.movie.slice(3);
  const thumb = document.createElement('img');
  thumb.className = 'yt-thumb';
  thumb.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  thumb.alt = '';
  thumb.loading = 'lazy';
  const name = el('div', 'lib-name', r.title || 'YouTube video');
  const meta = el('div', 'lib-meta', r.pos > 30 ? `YouTube · at ${fmt(r.pos)}` : 'YouTube');
  const act = el('div', 'lib-act');
  act.append(button(r.movie === currentMovie ? 'Playing' : r.pos > 30 ? '▶ Resume' : '▶ Play', 'btn', () => playItem(r.movie, r.pos > 30 ? r.pos : 0)));
  row.append(thumb, name, act, meta);
  return row;
}

// A Google Drive film in Recently played.
function driveRow(r) {
  const row = el('div', 'lib-row' + (r.movie === currentMovie ? ' now' : ''));
  const name = el('div', 'lib-name', r.title || 'Drive video');
  const meta = el('div', 'lib-meta', r.pos > 30 ? `Google Drive · at ${fmt(r.pos)}` : 'Google Drive');
  const act = el('div', 'lib-act');
  act.append(button(r.movie === currentMovie ? 'Playing' : r.pos > 30 ? '▶ Resume' : '▶ Play', 'btn', () => playItem(r.movie, r.pos > 30 ? r.pos : 0)));
  row.append(name, act, meta);
  return row;
}

// Recently played: swipe a row sideways (or press its ×) to take it off the
// list, with a few seconds to undo. The video itself is never touched.
function forgetRecent(r) {
  recent = recent.filter((x) => x.movie !== r.movie);
  send({ type: 'forget-recent', movie: r.movie });
  renderLibrary();
  const bar = $('#lib-undo');
  bar.querySelector('span').textContent = 'Removed from Recently played';
  bar.hidden = false;
  bar.querySelector('button').onclick = () => {
    bar.hidden = true;
    send({ type: 'restore-recent', movie: r.movie, pos: r.pos, at: r.at });
  };
  clearTimeout(forgetRecent.t);
  forgetRecent.t = setTimeout(() => { bar.hidden = true; }, 5000);
}

function swipeAway(row, r) {
  row.classList.add('swipe');
  const x = el('button', 'lib-forget', '×');
  x.type = 'button';
  x.title = 'Remove from Recently played';
  x.setAttribute('aria-label', 'Remove from Recently played');
  x.onclick = () => forgetRecent(r);
  row.append(x);
  let start = null, dx = 0, swiping = false;
  row.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    dx = 0; swiping = false;
  });
  row.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const mx = e.clientX - start.x, my = e.clientY - start.y;
    if (!swiping) {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { start = null; return; }   // scrolling
      if (Math.abs(mx) < 12) return;
      swiping = true;
      row.setPointerCapture(e.pointerId);
      row.classList.add('dragging');
    }
    dx = mx;
    row.style.transform = `translateX(${dx}px)`;
    row.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / row.offsetWidth));
  });
  const end = () => {
    if (!start) return;
    start = null;
    row.classList.remove('dragging');
    if (!swiping) return;
    if (Math.abs(dx) > row.offsetWidth * 0.35) {
      row.style.transform = `translateX(${Math.sign(dx) * row.offsetWidth}px)`;
      row.style.opacity = '0';
      setTimeout(() => forgetRecent(r), 160);
    } else {
      row.style.transform = '';
      row.style.opacity = '';
    }
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
  // A swipe that started on Play must not also press it.
  row.addEventListener('click', (e) => { if (swiping) { e.stopPropagation(); e.preventDefault(); swiping = false; } }, true);
  return row;
}

function renderCrumbs() {
  const nav = $('#library-crumbs');
  const parts = [[libraryDir || 'Movies', []], ...libPath.map((name, i) => [i === 0 ? folderLabel(name) : name, libPath.slice(0, i + 1)])];
  nav.replaceChildren();
  nav.hidden = Boolean(libQuery);
  parts.forEach(([label, to], i) => {
    if (i) nav.append(el('span', '', '›'));
    if (i === parts.length - 1) nav.append(el('span', 'here', label));
    else nav.append(button(label, '', () => { libPath = to; $('#library-list').scrollTop = 0; renderLibrary(); }));
  });
}

// Episodes in order, then everything else by name (numbers counted as numbers).
const byWatchOrder = (a, b) => (a.show && b.show && a.show === b.show ? a.season - b.season || a.episode - b.episode
  : (a.show ? `${a.show} ${epLabel(a)}` : a.title).localeCompare(b.show ? `${b.show} ${epLabel(b)}` : b.title, undefined, { numeric: true }));

// An added library folder shows at the top level as "@<id>": by its name.
function folderLabel(name) {
  const f = name.startsWith('@') && libraryFolders.find((x) => `@${x.id}` === name);
  return f ? (f.id === 'sang' ? 'Converted copies' : f.name) : name;
}

// Picking a folder on the PC to add to the library: its folders, Up, and Add.
function renderBrowse(list) {
  const b = libBrowse;
  $('#library-crumbs').hidden = true;
  const nodes = [];
  const head = el('div', 'lib-section');
  head.append(el('span', '', 'Add a folder'), el('span', 'spacer'), button('Cancel', 'btn ghost', () => { libBrowse = null; renderLibrary(); }));
  nodes.push(head);
  if (!b.path) { nodes.push(el('p', 'lib-empty', 'Opening…')); return list.replaceChildren(...nodes); }
  const here = el('div', 'browse-here');
  here.append(el('span', 'browse-path', b.where || b.path));
  const add = button('Add this folder', 'btn', () => send({ type: 'add-folder', path: b.path }));
  add.disabled = Boolean(b.problem);
  here.append(add);
  nodes.push(here);
  if (b.note || b.problem) nodes.push(el('p', 'browse-note', b.note || b.problem));
  const go = (p) => { libBrowse = { ...b, path: p, dirs: null }; send({ type: 'browse', path: p }); $('#library-list').scrollTop = 0; };
  if (b.parent) nodes.push(folderRow('⬆', 'Up', b.parent, () => go(b.parent)));
  if (b.home && b.path !== b.home) nodes.push(folderRow('🏠', 'Home folder', '~', () => go(b.home)));
  if (b.error) nodes.push(el('p', 'lib-empty', b.error));
  for (const d of b.dirs || []) nodes.push(folderRow('📁', d, '', () => go(b.path.replace(/\/+$/, '') + '/' + d)));
  if (b.dirs && !b.dirs.length && !b.error) nodes.push(el('p', 'lib-empty', 'No folders in here.'));
  list.replaceChildren(...nodes);
}

// The folders films come from, at the bottom of the library's top level.
function foldersSection(nodes) {
  nodes.push(section('Library folders', button('Add a folder', 'btn ghost', () => {
    libBrowse = { note: '' };
    send({ type: 'browse' });
    renderLibrary();
  })));
  for (const f of libraryFolders) {
    if (f.id === 'sang') continue;
    const row = el('div', 'lib-row folder-src');
    row.append(el('div', 'lib-name', f.id ? f.name : `${f.name} (main)`));
    const act = el('div', 'lib-act');
    if (f.id) {
      const rm = button('Remove', 'btn ghost', () => {
        if (rm.dataset.sure !== '1') { rm.dataset.sure = '1'; rm.textContent = 'Remove?'; return; }
        send({ type: 'remove-folder', id: f.id });
      });
      rm.title = 'Take it out of the library (nothing is deleted)';
      act.append(rm);
    }
    row.append(act, el('div', 'lib-meta', f.where));
    nodes.push(row);
  }
  const sang = libraryFolders.find((f) => f.id === 'sang');
  if (sang) nodes.push(el('p', 'browse-note', `Converted copies are kept in ${sang.where}, apart from the originals: delete that folder to remove them all.`));
}

function renderLibrary() {
  if (!$('#library-dialog').open) return;
  const list = $('#library-list');
  const keep = list.scrollTop;
  if (libBrowse) return renderBrowse(list);
  const items = libraryItems();
  const nodes = [];
  renderCrumbs();

  if (!movies.length) {
    nodes.push(el('p', 'lib-empty', `Nothing here yet. Put videos in ${libraryDir || 'the movies folder'} on the PC, then press ↻, or add another folder.`));
    foldersSection(nodes);
  } else if (libQuery) {
    const q = libQuery.toLowerCase();
    const hits = items.filter((i) => `${i.show || ''} ${i.show ? epLabel(i) : ''} ${i.title} ${i.m.path}`.toLowerCase().includes(q));
    nodes.push(section(hits.length ? `${hits.length} found` : 'Nothing matches'));
    hits.forEach((i) => nodes.push(itemRow(i, { label: i.show ? `${i.show} ${epLabel(i)}` : '' })));
  } else {
    const here = libPath.join('/');
    if (!libPath.length) {
      // Carry on watching first.
      const byPath = new Map(items.flatMap((i) => [[i.m.path, i], ...(i.playPath ? [[i.playPath, i]] : [])]));
      const cont = recent.map((r) => ({ r, it: byPath.get(r.movie) })).filter((x) => x.it || /^(yt|drive):/.test(x.r.movie)).slice(0, 4);
      if (cont.length) {
        nodes.push(section('Recently played'));
        for (const { r, it } of cont) {
          if (!it) { nodes.push(swipeAway(r.movie.startsWith('drive:') ? driveRow(r) : youtubeRow(r), r)); continue; }
          const dur = it.m.duration || 0;
          const resume = r.pos > 30 && (!dur || r.pos < dur - 60) ? r.pos : 0;
          nodes.push(swipeAway(itemRow(it, { label: it.show ? `${it.show} ${epLabel(it)}` : '', resume }), r));
        }
      }
    }
    // Folders inside this one, then its own videos.
    const under = items.filter((i) => (here ? i.dir === here || i.dir.startsWith(here + '/') : true));
    const folders = new Map();
    for (const i of under) {
      if (i.dir === here) continue;
      const name = i.dir.slice(here ? here.length + 1 : 0).split('/')[0];
      if (!folders.has(name)) folders.set(name, []);
      folders.get(name).push(i);
    }
    const files = under.filter((i) => i.dir === here).sort(byWatchOrder);
    if (folders.size) {
      nodes.push(section('Folders'));
      for (const [name, inside] of [...folders].sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true }))) {
        const added = !here && name.startsWith('@') && libraryFolders.find((f) => `@${f.id}` === name);
        nodes.push(folderRow(added ? '📂' : '📁', folderLabel(name), (added ? `${added.where} · ` : '') + countLine(inside, 'video'), () => { libPath = [...libPath, name]; $('#library-list').scrollTop = 0; renderLibrary(); }));
      }
    }
    if (files.length) {
      nodes.push(section(libPath.length ? countLine(files, 'video') : 'Videos', convertAll(files)));
      files.forEach((i) => nodes.push(itemRow(i, { label: i.show ? epLabel(i) : '' })));
    }
    if (!folders.size && !files.length) nodes.push(el('p', 'lib-empty', 'This folder is empty.'));
    if (!libPath.length) foldersSection(nodes);
  }
  list.replaceChildren(...nodes);
  list.scrollTop = keep;
}

function convertUpdate(u) {
  const m = movies.find((x) => x.path === u.path);
  if (!m) return;
  m.job = u.state === 'none' ? null : u;
  renderLibrary();
  libraryBadge();
}

// The Library button shows conversion progress, so it can be followed with the library closed.
function libraryBadge() {
  const jobs = movies.map((m) => m.job).filter((j) => j && ['queued', 'running'].includes(j.state));
  const run = jobs.find((j) => j.state === 'running');
  const waiting = jobs.length - (run ? 1 : 0);
  const text = jobs.length ? `Converting${run ? ` ${Math.floor(run.pct || 0)}%` : ''}${waiting ? ` · ${waiting} waiting` : ''}` : '';
  const chip = $('#convert-chip');
  chip.hidden = !jobs.length;
  chip.textContent = run ? `⟳ ${Math.floor(run.pct || 0)}%` : `⟳ ${waiting}`;
  $('#menu-library-sub').textContent = text || 'Pick something to watch';
}

function openLibrary() {
  libQuery = '';
  libBrowse = null;
  $('#library-search').value = '';
  $('#library-dialog').showModal();
  renderLibrary();
  loadMovies();
}
$('#library-close').onclick = () => $('#library-dialog').close();
$('#library-refresh').onclick = loadMovies;
$('#library-search').oninput = (e) => { libQuery = e.target.value.trim(); $('#library-list').scrollTop = 0; renderLibrary(); };

// ------------------------------------------------------------- video links

function openLinkDialog({ url = '', title = '' } = {}) {
  $('#link-url').value = url;
  $('#link-title').value = title;
  $('#link-status').hidden = true;
  $('#link-go').disabled = false;
  $('#link-dialog').showModal();
  if (!url) $('#link-url').focus();
}

function linkStatus(msg) {
  const el = $('#link-status');
  el.hidden = false;
  el.textContent = msg.text;
  el.className = 'status ' + (msg.ok ? 'good' : 'bad');
  $('#link-go').disabled = Boolean(msg.pending);
  if (msg.ok && !msg.pending) setTimeout(() => $('#link-dialog').close(), 900);
  if (!msg.ok && /Referer/.test(msg.text)) $('#link-more').open = true;
}

$('#link-cancel').onclick = () => $('#link-dialog').close();
$('#link-paste').onclick = async () => {
  try { $('#link-url').value = (await navigator.clipboard.readText()).trim(); }
  catch { $('#link-url').focus(); }  // no clipboard permission: long-press the box to paste
};
$('#link-form').onsubmit = (e) => {
  e.preventDefault();
  const msg = { type: 'link', url: $('#link-url').value, title: $('#link-title').value, headers: $('#link-headers').value };
  if (!myName()) { pendingLink = msg; askName(); return; }
  if (ws?.readyState === WebSocket.OPEN) send(msg); else pendingLink = msg;
  linkStatus({ ok: true, pending: true, text: 'Sending…' });
};

// Opened from Android's share sheet: /share redirects to /?share=<title,text,url>.
function takeShare() {
  const params = new URLSearchParams(location.search);
  const raw = params.get('share');
  if (raw === null) return;
  history.replaceState(null, '', location.pathname);
  const shared = new URLSearchParams(raw);
  const text = [shared.get('url'), shared.get('text')].filter(Boolean).join(' ');
  const url = (text.match(/https?:\/\/\S+/) || [''])[0];
  const title = shared.get('title') || (shared.get('text') || '').replace(url, '').trim();
  openLinkDialog({ url, title: title.slice(0, 120) });
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, dialog') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'k') { e.preventDefault(); flash(state?.playing ? 'pause' : 'play'); togglePlay(); }
  else if (k === 'home') seekTo(0);
  else if (k === 'end') seekTo(video.duration - 1);
  else if (k === 'arrowleft') skip(-1);
  else if (k === 'arrowright') skip(1);
  else if (k === 'j') skip(-1);
  else if (k === 'l') skip(1);
  else if (k === 'f') toggleFullscreen();
  else if (k === 'c') toggleCaptions();
  else if (k === 'p') togglePip();
  else if (k === 'm') $('#mute').click();
  else if (k === 'v' && !e.repeat) voice.talk(true);
  else if (k === '>' || k === '<') {
    const i = SPEEDS.indexOf(state?.rate || 1) + (k === '>' ? 1 : -1);
    if (state?.movie && SPEEDS[i]) send({ type: 'rate', rate: SPEEDS[i] });
  }
  else if (/^[1-8]$/.test(k)) react(EMOJIS[Number(k) - 1]);
});

// Hide the controls after a few still seconds while playing.
let idleTimer = null;
function wake() {
  if (locked) return;
  stage.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (state?.playing) stage.classList.add('idle'); }, 3000);
}
// Only the video brings them up: a mouse moving over it, a tap on it (above),
// or a player key. Not typing in the chat, not the keyboard opening, not
// someone's player loading.
player.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') wake(); });
player.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') wake(); });
document.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea, dialog, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^( |k|j|l|f|c|p|m|<|>|arrowleft|arrowright|home|end)$/i.test(e.key)) wake();
});

if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', () => send({ type: 'play', pos: video.currentTime }));
  ms.setActionHandler('pause', () => send({ type: 'pause', pos: video.currentTime }));
  ms.setActionHandler('seekbackward', () => seekTo(video.currentTime - 10));
  ms.setActionHandler('seekforward', () => seekTo(video.currentTime + 10));
  try { ms.setActionHandler('seekto', (d) => seekTo(d.seekTime)); } catch { /* older browsers */ }
}

// Keep the local player tight to the room between server ticks.
setInterval(() => { if (state?.running) sync(); }, 1000);

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

icon('#play', 'play'); icon('#fs', 'fs'); icon('#rotate', 'rotate'); icon('#pip', 'pip'); icon('#settings', 'settings'); icon('#unlock-icon', 'lock'); icon('#mute', 'vol');
skipIcon('#back', false); skipIcon('#fwd', true);
icon('#send', 'send'); icon('#emoji-toggle', 'smile');
icon('#library-close', 'close'); icon('#library-refresh', 'refresh');
icon('#menu-home', 'home'); icon('#room-share-icon', 'share'); icon('#room-signout-icon', 'logout'); icon('#room-delete-icon', 'trash'); icon('#room-leave-icon', 'arrowBack'); icon('#menu-install-icon', 'install');
installButton($('#menu-install'));
icon('#menu-library-icon', 'library'); icon('#menu-link-icon', 'link'); icon('#menu-device-icon', 'upload');
if (matchMedia('(pointer: coarse)').matches) $('#menu-device-title').textContent = 'Play from this phone';
setConn('connecting');
setChat(localStorage.getItem('wp-chat') !== 'off');
icon('#menu-saved-icon', 'install'); icon('#saved-close', 'close');
savedCount();
// From the home page's Saved films: /r/<room>?saved=<film> plays it here alone.
const savedParam = new URLSearchParams(location.search).get('saved');
if (savedParam !== null) {
  const rest = new URLSearchParams(location.search);
  rest.delete('saved');
  history.replaceState(null, '', location.pathname + (rest.size ? `?${rest}` : ''));
  const f = (await savedFilms().catch(() => [])).find((x) => x.key === savedParam && x.playable);
  if (f) playSaved(f);
}
// With the server down or slow, offer Saved films after a few seconds.
offlineTimer = setTimeout(goneOffline, 4000);
const moviesLoaded = loadMovies();
if (await checkRoom()) connect();
await moviesLoaded;
if (state?.movie && !currentMovie) loadMovie(state.movie, state.media);
if (!myName()) askName();
render();
takeShare();
