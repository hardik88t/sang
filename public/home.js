// The home page: every room, who's in it and what's on, and a button to make
// a new one. A room is just a link, /r/<id>; a room with a password shows a
// lock and keeps what's inside to itself until you've signed in to it.
import { installButton } from './install.js';
import { renderSaved, canList } from './saved.js';
import { dismissable } from './toast.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const share = params.get('share');            // a link sent from Android's share sheet
const gone = params.get('gone');              // came from a room that no longer exists
if (share !== null || gone !== null) history.replaceState(null, '', '/');

const LOCK = 'M18 8h-1V6A5 5 0 0 0 7 6v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0v2z';
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

function hue(text) {
  let h = 0;
  for (const c of text) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}

const roomUrl = (id) => `/r/${id}` + (share !== null ? '?' + new URLSearchParams({ share }) : '');

// "Some Show S01E02 Pilot-somesite.is" → "Some Show S01E02 Pilot".
const tidy = (t) => t.replace(/\s*[-–]\s*[a-z0-9]+\.(is|com|org|net|in|to|xyz|cc|me|co|lol|nl|vip|site|pw)\b/gi, '').replace(/[._]+/g, ' ').trim();

function describe(r) {
  if (r.locked && !r.access) return r.people ? `${r.people} ${r.people === 1 ? 'person' : 'people'} inside` : 'Nobody here';
  const who = r.names.length ? r.names.join(', ') : 'Nobody here';
  return r.watching ? `${who} · ${r.playing ? 'watching' : 'paused on'} ${tidy(r.watching)}` : who;
}

function render(rooms) {
  const list = $('#rooms');
  list.replaceChildren(...rooms.map((r) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'room-card';
    a.href = roomUrl(r.id);
    const badge = document.createElement('span');
    badge.className = 'room-badge';
    badge.style.setProperty('--av', `hsl(${hue(r.name)} 45% 38%)`);
    badge.textContent = [...r.name.trim()][0]?.toUpperCase() || '?';
    const text = document.createElement('span');
    text.className = 'room-text';
    const name = document.createElement('b');
    name.textContent = r.name;
    const sub = document.createElement('small');
    sub.textContent = describe(r);
    text.append(name, sub);
    a.append(badge, text);
    if (r.people) {
      const live = document.createElement('span');
      live.className = 'room-live';
      live.textContent = r.people;
      live.title = `${r.people} in the room`;
      a.append(live);
    }
    if (r.locked) {
      const lock = document.createElement('span');
      lock.className = 'room-lock';
      lock.title = r.access ? 'Password: you’re signed in on this device' : 'Needs the password';
      lock.innerHTML = svg(LOCK);
      a.append(lock);
    }
    li.append(a);
    return li;
  }));
  $('#rooms-empty').hidden = rooms.length > 0;
}

async function load() {
  try {
    const res = await fetch('/api/rooms', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const { rooms } = await res.json();
    load.rooms = rooms;
    // Redraw only when something changed: rebuilding the list under a finger
    // mid-tap would swallow the tap.
    const key = JSON.stringify(rooms.map(({ created, position, ...r }) => r));
    if (key !== load.last) { load.last = key; render(rooms); }
    note(share !== null ? 'Pick the room to play the link you shared in.' : gone !== null ? 'That room isn’t there any more. Pick another, or make a new one.' : '');
  } catch {
    note(savedHere ? 'Can’t reach Sang right now. Films saved here still play: they’re below.' : 'Can’t reach the watch party right now: is it on?');
  }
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
      const room = f.room || localStorage.getItem('wp-last-room') || load.rooms?.[0]?.id || 'movie-night';
      location.href = `/r/${room}?` + new URLSearchParams({ saved: f.key });
    },
    onDeleted: () => loadSaved(),
  }).catch(() => 0);
  $('#home-saved').hidden = !savedHere;
}

// A note above the rooms; put away (× or swipe), it stays away until it says something else.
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
$('#new-room').onclick = openNew;
$('#new-room-2').onclick = openNew;
$('#new-cancel').onclick = () => dlg.close();
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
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
    r = { error: 'Can’t reach the watch party right now' };
  }
  $('#new-go').disabled = false;
  if (!r.ok) {
    $('#new-status').textContent = r.error || 'That didn’t work';
    $('#new-status').hidden = false;
    return;
  }
  location.href = roomUrl(r.id);
};

// ------------------------------------------------------------------ start
if (gone !== null) note('That room isn’t there any more. Pick another, or make a new one.');
else if (share !== null) note('Pick the room to play the link you shared in.');
installButton($('#install'));
loadSaved().then(load);
setInterval(() => { if (!document.hidden) load(); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(); loadSaved(); } });
window.addEventListener('pageshow', (e) => { if (e.persisted) load(); });   // back from a room

if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});

// The hosted Sang (on Cloudflare) has accounts: say who's signed in, and let
// them sign out. Rooms there have no passwords (the link is the invite).
fetch('/api/me', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((me) => {
  if (!me?.hosted) return;
  document.body.classList.add('hosted');
  const out = $('#sign-out');
  if (me.user) {
    out.hidden = false;
    out.title = `Signed in as ${me.user.name}`;
    out.onclick = async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.reload(); };
  }
}).catch(() => {});
