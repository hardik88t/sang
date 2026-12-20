// The home page, laid out like a video site's: a top bar with search, a side
// menu, chips to narrow what shows, then shelves of cards: the rooms (live
// ones marked), what you were watching, films, shows, and films saved on this
// device. A film card opens it in a room (the last one you were in, or you
// pick); a room is just a link, /r/<id>, and a room with a password shows a
// lock and keeps what's inside to itself until you've signed in to it.
import { installButton } from './install.js';
import { renderSaved, canList } from './saved.js';
import { dismissable } from './toast.js';
import { icon } from './icons.js';
import { parseItem, folderOf, epLabel, clock, hue, tidy } from './names.js';
import { prefRows } from './prefs.js';
import { setupShell } from './shell.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const share = params.get('share');            // a link sent from Android's share sheet
const gone = params.get('gone');              // came from a room that no longer exists
if (share !== null || gone !== null) history.replaceState(null, '', '/');

let rooms = null;                 // from /api/rooms
let movies = [];
let recent = [];
let folders = [];
let hosted = false;
let query = '';
let show = 'all';                 // the chip picked: all, rooms, continue, films, shows, saved, or folder:<id>

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const roomUrl = (id, extra) => `/r/${id}` + (extra ? '?' + new URLSearchParams(extra) : share !== null ? '?' + new URLSearchParams({ share }) : '');

// ------------------------------------------------------------------ cards
// The picture (or a coloured stand-in with an initial while there's none),
// a badge in its corner, a red line for how far in you are.
function thumb({ src, name, badge, live, pct }) {
  const t = el('div', 'thumb');
  t.style.setProperty('--h', hue(name));
  t.append(el('span', 'ph', [...(name || '?').trim()][0] || '?'));
  if (src) {
    const img = new Image();
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = '';
    img.onerror = () => img.remove();
    img.src = src;
    t.append(img);
  }
  if (badge) {
    const b = el('span', 'badge' + (live ? ' live' : ''));
    if (live) b.append(icon(el('span'), 'groups'));
    b.append(badge);
    t.append(b);
  }
  if (pct > 0) {
    const w = el('div', 'watched');
    const i = el('i');
    i.style.width = Math.min(100, Math.max(3, pct * 100)) + '%';
    w.append(i);
    t.append(w);
  }
  return t;
}
function card({ href, onclick, thumb: th, mark, title, sub, search, kind }) {
  const a = el('a', 'card');
  a.href = href || '#';
  a.dataset.search = (search || title).toLowerCase();
  if (kind) a.dataset.kind = kind;
  if (onclick) a.addEventListener('click', (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); onclick(); });
  const meta = el('div', 'card-meta');
  meta.append(mark);
  const text = el('div', 'card-text');
  const h = el('h3', 'card-title', title);
  h.title = title;
  text.append(h);
  for (const line of [].concat(sub || [])) {
    const p = el('p', 'card-sub');
    if (typeof line === 'string') p.textContent = line; else p.append(line);
    text.append(p);
  }
  meta.append(text);
  a.append(th, meta);
  return a;
}
function mark(name, iconName) {
  const m = el('span', 'mark');
  m.style.setProperty('--av', `hsl(${hue(name)} 45% 42%)`);
  if (iconName) icon(m, iconName); else m.textContent = [...(name || '?').trim()][0] || '?';
  return m;
}

// ------------------------------------------------------------------ rooms
function describe(r) {
  if (r.locked && !r.access) return r.people ? `${r.people} ${r.people === 1 ? 'person' : 'people'} inside` : 'Nobody here';
  const who = r.names.length ? r.names.join(', ') : 'Nobody here';
  return r.watching ? `${r.playing ? 'Watching' : 'Paused on'} ${tidy(r.watching)}` : who;
}
function roomCard(r) {
  const title = r.name;
  const live = r.people > 0;
  const c = card({
    href: roomUrl(r.id),
    kind: 'rooms',
    search: `${r.name} ${r.watching || ''} ${r.names.join(' ')}`,
    thumb: thumb({ src: r.thumb, name: r.name, badge: live ? (r.playing ? `Live · ${r.people}` : `${r.people} here`) : '', live: live && r.playing }),
    mark: mark(r.name),
    title,
    sub: [r.watching ? `${r.names.length ? r.names.join(', ') : 'Nobody here'}` : '', describe(r)].filter(Boolean),
  });
  if (!live) c.querySelector('.thumb').append(el('span', 'badge', 'Empty'));
  if (r.locked) {
    const lock = icon(el('span', 'lock-mark'), 'lock');
    lock.title = r.access ? 'Password: you’re signed in on this device' : 'Needs the password';
    c.querySelector('.card-title').append(lock);
  }
  return c;
}

