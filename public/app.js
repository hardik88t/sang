// Sang (the watch party) client. The server owns the clock; this page follows it.
// Buttons send intents ("play", "seek to 1:02:10"), the server answers with
// the room state, and every player (this one included) applies that state.

import { createVoice } from './voice.js';
import { createCall } from './call.js';
import { installButton } from './install.js';
import { YouTubeMedia } from './yt.js';
import { createSaver, canSave, prime } from './saver.js';
import { dismissable } from './toast.js';
import { ICONS, icon, skipIcon } from './icons.js';
import { tidy, parseItem, folderOf, epLabel, minutes, hue } from './names.js';
import { pref, setPref, onPrefs, prefRows, myEmojis, oneEmoji, EMOJI_CHOICES } from './prefs.js';
import { setupShell } from './shell.js';
import { savedFilms, renderSaved as renderSavedList, canList, soloPosition, setSoloPosition } from './saved.js';
import { setAvatar } from './avatar.js';

const $ = (s) => document.querySelector(s);
const videoEl = $('#video');
// A YouTube pick plays in YouTube's embedded player, which stands in for the
// <video> while it's on: `video` is the <video>, or YouTube for the parts both
// have (time, speed, play/pause, volume). Event listeners go to both.
const youtube = new YouTubeMedia(videoEl);
if (localStorage.getItem('wp-debug')) window.__sangYouTube = youtube;   // for troubleshooting from the console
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

let ws = null;
let myId = null;
let state = null;              // last state from the server
let stateAt = 0;               // performance.now() when it arrived
let movies = [];
let currentMovie = null;       // movie path loaded into <video>
let reportedLoading = null;    // last loading flag sent to the server
let reportedPrep = null;       // and how far along this device's own MP4 is
let preparing = null;          // a Drive MKV being got ready here: { key, media, step, pct, error, ctl }
let preparedUrl = null;        // the object URL of a film prepared on this device
let needsTap = false;          // the browser refused to autoplay
let seeking = false;           // user is dragging the seek bar
let unread = 0;
let hls = null;                // hls.js instance for .m3u8 streams
let pendingLink = null;        // a link waiting for the connection to open
let libraryDir = '';
let libraryFolders = [];      // [{ id, name, where }]: the movies folder (id ''), added ones, the converted copies ('sang')
let libraries = [];           // every library: [{ id, name }]
let roomLibraries = null;     // the ones this room uses (null: all)
let canManage = false;        // may choose this room's libraries

// ------------------------------------------------------------------ helpers

// A round initial in a colour that stays the same for a name.
function avatar(name, cls = '') {
  const el = document.createElement('span');
  el.className = 'avatar' + (cls ? ' ' + cls : '');
  paintAvatar(el, name);
  return el;
}
function paintAvatar(el, name) {
  setAvatar(el, name);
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
    // Removed by the host, or the room is full: say so and stay out.
    if (e.code === 4003 || e.code === 4029) {
      clearTimeout(offlineTimer);
      setConn('off');
      return addMessage({ system: true, text: e.code === 4003 ? 'You were removed from this room.' : 'This room is full. Try again later.' }, false);
    }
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
    else if (msg.type === 'error') addMessage({ system: true, text: msg.text }, false);
    else if (msg.type === 'link-status') linkStatus(msg);
    else if (msg.type === 'convert') convertUpdate(msg);
    else if (msg.type === 'library') loadMovies();
    else if (msg.type === 'recent') { recent = msg.recent || []; renderLibrary(); }
  };
}

// ------------------------------------------------------------------ syncing

// What the owner of this Sang has switched off goes from the page (the server
// refuses it anyway).
let features = { chat: true, voice: true, calls: true, uploads: true };
function applyFeatures(f) {
  if (!f) return;
  features = f;
  $('#call-btn').hidden = !f.calls;
  $('#voice-btn').hidden = !f.voice;
  $('#chat-form').hidden = !f.chat;
  document.body.classList.toggle('no-uploads', !f.uploads);
}

