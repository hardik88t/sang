// The home page, laid out like a video site's: a top bar with search, a side
// menu, chips to narrow what shows, then shelves of cards: the rooms (live
// ones marked), what you were watching, films, shows, the libraries, and films
// saved on this device. A film card opens it in a room (the last one you were
// in, or you pick); a room is just a link, /r/<id>, and a room with a
// password shows a lock and keeps what's inside to itself until you've
// signed in to it. Libraries (PC folders and shared Drive folders, under a
// name) are made, changed and deleted here; each has a page of its own.
//
// Inside a room's mini player (?embed=1), this page is the room's home:
// picking a film plays it in that room, and links leave the room.
import { installButton } from './install.js';
import { renderSaved, canList } from './saved.js';
import { dismissable } from './toast.js';
import { icon } from './icons.js';
import { parseItem, folderOf, epLabel, clock, hue, tidy } from './names.js';
import { prefRows } from './prefs.js';
import { setupShell } from './shell.js';
import { mountAdmin } from './admin.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const share = params.get('share');            // a link sent from Android's share sheet
const gone = params.get('gone');              // came from a room that no longer exists
const embedded = params.get('embed') === '1' && window.parent !== window;
const inRoom = embedded && /^[a-z0-9-]{1,60}$/.test(params.get('room') || '') ? params.get('room') : null;
if (embedded) {
  document.body.classList.add('embed');
  const b = document.createElement('base');
  b.target = '_top';
  document.head.append(b);
}
if (share !== null || gone !== null || params.get('show') !== null) history.replaceState(null, '', embedded ? `/?${new URLSearchParams({ embed: '1', ...(inRoom ? { room: inRoom } : {}) })}` : '/');

