// Sang's day-to-day switches and library folders, owned by the person at the
// PC. They live in one JSON file ($XDG_CONFIG_HOME/sang/settings.json, or
// SANG_SETTINGS_FILE), written whole and atomically, and change only through
// the admin API (the Omarchy plugin and `bin/sang settings`), never from a
// page. Setup and secrets stay in .env (see .env.schema).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { SCHEMA, checkValue } from './switches.js';

export { SCHEMA, checkValue };

export const defaults = () => ({
  ...Object.fromEntries(Object.entries(SCHEMA).map(([k, [, d]]) => [k, d])),
  folders: [],                         // [{ id, dir }]: library folders besides MOVIES_DIR
  libraries: null,                     // [{ id, name, sources, hidden }]; null until made from the folders
});

export function settingsFile() {
  if (process.env.SANG_SETTINGS_FILE) return path.resolve(process.env.SANG_SETTINGS_FILE);
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'sang', 'settings.json');
}

// A library: a name, the items in it, in order, and films it hides. An item
// is a source (a PC folder by id, '' for the movies folder; a shared Drive
// folder or a YouTube playlist by its id there) or one video (a film in a PC
// folder by its name, a Drive video, a YouTube video, or a plain video link).
// A library whose only item is a source shows what that source holds and can't
// be added to; any other is someone's own list of videos.
export const LIBRARY_ID = /^[a-z0-9-]{1,40}$/;
const DRIVE_ID = /^[\w-]{20,}$/;
const YT_ID = /^[\w-]{11}$/;
const YT_LIST = /^[\w-]{2,64}$/;
export const MAX_ITEMS = 500;
const title = (t) => String(t ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
export const sourceKey = (s) => (s.folder !== undefined ? `folder:${s.folder}` : s.drive ? `drive:${s.drive}` : s.ytList ? `ytlist:${s.ytList}` : s.film ? `film:${s.film}` : s.driveFile ? `file:${s.driveFile}` : s.yt ? `yt:${s.yt}` : `url:${s.url}`);
export const isFolderSource = (s) => s.folder !== undefined || Boolean(s.drive || s.ytList);
export const followed = (l) => (l.sources.length === 1 && isFolderSource(l.sources[0]) ? l.sources[0] : null);
export function cleanSource(s) {
  if (typeof s?.folder === 'string' && (s.folder === '' || LIBRARY_ID.test(s.folder))) return { folder: s.folder };
  if (typeof s?.drive === 'string' && DRIVE_ID.test(s.drive)) return { drive: s.drive };
  if (typeof s?.ytList === 'string' && YT_LIST.test(s.ytList)) return { ytList: s.ytList };
  if (typeof s?.film === 'string' && s.film && s.film.length <= 1000 && !/[\u0000-\u001f]/.test(s.film)) return { film: s.film, title: title(s.title) || 'Film' };
  if (typeof s?.driveFile === 'string' && DRIVE_ID.test(s.driveFile)) return { driveFile: s.driveFile, title: title(s.title) || 'Drive video' };
  if (typeof s?.yt === 'string' && YT_ID.test(s.yt)) return { yt: s.yt, title: title(s.title) || 'YouTube video' };
  if (typeof s?.url === 'string' && /^https?:\/\//i.test(s.url) && s.url.length <= 2000 && !/[\r\n]/.test(s.url)) return { url: s.url, title: title(s.title) || 'Video link' };
  return null;
}
export function cleanLibrary(l) {
  if (!l || typeof l !== 'object' || !LIBRARY_ID.test(l.id)) return null;
  const name = String(l.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) return null;
  const sources = (Array.isArray(l.sources) ? l.sources : []).map(cleanSource).filter(Boolean);
  const unique = sources.filter((s, i) => sources.findIndex((t) => sourceKey(t) === sourceKey(s)) === i).slice(0, MAX_ITEMS);
  const hidden = [...new Set((Array.isArray(l.hidden) ? l.hidden : []).filter((h) => typeof h === 'string' && h.length <= 2100))].slice(0, 2000);
  return { id: l.id, name, sources: unique, hidden };
}

const validFolder = (f) => f && /^[a-z0-9-]{1,40}$/.test(f.id) && f.id !== 'sang' && typeof f.dir === 'string' && path.isAbsolute(f.dir);

export function createSettings({ file = settingsFile(), migrateFolders = null } = {}) {
  let current = defaults();
  let fresh = true;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    fresh = false;
    for (const key of Object.keys(SCHEMA)) {
      if (key in saved) { try { current[key] = checkValue(key, saved[key]); } catch { /* keep the default */ } }
    }
    if (Array.isArray(saved.folders)) current.folders = saved.folders.filter(validFolder).map(({ id, dir }) => ({ id, dir }));
    if (Array.isArray(saved.libraries)) current.libraries = saved.libraries.map(cleanLibrary).filter(Boolean);
  } catch { /* first run: defaults */ }
  // Folders added before the settings file existed.
  if (fresh && migrateFolders) {
    try { current.folders = JSON.parse(fs.readFileSync(migrateFolders, 'utf8')).filter(validFolder).map(({ id, dir }) => ({ id, dir })); } catch {}
  }

  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(current, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  if (fresh && current.folders.length) save();

  return {
    file,
    get: () => structuredClone(current),
    // Change some switches at once; nothing changes if one is wrong.
    patch(changes) {
      if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new Error('Expected an object of settings');
      const next = { ...current };
      for (const [k, v] of Object.entries(changes)) next[k] = checkValue(k, v);
      current = next;
      save();
      return structuredClone(current);
    },
    setFolders(list) {
      current = { ...current, folders: list.map(({ id, dir }) => ({ id, dir })) };
      save();
    },
    setLibraries(list) {
      current = { ...current, libraries: list.map(cleanLibrary).filter(Boolean) };
      save();
      return structuredClone(current.libraries);
    },
  };
}