// ------------------------------------------------------------------ films
// One entry per thing to watch: a converted copy stands in for its original,
// and the same episode twice keeps the one that plays.
function items() {
  const copies = new Set(movies.filter((m) => m.convertedTo).map((m) => m.convertedTo));
  const byKey = new Map();
  for (const m of movies) {
    if (copies.has(m.path)) continue;
    const info = parseItem(m);
    const it = { ...info, m, dir: folderOf(m.path), playPath: m.playable ? m.path : m.convertedTo || null,
      folder: m.path.startsWith('@') ? m.path.slice(1, m.path.indexOf('/')) : '' };
    const key = info.show ? `${it.dir}|${info.show.toLowerCase()}|${info.season}|${info.episode}` : `file|${m.path}`;
    const had = byKey.get(key);
    const score = (x) => (x.playPath ? 2 : 0) + (x.m.job ? 1 : 0);
    if (!had || score(it) > score(had)) byKey.set(key, it);
  }
  return [...byKey.values()];
}
const posOf = (path) => recent.find((r) => r.movie === path);
function progress(it) {
  const r = posOf(it.m.path) || (it.playPath && posOf(it.playPath));
  const d = it.m.duration;
  return r && d ? r.pos / d : 0;
}
function filmSub(it) {
  const job = it.m.job;
  if (job && job.state === 'running') return `Converting · ${Math.floor(job.pct || 0)}%`;
  if (job && job.state === 'queued') return 'Waiting to convert';
  if (!it.playPath) { const s = el('span', 'warn', 'Needs converting first'); return s; }
  const f = folders.find((x) => x.id === it.folder);
  return f && folders.length > 2 ? f.name : '';
}
function filmCard(it, { title, sub, pos } = {}) {
  const path = it.playPath || it.m.path;
  const name = title || it.title;
  return card({
    href: '#',
    onclick: () => watch(path, name, pos),
    kind: 'films',
    search: `${it.show || ''} ${it.title} ${it.m.path}`,
    thumb: thumb({ src: `/thumb/${encodeURIComponent(it.m.path)}`, name: it.show || it.title, badge: it.m.duration ? clock(it.m.duration) : '', pct: progress(it) }),
    mark: mark(it.show || it.title, it.show ? 'tv' : 'movie'),
    title: name,
    sub: sub ?? [filmSub(it)].filter(Boolean),
  });
}
const byEpisode = (a, b) => a.season - b.season || a.episode - b.episode;
// A show is one card: the next episode to watch (after the last one played).
function showCards(list) {
  const shows = new Map();
  for (const it of list.filter((i) => i.show)) {
    const k = `${it.show.toLowerCase()}`;
    if (!shows.has(k)) shows.set(k, []);
    shows.get(k).push(it);
  }
  return [...shows.values()].map((eps) => {
    eps.sort(byEpisode);
    const played = recent.map((r) => eps.findIndex((e) => e.m.path === r.movie || e.playPath === r.movie)).find((i) => i >= 0);
    let next = eps[0];
    let note = `${eps.length} episode${eps.length === 1 ? '' : 's'}`;
    if (played !== undefined) {
      const e = eps[played];
      const r = posOf(e.m.path) || posOf(e.playPath);
      const done = e.m.duration && r && r.pos > e.m.duration - 120;
      next = done && eps[played + 1] ? eps[played + 1] : e;
      note = `${done && eps[played + 1] ? 'Up next' : 'Carry on'}: ${epLabel(next)}${next.title ? ' · ' + next.title : ''}`;
    }
    const seasons = [...new Set(eps.map((e) => e.season))];
    const c = filmCard(next, { title: eps[0].show, sub: [note, seasons.length > 1 ? `${seasons.length} seasons · ${eps.length} episodes` : `Season ${seasons[0]} · ${eps.length} episode${eps.length === 1 ? '' : 's'}`] });
    c.dataset.search = eps.map((e) => `${e.show} ${e.title} ${e.m.path}`).join(' ').toLowerCase();
    c.dataset.kind = 'shows';
    return c;
  }).sort((a, b) => a.dataset.search.localeCompare(b.dataset.search));
}
function continueCards(list) {
  const byPath = new Map(list.flatMap((i) => [[i.m.path, i], ...(i.playPath ? [[i.playPath, i]] : [])]));
  const out = [];
  for (const r of recent) {
    if (out.length >= 8) break;
    const it = byPath.get(r.movie);
    if (it) {
      const d = it.m.duration;
      if (d && r.pos > d - 120) continue;          // finished
      const c = filmCard(it, { title: it.show ? `${it.show} · ${epLabel(it)}` : it.title, pos: r.pos, sub: [`${clock(r.pos)} of ${clock(d)}`] });
      c.dataset.kind = 'continue';
      out.push(c);
    } else if (/^(yt|drive):/.test(r.movie) && r.title) {
      const yt = r.movie.startsWith('yt:') ? r.movie.slice(3) : null;
      out.push(card({
        href: '#', onclick: () => watch(r.movie, r.title, r.pos), kind: 'continue', search: r.title,
        thumb: thumb({ src: yt ? `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` : '', name: r.title, badge: r.pos ? clock(r.pos) : '' }),
        mark: mark(r.title, yt ? 'play' : 'link'), title: r.title, sub: [yt ? 'YouTube' : 'Google Drive'],
      }));
    }
  }
  return out;
}

