export interface ParsedMedia {
  title: string;
  show: string | null;
  season: number | null;
  episode: number | null;
}

const EP_RE = /^(.*?)[ ._-]+S(\d{1,2})E(\d{1,3})\b/i;
const ALT_EP_RE = /^(.*?)[ ._-]+(\d{1,2})x(\d{1,3})\b/i;

export function tidyTitle(raw: string): string {
  return String(raw || '')
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .replace(/[._]+(?!\s)/g, ' ')          // a dot before a space was typed: “Mr. Nobody”
    .replace(/\s*\b(2160p|1080p|720p|480p|x264|x265|hevc|h\.?264|h\.?265|web-?dl|webrip|bluray|brrip|aac|ac3|dts|10bit|hdr)\b.*/i, '')
    .replace(/\s+/g, ' ')
    .trim() || raw;
}

export function parseItem(name: string, rel?: string): ParsedMedia {
  const base = tidyTitle(name);
  const m = EP_RE.exec(base) || ALT_EP_RE.exec(base);
  if (m && m[1] && m[2] && m[3]) {
    return {
      title: base,
      show: m[1].trim(),
      season: Number(m[2]),
      episode: Number(m[3]),
    };
  }
  if (rel && rel.includes('/')) {
    const parts = rel.split('/');
    if (parts.length >= 2) {
      const m2 = /\bS(\d{1,2})E(\d{1,3})\b/i.exec(name);
      if (m2 && m2[1] && m2[2]) {
        return {
          title: base,
          show: tidyTitle(parts[parts.length - 2] || base),
          season: Number(m2[1]),
          episode: Number(m2[2]),
        };
      }
    }
  }
  return { title: base, show: null, season: null, episode: null };
}

export function epLabel(season: number | null, episode: number | null): string {
  if (season == null || episode == null) return '';
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
}

export function formatClock(seconds: number | null | undefined): string {
  if (!Number.isFinite(seconds) || seconds == null || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function nameHue(name: string): number {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)!) % 360;
  return h;
}

export const ROOM_NAME_SUGGESTIONS = [
  'Midnight Popcorn',
  'Cozy Sofa',
  'Starlight Cinema',
  'Friday Flicks',
  'Velvet Screen',
  'Late Night Reel',
  'Rooftop Cinema',
  'Silver Screen',
  'Golden Hour Watch',
  'Cloud Nine Theater',
  'Sunset Screening',
  'Blanket Fort',
  'Backrow Club',
  'Popcorn Palace',
  'Moonlit Matinee',
  'Weekend Binge',
] as const;

export function suggestRoomName(exclude?: string): string {
  const pool = exclude
    ? ROOM_NAME_SUGGESTIONS.filter((n) => n !== exclude)
    : [...ROOM_NAME_SUGGESTIONS];
  return pool[Math.floor(Math.random() * pool.length)] || 'Midnight Popcorn';
}

const MAX_VIDEO_KEY_BYTES = 2100;

export function encodeVideoKey(key: string): string {
  const bytes = new TextEncoder().encode(String(key ?? ''));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return `k~${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export function decodeVideoKey(param: string): string | null {
  if (typeof param !== 'string' || !param.startsWith('k~')) return null;
  const b64url = param.slice(2);
  if (!b64url || !/^[A-Za-z0-9_-]+$/.test(b64url)) return null;
  const pad = b64url.length % 4;
  if (pad === 1) return null;
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + (pad ? '='.repeat(4 - pad) : '');
  let bin: string;
  try { bin = atob(b64); } catch { return null; }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (bytes.length === 0 || bytes.length > MAX_VIDEO_KEY_BYTES) return null;
  let decoded: string;
  try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
  if (!decoded || decoded.includes('\0')) return null;
  return decoded;
}
