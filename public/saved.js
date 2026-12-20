// Films saved on this device (see saver.js and filmstore.js): the list on the
// home page and in a room, what each takes, deleting them, and where each was
// left off when watched on your own.
//
// A saved film plays without the server: the service worker serves every
// piece from the device, and the film's meta keeps what the page needs to
// show it (title, kind, subtitles, the room it was in).
import './filmstore.js';

const F = self.SangFilms;

export const canList = () => Boolean(self.caches && window.isSecureContext);

const tidy = (t) => t.replace(/\s*[-–]\s*[a-z0-9]+\.(is|com|org|net|in|to|xyz|cc|me|co|lol|nl|vip|site|pw)\b/gi, '').replace(/[._]+/g, ' ').trim();

// Every saved film, most recently watched first:
// { name, key, title, room, info, size, bytes, pct, whole }.
export async function savedFilms() {
  if (!canList()) return [];
  const out = [];
  for (const f of await F.list()) {
    const cache = await caches.open(f.name);
    const meta = f.meta;
    const have = meta ? await F.count(cache) : 0;
    const total = meta ? F.chunks(meta) : 1;
    const info = meta?.info || null;
    const file = decodeURIComponent(f.path.split('?')[0].split('/').pop() || '');
    out.push({
      name: f.name,
      key: f.path,
      info,
      room: info?.room || null,
      title: tidy(info?.media?.title || file.replace(/\.[^.]+$/, '') || 'A saved film'),
      size: meta?.size || 0,
      etag: meta?.etag || null,
      bytes: meta ? Math.min(have * F.CHUNK, meta.size) : 0,
      pct: Math.floor((have / total) * 100),
      // Only a film saved while this version of Sang ran knows enough to play alone.
      whole: Boolean(meta) && have >= total,
      playable: Boolean(meta) && have >= total && Boolean(info?.media),
      used: meta?.used || 0,
    });
  }
  return out.sort((a, b) => b.used - a.used);
}

export const deleteSaved = (name) => caches.delete(name);

// Is the saved copy still the file Sang has? Asks Sang (a HEAD request, which
// the service worker leaves alone) and, if the file has changed since it was
// saved (converted again, say), says so on the row. The old copy is dropped
// and the new one saved the next time the film plays in a room.
async function checkCurrent(f, meta) {
  if (!f.etag || !f.key.startsWith('/media/') || !navigator.onLine) return;
  let res;
  try { res = await fetch(f.key, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(5000) }); } catch { return; }
  const etag = res.headers.get('ETag');
  if (!res.ok || !etag || etag === f.etag) return;
  const now = Number(res.headers.get('Content-Length'));
  const note = el('span', 'warn soft', `Changed on Sang since it was saved${now ? ` (now ${sizeText(now)})` : ''}: it saves again when it next plays in a room`);
  meta.append(' · ', note);
}

// How much room films take, what's left, and whether the browser keeps them
// even when the phone runs short of space.
export async function storageInfo() {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => null) : null;
  let persisted = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false;
  if (!persisted && navigator.storage?.persist) persisted = await navigator.storage.persist().catch(() => false);
  return { usage: est?.usage || 0, free: est ? Math.max(0, est.quota - est.usage) : null, persisted };
}

// Where you were in a film you watched on your own.
const posKey = (key) => `wp-saved-pos:${key}`;
export const soloPosition = (key) => Number(localStorage.getItem(posKey(key))) || 0;
export const setSoloPosition = (key, pos) => localStorage.setItem(posKey(key), String(Math.floor(pos)));

export const sizeText = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const btn = (text, cls, onclick) => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = onclick;
  return b;
};

// The list itself, into `box`: a row per film with Play (when it's all here)
// and Delete (asks first), then what it all takes. `current`: the film the
// room is playing, marked. Resolves to how many films there are.
export async function renderSaved(box, { onPlay, current = null, onDeleted } = {}) {
  const films = await savedFilms();
  const where = matchMedia('(pointer: coarse)').matches ? 'this phone' : 'this device';
  const rows = films.map((f) => {
    const row = el('div', 'lib-row saved-row' + (f.key === current ? ' now' : ''));
    const name = el('div', 'lib-name', f.title);
    const meta = el('div', 'lib-meta');
    const act = el('div', 'lib-act');
    const bits = [];
    if (f.whole) bits.push(sizeText(f.size));
    else if (f.size) bits.push(`${f.pct}% saved · ${sizeText(f.bytes)} of ${sizeText(f.size)}`);
    const pos = soloPosition(f.key);
    if (pos > 60 && f.playable) bits.push(`left at ${Math.floor(pos / 3600) ? `${Math.floor(pos / 3600)} h ` : ''}${Math.floor(pos / 60) % 60} min`);
    if (f.whole && !f.playable) bits.push('play it once in a room to watch it here offline');
    else if (!f.whole) bits.push('the rest saves when it plays in a room');
    meta.textContent = bits.join(' · ');
    checkCurrent(f, meta);
    if (f.playable && onPlay) act.append(btn(f.key === current ? 'Playing' : '▶ Play', 'btn', () => onPlay(f)));
    const del = btn('Delete', 'btn ghost', async () => {
      if (del.dataset.sure !== '1') {
        del.dataset.sure = '1';
        del.textContent = 'Delete?';
        del.classList.add('danger');
        setTimeout(() => { del.dataset.sure = ''; del.textContent = 'Delete'; del.classList.remove('danger'); }, 3000);
        return;
      }
      await deleteSaved(f.name);
      onDeleted?.(f);
      renderSaved(box, { onPlay, current, onDeleted });
    });
    del.title = `Delete it from ${where} to free ${sizeText(f.bytes)}`;
    act.append(del);
    row.append(name, act, meta);
    return row;
  });
  const foot = el('p', 'saved-foot');
  if (films.length) {
    const st = await storageInfo();
    const used = films.reduce((n, f) => n + f.bytes, 0);
    foot.textContent = [
      `Films take ${sizeText(used)}${st.free !== null ? ` · ${sizeText(st.free)} free for Sang` : ''}.`,
      st.persisted ? `They stay on ${where} until you delete them.`
        : `The browser may clear them if ${where} runs very low on space: installing Sang keeps them safer.`,
    ].join(' ');
  } else {
    foot.textContent = `Nothing saved on ${where} yet. A film saves itself while it plays in a room, and then it plays here even with no connection.`;
  }
  box.replaceChildren(...rows, foot);
  return films.length;
}
