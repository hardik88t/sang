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

export const DRIVE_PLAYABLE = /\.(mp4|m4v|webm|mov)$/i;

// Ask Drive what a file is, the way a viewer's browser will (with a Referer
// the key allows). Returns { name, size, type, version }, or throws a
// DriveError that says what to do. A network failure is thrown as is.
export async function lookUpDrive(id, key, referer) {
  const url = `https://www.googleapis.com/drive/v3/files/${id}?fields=name,mimeType,size,md5Checksum,modifiedTime&supportsAllDrives=true&key=${encodeURIComponent(key)}`;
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
