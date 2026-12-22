// Which film a pasted link means: a Google Drive file or a YouTube video.
// Pure functions, shared by the Node server and the hosted Worker.

const DRIVE_ID = /^[\w-]{20,}$/;

// drive.google.com/file/d/<id>/view, open?id=<id>, uc?id=<id>, docs.google.com/file/d/<id>.
export function parseDrive(text) {
  const found = String(text ?? '').match(/https?:\/\/[^\s"'<>]+/i);
  if (!found) return null;
  let u;
  try { u = new URL(found[0]); } catch { return null; }
  if (!/^(drive|docs)\.google\.com$/.test(u.hostname) && u.hostname !== 'drive.usercontent.google.com') return null;
  const m = u.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([\w-]+)/);
  const id = m ? m[1] : u.searchParams.get('id');
  return id && DRIVE_ID.test(id) ? { id } : null;
}

// drive.google.com/drive/folders/<id> (with u/0/, ?usp=…, resourcekey…), or
// embeddedfolderview?id=<id>. Returns { id } or null.
export function parseDriveFolder(text) {
  const found = String(text ?? '').match(/https?:\/\/[^\s"'<>]+/i);
  if (!found) return null;
  let u;
  try { u = new URL(found[0]); } catch { return null; }
  if (!/^(drive|docs)\.google\.com$/.test(u.hostname)) return null;
  const m = u.pathname.match(/\/folders\/([\w-]+)/);
  const id = m ? m[1] : u.pathname.endsWith('/embeddedfolderview') ? u.searchParams.get('id') : null;
  return id && DRIVE_ID.test(id) ? { id } : null;
}

const YT_ID = /^[\w-]{11}$/;

// watch?v=, youtu.be/, shorts/, live/, embed/, music.youtube.com, with or
// without a start time (t=90, t=1m30s, start=90). Returns { id, start } or null.
export function parseYouTube(text) {
  const found = String(text ?? '').match(/https?:\/\/[^\s"'<>]+/i);
  if (!found) return null;
  let u;
  try { u = new URL(found[0]); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const m = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([\w-]{11})/);
    id = m ? m[1] : u.pathname === '/watch' ? u.searchParams.get('v') : null;
  }
  if (!id || !YT_ID.test(id)) return null;
  return { id, start: toSeconds(u.searchParams.get('t') || u.searchParams.get('start') || (u.hash.match(/t=([^&]+)/) || [])[1]) };
}

function toSeconds(t) {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Number(t);
  const m = String(t).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0) : 0;
}

export class DriveError extends Error {}
export class YouTubeError extends Error {}

// What a pasted link is, as a media item a library can hold:
//   { kind: 'drive_folder' | 'drive_file' | 'youtube' | 'link', ref }
// ref is the folder id, file id, video id or the link itself. null when it
// isn't a web link at all.
export function parseMediaLink(text) {
  const raw = String(text ?? '').trim();
  const folder = parseDriveFolder(raw);
  if (folder) return { kind: 'drive_folder', ref: folder.id };
  const file = parseDrive(raw);
  if (file) return { kind: 'drive_file', ref: file.id };
  const yt = parseYouTube(raw);
  if (yt) return { kind: 'youtube', ref: yt.id };
  const found = raw.match(/https?:\/\/[^\s"'<>]+/i);
  if (!found) return null;
  try { new URL(found[0].split('|')[0]); } catch { return null; }
  return { kind: 'link', ref: found[0].slice(0, 2000) };
}

// The link that plays a film known by its key: drive:<id>, yt:<id> or url:<link>.
// null for anything else (one of the PC's own files).
export function linkOfKey(key) {
  const [, site, ref] = /^(drive|yt|url):(.+)$/s.exec(String(key ?? '')) || [];
  if (site === 'drive') return `https://drive.google.com/file/d/${ref}/view`;
  if (site === 'yt') return `https://www.youtube.com/watch?v=${ref}`;
  return site ? ref : null;
}

// A name for a plain video link: its file name, else its site.
export function linkTitle(url) {
  try {
    const u = new URL(String(url).split('|')[0]);
    let last = u.pathname.split('/').filter(Boolean).pop() || '';
    try { last = decodeURIComponent(last); } catch { /* keep as is */ }
    const name = last.replace(/\.(m3u8?|mp4|mkv|webm|m4v|mov|ts)$/i, '').replace(/[._]+/g, ' ').trim();
    return (name && !/^(index|master|playlist|video|stream)$/i.test(name) ? name : u.host).slice(0, 120);
  } catch {
    return 'Video link';
  }
}

export const MEDIA_KINDS = ['drive_folder', 'drive_file', 'youtube', 'link'];

export const DRIVE_PLAYABLE = /\.(mp4|m4v|webm|mov)$/i;
export const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_FOLDER = 'application/vnd.google-apps.folder';
const DRIVE_VIDEO_NAME = /\.(mp4|m4v|webm|mov|mkv|avi|ogv)$/i;

// What's in a Drive folder shared as "Anyone with the link": its videos, and
// those in its folders (three deep), as { id, name, rel, size, type, version,
// duration }. rel is the path inside the folder ("Show/Season 1/Ep 1.mp4").
// Throws a DriveError that says what to do; a network failure is thrown as is.
export async function listDriveFolder(id, key, referer, { api = DRIVE_API, maxFiles = 3000, depth = 3 } = {}) {
  const get = async (url) => {
    const res = await fetch(url, { headers: { Referer: referer }, signal: AbortSignal.timeout(15_000) });
    const data = await res.json().catch(() => ({}));
    const reason = data?.error?.errors?.[0]?.reason || '';
    if (res.status === 404) throw new DriveError('Drive says that folder doesn’t exist or isn’t shared. In Drive, share it as “Anyone with the link”.');
    if (res.status === 403 && (data?.error?.status === 'PERMISSION_DENIED' || /referer|blocked/i.test(JSON.stringify(data)))) {
      throw new DriveError('The Drive API key refused: it may not allow this address yet (add it to the key’s websites in Google Cloud).');
    }
    if (!res.ok) throw new DriveError(`Drive refused (${res.status}${reason ? `, ${reason}` : ''}).`);
    return data;
  };
  const k = encodeURIComponent(key);
  const top = await get(`${api}/files/${id}?fields=name,mimeType&supportsAllDrives=true&key=${k}`);
  if (top.mimeType !== DRIVE_FOLDER) throw new DriveError('That’s a file, not a folder: play it as a link instead.');
  const files = [];
  let truncated = false;
  async function walk(folder, prefix, left) {
    let token = '';
    do {
      const q = encodeURIComponent(`'${folder}' in parents and trashed = false`);
      const fields = encodeURIComponent('nextPageToken,files(id,name,mimeType,size,md5Checksum,modifiedTime,videoMediaMetadata(durationMillis))');
      const page = await get(`${api}/files?q=${q}&fields=${fields}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${k}${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`);
      const subs = [];
      for (const f of page.files || []) {
        if (typeof f.id !== 'string' || !DRIVE_ID.test(f.id)) continue;
        const name = String(f.name || '').replace(/[\u0000-\u001f/]/g, ' ').trim().slice(0, 200);
        if (!name) continue;
        if (f.mimeType === DRIVE_FOLDER) { subs.push([f.id, name]); continue; }
        if (!/^video\//.test(f.mimeType || '') && !DRIVE_VIDEO_NAME.test(name)) continue;
        if (files.length >= maxFiles) { truncated = true; return; }
        files.push({
          id: f.id,
          name,
          rel: prefix + name,
          size: Number(f.size) || 0,
          type: f.mimeType || '',
          version: `drive:${f.md5Checksum || f.modifiedTime || ''}`,
          duration: Number(f.videoMediaMetadata?.durationMillis) / 1000 || 0,
        });
      }
      if (left > 0) for (const [sub, name] of subs) await walk(sub, `${prefix}${name}/`, left - 1);
      token = page.nextPageToken || '';
    } while (token && !truncated);
  }
  await walk(id, '', depth);
  return { name: String(top.name || 'Drive folder').slice(0, 120), files, truncated };
}

// A Drive file's picture: Drive makes one for every video it can play.
export const driveThumb = (id) => `https://drive.google.com/thumbnail?id=${id}&sz=w480`;

// Ask Drive what a file is, the way a viewer's browser will (with a Referer
// the key allows). Returns { name, size, type, version }, or throws a
// DriveError that says what to do. A network failure is thrown as is.
export async function lookUpDrive(id, key, referer, api = DRIVE_API) {
  const url = `${api}/files/${id}?fields=name,mimeType,size,md5Checksum,modifiedTime&supportsAllDrives=true&key=${encodeURIComponent(key)}`;
  const res = await fetch(url, { headers: { Referer: referer }, signal: AbortSignal.timeout(10_000) });
  const data = await res.json().catch(() => ({}));
  const reason = data?.error?.errors?.[0]?.reason || '';
  if (res.status === 404) throw new DriveError('Drive says that file doesn’t exist or isn’t shared. In Drive, share it as “Anyone with the link”.');
  if (reason === 'downloadQuotaExceeded' || reason === 'userRateLimitExceeded' || reason === 'rateLimitExceeded') {
    throw new DriveError('Google is limiting downloads of that file for now (too many today). Try again later, or upload a fresh copy.');
  }
  if (!res.ok) throw new DriveError(`Drive refused (${res.status}${reason ? `, ${reason}` : ''}).`);
  if (data.mimeType === 'application/vnd.google-apps.folder') throw new DriveError('That’s a Drive folder: share the video file inside it.');
  if (!/^video\//.test(data.mimeType || '') && !DRIVE_PLAYABLE.test(data.name || '')) throw new DriveError(`That file isn’t a video (${data.mimeType || 'unknown type'}).`);
  return { name: String(data.name || 'Drive video'), size: Number(data.size) || 0, type: data.mimeType, version: `drive:${data.md5Checksum || data.modifiedTime || ''}` };
}

// What players load for a Drive file: the browser fetches it itself, straight from Google.
export function driveMedia(id, file, key) {
  return {
    kind: 'drive',
    title: (file?.name || 'Drive video').replace(/\.[a-z0-9]{2,4}$/i, ''),
    src: `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(key)}`,
    url: `https://drive.google.com/file/d/${id}/view`,
    // A phone saving the film needs these, and Drive's answers don't carry them.
    size: file?.size || 0,
    version: file?.version || `drive:${id}`,
    type: /^video\//.test(file?.type || '') ? file.type : 'video/mp4',
    // Not an MP4 or WebM (an MKV, say): each device checks whether it plays
    // it as it is, and otherwise makes an MP4 of it first (public/prepare.js).
    prepare: Boolean(file?.name) && !DRIVE_PLAYABLE.test(file.name),
    subtitleTracks: [],
    audioTracks: [],
  };
}

// YouTube's oEmbed answers 401 when the owner turned off embedding, and
// 404/400 for a private, removed or made-up video. Returns the title; a
// network failure is thrown as is.
export async function lookUpYouTube(id) {
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: AbortSignal.timeout(10_000) });
  if (res.status === 401 || res.status === 403) throw new YouTubeError('That YouTube video can’t be played here: its owner doesn’t allow it on other sites.');
  if (!res.ok) throw new YouTubeError('That YouTube video isn’t available: it may be private or removed.');
  const data = await res.json().catch(() => ({}));
  return String(data.title || 'YouTube video').slice(0, 200);
}

export const youTubeMedia = (id, title) => ({
  kind: 'youtube',
  videoId: id,
  title: title || 'YouTube video',
  url: `https://www.youtube.com/watch?v=${id}`,
  thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
});