// ------------------------------------------------------------ watching
// A film opens in a room: the last one you were in if it's still there, the
// only one if there's one, else you pick (or make one).
let pending = null;
function watch(path, title, pos) {
  pending = { play: path, ...(pos > 30 ? { t: String(Math.floor(pos)) } : {}) };
  const list = rooms || [];
  const last = localStorage.getItem('wp-last-room');
  const usable = list.filter((r) => !r.locked || r.access);
  const target = usable.find((r) => r.id === last) || (usable.length === 1 ? usable[0] : null);
  if (target) { location.href = roomUrl(target.id, pending); return; }
  if (!list.length) { openNew(); return; }
  $('#pick-what').textContent = title;
  $('#pick-list').replaceChildren(...list.map((r) => {
    const b = el('button', 'sheet-row');
    b.type = 'button';
    const m = mark(r.name);
    const t = el('span', 'grow');
    t.append(el('b', '', r.name), el('small', '', describe(r)));
    b.append(m, t);
    b.onclick = () => { location.href = roomUrl(r.id, pending); };
    return b;
  }), Object.assign(el('button', 'sheet-row'), { type: 'button', onclick: () => { $('#pick-dialog').close(); openNew(); } }));
  const last2 = $('#pick-list').lastChild;
  last2.append(icon(el('span', 'ico'), 'add'), el('b', '', 'A new room'));
  $('#pick-dialog').showModal();
}

// ------------------------------------------------------------------ render
function render() {
  const list = items();
  // Rooms
  if (rooms) {
    $('#rooms').replaceChildren(...rooms.map(roomCard));
    $('#rooms-empty').hidden = rooms.length > 0;
    const live = rooms.filter((r) => r.people).length;
    $('#rooms-live').textContent = live ? `${live} live` : '';
  }
  // Continue, films, shows
  const inFolder = (it) => !show.startsWith('folder:') || it.folder === show.slice(7);
  const shown = list.filter(inFolder);
  const cont = continueCards(list);
  $('#continue').replaceChildren(...cont);
  const films = shown.filter((i) => !i.show).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  $('#films').replaceChildren(...films.map((i) => filmCard(i)));
  $('#films-count').textContent = films.length ? String(films.length) : '';
  const shows = showCards(shown);
  $('#shows').replaceChildren(...shows);
  $('#shows-count').textContent = shows.length ? String(shows.length) : '';
  $('#films-title').textContent = show.startsWith('folder:') ? (folders.find((f) => `folder:${f.id}` === show)?.name || 'Films') : 'Films';
  renderChips();
  filter();
}

