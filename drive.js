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

const ID = /^[\w-]{20,}$/;

// drive.google.com/file/d/<id>/view, open?id=<id>, uc?id=<id>, docs.google.com/file/d/<id>.
export function parseDrive(text) {
  const found = String(text ?? '').match(/https?:\/\/[^\s"'<>]+/i);
  if (!found) return null;
  let u;
  try { u = new URL(found[0]); } catch { return null; }
  if (!/^(drive|docs)\.google\.com$/.test(u.hostname) && u.hostname !== 'drive.usercontent.google.com') return null;
  const m = u.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([\w-]+)/);
  const id = m ? m[1] : u.searchParams.get('id');
  return id && ID.test(id) ? { id } : null;
}

export class DriveError extends Error {}

const PLAYABLE = /\.(mp4|m4v|webm|mov)$/i;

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

  // Ask Drive what the file is, the way a viewer's browser will (with a
  // Referer the key allows). Returns its title, or throws a DriveError that
  // says what to do.
  async function check(id) {
    const k = key();
    if (!k) throw new DriveError(`Drive links need an API key: put it in ${keyFile}.`);
    const url = `https://www.googleapis.com/drive/v3/files/${id}?fields=name,mimeType,size,md5Checksum,modifiedTime&supportsAllDrives=true&key=${encodeURIComponent(k)}`;
    let res;
    try {
      res = await fetch(url, { headers: { Referer: referer() }, signal: AbortSignal.timeout(10_000) });
    } catch {
      if (files[id]) return files[id].name;       // offline: let the players try
      throw new DriveError('Couldn’t reach Google Drive from the PC. Check its internet connection.');
    }
    const data = await res.json().catch(() => ({}));
    const reason = data?.error?.errors?.[0]?.reason || '';
    if (res.status === 404) throw new DriveError('Drive says that file doesn’t exist or isn’t shared. In Drive, share it as “Anyone with the link”.');
    if (reason === 'downloadQuotaExceeded' || reason === 'userRateLimitExceeded' || reason === 'rateLimitExceeded') {
      throw new DriveError('Google is limiting downloads of that file for now (too many today). Try again later, or upload a fresh copy.');
    }
    if (!res.ok) throw new DriveError(`Drive refused (${res.status}${reason ? `, ${reason}` : ''}).`);
    if (data.mimeType === 'application/vnd.google-apps.folder') throw new DriveError('That’s a Drive folder: share the video file inside it.');
    if (!/^video\//.test(data.mimeType || '') && !PLAYABLE.test(data.name || '')) throw new DriveError(`That file isn’t a video (${data.mimeType || 'unknown type'}).`);
    const name = String(data.name || 'Drive video');
    files[id] = { name, size: Number(data.size) || 0, type: data.mimeType, version: `drive:${data.md5Checksum || data.modifiedTime || ''}` };
    save();
    return name;
  }

  const title = (id) => (files[id]?.name || 'Drive video').replace(/\.[a-z0-9]{2,4}$/i, '');
  const playable = (id) => !files[id] || PLAYABLE.test(files[id].name);

  const info = (id) => ({
    kind: 'drive',
    title: title(id),
    // The browser fetches this itself, straight from Google.
    src: `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(key())}`,
    url: `https://drive.google.com/file/d/${id}/view`,
    // A phone saving the film needs these, and Drive's answers don't carry them.
    size: files[id]?.size || 0,
    version: files[id]?.version || `drive:${id}`,
    type: /^video\//.test(files[id]?.type || '') ? files[id].type : 'video/mp4',
    subtitleTracks: [],
    audioTracks: [],
  });

  return { check, info, title, playable, known: (id) => Boolean(files[id]) };
}