function applyState(s) {
  if (s.room) { roomInfo = s.room; renderRoom(); }
  applyFeatures(s.features);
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
  if (preparing && preparing.key !== key) { preparing.ctl.abort(); preparing = null; }
  if (preparedUrl) { URL.revokeObjectURL(preparedUrl); preparedUrl = null; }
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

  // A Drive MKV: this device plays it as it is if it can, else makes an MP4 first.
  if (media.kind === 'drive' && media.prepare) {
    video.removeAttribute('src');
    video.load();
    getReady(key, media);
    document.title = `${media.title} · Sang`;
    return;
  }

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

// Gets a Drive film this browser can't take as it is ready on this device:
// see prepare.js. The room waits meanwhile, and shows how far along it is.
async function getReady(key, media) {
  const ctl = new AbortController();
  preparing = { key, media, step: 'check', pct: 0, error: null, ctl };
  renderPrep();
  const alive = () => !ctl.signal.aborted && currentMovie === key;
  let P;
  try {
    P = await import('/prepare.js');
    const store = `${key}:${media.version || ''}`;
    let file = await P.prepared(store);
    let lostSound = false;
    if (!file) {
      const plan = await P.check(media.src);
      if (!alive()) return;
      if (plan.asIs) {
        preparing = null;
        renderPrep();
        return loadMovie(key, { ...media, prepare: false });
      }
      let shown = 0;
      ({ file, lostSound } = await P.prepare({ key: store, src: media.src, size: media.size, title: media.title, plan }, (step, f) => {
        if (!alive()) return;
        const moved = preparing.step !== step;
        Object.assign(preparing, { step, pct: Math.min(99, Math.floor(f * 100)) });
        if (moved || Date.now() - shown > 700) { shown = Date.now(); renderPrep(); }
      }, ctl.signal));
    }
    if (!alive()) return;
    preparing = null;
    preparedUrl = URL.createObjectURL(file);
    video.src = preparedUrl;
    renderPrep();
    if (lostSound) addMessage({ system: true, text: 'This device couldn’t make the film’s sound playable, so here it plays without sound.' }, false);
  } catch (err) {
    if (!alive()) return;
    const text = P && err instanceof P.PrepareError ? err.message : `Couldn’t get it ready on this device (${err?.message || err}).`;
    preparing = { ...preparing, error: text };
    renderPrep();
  }
}
function prepText(p) {
  if (p.error) return `Couldn’t play ${p.media.title} here: ${p.error}`;
  if (p.step === 'check') return `Checking whether this device plays ${p.media.title}…`;
  if (p.step === 'download') return `Downloading ${p.media.title} to this device: ${p.pct}%`;
  return `Making an MP4 of it on this device: ${p.pct}%`;
}
// How far along, all told, for the others waiting (the download is most of it).
const prepPct = (p) => (p.step === 'check' ? 0 : p.step === 'download' ? Math.round(p.pct * 0.8) : 80 + Math.round(p.pct * 0.2));
function renderPrep() {
  reportLoading();
  renderBanner();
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
  const mine = preparing?.key === currentMovie ? preparing : null;
  // A device that couldn't get the film ready doesn't hold the room up.
  const loading = mine ? !mine.error : !atEnd && (needsTap || video.readyState < 3 || video.seeking);
  const prep = mine && !mine.error ? prepPct(mine) : null;
  if (loading === reportedLoading && prep === reportedPrep) return;
  reportedLoading = loading;
  reportedPrep = prep;
  send({ type: 'loading', movie: currentMovie, loading, ...(prep !== null ? { prep } : {}) });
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
  renderMini();
  for (const id of ['#play', '#play-bar']) {
    icon(id, s?.playing ? 'pause' : 'play');
    $(id).setAttribute('aria-label', s?.playing ? 'Pause' : 'Play');
    $(id).title = s?.playing ? 'Pause (k)' : 'Play (k)';
  }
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
  $('#info-people').textContent = users.length ? `${users.length} watching` : roomInfo?.locked ? 'Password' : 'Nobody here yet';
  $('#desc-people').replaceChildren(...users.map((u) => {
    const sp = document.createElement('span');
    const st = document.createElement('small');
    const loading = waiting.includes(u.name);
    st.textContent = loading ? 'loading…' : u.call ? (u.call.cam ? 'on camera' : 'in the call') : u.voice ? 'on voice' : '';
    if (loading) st.className = 'waiting';
    sp.append(avatar(u.name, 'sm'), u.id === myId ? `${u.name} (you)` : u.name, st);
    return sp;
  }));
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
  $('#watch-title').textContent = state?.movie ? (line && !/^(YouTube|Google Drive|Shared link)$/.test(line) ? `${line} · ${title}` : title) : 'Nothing playing';
  $('#desc-what').textContent = state?.movie ? title : 'Nothing playing yet.';
  $('#desc-where').textContent = state?.movie
    ? [line, state.playing ? 'playing' : 'paused', state.rate && state.rate !== 1 ? `${state.rate}×` : ''].filter(Boolean).join(' · ')
    : 'Open the library or play a link: it starts for everyone in the room.';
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
  if (preparing && preparing.key === currentMovie) {
    const p = preparing;
    return p.error
      ? { key: `prep-error:${p.key}`, icon: '⚠', text: prepText(p), act: 'Try again', run: () => getReady(p.key, p.media) }
      : { key: `prep:${p.key}`, icon: '⇣', text: prepText(p) };
  }
  if (s?.hold) {
    return { key: `hold:${s.hold.id}`, icon: '✋', text: s.hold.id === myId ? 'You asked to hold on' : `${s.hold.name} says hold on`, act: 'Resume', run: () => send({ type: 'release' }) };
  }
  if (s?.playing && s.waiting?.length) {
    const others = s.waiting.filter((n) => n !== myName());
    const prep = (s.preparing || []).filter((p) => p.name !== myName());
    const text = prep.length && prep.length === others.length
      ? `Waiting for ${prep.map((p) => `${p.name} (${p.pct}%)`).join(', ')}, who ${prep.length === 1 ? 'is' : 'are'} getting the film ready…`
      : others.length ? `Waiting for ${others.join(', ')}…` : 'Loading…';
    return { key: `wait:${others.join(',')}`, icon: '⏳', text, act: 'Play anyway', run: () => send({ type: 'force' }), delay: prep.length ? 0 : 700 };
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
  btn.hidden = !b.act;
  btn.textContent = b.act || '';
  btn.onclick = (e) => { e.stopPropagation(); b.run?.(); };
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
  if (on) { unread = 0; $('#unread').hidden = true; $('#chat-toasts').replaceChildren(); }
  $('#chat-toggle').title = on ? 'Hide the chat (Shift C)' : 'Show the chat (Shift C)';
}

function react(emoji) {
  send({ type: 'react', emoji });
}

// Reactions rise in tidy lanes from low on the film's right (the chat toasts
// are on the left), less than half way up, and fade out. A lane with a call
// bubble in its path is skipped, so a reaction never runs across a face, and
// a burst takes the lane that has rested longest, so they don't pile up.
const LANES = [0.88, 0.79, 0.70, 0.61, 0.52, 0.43, 0.34, 0.25, 0.16];
const RISE = 0.42;                  // of the film's height
const laneUsed = LANES.map(() => 0);
function reactionLane() {
  const pr = player.getBoundingClientRect();
  const start = pr.bottom - pr.height * 0.14;
  const top = start - pr.height * RISE - 56;
  const faces = [...document.querySelectorAll('#call-layer .bubble')].map((b) => b.getBoundingClientRect());
  const clear = LANES.map((f, i) => i).filter((i) => {
    const x = pr.left + pr.width * LANES[i];
    return !faces.some((r) => r.right > x - 30 && r.left < x + 30 && r.bottom > top && r.top < start + 40);
  });
  const pool = clear.length ? clear : LANES.map((f, i) => i);
  const i = pool.reduce((best, j) => (laneUsed[j] < laneUsed[best] ? j : best), pool[0]);
  laneUsed[i] = performance.now();
  return LANES[i];
}

const FX_MAP = {
  '❤️': 'fx-heart', '😍': 'fx-heart', '🥰': 'fx-heart', '🫶': 'fx-heart',
  '😘': 'fx-kiss', '💋': 'fx-kiss',
  '🔥': 'fx-fire', '🤯': 'fx-fire',
  '🎉': 'fx-party', '👏': 'fx-party', '🥳': 'fx-party',
};
let fxTimer = 0;
function triggerEmojiFx(emoji) {
  const cls = FX_MAP[emoji];
  const fx = $('#react-fx');
  if (!cls || !fx || !pref('reactions')) return;
  fx.className = 'react-fx ' + cls;
  // Restart edge glow cleanly without stacking multiple layers during spam.
  void fx.offsetWidth;
  fx.classList.add('on');
  clearTimeout(fxTimer);
  fxTimer = setTimeout(() => { fx.classList.remove('on'); }, 1500);
}

const recentFloat = new Map();
const MAX_FLOATS = 14;
function floatEmoji(emoji, from) {
  const box = $('#reactions');
  const key = `${from}:${emoji}`;
  const now = performance.now();
  const prev = recentFloat.get(key);
  if (prev && now - prev.at < 650 && prev.el.isConnected) {
    prev.count++;
    prev.at = now;
    let badge = prev.el.querySelector('.combo');
    if (!badge) { badge = document.createElement('span'); badge.className = 'combo'; prev.el.append(badge); }
    badge.textContent = `×${prev.count}`;
    triggerEmojiFx(emoji);
    return;
  }
  while (box.children.length >= MAX_FLOATS) box.firstChild.remove();
  const el = document.createElement('div');
  const animKind = FX_MAP[emoji] ? ' ' + FX_MAP[emoji] : '';
  el.className = 'float' + animKind;
  el.style.left = (reactionLane() * 100).toFixed(1) + '%';
  el.style.setProperty('--drift', (Math.random() * 28 - 14).toFixed(0) + 'px');
  el.style.setProperty('--rise', -Math.round(player.clientHeight * RISE) + 'px');
  el.innerHTML = '<span class="e"></span><span class="who"></span>';
  el.querySelector('.e').textContent = emoji;
  el.querySelector('.who').textContent = from;
  el.addEventListener('animationend', () => el.remove());
  box.append(el);
  recentFloat.set(key, { el, count: 1, at: now });
  triggerEmojiFx(emoji);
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
    if (live && m.fromId !== myId) chatToast(m);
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
    const res = await fetch(`/api/movies?room=${encodeURIComponent(ROOM)}`, { signal: AbortSignal.timeout(8000) });
    const data = await res.json();
    movies = data.movies || [];
    libraries = data.libraries || [];
    roomLibraries = data.roomLibraries ?? null;
    canManage = data.canManage === true;
    document.body.classList.toggle('hosted', data.hosted === true);   // the Cloudflare Sang: links only
    libraryDir = data.dir;
    libraryFolders = data.folders || [];
    // Just added the folder being looked at: back to the library.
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
$('#act-more').onclick = () => { $('#menu').showModal(); savedCount(); };
$('#act-share').onclick = () => $('#room-share').click();
for (const id of ['#act-library', '#top-library', '#g-library']) $(id).onclick = () => openLibrary();
for (const id of ['#act-link', '#g-link']) $(id).onclick = () => openLinkDialog();
$('#g-saved').onclick = () => openSaved();
$('#g-settings').onclick = () => openSettings('prefs');
$('#g-keys').onclick = () => $('#keys-dialog').showModal();
$('#chat-close').onclick = () => setChat(false);
// The search box looks in the library.
setupShell({ onSearch: (q) => { openLibrary(q); } });
// The side menu lists the rooms, live ones marked.
async function guideRooms() {
  try {
    const { rooms } = await (await fetch('/api/rooms', { cache: 'no-store' })).json();
    $('#g-rooms').replaceChildren(...rooms.slice(0, 12).map((r) => {
      const a = document.createElement('a');
      a.className = 'g-item' + (r.id === ROOM ? ' on' : '');
      a.href = `/r/${r.id}`;
      const name = document.createElement('span');
      name.textContent = r.name;
      a.append(avatar(r.name), name);
      if (r.people) { const d = document.createElement('span'); d.className = 'live-dot'; d.title = `${r.people} in`; a.append(d); }
      return a;
    }));
  } catch { /* offline: no list */ }
}
for (const b of document.querySelectorAll('.guide-btn')) b.addEventListener('click', guideRooms);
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
  // The big buttons in the middle take taps; a drag that starts on one is still a swipe.
  const onBig = Boolean(e.target.closest('.ctl-mid'));
  if (e.pointerType === 'mouse' || (onControl(e) && !onBig)) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture?.kind === 'hold') { touches.delete(e.pointerId); return; }   // a second finger doesn't end a hold
  if (touches.size === 2) {
    if (gesture?.holdTimer) clearTimeout(gesture.holdTimer);
    const [a, b] = [...touches.values()];
    gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) };
  } else if (touches.size === 1) {
    const g = gesture = { kind: 'maybe', x0: e.clientX, y0: e.clientY, t0: performance.now(), time0: video.currentTime, onBig };
    if (!onBig) g.holdTimer = setTimeout(() => {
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
  // Pulling down (not in fullscreen) drags the player towards the mini player.
  if (gesture.kind === 'swipe' && dy > 0 && !document.fullscreenElement && !document.webkitFullscreenElement) {
    player.style.transform = `translateY(${Math.min(dy, 240) * 0.5}px) scale(${1 - Math.min(dy, 240) / 1200})`;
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
  if (g.onBig) { if (g.kind === 'maybe') return; ghostUntil = performance.now() + 400; }   // a tap: the button has it
  if (g.kind === 'scrub') { pill(''); if (g.to !== undefined) seekTo(g.to); return; }
  if (g.kind === 'swipe') {
    const full = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    player.style.transform = '';
    if (dy < -50 && !full) toggleFullscreen();
    else if (dy > 50 && full) toggleFullscreen();
    else if (dy > 80 && !full) minimize();             // down to the home page, still playing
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
  settings.dataset.page = page;
  body.replaceChildren();
  const row = (ic, title, value, fn, cls = '') => {
    const b = document.createElement('button');
    b.className = 'sheet-row ' + cls;
    b.innerHTML = '<span class="ico"></span><span class="grow"><b></b></span><span class="val"></span>';
    if (ic) icon(b.querySelector('.ico'), ic);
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
    row('theme', 'Your settings', 'Theme, pop-ups, cinema…', () => openSettings('prefs'));
  } else if (page === 'prefs') {
    back('Your settings');
    const n = document.createElement('div');
    n.className = 'sheet-note';
    n.textContent = 'Just for you, on this device.';
    body.append(n);
    const prow = (ic, title, sub, fn, cls = '') => {
      const b = document.createElement('button');
      b.className = 'sheet-row ' + cls;
      b.innerHTML = '<span class="ico"></span><span class="grow"><b></b><small></small></span>';
      if (ic) icon(b.querySelector('.ico'), ic);
      b.querySelector('b').textContent = title;
      b.querySelector('small').textContent = sub;
      b.onclick = fn;
      return b;
    };
    body.append(...prefRows(prow, () => openSettings('prefs')));
    body.append(prow('smile', 'Your reactions', myEmojis().join(' '), () => { settings.close(); openEmojiPicker(); }));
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
  $('#info-room').textContent = roomInfo.name;
  paintAvatar($('#room-badge'), roomInfo.name);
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
let deleteRoomArmed = 0;
$('#room-delete').onclick = async () => {
  const btn = $('#room-delete');
  const title = btn.querySelector('b');
  if (!deleteRoomArmed || Date.now() > deleteRoomArmed) {
    deleteRoomArmed = Date.now() + 4000;
    if (title) title.textContent = 'Tap again to delete this room';
    setTimeout(() => { if (Date.now() >= deleteRoomArmed && title) title.textContent = 'Delete this room'; }, 4100);
    return;
  }
  deleteRoomArmed = 0;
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
  icon('#voice-btn-icon', st.joined ? (st.mode === 'open' && st.muted ? 'micOff' : 'mic') : 'micOff');
  $('#voice-btn-label').textContent = st.joined ? 'Leave voice' : 'Voice';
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
  talk.classList.toggle('muted', st.joined && st.mode === 'open' && st.muted);
  // The film dips while others talk only if you asked for it (Settings).
  setDuck(pref('duck') && st.othersTalking);
  renderMicButtons();
}

$('#voice-btn').onclick = async () => {
  if (voice.status().joined) return voice.leave();
  if (call.status().joined) call.leave();     // the call already carries your voice
  await voice.join();
  if (voice.status().joined && !localStorage.getItem('wp-voice-tip')) {
    localStorage.setItem('wp-voice-tip', '1');
    addMessage({ system: true, text: 'Voice is on. Headphones keep the film’s sound out of your mic; you can turn on film ducking in Settings.' }, false);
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
// Up to four people see and hear each other in round bubbles that float over
// the film, in the normal view and in fullscreen alike. They start in the
// film's top right; each can be dragged anywhere on the screen, and dims
// while it sits over the film. Tapping one opens its card, which says whether
// that person's mic and camera are on and has the buttons (mute or hide them
// on this device, or your own mic and camera; make the bubble bigger or
// smaller; leave the call). Where each bubble sits and how big it is are
// remembered on this device.
//
// The Call button under the film starts, joins or leaves the call; while
// you're out of a call that's going, a small "Join" chip shows over the film
// too, so it can be joined in fullscreen.
const call = createCall({ send, onChange: renderCall, getHeadphones: () => pref('headphones') });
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
  const mic = icon(document.createElement('span'), 'micOff');
  mic.className = 'bubble-mic';
  el.append(av, v, mic);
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
new ResizeObserver(() => { if (bubbles.size) placeBubbles(); }).observe(player);
// The film moves when the page scrolls (a phone held upright scrolls the chat, not the page, but a laptop window can).
window.addEventListener('scroll', () => { if (bubbles.size) placeBubbles(); }, { passive: true, capture: true });

function dragBubble(b) {
  let drag = null;
  b.el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const r = b.el.getBoundingClientRect();
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: e.clientX - (r.left + r.width / 2), dy: e.clientY - (r.top + r.height / 2), moved: false };
    try { b.el.setPointerCapture(e.pointerId); } catch {}
  });
  b.el.addEventListener('pointermove', (e) => {
    e.stopPropagation();                       // dragging a face doesn't wake the controls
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
    micBtn = btn(mic ? 'mic' : 'micOff', mic ? 'Your mic is on: mute it (Shift M)' : 'Your mic is muted: unmute it (Shift M)',
      () => { call.toggleMic(); again(); }, { off: !mic });
    camBtn = btn(cam ? 'videocam' : 'videocamOff', !st.hasCam ? 'No camera found' : cam ? 'Your camera is on: turn it off' : 'Your camera is off: turn it on',
      () => { call.toggleCam(); again(); }, { off: !cam, disabled: !st.hasCam });
  } else {
    // What you hear and see of them: their own mute shows as a crossed mic too.
    const heard = mic && !b.mute;
    micBtn = btn(heard ? 'vol' : 'mute',
      b.mute ? `${x.name} is muted for you: unmute` : !mic ? `${x.name} muted their mic (tap to mute for you too)` : `You hear ${x.name}: mute them for you`,
      () => { b.mute = !b.mute; again(); }, { off: !heard });
    if (!mic && !b.mute) icon(micBtn, 'micOff');
    const seen = cam && !b.hide;
    camBtn = btn(seen ? 'videocam' : 'videocamOff',
      b.hide ? `${who} video is hidden for you: show it` : !cam ? `${x.name} turned their camera off (tap to hide for you too)` : `You see ${x.name}: hide their video for you`,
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
for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'click', 'dblclick']) $('#bubble-menu').addEventListener(ev, (e) => e.stopPropagation());

function renderCall(st = call.status()) {
  const users = state?.users || roomState?.users || [];
  const max = state?.callMax || roomState?.callMax || 4;
  const inCall = users.filter((u) => u.call && u.id !== myId);
  const count = inCall.length + (st.joined ? 1 : 0);
  const full = !st.joined && inCall.length >= max;

  // The Call button under the film.
  const btn = $('#call-btn');
  icon($('#call-btn-icon'), st.joined ? 'callEnd' : 'videocam');
  $('#call-btn-label').textContent = st.joined ? 'Leave call' : count ? 'Join call' : 'Call';
  $('#call-count').textContent = count && !st.joined ? `${count}/${max}` : '';
  $('#call-count').hidden = !count || st.joined;
  btn.classList.toggle('on', st.joined);
  btn.classList.toggle('busy', !st.joined && count > 0);
  btn.setAttribute('aria-pressed', String(st.joined));
  btn.disabled = full || st.joining;
  btn.title = st.joined ? 'Leave the video call'
    : full ? `The call is full (${max} people at most)`
    : count ? `Join the video call (${count} of ${max} in it)` : `Start a video call (up to ${max} people)`;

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
    if (!x.me) b.video.muted = b.mute || st.focus;
    paintAvatar(b.av, x.name);
    const camOn = !b.hide && Boolean(x.media?.cam && x.stream?.getVideoTracks().some((t) => t.readyState === 'live'));
    b.el.classList.toggle('cam-off', !camOn);
    b.el.classList.toggle('me', Boolean(x.me));
    b.el.classList.toggle('connecting', !x.me && x.state !== 'connected');
    b.el.classList.toggle('speaking', Boolean(st.speaking?.has(x.id)));
    b.el.classList.toggle('mic-off', x.media?.mic === false || b.mute || st.focus);
    b.el.title = x.me ? 'You' : x.name;
    if (b.stream && b.video.paused) b.video.play().catch(() => {});
  }
  placeBubbles();
  if (bubbleMenu) openBubbleMenu(bubbleMenu);

  const join = $('#call-join');
  join.hidden = st.joined || !count || full;
  icon(join, 'videocam');
  join.title = `Join the video call (${count} of ${max} in it)`;
  join.setAttribute('aria-label', join.title);

  const focusBtn = $('#focus-audio-btn');
  if (focusBtn) {
    focusBtn.hidden = !st.joined;
    focusBtn.classList.toggle('on', st.focus);
    focusBtn.setAttribute('aria-pressed', String(st.focus));
    focusBtn.querySelector('span:last-child').textContent = st.focus ? 'Film only: On' : 'Film only';
  }
  if (st.joined && st.focus && st.othersTalking) {
    const names = [...st.speaking].map((id) => inCall.find((u) => u.id === id)?.name).filter(Boolean);
    if (names.length) callNote(`${names.join(', ')} talking (Film-only audio on)`);
  }
  if (st.error) callNote(st.error);
  callBox.hidden = join.hidden && $('#call-note').hidden;
  renderMicButtons();
}

$('#focus-audio-btn')?.addEventListener('click', () => call.toggleFocus());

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
  if (call.status().joined && !localStorage.getItem('wp-call-tip2')) {
    localStorage.setItem('wp-call-tip2', '1');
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

// Your mic (and camera) in the player's control bar, while you're on voice
// or in the call: works in fullscreen, with the chat hidden. Muting yourself
// always works: it switches the mic track off on this device.
function myMic() {
  const c = call.status();
  if (c.joined) return { on: c.mic, kind: 'call' };
  const v = voice.status();
  if (v.joined) return { on: v.mode === 'ptt' ? v.held : !v.muted, kind: v.mode === 'ptt' ? 'ptt' : 'open' };
  return null;
}
function toggleMyMic() {
  const m = myMic();
  if (!m) return false;
  if (m.kind === 'call') call.toggleMic();
  else if (m.kind === 'open') voice.toggleMute();
  else voice.setMode('open');                  // push to talk: Shift M switches to an open mic
  return true;
}
function renderMicButtons() {
  const m = myMic();
  const c = call.status();
  const mic = $('#ctl-mic');
  mic.hidden = !m;
  if (m) {
    icon(mic, m.on ? 'mic' : 'micOff');
    mic.classList.toggle('off', !m.on && m.kind !== 'ptt');
    mic.title = m.kind === 'ptt' ? 'Hold to talk (v)' : m.on ? 'Your mic is on: mute it (Shift M)' : 'Your mic is off: turn it on (Shift M)';
    mic.setAttribute('aria-label', mic.title);
    mic.setAttribute('aria-pressed', String(!m.on));
  }
  const cam = $('#ctl-cam');
  cam.hidden = !c.joined || !c.hasCam;
  if (!cam.hidden) {
    icon(cam, c.cam ? 'videocam' : 'videocamOff');
    cam.classList.toggle('off', !c.cam);
    cam.title = c.cam ? 'Your camera is on: turn it off' : 'Your camera is off: turn it on';
    cam.setAttribute('aria-label', cam.title);
  }
}
$('#ctl-mic').addEventListener('click', () => { if (myMic()?.kind !== 'ptt') toggleMyMic(); });
$('#ctl-mic').addEventListener('pointerdown', (e) => {
  if (myMic()?.kind !== 'ptt') return;
  e.preventDefault();
  $('#ctl-mic').setPointerCapture(e.pointerId);
  voice.talk(true);
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) $('#ctl-mic').addEventListener(ev, () => { if (myMic()?.kind === 'ptt') voice.talk(false); });
$('#ctl-cam').onclick = () => call.toggleCam();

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


// Typing: browsers that slide the page up for the keyboard would push the video
// off the top; put it back.
$('#chat-input').addEventListener('focus', () => {
  const keep = () => { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; };
  keep(); setTimeout(keep, 120); setTimeout(keep, 400);
});
window.visualViewport?.addEventListener('resize', () => { if (document.activeElement === $('#chat-input')) window.scrollTo(0, 0); });

// The watch page's height is the height actually visible, measured, not
// 100dvh: Chrome on Android (above all as an installed app) can keep a stale
// viewport height after the keyboard closes, the app comes back from the
// background or the system bars change, which left the chat box below the
// bottom of the screen until fullscreen made it measure again. So measure on
// every such change, a few times while the keyboard slides, and put back any
// scroll the page picked up.
function fitScreen() {
  const vv = window.visualViewport;
  const h = Math.round(vv ? Math.min(innerHeight, vv.height * vv.scale) : innerHeight);
  if (h > 100) document.documentElement.style.setProperty('--app-h', h + 'px');
  if (document.activeElement !== $('#chat-input') && (scrollY || document.documentElement.scrollTop)) window.scrollTo(0, 0);
}
function fitSoon() { fitScreen(); for (const ms of [100, 350, 800]) setTimeout(fitScreen, ms); }
window.visualViewport?.addEventListener('resize', fitScreen);
window.addEventListener('resize', fitScreen);
for (const ev of ['orientationchange', 'pageshow', 'focus']) window.addEventListener(ev, fitSoon);
document.addEventListener('visibilitychange', () => { if (!document.hidden) fitSoon(); });
document.addEventListener('fullscreenchange', fitSoon);
$('#chat-input').addEventListener('blur', fitSoon);
fitScreen();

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
  // With more than one library, each is a folder at the top.
  const libs = new Set(movies.flatMap((m) => (m.in || []).map((w) => w.lib)));
  const named = (id) => libraries.find((l) => l.id === id)?.name || id;
  for (const m of movies) {
    if (convertedCopies.has(m.path)) continue;       // shown through its original
    for (const w of m.in || [{ lib: '', rel: m.path }]) {
      if (w.hidden) continue;
      const view = (libs.size > 1 ? `${named(w.lib)}/` : '') + w.rel;
      const info = parseItem({ ...m, path: view });
      // A file the server isn't sure of (HEVC in an MP4, say) may still play in
      // this browser: then it can be played as it is, and converting is optional.
      const here = !m.drive && !m.playable && !m.convertedTo && playsHere(m);
      // A Drive film always plays: each device makes an MP4 of it if it must.
      const it = { ...info, m, view, dir: folderOf(view), here, playPath: m.playable || m.drive ? m.path : m.convertedTo || (here ? m.path : null) };
      const key = info.show ? `${it.dir}|${info.show.toLowerCase()}|${info.season}|${info.episode}` : `file|${view}`;
    const had = byKey.get(key);
    // Same episode twice (a loose copy and one in a folder): keep the one that plays, or that's converting.
      const score = (x) => (x.playPath ? 2 : 0) + (x.m.job ? 1 : 0);
      if (!had || score(it) > score(had)) byKey.set(key, it);
    }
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


function playItem(path, pos) {
  // The hosted Sang opens a Drive film as a link (it checks it with Drive).
  if (document.body.classList.contains('hosted') && path.startsWith('drive:')) send({ type: 'link', url: `https://drive.google.com/file/d/${path.slice(6)}/view` });
  else send({ type: 'select', movie: path, play: true, ...(pos ? { pos } : {}) });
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
    if (m.drive && !m.playable) meta.append(el('span', 'warn soft', 'Not an MP4: a device that can’t play it as it is makes an MP4 of it first'), ' ');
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

const needConvert = (items) => items.filter((i) => !i.playPath && !i.m.drive && !(i.m.job && ['queued', 'running'].includes(i.m.job.state)));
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
  const one = roomLibraries?.length === 1 ? libraries.find((l) => l.id === roomLibraries[0])?.name : null;
  const parts = [[one || 'Library', []], ...libPath.map((name, i) => [i === 0 ? folderLabel(name) : name, libPath.slice(0, i + 1)])];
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

// Which libraries this room's films come from, at the bottom of the top level.
function foldersSection(nodes) {
  nodes.push(section('Libraries in this room', canManage ? button('Choose', 'btn ghost', openRoomLibraries) : null));
  const used = roomLibraries ? libraries.filter((l) => roomLibraries.includes(l.id)) : libraries;
  nodes.push(el('p', 'browse-note', roomLibraries ? used.map((l) => l.name).join(', ') || 'None' : `All of them: ${used.map((l) => l.name).join(', ') || 'none yet'}`));
  const manage = el('a', 'browse-note link', 'Make and change libraries on the home page');
  manage.href = '/?show=libraries';
  if (canManage) nodes.push(manage);
  const sang = libraryFolders.find((f) => f.id === 'sang');
  if (sang && !document.body.classList.contains('hosted')) nodes.push(el('p', 'browse-note', `Converted copies are kept in ${sang.where}, apart from the originals: delete that folder to remove them all.`));
}

// Tick the libraries this room uses; none ticked means all of them.
function openRoomLibraries() {
  const dlg = $('#libs-dialog');
  const draw = () => {
    const on = (id) => !roomLibraries || roomLibraries.includes(id);
    $('#libs-list').replaceChildren(...libraries.map((l) => {
      const b = el('button', 'sheet-row toggle');
      b.type = 'button';
      b.setAttribute('role', 'switch');
      b.setAttribute('aria-checked', String(on(l.id)));
      const t = el('span', 'grow');
      t.append(el('b', '', l.name), el('small', '', `${l.sources} source${l.sources === 1 ? '' : 's'}`));
      b.append(el('span', 'ico'), t);
      b.onclick = async () => {
        let next = libraries.filter((x) => (x.id === l.id ? !on(x.id) : on(x.id))).map((x) => x.id);
        if (!next.length) return note('A room needs at least one library');
        if (next.length === libraries.length) next = null;
        const res = await fetch(`/api/rooms/${encodeURIComponent(ROOM)}/libraries`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ libraries: next }) }).catch(() => null);
        if (!res?.ok) return note((await res?.json().catch(() => null))?.error || 'Couldn’t change the libraries');
        roomLibraries = next;
        draw();
        loadMovies();
      };
      return b;
    }));
  };
  draw();
  dlg.showModal();
}
$('#libs-done').onclick = () => $('#libs-dialog').close();

function renderLibrary() {
  if (!$('#library-dialog').open) return;
  const list = $('#library-list');
  const keep = list.scrollTop;
  const items = libraryItems();
  const nodes = [];
  renderCrumbs();

  if (!movies.length) {
    nodes.push(el('p', 'lib-empty', roomLibraries ? 'This room’s libraries are empty, or still being listed. Press ↻ in a moment, or choose other libraries.' : `Nothing here yet. Put videos in ${libraryDir || 'the movies folder'} on the PC, or make a library on the home page.`));
    foldersSection(nodes);
  } else if (libQuery) {
    const q = libQuery.toLowerCase();
    const hits = items.filter((i) => `${i.show || ''} ${i.show ? epLabel(i) : ''} ${i.title} ${i.view}`.toLowerCase().includes(q));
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

function openLibrary(q = '') {
  libQuery = typeof q === 'string' ? q : '';
  $('#library-search').value = libQuery;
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
// From a film card on the home page: /r/<room>?play=<film>&t=<seconds> plays
// it here for everyone (or opens the library at it, if it needs converting).
// ------------------------------------------------------------ mini player
// Swipe the film down (or press i, or Home) and the home page opens over the
// room while the film keeps playing in a small player: in the corner on a
// big screen, along the bottom on a phone. Tap it to come back; a film picked
// on that home page plays here. The home page runs in a frame (?embed=1).
let homeFrame = null;
function minimize(where = '') {
  if (!state?.movie) { location.href = '/' + (where ? `?show=${encodeURIComponent(where)}` : ''); return; }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.();
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  toggleReactPop(false);
  const src = `/?embed=1&room=${encodeURIComponent(ROOM)}` + (where ? `&show=${encodeURIComponent(where)}` : '');
  if (!homeFrame) {
    homeFrame = document.createElement('iframe');
    homeFrame.className = 'home-frame';
    homeFrame.title = 'Sang home';
    homeFrame.src = src;
    document.body.append(homeFrame);
  } else if (where) homeFrame.src = src;
  if (document.body.classList.contains('mini')) return;
  document.body.classList.add('mini');
  history.pushState({ sangMini: true }, '');
  renderMini();
  homeFrame.focus();
}
function restore() {
  if (!document.body.classList.contains('mini')) return;
  document.body.classList.remove('mini');
  if (history.state?.sangMini) history.back();
  homeFrame?.blur();                     // keys come back to the player
  window.focus();
  wake();
}
// Back (or a phone's back gesture) brings the player back.
window.addEventListener('popstate', () => { if (document.body.classList.contains('mini') && !history.state?.sangMini) { document.body.classList.remove('mini'); wake(); } });
function renderMini() {
  if (!document.body.classList.contains('mini')) return;
  $('#mini-title').textContent = $('#watch-title').textContent;
  $('#mini-room').textContent = roomInfo?.name || ROOM;
  const playing = Boolean(state?.playing);
  icon($('#mini-play'), playing ? 'pause' : 'play');
  $('#mini-play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('#mini-play').title = playing ? 'Pause (for everyone)' : 'Play (for everyone)';
}
$('#mini-btn').onclick = (e) => { e.stopPropagation(); minimize(); };
$('#mini-hit').onclick = restore;
$('#mini-open').onclick = restore;
$('#mini-play').onclick = () => { togglePlay(); };
$('#mini-close').onclick = () => { location.href = '/'; };
// The home page in the frame asks to play a film here.
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== homeFrame?.contentWindow || e.data?.type !== 'sang-play' || typeof e.data.path !== 'string') return;
  restore();
  playFromHome(e.data.path, Number(e.data.t) || 0);
});
// Home, from the room's own bar or menu, keeps the film going.
for (const a of document.querySelectorAll('.topbar .logo, .guide .logo, #guide a.g-item[href="/"]')) {
  a.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button || !state?.movie) return;
    e.preventDefault();
    $('#scrim').click();
    minimize();
  });
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href="/?show=libraries"]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || !state?.movie) return;
  e.preventDefault();
  minimize('libraries');
});

// A film picked on the home page (in the address, or from the mini player's home).
function playFromHome(path, t = 0) {
  if (state?.movie === path) return;                  // already on here
  if (/^(yt|drive):/.test(path) || movies.some((m) => m.path === path && m.playable)) {
    if (path.startsWith('drive:')) playItem(path, t);
    else send({ type: 'select', movie: path, play: true, ...(t ? { pos: t } : {}) });
    return;
  }
  const it = libraryItems().find((i) => i.m.path === path || i.playPath === path);
  if (it?.playPath) send({ type: 'select', movie: it.playPath, play: true, ...(t ? { pos: t } : {}) });
  else openLibrary(it ? (it.show ? `${it.show} ${epLabel(it)}` : it.title) : '');
}

function playParam() {
  const q = new URLSearchParams(location.search);
  const path = q.get('play');
  if (path === null) return;
  q.delete('play');
  const t = Number(q.get('t')) || 0;
  q.delete('t');
  history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : ''));
  const go = () => playFromHome(path, t);
  if (ws?.readyState === WebSocket.OPEN && myId !== null) go();
  else { const wait = setInterval(() => { if (ws?.readyState === WebSocket.OPEN && myId !== null) { clearInterval(wait); go(); } }, 200); setTimeout(() => clearInterval(wait), 15000); }
}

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

