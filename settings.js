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

// A library: a name, where its films come from (PC folders by id, '' for the
// movies folder; shared Drive folders by Drive id), and films it hides.
export const LIBRARY_ID = /^[a-z0-9-]{1,40}$/;
const DRIVE_ID = /^[\w-]{20,}$/;
export function cleanLibrary(l) {
  if (!l || typeof l !== 'object' || !LIBRARY_ID.test(l.id)) return null;
  const name = String(l.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) return null;
  const sources = [];
  for (const s of Array.isArray(l.sources) ? l.sources : []) {
    if (typeof s?.folder === 'string' && (s.folder === '' || LIBRARY_ID.test(s.folder))) sources.push({ folder: s.folder });
    else if (typeof s?.drive === 'string' && DRIVE_ID.test(s.drive)) sources.push({ drive: s.drive });
  }
  const key = (s) => (s.drive ? `d:${s.drive}` : `f:${s.folder}`);
  const unique = sources.filter((s, i) => sources.findIndex((t) => key(t) === key(s)) === i).slice(0, 20);
  const hidden = [...new Set((Array.isArray(l.hidden) ? l.hidden : []).filter((h) => typeof h === 'string' && h.length <= 600))].slice(0, 2000);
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