// What the chips and the search leave showing.
const SECTIONS = { rooms: '#sec-rooms', continue: '#sec-continue', films: '#sec-films', shows: '#sec-shows', saved: '#home-saved' };
function filter() {
  const q = query.toLowerCase();
  let any = false;
  for (const [kind, sel] of Object.entries(SECTIONS)) {
    const sec = $(sel);
    const wanted = show === 'all' || show === kind || (show.startsWith('folder:') && (kind === 'films' || kind === 'shows'));
    let count = 0;
    for (const c of sec.querySelectorAll('.card, .lib-row')) {
      const hit = !q || (c.dataset.search || c.textContent.toLowerCase()).includes(q);
      c.hidden = !hit;
      if (hit) count++;
    }
    const always = kind === 'rooms' && !q && rooms && !rooms.length;          // the "make the first one" note
    const has = kind === 'saved' ? savedHere > 0 && count > 0 : count > 0;
    sec.hidden = !wanted || !(has || always);
    if (!sec.hidden && count) any = true;
  }
  $('#no-results').hidden = !q || any;
  $('#no-results-q').textContent = query;
}

function renderChips() {
  const chips = [['all', 'All'], ['rooms', 'Rooms'], ['continue', 'Continue watching'], ['films', 'Films'], ['shows', 'Shows'], ['saved', 'Saved']];
  const lib = folders.filter((f) => f.id !== 'sang');
  if (lib.length > 1) for (const f of lib) chips.push([`folder:${f.id}`, f.name]);
  const key = JSON.stringify([chips, show]);
  if (renderChips.key === key) return;
  renderChips.key = key;
  $('#chips').replaceChildren(...chips.map(([k, label]) => {
    const b = el('button', 'chip', label);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(show === k));
    b.onclick = () => pick(k);
    return b;
  }));
  // The folders in the side menu too.
  $('#g-folders').replaceChildren(...(lib.length > 1 ? [el('hr'), el('div', 'g-label', 'Library'), ...lib.map((f) => {
    const a = el('a', 'g-item g-folder');
    a.href = '#';
    a.append(icon(el('span'), 'folder'), el('span', '', f.name));
    a.onclick = (e) => { e.preventDefault(); pick(`folder:${f.id}`); };
    return a;
  })] : []));
}
function pick(k) {
  show = k;
  for (const g of document.querySelectorAll('.g-item[data-show]')) g.classList.toggle('on', g.dataset.show === k);
  render();
  window.scrollTo({ top: 0 });
}
for (const g of document.querySelectorAll('.g-item[data-show]')) {
  g.addEventListener('click', (e) => { e.preventDefault(); pick(g.dataset.show); });
}