// Keys, as on YouTube (the full list: ? or Keyboard shortcuts in the menu).
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, dialog') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
  const shift = e.shiftKey;
  if (k === '?' ) { e.preventDefault(); $('#keys-dialog').showModal(); return; }
  if (shift && e.code === 'KeyM') { if (toggleMyMic()) note(myMic()?.on ? 'Mic on' : 'Mic off'); return; }
  if (shift && e.code === 'KeyC') { setChat(!stage.classList.contains('chat-on')); return; }
  if (shift && /^Digit[1-8]$/.test(e.code)) { react(myEmojis()[Number(e.code.slice(5)) - 1]); return; }
  if (k === ' ' || k === 'k') { e.preventDefault(); flash(state?.playing ? 'pause' : 'play'); togglePlay(); }
  else if (k === 'home') seekTo(0);
  else if (k === 'end') seekTo(video.duration - 1);
  else if (k === 'arrowleft') { e.preventDefault(); seekTo(video.currentTime - 5); ripple(-1, 5); }
  else if (k === 'arrowright') { e.preventDefault(); seekTo(video.currentTime + 5); ripple(1, 5); }
  else if (k === 'arrowup' || k === 'arrowdown') { e.preventDefault(); nudgeVolume(k === 'arrowup' ? 0.05 : -0.05); }
  else if (k === 'j') skip(-1);
  else if (k === 'l') skip(1);
  else if (k === 'f') toggleFullscreen();
  else if (k === 't') setPref('cinema', !pref('cinema'));
  else if (k === 'c') toggleCaptions();
  else if (k === 'i') (document.body.classList.contains('mini') ? restore() : minimize());
  else if (k === 'p') togglePip();
  else if (k === 'm') $('#mute').click();
  else if (k === 'r') toggleReactPop();
  else if (k === 'v' && !e.repeat) voice.talk(true);
  else if (k === '>' || k === '<') {
    const i = SPEEDS.indexOf(state?.rate || 1) + (k === '>' ? 1 : -1);
    if (state?.movie && SPEEDS[i]) send({ type: 'rate', rate: SPEEDS[i] });
  }
  else if (/^[0-9]$/.test(k) && !shift && state?.movie && Number.isFinite(video.duration)) seekTo(video.duration * Number(k) / 10);
});

