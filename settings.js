// Sang's day-to-day switches and library folders, owned by the person at the
// PC. They live in one JSON file ($XDG_CONFIG_HOME/sang/settings.json, or
// SANG_SETTINGS_FILE), written whole and atomically, and change only through
// the admin API (the Omarchy plugin and `bin/sang settings`), never from a
// page. Setup and secrets stay in .env (see .env.schema).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// name: [type, default, limits]
export const SCHEMA = {
  videoCalls: ['boolean', true],
  voiceChat: ['boolean', true],
  chat: ['boolean', true],
  uploads: ['boolean', true],          // "Play from this phone"
  guests: ['boolean', true],           // let people in from the internet (Funnel), with the password
  trustTailnet: ['boolean', false],    // my tailnet devices skip the password
  maxPeople: ['integer', 8, { min: 2, max: 50 }],
  callMax: ['integer', 4, { min: 2, max: 8 }],
};

export const defaults = () => ({
  ...Object.fromEntries(Object.entries(SCHEMA).map(([k, [, d]]) => [k, d])),
  folders: [],                         // [{ id, dir }]: library folders besides MOVIES_DIR
});

export function settingsFile() {
  if (process.env.SANG_SETTINGS_FILE) return path.resolve(process.env.SANG_SETTINGS_FILE);
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'sang', 'settings.json');
}

// One switch's value, checked; throws with a message a person can read.
export function checkValue(key, value) {
  const spec = SCHEMA[key];
  if (!spec) throw new Error(`There is no setting called ${key}`);
  const [type, , lim] = spec;
  if (type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`${key} is on or off (true or false)`);
    return value;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < lim.min || n > lim.max) throw new Error(`${key} is a whole number from ${lim.min} to ${lim.max}`);
  return n;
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
  };
}
