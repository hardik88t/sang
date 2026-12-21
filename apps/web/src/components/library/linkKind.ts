// What a pasted link looks like, for the Add link sheet's hint only: the
// server checks it for real (sources.js parseMediaLink) and says what's wrong.
export type LinkKind = 'drive_folder' | 'drive_file' | 'youtube' | 'link';

const DRIVE_ID = /^[\w-]{20,}$/;

export function linkKind(text: string): LinkKind | null {
  const found = String(text ?? '').trim().match(/https?:\/\/[^\s"'<>]+/i);
  if (!found) return DRIVE_ID.test(text.trim()) ? 'drive_folder' : null;
  let u: URL;
  try {
    u = new URL(found[0].split('|')[0]!);
  } catch {
    return null;
  }
  if (/^(drive|docs)\.google\.com$/.test(u.hostname)) {
    if (/\/folders\/[\w-]+/.test(u.pathname) || u.pathname.endsWith('/embeddedfolderview')) return 'drive_folder';
    if (/\/file\/(?:u\/\d+\/)?d\/[\w-]+/.test(u.pathname) || u.searchParams.get('id')) return 'drive_file';
  }
  if (u.hostname === 'drive.usercontent.google.com' && u.searchParams.get('id')) return 'drive_file';
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  if (host === 'youtu.be' || ((host === 'youtube.com' || host === 'youtube-nocookie.com') && (u.pathname === '/watch' || /^\/(shorts|live|embed|v)\//.test(u.pathname)))) {
    return 'youtube';
  }
  return 'link';
}

export const LINK_KIND_LABEL: Record<LinkKind, string> = {
  drive_folder: 'Google Drive folder',
  drive_file: 'Google Drive video',
  youtube: 'YouTube video',
  link: 'Video link',
};