function nudgeVolume(d) {
  baseVolume = Math.max(0, Math.min(1, Math.round((baseVolume + d) * 100) / 100));
  userMuted = false;
  $('#volume').value = baseVolume;
  localStorage.setItem('wp-volume', String(baseVolume));
  applyAudio();
  note(`Volume ${Math.round(baseVolume * 100)}%`);
}

// ------------------------------------------------------------- reactions
// The smiley in the controls (or r) opens a small bar of reactions over the
// film, like the chat's. It stays until closed, and using it never brings the
// controls up: they go away when it opens, and a pointer over it or a tap on
// it leaves them be, so the film stays in view.
const reactClose = document.createElement('button');
reactClose.type = 'button';
reactClose.className = 'react-close';
reactClose.id = 'react-close';
reactClose.title = 'Close (r)';
reactClose.setAttribute('aria-label', 'Close the reactions');
reactClose.onclick = (ev) => { ev.stopPropagation(); toggleReactPop(false); };
const reactEdit = document.createElement('button');
reactEdit.type = 'button';
reactEdit.className = 'react-close';
reactEdit.id = 'react-edit';
reactEdit.title = 'Choose your reactions';
reactEdit.setAttribute('aria-label', 'Choose your reactions');
reactEdit.onclick = (ev) => { ev.stopPropagation(); openEmojiPicker(); };
// Your own eight, in the bar over the film and in the chat.
const EXTRA_EMOJIS = ['😘', '💋', '🤯', '🥳', '💀', '👀', '🫶', '🎉'];
let reactMoreOpen = false;
function drawReactions() {
  const button = (e, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emoji';
    b.textContent = e;
    b.title = i != null ? `Send ${e} (Shift ${i + 1}) · Hold to customize` : `Send ${e}`;
    b.setAttribute('aria-label', `Send ${e}`);
    let hold = 0;
    b.addEventListener('pointerdown', () => {
      hold = setTimeout(() => { hold = -1; openEmojiPicker(); }, 550);
    });
    const clearHold = () => { if (hold > 0) clearTimeout(hold); };
    b.addEventListener('pointerup', clearHold);
    b.addEventListener('pointerleave', clearHold);
    b.addEventListener('pointercancel', clearHold);
    b.onclick = (ev) => { ev.stopPropagation(); if (hold === -1) { hold = 0; return; } react(e); };
    return b;
  };
  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'emoji react-more';
  moreBtn.textContent = reactMoreOpen ? '−' : '+';
  moreBtn.title = reactMoreOpen ? 'Less emojis' : 'More emojis (hold any emoji to customize)';
  moreBtn.setAttribute('aria-expanded', String(reactMoreOpen));
  moreBtn.onclick = (ev) => { ev.stopPropagation(); reactMoreOpen = !reactMoreOpen; drawReactions(); };
  const extras = reactMoreOpen ? EXTRA_EMOJIS.filter((e) => !myEmojis().includes(e)).map((e) => button(e, null)) : [];
  $('#react-pop').replaceChildren(...myEmojis().map(button), ...extras, moreBtn);
  $('#emojis').replaceChildren(...myEmojis().map(button), moreBtn.cloneNode(true));
  const chatMore = $('#emojis').querySelector('.react-more');
  if (chatMore) chatMore.onclick = (ev) => { ev.stopPropagation(); openEmojiPicker(); };
}
drawReactions();
onPrefs(drawReactions);

