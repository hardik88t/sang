// Shared audio upload and video-key encoding helpers.
// Pure ES module (zero Node-only APIs) used by both worker/ and server.js.

export const AUDIO_FORMATS = {
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
};

export const MAX_HOSTED_AUDIO_BYTES = 100 * 1024 * 1024;
export const MAX_PC_AUDIO_BYTES = 250 * 1024 * 1024;
export const MAX_AUDIO_TRACKS = 20;
export const AUDIO_TRACK_ID = /^[a-f0-9]{16,32}$/;

const MAX_KEY_BYTES = 2100;

export function cleanAudioLabel(label, filename = '') {
  const clean = String(label ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  if (clean) return clean;
  const base = String(filename ?? '')
    .split(/[\\/]/)
    .pop() || '';
  const withoutExt = base.replace(/\.[^.]+$/, '');
  const derived = withoutExt
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return derived || 'Audio track';
}

export function resolveAudioFormat(filename = '', contentType = '') {
  const base = String(filename ?? '').split(/[\\/]/).pop() || '';
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot).toLowerCase() : '';
  const canonical = Object.hasOwn(AUDIO_FORMATS, ext) ? AUDIO_FORMATS[ext] : null;
  if (!canonical) return null;
  const mime = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  if (!mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream' || mime.startsWith('audio/')) {
    return { ext, contentType: canonical };
  }
  if (ext === '.m4a' && mime === 'video/mp4') {
    return { ext, contentType: canonical };
  }
  if ((ext === '.ogg' || ext === '.opus') && (mime === 'video/ogg' || mime === 'application/ogg')) {
    return { ext, contentType: canonical };
  }
  return null;
}

export function looksUnsafeAudio(bytes) {
  if (!bytes || !bytes.length) return false;
  const slice = bytes.subarray ? bytes.subarray(0, 512) : bytes.slice(0, 512);
  let text = '';
  for (let i = 0; i < slice.length; i++) text += String.fromCharCode(slice[i]);
  return /^<(!doctype|html|head|body|script|svg|\?xml)/i.test(text.trimStart());
}

export function encodeVideoKey(key) {
  const bytes = new TextEncoder().encode(String(key ?? ''));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return `k~${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export function decodeVideoKey(param) {
  if (typeof param !== 'string' || !param.startsWith('k~')) return null;
  const b64url = param.slice(2);
  if (!b64url || !/^[A-Za-z0-9_-]+$/.test(b64url)) return null;
  const pad = b64url.length % 4;
  if (pad === 1) return null;
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + (pad ? '='.repeat(4 - pad) : '');
  let bin;
  try { bin = atob(b64); } catch { return null; }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (bytes.length === 0 || bytes.length > MAX_KEY_BYTES) return null;
  let decoded;
  try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
  if (!decoded || decoded.includes('\0')) return null;
  return decoded;
}