let rooms = null;                 // from /api/rooms
let movies = [];
let recent = [];
let folders = [];
let hosted = false;
let query = '';
let show = 'all';                 // the chip picked: all, rooms, continue, films, shows, saved, libraries, or lib:<id>
let libs = [];                    // from /api/libraries: [{ id, name, sources, hidden }]
let allLibs = [];
let roomLibs = null;              // in a room's mini player: the libraries it uses
const useRoomLibs = () => { libs = roomLibs ? allLibs.filter((l) => roomLibs.includes(l.id)) : allLibs; };
let libInfo = { canManage: false, onPC: false, driveKey: true, folders: [] };
let managing = false;             // on a library's page: pressing a film hides or shows it
const wantShow = params.get('show');

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
// Leaving the page leaves the room too when this is its mini player's home.
const go = (url) => { (embedded ? window.top : window).location.href = url; };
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
// In one library (lib), or in all; a film hidden in every library it's in is
// left out, unless `withHidden`.
function items(lib = null, { withHidden = false } = {}) {
  const copies = new Set(movies.filter((m) => m.convertedTo).map((m) => m.convertedTo));
  const byKey = new Map();
  for (const m of movies) {
    if (copies.has(m.path)) continue;
    const ins = (m.in || [{ lib: '', rel: m.path, hidden: false }]).filter((w) => !lib || w.lib === lib);
    if (!ins.length) continue;
    const shown = ins.filter((w) => !w.hidden);
    if (!shown.length && !withHidden) continue;
    const w = shown[0] || ins[0];
    const info = parseItem({ ...m, path: w.rel });
    const it = { ...info, m, dir: folderOf(w.rel), hidden: !shown.length, libs: ins.map((x) => x.lib), playPath: m.playable || m.drive ? m.path : m.convertedTo || null };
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
  if (!it.playPath) return el('span', 'warn', 'Needs converting first');
  if (libs.length < 2 || show.startsWith('lib:')) return '';
  return it.libs.map((l) => libs.find((x) => x.id === l)?.name).filter(Boolean).join(' · ');
}
function filmCard(it, { title, sub, pos, group } = {}) {
  const path = it.playPath || it.m.path;
  const name = title || it.title;
  const c = card({
    href: '#',
    onclick: () => (managing ? hideFilms(group || [it], !it.hidden) : watch(path, name, pos, it.libs)),
    kind: 'films',
    search: `${it.show || ''} ${it.title} ${it.dir}`,
    thumb: thumb({ src: it.m.thumb || `/thumb/${encodeURIComponent(it.m.path)}`, name: it.show || it.title, badge: it.m.duration ? clock(it.m.duration) : '', pct: progress(it) }),
    mark: mark(it.show || it.title, it.show ? 'tv' : 'movie'),
    title: name,
    sub: sub ?? [filmSub(it)].filter(Boolean),
  });
  if (managing) {
    c.classList.add('managing');
    const m = icon(el('span', 'hide-mark'), it.hidden ? 'show' : 'hide');
    m.title = it.hidden ? 'Show it again' : 'Hide it in rooms';
    c.querySelector('.thumb').append(m);
  }
  return c;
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
    const c = filmCard(next, { group: eps, title: eps[0].show, sub: [note, seasons.length > 1 ? `${seasons.length} seasons · ${eps.length} episodes` : `Season ${seasons[0]} · ${eps.length} episode${eps.length === 1 ? '' : 's'}`] });
    c.dataset.search = eps.map((e) => `${e.show} ${e.title} ${e.dir}`).join(' ').toLowerCase();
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
        href: '#', onclick: () => watch(r.movie, r.title, r.pos, null), kind: 'continue', search: r.title,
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
function watch(path, title, pos, from = null) {
  const t = pos > 30 ? Math.floor(pos) : 0;
  // In a room's mini player: play it there.
  if (embedded) { window.parent.postMessage({ type: 'sang-play', path, t }, location.origin); return; }
  pending = { play: path, ...(t ? { t: String(t) } : {}) };
  // Only rooms whose libraries hold the film.
  const fits = (r) => !from || !r.libraries || r.libraries.some((l) => from.includes(l));
  const list = (rooms || []).filter(fits);
  const last = localStorage.getItem('wp-last-room');
  const usable = list.filter((r) => !r.locked || r.access);
  const target = usable.find((r) => r.id === last) || (usable.length === 1 ? usable[0] : null);
  const occupied = target && target.people > 0 && target.watching && target.watching !== title;
  if (target && !occupied) { go(roomUrl(target.id, pending)); return; }
  if (!list.length) { openNew(); return; }
  $('#pick-what').textContent = title;
  $('#pick-list').replaceChildren(...list.map((r) => {
    const b = el('button', 'sheet-row');
    b.type = 'button';
    const m = mark(r.name);
    const t = el('span', 'grow');
    t.append(el('b', '', r.name), el('small', '', describe(r)));
    b.append(m, t);
    b.onclick = () => { go(roomUrl(r.id, pending)); };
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
  // Continue, films, shows: on a library's page, that library's.
  const lib = show.startsWith('lib:') ? libs.find((l) => `lib:${l.id}` === show) : null;
  const shown = lib ? items(lib.id) : list;
  const cont = continueCards(list);
  $('#continue').replaceChildren(...cont);
  const films = shown.filter((i) => !i.show).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  $('#films').replaceChildren(...films.map((i) => filmCard(i)));
  $('#films-count').textContent = films.length ? String(films.length) : '';
  const shows = showCards(shown);
  $('#shows').replaceChildren(...shows);
  $('#shows-count').textContent = shows.length ? String(shows.length) : '';
  $('#films-title').textContent = 'Films';
  // Hidden ones, while choosing what to hide.
  const hidden = lib && managing ? items(lib.id, { withHidden: true }).filter((i) => i.hidden) : [];
  $('#hidden').replaceChildren(...hidden.map((i) => filmCard(i, { title: i.show ? `${i.show} · ${epLabel(i)}` : i.title })));
  $('#hidden-count').textContent = hidden.length ? String(hidden.length) : '';
  renderLibraries(list);
  renderLibHead(lib);
  renderChips();
  filter();
}

// What the chips and the search leave showing.
const SECTIONS = { rooms: '#sec-rooms', continue: '#sec-continue', films: '#sec-films', shows: '#sec-shows', libraries: '#sec-libraries', hidden: '#sec-hidden', saved: '#home-saved' };
function filter() {
  const q = query.toLowerCase();
  let any = false;
  const onLib = show.startsWith('lib:');
  for (const [kind, sel] of Object.entries(SECTIONS)) {
    const sec = $(sel);
    const wanted = onLib ? ['films', 'shows', 'hidden'].includes(kind) : kind === 'hidden' ? false : show === 'all' || show === kind;
    let count = 0;
    for (const c of sec.querySelectorAll('.card, .lib-row')) {
      const hit = !q || (c.dataset.search || c.textContent.toLowerCase()).includes(q);
      c.hidden = !hit;
      if (hit) count++;
    }
    const always = (kind === 'rooms' && !q && rooms && !rooms.length)          // the "make the first one" note
      || (kind === 'libraries' && !q && (libInfo.canManage || libs.length));
    const has = kind === 'saved' ? savedHere > 0 && count > 0 : count > 0;
    sec.hidden = !wanted || !(has || always);
    if (!sec.hidden && count) any = true;
  }
  $('#no-results').hidden = !q || any;
  $('#no-results-q').textContent = query;
}

function renderChips() {
  const chips = [['all', 'All'], ['rooms', 'Rooms'], ['continue', 'Continue watching'], ['films', 'Films'], ['shows', 'Shows'], ['saved', 'Saved'], ['libraries', 'Libraries']];
  for (const l of libs) chips.push([`lib:${l.id}`, l.name, libIcon(l)]);
  const key = JSON.stringify([chips, show]);
  if (renderChips.key === key) return;
  renderChips.key = key;
  $('#chips').replaceChildren(...chips.map(([k, label, ico]) => {
    const b = el('button', 'chip' + (ico ? ' lib-chip' : ''), label);
    if (ico) { b.prepend(icon(el('span'), ico)); b.title = `The ${label} library`; }
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(show === k));
    b.onclick = () => pick(k);
    return b;
  }));
  // The libraries in the side menu too.
  $('#g-folders').replaceChildren(...(libs.length ? [el('hr'), el('div', 'g-label', 'Libraries'), ...libs.map((l) => {
    const a = el('a', 'g-item g-folder' + (show === `lib:${l.id}` ? ' on' : ''));
    a.href = '#';
    a.append(icon(el('span'), libIcon(l)), el('span', '', l.name));
    a.onclick = (e) => { e.preventDefault(); pick(`lib:${l.id}`); };
    return a;
  })] : []));
}
function pick(k) {
  if (k !== show) managing = false;
  show = k;
  renderChips.key = '';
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
    if (res.status === 401) { (embedded ? window.top : window).location.reload(); return; }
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
    // In a room's mini player, only what that room can play.
    const res = await fetch('/api/movies' + (inRoom ? `?room=${inRoom}` : ''), { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    const data = await res.json();
    hosted = data.hosted === true;
    roomLibs = inRoom ? data.roomLibraries ?? null : null;
    useRoomLibs();
    movies = data.movies || [];
    recent = data.recent || [];
    folders = data.folders || [];
    const key = JSON.stringify([movies.map((m) => [m.path, m.playable, m.job?.state, Math.floor(m.job?.pct || 0)]), recent]);
    if (key !== loadMovies.last) { loadMovies.last = key; render(); }
  } catch { /* the rooms note says it */ }
}

async function loadLibraries() {
  try {
    const res = await fetch('/api/libraries', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!res.ok) return;
    const data = await res.json();
    allLibs = data.libraries || [];
    useRoomLibs();
    libInfo = { canManage: data.canManage === true, onPC: data.onPC === true, driveKey: data.driveKey !== false, folders: data.folders || [] };
    document.body.classList.toggle('can-manage', libInfo.canManage);
    if (wantShow && loadLibraries.first !== true) {
      loadLibraries.first = true;
      if (wantShow === 'libraries' || libs.some((l) => `lib:${l.id}` === wantShow)) { pick(wantShow); return; }
    }
    if (show.startsWith('lib:') && !libs.some((l) => `lib:${l.id}` === show)) { pick('libraries'); return; }
    render();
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
      go(`/r/${room}?` + new URLSearchParams({ saved: f.key }));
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
  // Which libraries its films come from (all, unless you untick some).
  $('#new-libs-wrap').hidden = libs.length < 2 || !libInfo.canManage;
  $('#new-libs').replaceChildren(...libs.map((l) => {
    const lab = el('label', 'check');
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true, value: l.id });
    lab.append(box, el('span', '', l.name));
    return lab;
  }));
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
      body: JSON.stringify({ name: $('#new-name').value, password: $('#new-pass').value, ...newLibs() }),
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
  go(roomUrl(r.id, pending));
};

function newLibs() {
  const boxes = [...document.querySelectorAll('#new-libs input')];
  const on = boxes.filter((b) => b.checked).map((b) => b.value);
  return boxes.length && on.length && on.length < boxes.length ? { libraries: on } : {};
}

// ------------------------------------------------------------- libraries
const libIcon = (l) => (l.sources.length && l.sources.every((s) => s.type === 'drive') ? 'cloud' : 'folder');
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
function sourceLine(src) {
  if (src.type === 'drive') return `Drive: ${src.name}${src.count !== null ? ` · ${src.count} video${src.count === 1 ? '' : 's'}` : ''}`;
  return `PC: ${src.where || src.name}${src.missing ? ' (gone)' : ''}`;
}
function countFilms(list) {
  const films = list.filter((i) => !i.show).length;
  const shows = new Set(list.filter((i) => i.show).map((i) => i.show.toLowerCase())).size;
  return [films && `${films} film${films === 1 ? '' : 's'}`, shows && `${shows} show${shows === 1 ? '' : 's'}`].filter(Boolean).join(' · ') || 'Empty';
}
function renderLibraries() {
  $('#libraries').replaceChildren(...libs.map((l) => {
    const inside = items(l.id);
    const first = inside.find((i) => i.m.thumb || !i.m.drive);
    const c = card({
      href: '#',
      onclick: () => pick(`lib:${l.id}`),
      kind: 'libraries',
      search: `${l.name} ${l.sources.map((s) => s.name).join(' ')}`,
      thumb: thumb({ src: first ? first.m.thumb || `/thumb/${encodeURIComponent(first.m.path)}` : '', name: l.name, badge: countFilms(inside) }),
      mark: mark(l.name, libIcon(l)),
      title: l.name,
      sub: l.sources.length ? [l.sources.length > 1 ? `${l.sources.length} folders` : sourceLine(l.sources[0])] : ['No folders yet'],
    });
    return c;
  }));
  $('#libs-count').textContent = libs.length ? String(libs.length) : '';
  $('#new-lib').hidden = !libInfo.canManage;
  $('#libs-note').textContent = !libInfo.canManage ? 'Libraries are managed from the PC’s own devices.'
    : libs.length ? 'Each room plays from the libraries it uses: choose them in the room’s Library.' : 'Make a library from a folder on the PC or a shared Google Drive folder.';
}
function renderLibHead(lib) {
  $('#lib-head').hidden = !lib;
  document.body.classList.toggle('on-lib', Boolean(lib));
  if (!lib) return;
  $('#lib-title').textContent = lib.name;
  $('#lib-where').textContent = lib.sources.map((s) => sourceLine(s) + (s.type === 'drive' && s.at ? ` · listed ${ago(s.at)}` : '')).join('  ·  ') || 'No folders yet: press Edit to add one.';
  // On the hosted Sang, only whoever made it (or the admin) changes it.
  const mine = libInfo.canManage && lib.mine !== false;
  $('#lib-edit').hidden = !mine;
  $('#lib-refresh').hidden = !mine || !lib.sources.some((s) => s.type === 'drive');
  $('#lib-manage').hidden = !mine;
  $('#lib-manage').setAttribute('aria-pressed', String(managing));
  $('#lib-manage').classList.toggle('on', managing);
  $('#lib-manage span:last-child').textContent = managing ? 'Done hiding' : 'Hide films';
}
const currentLib = () => libs.find((l) => `lib:${l.id}` === show);

async function libPost(path, body) {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error || 'That didn’t work' };
    return data;
  } catch {
    return { error: 'Can’t reach Sang right now' };
  }
}
function libsChanged(data) {
  allLibs = data.libraries || allLibs;
  useRoomLibs();
  loadMovies.last = '';
  loadMovies().then(render);
}

// Hiding: a film (or a show's episodes) stays in the folder, but rooms don't list it.
async function hideFilms(list, hide) {
  const lib = currentLib();
  if (!lib) return;
  const names = list.map((i) => i.m.path);
  const r = await libPost(`/api/libraries/${lib.id}`, hide ? { hide: names } : { show: names });
  if (r.error) return note(r.error);
  for (const m of movies) for (const w of m.in || []) if (w.lib === lib.id && names.includes(m.path)) w.hidden = hide;
  libsChanged(r);
}
$('#lib-manage').onclick = () => { managing = !managing; render(); };
$('#lib-refresh').onclick = async () => {
  const lib = currentLib();
  if (!lib) return;
  $('#lib-refresh').disabled = true;
  const r = await libPost(`/api/libraries/${lib.id}/refresh`, {});
  $('#lib-refresh').disabled = false;
  if (r.error) return note(r.error);
  libsChanged(r);
};
$('#lib-edit').onclick = () => openLib(currentLib());
$('#new-lib').onclick = () => openLib(null);

// Making or changing a library: its name and where its films come from.
const libDlg = $('#lib-dialog');
let draft = null;                 // { id, name, sources: [{ folder } | { path } | { drive }, with label and sub] }
function openLib(lib) {
  draft = {
    id: lib?.id || null,
    sources: (lib?.sources || []).map((s) => (s.type === 'drive'
      ? { drive: s.id, label: s.name, sub: s.count !== null ? `Google Drive · ${s.count} video${s.count === 1 ? '' : 's'}` : 'Google Drive', ico: 'cloud' }
      : { folder: s.id, label: s.name, sub: s.where, ico: 'folder' })),
  };
  $('#lib-dialog-title').textContent = lib ? 'Change the library' : 'New library';
  $('#lib-name').value = lib?.name || '';
  $('#lib-delete').hidden = !lib;
  $('#lib-delete').textContent = 'Delete';
  $('#lib-delete').dataset.armed = '';
  $('#lib-save').textContent = lib ? 'Save' : 'Make the library';
  $('#add-pc').hidden = hosted;
  libStatus('');
  srcTab(lib ? null : hosted ? 'drive' : null);
  drawSources();
  libDlg.showModal();
  if (!lib) $('#lib-name').focus();
}
function libStatus(text, bad = true) {
  const s = $('#lib-status');
  s.textContent = text;
  s.className = 'status ' + (bad ? 'bad' : 'good');
  s.hidden = !text;
}
function drawSources() {
  $('#lib-sources').replaceChildren(...(draft.sources.length ? draft.sources.map((s, i) => {
    const row = el('div', 'src');
    const t = el('span', 'grow');
    t.append(el('b', '', s.label), el('small', '', s.sub || ''));
    const x = el('button', 'icon-btn');
    x.type = 'button';
    x.title = 'Take it out of the library (the films stay where they are)';
    x.setAttribute('aria-label', `Take ${s.label} out`);
    icon(x, 'close');
    x.onclick = () => { draft.sources.splice(i, 1); drawSources(); };
    row.append(icon(el('span', 'ico'), s.ico), t, x);
    return row;
  }) : [el('p', 'muted small', 'Nothing yet: add a Drive folder or a PC folder below.')]));
  // PC folders Sang knows that aren't in it yet.
  const have = new Set(draft.sources.filter((s) => s.folder !== undefined).map((s) => s.folder));
  const left = libInfo.folders.filter((f) => !have.has(f.id));
  $('#pc-pick').replaceChildren(...left.map((f) => Object.assign(document.createElement('option'), { value: f.id, textContent: `${f.name} (${f.where})` })));
  $('#pc-pick-row').hidden = !left.length;
  $('#pc-path-row').hidden = !libInfo.onPC;
  $('#pc-note').textContent = libInfo.onPC ? 'Pick a folder Sang already has, or type the full path of another on this PC.'
    : left.length ? 'New PC folders are added on the PC itself (or with its Omarchy plugin).' : 'Every PC folder Sang has is in already. New ones are added on the PC itself.';
}
function srcTab(which) {
  for (const [k, b] of [['drive', '#add-drive'], ['pc', '#add-pc']]) {
    $(b).setAttribute('aria-selected', String(which === k));
    $(b).classList.toggle('on', which === k);
    $(`#src-${k}`).hidden = which !== k;
  }
  if (which === 'drive') {
    $('#src-drive .muted').textContent = libInfo.driveKey ? 'In Drive, share the folder as “Anyone with the link”, then copy its link. Films in its folders count too.'
      : 'Drive folders need Sang’s Google Drive API key on the PC first (see the README).';
    $('#drive-link').focus();
  }
}
$('#add-drive').onclick = () => srcTab($('#src-drive').hidden ? 'drive' : null);
$('#add-pc').onclick = () => srcTab($('#src-pc').hidden ? 'pc' : null);
const addSource = (s) => { draft.sources.push(s); drawSources(); libStatus(''); };
$('#drive-add').onclick = () => {
  const v = $('#drive-link').value.trim();
  if (!/drive\.google\.com\/.*(folders\/|embeddedfolderview)/.test(v) && !/^[\w-]{20,}$/.test(v)) {
    return libStatus('That isn’t a Drive folder link: it looks like drive.google.com/drive/folders/…');
  }
  $('#drive-link').value = '';
  addSource({ drive: v, label: 'Drive folder', sub: 'Checked when you save', ico: 'cloud' });
};
$('#drive-link').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#drive-add').click(); } });
$('#pc-pick-add').onclick = () => {
  const f = libInfo.folders.find((x) => x.id === $('#pc-pick').value);
  if (f) addSource({ folder: f.id, label: f.name, sub: f.where, ico: 'folder' });
};
$('#pc-add').onclick = () => {
  const v = $('#pc-path').value.trim();
  if (!v.startsWith('/') && !v.startsWith('~')) return libStatus('Type the folder’s full path, like /home/you/Films');
  $('#pc-path').value = '';
  addSource({ path: v, label: v.split('/').filter(Boolean).pop() || v, sub: v, ico: 'folder' });
};
$('#pc-path').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#pc-add').click(); } });
$('#lib-cancel').onclick = () => libDlg.close();
$('#lib-form').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('#lib-name').value.trim();
  if (!name) return libStatus('Give the library a name');
  // A link typed but not added yet counts.
  if ($('#drive-link').value.trim()) $('#drive-add').click();
  const body = {
    name,
    sources: draft.sources.map((s) => (s.drive !== undefined ? { drive: s.drive } : s.path !== undefined ? { path: s.path } : { folder: s.folder })),
  };
  $('#lib-save').disabled = true;
  libStatus(draft.sources.some((s) => s.drive !== undefined) ? 'Looking in the Drive folders…' : 'Saving…', false);
  const before = new Set(libs.map((l) => l.id));
  const r = await libPost(draft.id ? `/api/libraries/${draft.id}` : '/api/libraries', body);
  $('#lib-save').disabled = false;
  if (r.error) return libStatus(r.error);
  libDlg.close();
  const made = (r.libraries || []).find((l) => !before.has(l.id));
  libsChanged(r);
  if (made) pick(`lib:${made.id}`);
};
$('#lib-delete').onclick = async () => {
  const b = $('#lib-delete');
  if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Press again to delete'; return; }
  const r = await libPost(`/api/libraries/${draft.id}/delete`, {});
  if (r.error) return libStatus(r.error);
  libDlg.close();
  libsChanged(r);
  pick('libraries');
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
// In the mini player, the logo stays here: it leads home, not out of the room.
if (embedded) for (const a of document.querySelectorAll('.logo')) a.addEventListener('click', (e) => { e.preventDefault(); pick('all'); });
if (gone !== null) note('That room isn’t there any more. Pick another, or make a new one.');
else if (share !== null) note('Pick the room to play the link you shared in.');
installButton($('#install'));
render();
Promise.all([loadSaved(), loadRooms(), loadMovies(), loadLibraries()]);
setInterval(() => { if (!document.hidden) loadRooms(); }, 5000);
setInterval(() => { if (!document.hidden) { loadMovies(); loadLibraries(); } }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadRooms(); loadMovies(); loadLibraries(); loadSaved(); } });
window.addEventListener('pageshow', (e) => { if (e.persisted) { loadRooms(); loadMovies(); loadLibraries(); } });   // back from a room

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
    if (me.user.admin) {
      const admNav = $('#g-admin');
      if (admNav) admNav.hidden = false;
      const adm = mountAdmin($('#admin-root'), { onToast: (msg) => note(msg) });
      adm?.load();
      admNav?.addEventListener('click', () => adm?.load());
    }
  }
}).catch(() => {});