// Choosing them: pick a place in your row, then the emoji for it (or type
// or paste any one). Just for you, on this device; Shift 1–8 follow the order.
let pickSlot = 0;
function openEmojiPicker() {
  pickSlot = 0;
  drawPicker();
  $('#emoji-dialog').showModal();
}
function setSlot(e) {
  const list = [...myEmojis()];
  const had = list.indexOf(e);
  if (had !== -1) list[had] = list[pickSlot];     // already in the row: they swap places
  list[pickSlot] = e;
  setPref('emojis', list);
  pickSlot = (pickSlot + 1) % list.length;
  drawPicker();
}
function drawPicker() {
  const mine = myEmojis();
  $('#emoji-slots').replaceChildren(...mine.map((e, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emoji slot' + (i === pickSlot ? ' on' : '');
    b.textContent = e;
    b.title = `Place ${i + 1} (Shift ${i + 1})`;
    b.setAttribute('aria-pressed', String(i === pickSlot));
    b.onclick = () => { pickSlot = i; drawPicker(); };
    return b;
  }));
  $('#emoji-choices').replaceChildren(...EMOJI_CHOICES.map((e) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emoji' + (mine.includes(e) ? ' used' : '');
    b.textContent = e;
    b.title = mine.includes(e) ? `${e} (in your row)` : `Put ${e} in place ${pickSlot + 1}`;
    b.onclick = () => setSlot(e);
    return b;
  }));
}
$('#emoji-own').addEventListener('input', (ev) => {
  const e = oneEmoji(ev.target.value);
  if (!e) return;
  ev.target.value = '';
  setSlot(e);
});
$('#emoji-reset').onclick = () => { setPref('emojis', null); pickSlot = 0; drawPicker(); };
$('#emoji-done').onclick = () => $('#emoji-dialog').close();
const reacting = () => !$('#react-pop').hidden;
function toggleReactPop(open = !reacting()) {
  $('#react-pop').hidden = !open;
  stage.classList.toggle('reacting', open);
  $('#react-btn').setAttribute('aria-expanded', String(open));
  if (open && state?.playing && !locked) {
    // Out of the way at once: the bar is what's wanted now.
    clearTimeout(idleTimer);
    overBar = false;
    if (document.activeElement?.closest?.('#controls')) document.activeElement.blur();
    stage.classList.add('idle');
  }
}
$('#react-btn').onclick = (e) => { e.stopPropagation(); toggleReactPop(); };
for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'pointerenter', 'click', 'dblclick', 'touchstart', 'touchend']) {
  $('#react-pop').addEventListener(ev, (e) => e.stopPropagation(), ev.startsWith('touch') ? { passive: true } : undefined);
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && reacting()) toggleReactPop(false); });

