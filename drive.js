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
import { DriveError, DRIVE_PLAYABLE, lookUpDrive, driveMedia } from './sources.js';

export { parseDrive, DriveError } from './sources.js';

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

  // Returns the file's name, or throws a DriveError that says what to do.
  async function check(id) {
    const k = key();
    if (!k) throw new DriveError(`Drive links need an API key: put it in ${keyFile}.`);
    let found;
    try {
      found = await lookUpDrive(id, k, referer());
    } catch (err) {
      if (err instanceof DriveError) throw err;
      if (files[id]) return files[id].name;       // offline: let the players try
      throw new DriveError('Couldn’t reach Google Drive from the PC. Check its internet connection.');
    }
    files[id] = found;
    save();
    return found.name;
  }

  const title = (id) => driveMedia(id, files[id], '').title;
  const playable = (id) => !files[id] || DRIVE_PLAYABLE.test(files[id].name);
  const info = (id) => driveMedia(id, files[id], key());

  return { check, info, title, playable, known: (id) => Boolean(files[id]) };
}