// ------------------------------------------------------------------ data
async function loadRooms() {
  try {
    const res = await fetch('/api/rooms', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (res.status === 401) { location.reload(); return; }
    const data = await res.json();
    // Redraw only when something changed: rebuilding the cards under a
    // finger mid-tap would swallow the tap.
    const key = JSON.stringify(data.rooms.map(({ created, position, ...r }) => r));
    rooms = data.rooms;
    if (key !== loadRooms.last) { loadRooms.last = key; render(); }
    note(share !== null ? 'Pick the room to play the link you shared in.' : gone !== null ? 'That room isn’t there any more. Pick another, or make a new one.' : '');
  } catch {
    note(savedHere ? 'Can’t reach Sang right now. Films saved here still play: they’re below.' : 'Can’t reach Sang right now: is it on?');
  }
}
async function loadMovies() {
  try {
    const res = await fetch('/api/movies', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    const data = await res.json();
    hosted = data.hosted === true;
    movies = data.movies || [];
    recent = data.recent || [];
    folders = data.folders || [];
    const key = JSON.stringify([movies.map((m) => [m.path, m.playable, m.job?.state, Math.floor(m.job?.pct || 0)]), recent]);
    if (key !== loadMovies.last) { loadMovies.last = key; render(); }
  } catch { /* the rooms note says it */ }
}

// Films saved on this device, to watch alone (offline too). Each plays in the
// room it was saved in, so rejoining is a tap once the connection is back.
let savedHere = 0;
async function loadSaved() {
  if (!canList()) return;
  const where = matchMedia('(pointer: coarse)').matches ? 'this phone' : 'this device';
  $('#home-saved-title').textContent = `Saved on ${where}`;
  savedHere = await renderSaved($('#home-saved-list'), {
    onPlay: (f) => {
      const room = f.room || localStorage.getItem('wp-last-room') || rooms?.[0]?.id || 'movie-night';
      location.href = `/r/${room}?` + new URLSearchParams({ saved: f.key });
    },
    onDeleted: () => loadSaved(),
  }).catch(() => 0);
  filter();
}

// A note above the shelves; put away (× or swipe), it stays away until it says something else.
let noteDismissed = '';
function note(text) {
  const n = $('#home-note');
  n.querySelector('.toast-text').textContent = text;
  n.hidden = !text || text === noteDismissed;
}
dismissable($('#home-note'), () => { noteDismissed = $('#home-note .toast-text').textContent; $('#home-note').hidden = true; });

// -------------------------------------------------------------- new room
const dlg = $('#new-dialog');
function openNew() {
  $('#new-name').value = '';
  $('#new-pass').value = '';
  $('#new-status').hidden = true;
  dlg.showModal();
  $('#new-name').focus();
}
for (const id of ['#new-room', '#new-room-2', '#new-room-3']) $(id).onclick = openNew;
$('#new-cancel').onclick = () => dlg.close();
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
$('#new-form').onsubmit = async (e) => {
  e.preventDefault();
  $('#new-go').disabled = true;
  let r;
  try {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: $('#new-name').value, password: $('#new-pass').value }),
    });
    r = { ok: res.ok, ...(await res.json()) };
  } catch {
    r = { error: 'Can’t reach Sang right now' };
  }
  $('#new-go').disabled = false;
  if (!r.ok) {
    $('#new-status').textContent = r.error || 'That didn’t work';
    $('#new-status').hidden = false;
    return;
  }
  location.href = roomUrl(r.id, pending);
};

// -------------------------------------------------------------- settings
function openPrefs() {
  const body = $('#prefs-body');
  const row = (ic, title, sub, fn, cls = '') => {
    const b = el('button', 'sheet-row ' + cls);
    b.type = 'button';
    const i = el('span', 'ico');
    if (ic) icon(i, ic);
    const t = el('span', 'grow');
    t.append(el('b', '', title));
    if (sub) t.append(el('small', '', sub));
    b.append(i, t);
    b.onclick = fn;
    return b;
  };
  const draw = () => body.replaceChildren(...prefRows(row, draw, { cinema: true }));
  draw();
  if (!$('#prefs-dialog').open) $('#prefs-dialog').showModal();
}
$('#account').onclick = openPrefs;
$('#g-settings').onclick = openPrefs;

// ------------------------------------------------------------------ start
setupShell({ onSearch: (q) => { query = q; filter(); }, searchLive: true });
if (gone !== null) note('That room isn’t there any more. Pick another, or make a new one.');
else if (share !== null) note('Pick the room to play the link you shared in.');
installButton($('#install'));
render();
loadSaved().then(() => Promise.all([loadRooms(), loadMovies()]));
setInterval(() => { if (!document.hidden) loadRooms(); }, 5000);
setInterval(() => { if (!document.hidden) loadMovies(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadRooms(); loadMovies(); loadSaved(); } });
window.addEventListener('pageshow', (e) => { if (e.persisted) { loadRooms(); loadMovies(); } });   // back from a room

if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});

// The hosted Sang (on Cloudflare) has accounts: let them sign out. Rooms there
// have no passwords (the link is the invite).
fetch('/api/me', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((me) => {
  if (!me?.hosted) return;
  document.body.classList.add('hosted');
  if (me.user) {
    const out = $('#g-signout');
    out.hidden = false;
    out.title = `Signed in as ${me.user.name}`;
    out.onclick = async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.reload(); };
  }
}).catch(() => {});
