// What a pasted link looks like, for the Add link sheet's hint only: the
// server checks it for real (sources.js parseMediaLink) and says what's wrong.
export type LinkKind = 'drive_folder' | 'drive_file' | 'youtube' | 'youtube_playlist' | 'zip' | 'link';

const DRIVE_ID = /^[\w-]{20,}$/;

function linkUrl(text: string): URL | null {
  const found = String(text ?? '').trim().match(/https?:\/\/[^\s"'<>]+/i);
  try {
    return found ? new URL(found[0].split('|')[0]!) : null;
  } catch {
    return null;
  }
}
const isYouTube = (u: URL) => /^((www|m|music)\.)?(youtube(-nocookie)?\.com|youtu\.be)$/.test(u.hostname);

export function linkKind(text: string): LinkKind | null {
  const u = linkUrl(text);
  if (!u) return DRIVE_ID.test(String(text ?? '').trim()) ? 'drive_folder' : null;
  if (/^(drive|docs)\.google\.com$/.test(u.hostname)) {
    if (/\/folders\/[\w-]+/.test(u.pathname) || u.pathname.endsWith('/embeddedfolderview')) return 'drive_folder';
    if (/\/file\/(?:u\/\d+\/)?d\/[\w-]+/.test(u.pathname) || u.searchParams.get('id')) return 'drive_file';
  }
  if (u.hostname === 'drive.usercontent.google.com' && u.searchParams.get('id')) return 'drive_file';
  if (isYouTube(u)) {
    if (u.hostname === 'youtu.be' || (u.pathname === '/watch' && u.searchParams.get('v')) || /^\/(shorts|live|embed|v)\//.test(u.pathname)) return 'youtube';
    if (u.searchParams.get('list')) return 'youtube_playlist';
  }
  return /\.zip$/i.test(u.pathname) ? 'zip' : 'link';
}

/** The playlist a video's link was opened from, as a link of its own. null when there's none, or YouTube won't share it (a Mix, Watch later). */
export function playlistInLink(text: string): string | null {
  const u = linkUrl(text);
  const id = u && isYouTube(u) ? u.searchParams.get('list') : null;
  return id && /^[\w-]{2,64}$/.test(id) && !/^(RD|WL$|LL$|HL$)/.test(id) ? `https://www.youtube.com/playlist?list=${id}` : null;
}

export const LINK_KIND_LABEL: Record<LinkKind, string> = {
  drive_folder: 'Google Drive folder',
  drive_file: 'Google Drive video',
  youtube: 'YouTube video',
  youtube_playlist: 'YouTube playlist',
  zip: 'Zip file',
  link: 'Video link',
};
