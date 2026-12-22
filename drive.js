// Google Drive links. The host puts a film on Drive once and shares it with
// "Anyone with the link"; every player then reads the original file straight
// from Google through the Drive API (files.get?alt=media, with range
// requests), so it plays at full quality and nothing goes through this PC.
// Drive's own preview player re-compresses, so it is never used.
//
// The API key is your own Google Cloud project's; restrict it to the Drive API
// and to Sang's own addresses (it sits in every viewer's browser). It is read
// from SANG_DRIVE_KEY (.env) or ~/.config/sang/drive-api-key, never from the repo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DriveError, DRIVE_PLAYABLE, DRIVE_API, lookUpDrive, listDriveFolder, driveMedia } from './sources.js';

export { parseDrive, parseDriveFolder, DriveError } from './sources.js';

export function createDrive(stateDir, { referer } = {}) {
  const keyFile = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'sang', 'drive-api-key');
  const key = () => {
    if (process.env.SANG_DRIVE_KEY) return process.env.SANG_DRIVE_KEY.trim();
    try { return fs.readFileSync(keyFile, 'utf8').trim(); } catch { return ''; }
  };

  // Names, remembered across restarts so Recently played can show them.
  const file = path.join(stateDir, 'drive.json');
  let files = {};
  try { files = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { files = {}; }
  const save = () => {
    files = Object.fromEntries(Object.entries(files).slice(-200));
    fs.mkdir(stateDir, { recursive: true }, () => fs.writeFile(file, JSON.stringify(files), () => {}));
  };

  const api = () => process.env.SANG_DRIVE_API || DRIVE_API;

  // Shared folders that libraries hold: what's in each, listed now and then
  // (on demand, and when a list is over half an hour old).
  const folderFile = path.join(stateDir, 'drive-folders.json');
  let folders = {};
  try { folders = JSON.parse(fs.readFileSync(folderFile, 'utf8')) || {}; } catch { folders = {}; }
  const saveFolders = () => fs.mkdir(stateDir, { recursive: true }, () => fs.writeFile(folderFile, JSON.stringify(folders), () => {}));
  const inFolders = new Map();          // file id -> its details, from every folder listed
  const index = () => { inFolders.clear(); for (const f of Object.values(folders)) for (const x of f.files || []) inFolders.set(x.id, x); };
  index();
  const meta = (id) => files[id] || inFolders.get(id);
  const listing = new Map();
  const STALE_MS = 30 * 60_000;

  // Lists a folder (or returns the list it has, if fresh). Throws a DriveError.
  async function listFolder(id, { force = false } = {}) {
    const had = folders[id];
    if (!force && had && Date.now() - had.at < STALE_MS) return had;
    if (listing.has(id)) return listing.get(id);
    const job = (async () => {
      const k = key();
      if (!k) throw new DriveError(`Drive folders need an API key: put it in ${keyFile}.`);
      let found;
      try {
        found = await listDriveFolder(id, k, referer(), { api: api() });
      } catch (err) {
        if (!(err instanceof DriveError) && had) return had;      // offline: keep the old list
        if (err instanceof DriveError) throw err;
        throw new DriveError('Couldn’t reach Google Drive from the PC. Check its internet connection.');
      }
      folders[id] = { ...found, at: Date.now() };
      index();
      saveFolders();
      return folders[id];
    })();
    listing.set(id, job);
    try { return await job; } finally { listing.delete(id); }
  }
  // What's known about a folder now, without asking Drive (null: never listed).
  const folder = (id) => folders[id] || null;
  const forgetFolder = (id) => { if (folders[id]) { delete folders[id]; index(); saveFolders(); } };

  // Returns the file's name, or throws a DriveError that says what to do.
  async function check(id) {
    const k = key();
    if (!k) throw new DriveError(`Drive links need an API key: put it in ${keyFile}.`);
    let found;
    try {
      found = await lookUpDrive(id, k, referer(), api());
    } catch (err) {
      if (err instanceof DriveError) throw err;
      if (meta(id)) return meta(id).name;         // offline: let the players try
      throw new DriveError('Couldn’t reach Google Drive from the PC. Check its internet connection.');
    }
    files[id] = found;
    save();
    return found.name;
  }

  const title = (id) => driveMedia(id, meta(id), '').title;
  const playable = (id) => !meta(id) || DRIVE_PLAYABLE.test(meta(id).name);
  const info = (id) => driveMedia(id, meta(id), key());

  return { check, info, title, playable, known: (id) => Boolean(meta(id)), listFolder, folder, forgetFolder, key, hasKey: () => Boolean(key()) };
}