// ----------------------------------------------------------- chat pop-ups
// A new message while the chat is out of sight: a small note over the film,
// bottom left, that fades on its own. A tap on it opens the chat.
function chatShowing() {
  return stage.classList.contains('chat-on') && chatEl.getClientRects().length > 0 && getComputedStyle(chatEl).display !== 'none';
}
function chatToast(m) {
  if (!pref('toasts') || chatShowing()) return;
  const box = $('#chat-toasts');
  const t = document.createElement('div');
  t.className = 'chat-toast';
  const text = document.createElement('span');
  const who = document.createElement('b');
  who.textContent = m.from;
  text.append(who, m.text);
  t.append(avatar(m.from, 'sm'), text);
  t.onclick = (e) => { e.stopPropagation(); setChat(true); };
  t.addEventListener('pointerdown', (e) => e.stopPropagation());
  t.addEventListener('animationend', (e) => { if (e.animationName === 'toast-out') t.remove(); });
  box.append(t);
  while (box.children.length > 3) box.firstChild.remove();
}

// --------------------------------------------------------------- your settings
function applyPrefs() {
  document.body.classList.toggle('cinema', pref('cinema'));
  document.body.classList.toggle('no-reactions', !pref('reactions'));
  icon('#cinema-btn', pref('cinema') ? 'theaterOn' : 'theater');
  $('#cinema-btn').setAttribute('aria-pressed', String(pref('cinema')));
  $('#cinema-btn').title = pref('cinema') ? 'Cinema mode is on (t)' : 'Cinema mode (t)';
  if (!pref('duck')) setDuck(false);
  if (settings.open && settings.dataset.page === 'prefs') openSettings('prefs');
}
onPrefs(applyPrefs);
$('#cinema-btn').onclick = () => setPref('cinema', !pref('cinema'));

// Hide the controls after a few still seconds while playing.
// They stay while paused and while you're using one: the pointer on the bar,
// dragging the seek bar, the reactions open, a sheet open, or the keyboard
// focus on a control. A class flips only when it changes, so nothing flickers.
let idleTimer = null;
let overBar = false;
const IDLE_MS = matchMedia('(pointer: coarse)').matches ? 1800 : 2200;
function busy() {
  return !state?.playing || seeking || overBar
    || Boolean(document.querySelector('dialog[open]')) || Boolean($('#controls').querySelector(':focus-visible'));
}
function rest() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (busy()) return rest();
    stage.classList.add('idle');
  }, IDLE_MS);
}
function wake() {
  if (locked) return;
  if (stage.classList.contains('idle')) stage.classList.remove('idle');
  rest();
}
$('#ctl-bar').addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { overBar = true; wake(); } });
$('#ctl-bar').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { overBar = false; rest(); } });
// The mouse leaving the film: hide them soon after, as YouTube does.
player.addEventListener('pointerleave', (e) => {
  if (e.pointerType !== 'mouse') return;
  overBar = false;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!busy()) stage.classList.add('idle'); else rest(); }, 600);
});
$('#controls').addEventListener('focusin', () => wake());
// Only the video brings them up: a mouse moving over it, a tap on it (above),
// or a player key. Not typing in the chat, not the keyboard opening, not
// someone's player loading.
// With the reactions bar open, moving over the film leaves them away.
player.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !reacting()) wake(); });
player.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') wake(); });
document.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea, dialog, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^( |k|j|l|f|c|i|p|m|t|[0-9]|<|>|arrowleft|arrowright|arrowup|arrowdown|home|end)$/i.test(e.key)) wake();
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

icon('#play', 'play'); icon('#play-bar', 'play'); icon('#mini-btn', 'expandMore'); icon('#mini-open', 'openFull'); icon('#mini-close', 'close'); icon('#mini-play', 'play'); icon('#react-btn', 'smile'); icon('#react-close', 'close'); icon('#react-edit', 'edit'); icon('#chat-close', 'close'); icon('#fs', 'fs'); icon('#rotate', 'rotate'); icon('#pip', 'pip'); icon('#settings', 'settings'); icon('#unlock-icon', 'lock'); icon('#mute', 'vol');
skipIcon('#back', false); skipIcon('#fwd', true);
icon('#send', 'send'); icon('#emoji-toggle', 'smile');
icon('#library-close', 'close'); icon('#library-refresh', 'refresh');
icon('#menu-home', 'home'); icon('#room-share-icon', 'share'); icon('#room-signout-icon', 'logout'); icon('#room-delete-icon', 'trash'); icon('#room-leave-icon', 'arrowBack'); icon('#menu-install-icon', 'install');
installButton($('#menu-install'));
icon('#menu-library-icon', 'library'); icon('#menu-link-icon', 'link'); icon('#menu-device-icon', 'upload');
if (matchMedia('(pointer: coarse)').matches) $('#menu-device-title').textContent = 'Play from this phone';
setConn('connecting');
setChat(localStorage.getItem('wp-chat') !== 'off');
applyPrefs();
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
// Mobile room badge opens the room menu (topbar is hidden <600px).
const roomBadgeBtn = $('#room-badge');
if (roomBadgeBtn) {
  roomBadgeBtn.setAttribute('role', 'button');
  roomBadgeBtn.tabIndex = 0;
  roomBadgeBtn.title = 'Room menu';
  roomBadgeBtn.onclick = () => $('#menu-open')?.click();
}

// Auto-grow chat input up to 3 lines instead of horizontal clipping.
$('#chat-input')?.addEventListener('input', (e) => {
  const ta = e.target;
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, 84) + 'px';
});

// Draggable emoji bar in fullscreen (default side-docked right; drag to left
// edge or float anywhere).
{
  const pop = $('#react-pop');
  let drag = null;
  let popPos = null;
  try { popPos = JSON.parse(localStorage.getItem('wp-react-pos')); } catch {}
  const applyPop = () => {
    pop.classList.remove('dock-left', 'dock-right', 'floating');
    pop.style.left = pop.style.top = '';
    if (!isFull()) return;
    if (!popPos || popPos.side === 'right') pop.classList.add('dock-right');
    else if (popPos.side === 'left') pop.classList.add('dock-left');
    else {
      pop.classList.add('floating');
      pop.style.left = Math.max(8, Math.min(player.clientWidth - pop.offsetWidth - 8, popPos.x * player.clientWidth)) + 'px';
      pop.style.top = Math.max(8, Math.min(player.clientHeight - pop.offsetHeight - 8, popPos.y * player.clientHeight)) + 'px';
    }
  };
  document.addEventListener('fullscreenchange', applyPop);
  pop.addEventListener('pointerdown', (e) => {
    if (!isFull()) return;
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, rect: pop.getBoundingClientRect() };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 12) return;
    drag.moved = true;
    const pr = player.getBoundingClientRect();
    const x = Math.max(8, Math.min(pr.width - drag.rect.width - 8, drag.rect.left - pr.left + dx));
    const y = Math.max(8, Math.min(pr.height - drag.rect.height - 8, drag.rect.top - pr.top + dy));
    pop.classList.remove('dock-left', 'dock-right');
    pop.classList.add('floating');
    pop.style.left = x + 'px';
    pop.style.top = y + 'px';
  });
  const endPopDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) {
      const pr = player.getBoundingClientRect();
      const r = pop.getBoundingClientRect();
      const cx = (r.left - pr.left + r.width / 2) / Math.max(1, pr.width);
      if (cx < 0.16) popPos = { side: 'left' };
      else if (cx > 0.84) popPos = { side: 'right' };
      else popPos = { side: 'float', x: (r.left - pr.left) / Math.max(1, pr.width), y: (r.top - pr.top) / Math.max(1, pr.height) };
      localStorage.setItem('wp-react-pos', JSON.stringify(popPos));
      applyPop();
    }
    drag = null;
  };
  window.addEventListener('pointerup', endPopDrag);
  window.addEventListener('pointercancel', endPopDrag);
}

// Local-only seek hover preview: shows timestamp always, plus a 144x81 canvas
// frame ONLY when the video is already saved/buffered locally (zero server load).
{
  const seekEl = $('#seek');
  const tip = $('#seek-tip');
  const canvas = $('#seek-canvas');
  const timeEl = $('#seek-time');
  let thumbVid = null;
  let lastThumbAt = -1;
  const isBuffered = (t) => {
    if (ytOn || !videoEl.buffered?.length) return false;
    for (let i = 0; i < videoEl.buffered.length; i++) {
      if (t >= videoEl.buffered.start(i) && t <= videoEl.buffered.end(i)) return true;
    }
    return saver?.status?.state === 'saved';
  };
  const showTip = (clientX) => {
    const dur = Number(seekEl.max);
    if (!dur || !Number.isFinite(dur)) return;
    const r = seekEl.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
    const sec = frac * dur;
    tip.hidden = false;
    timeEl.textContent = fmt(sec);
    const half = (tip.offsetWidth || 60) / 2;
    tip.style.left = Math.max(half + 6, Math.min(r.width - half - 6, frac * r.width)) + 'px';
    if (isBuffered(sec) && videoEl.currentSrc && !ytOn) {
      if (!thumbVid || thumbVid.src !== videoEl.currentSrc) {
        thumbVid = document.createElement('video');
        thumbVid.muted = true;
        thumbVid.preload = 'metadata';
        thumbVid.crossOrigin = 'anonymous';
        thumbVid.src = videoEl.currentSrc;
      }
      if (Math.abs(sec - lastThumbAt) > 1.5 && thumbVid.readyState >= 1) {
        lastThumbAt = sec;
        thumbVid.currentTime = sec;
        thumbVid.onseeked = () => {
          try {
            const c = canvas.getContext('2d');
            c.drawImage(thumbVid, 0, 0, canvas.width, canvas.height);
            canvas.hidden = false;
          } catch { canvas.hidden = true; }
        };
      }
    } else {
      canvas.hidden = true;
    }
  };
  seekEl.addEventListener('pointermove', (e) => showTip(e.clientX));
  seekEl.addEventListener('pointerleave', () => { tip.hidden = true; });
  seekEl.addEventListener('pointerup', () => { tip.hidden = true; });
}

// Draggable PiP mini-player (snaps to screen corners).
{
  let md = null;
  const corner = (x, y) => {
    const right = x > innerWidth / 2;
    const bottom = y > innerHeight / 2;
    stage.dataset.pipCorner = `${bottom ? 'b' : 't'}${right ? 'r' : 'l'}`;
    stage.style.transform = '';
    localStorage.setItem('wp-pip-corner', stage.dataset.pipCorner);
  };
  stage.dataset.pipCorner = localStorage.getItem('wp-pip-corner') || 'br';
  $('#mini-hit')?.addEventListener('pointerdown', (e) => {
    if (!document.body.classList.contains('mini')) return;
    md = { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!md || e.pointerId !== md.id) return;
    const dx = e.clientX - md.sx, dy = e.clientY - md.sy;
    if (!md.moved && Math.hypot(dx, dy) < 10) return;
    md.moved = true;
    stage.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  });
  const endMini = (e) => {
    if (!md || e.pointerId !== md.id) return;
    if (md.moved) {
      e.preventDefault();
      corner(e.clientX, e.clientY);
    }
    md = null;
  };
  window.addEventListener('pointerup', endMini);
  window.addEventListener('pointercancel', endMini);
}

// Auto-fill username from signed-in hosted account (no guest name prompt).
const meRes = await fetch('/api/me', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
if (meRes?.user?.name) localStorage.setItem('wp-name', meRes.user.name);

if (await checkRoom()) connect();
await moviesLoaded;
if (state?.movie && !currentMovie) loadMovie(state.movie, state.media);
if (!myName()) askName();
render();
takeShare();
playParam();
