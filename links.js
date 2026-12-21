// Video links shared into the watch party (for example from CloudStream).
//
// The browser can't add a Referer or other headers to <video> requests, and
// many hosts refuse requests from other sites. So every shared link is played
// through this server: it fetches the video with the headers the link needs
// and passes the bytes on, range requests included. HLS playlists (.m3u8) are
// rewritten so their segments, keys and sub-playlists also come through here.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { Readable } from 'node:stream';

const DEFAULT_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const KEEP = 30;                         // links remembered (newest kept)
const MAX_HOSTS = 32;                    // cap hosts per link
const MAX_REDIRECTS = 5;
const PROBE_TIMEOUT = 15_000;
const MAX_PLAYLIST = 2 * 1024 * 1024;    // bytes of an HLS playlist read, at most

const links = new Map();                 // id -> { id, url, title, headers, kind, hosts:Set }

// Headers a person may set for a link. Anything else is ignored.
const ALLOWED = new Map(['referer', 'origin', 'user-agent', 'cookie', 'authorization', 'x-requested-with']
  .map((h) => [h, h.replace(/(^|-)\w/g, (c) => c.toUpperCase())]));

const SAFE_MEDIA_TYPE = /^(?:video|audio)\/[a-z0-9.+-]+$/i;
const PROXY_SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': 'sandbox',
  'Cache-Control': 'no-store',
};

export class LinkError extends Error {}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

function isPrivateIp(ip) {
  const raw = String(ip || '').toLowerCase();
  if (raw.startsWith('::ffff:')) return isPrivateIp(raw.slice(7));
  if (net.isIPv4(raw)) {
    const [a, b] = raw.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;   // CGNAT / Tailscale
    if (a === 169 && b === 254) return true;             // Link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;    // RFC1918
    if (a === 192 && b === 168) return true;             // RFC1918
    if (a >= 224) return true;                           // Multicast / reserved
    return false;
  }
  if (net.isIPv6(raw)) {
    if (raw === '::' || raw === '::1') return true;
    if (/^(fc|fd|fe[89ab]|ff)/.test(raw)) return true;   // ULA / link-local / multicast
    return false;
  }
  return true;
}

async function assertSafeTarget(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch { throw new LinkError('That link isn\'t a valid web address.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new LinkError('Only http:// and https:// links are allowed.');
  }
  if (process.env.SANG_ALLOW_LOCAL_LINKS === '1') return u;
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new LinkError('Private or local network addresses can’t be proxied.');
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new LinkError('Private or local network addresses can’t be proxied.');
    return u;
  }
  let addrs;
  try {
    addrs = await dns.lookup(host, { all: true });
  } catch {
    throw new LinkError('Couldn\'t resolve that video host.');
  }
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new LinkError('Private or local network addresses can’t be proxied.');
  }
  return u;
}

async function safeFetch(rawUrl, opts) {
  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertSafeTarget(current);
    const res = await fetch(current, { ...opts, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      res.body?.cancel().catch(() => {});
      current = new URL(res.headers.get('location'), current).href;
      continue;
    }
    return { res, finalUrl: current };
  }
  throw new LinkError('Too many redirects from that video host.');
}

function addHost(link, rawUrl) {
  try {
    const h = new URL(rawUrl).host;
    if (h && link.hosts.size < MAX_HOSTS) link.hosts.add(h);
  } catch { /* ignore */ }
}

// "https://host/v.m3u8|Referer=https://site/&User-Agent=Foo" (Kodi style) is
// accepted too, as some apps copy links that way.
export function parseLink(raw, headerText = '') {
  const text = String(raw ?? '').trim();
  const found = text.match(/https?:\/\/[^\s"'<>]+/i);
  if (!found) throw new LinkError('That doesn\'t contain a web link (http:// or https://).');
  let url = found[0];
  const headers = {};
  const pipe = url.indexOf('|');
  if (pipe !== -1) {
    for (const part of url.slice(pipe + 1).split('&')) {
      const eq = part.indexOf('=');
      if (eq > 0) addHeader(headers, safeDecode(part.slice(0, eq)), safeDecode(part.slice(eq + 1)));
    }
    url = url.slice(0, pipe);
  }
  for (const line of String(headerText ?? '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) addHeader(headers, line.slice(0, i), line.slice(i + 1));
  }
  let parsed;
  try { parsed = new URL(url); } catch { throw new LinkError('That link isn\'t a valid web address.'); }
  return { url: parsed.href, headers };
}

function addHeader(headers, name, value) {
  const key = ALLOWED.get(name.trim().toLowerCase());
  const v = value.trim();
  if (key && v && !/[\r\n]/.test(v)) headers[key] = v;
}

function upstreamHeaders(link, extra = {}) {
  return { 'User-Agent': DEFAULT_UA, Accept: '*/*', ...link.headers, ...extra };
}

const isPlaylist = (type, url, firstBytes) =>
  /mpegurl/i.test(type || '') || /\.m3u8?(\?|$)/i.test(url) || /^\s*#EXTM3U/.test(firstBytes || '');

// Fetch the start of a link to learn what it is, and to fail early (with a
// useful message) on expired or blocked links.
export async function addLink({ url, title, headers }) {
  const link = { id: crypto.randomBytes(6).toString('base64url'), url, headers, title: '', kind: 'file', hosts: new Set([new URL(url).host]) };
  let res, finalUrl;
  try {
    ({ res, finalUrl } = await safeFetch(url, {
      headers: upstreamHeaders(link, { Range: 'bytes=0-4095' }),
      signal: AbortSignal.timeout(PROBE_TIMEOUT),
    }));
  } catch (err) {
    if (err instanceof LinkError) throw err;
    throw new LinkError(`Couldn't reach that link (${err.cause?.code || err.name}).`);
  }
  if (res.status === 401 || res.status === 403) {
    throw new LinkError(`The video host refused (HTTP ${res.status}). The link may have expired, or it needs a Referer header: add one under "Headers" and try again.`);
  }
  if (res.status === 404 || res.status === 410) throw new LinkError(`The video isn't there any more (HTTP ${res.status}). The link has probably expired: get a fresh one.`);
  if (!res.ok) throw new LinkError(`The video host answered HTTP ${res.status}.`);

  const type = res.headers.get('content-type') || '';
  const reader = res.body.getReader();
  const { value } = await reader.read();
  reader.cancel().catch(() => {});
  const head = value ? Buffer.from(value).subarray(0, 512).toString('latin1') : '';
  addHost(link, finalUrl);

  if (isPlaylist(type, finalUrl, head)) link.kind = 'hls';
  else if (/^\s*</.test(head) || /text\/html/i.test(type)) {
    throw new LinkError('That link opens a web page, not a video. In CloudStream, share or copy the video link itself (long-press the episode, then copy link).');
  } else if (/\.mpd(\?|$)/i.test(finalUrl) || /dash\+xml/i.test(type)) {
    throw new LinkError('That is a DASH (.mpd) stream, which this player doesn\'t support yet. Pick another source in CloudStream.');
  }

  link.title = (title || '').trim().slice(0, 120) || guessTitle(url);
  links.set(link.id, link);
  while (links.size > KEEP) links.delete(links.keys().next().value);
  return link;
}

function guessTitle(url) {
  const last = safeDecode(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
  const name = last.replace(/\.(m3u8?|mp4|mkv|webm|m4v|ts)$/i, '').replace(/[._]+/g, ' ').trim();
  return name && !/^(index|master|playlist|video|stream)$/i.test(name) ? name : new URL(url).host;
}

export const getLink = (id) => links.get(id);

export function linkInfo(link) {
  return { title: link.title, kind: link.kind, src: `/link/${link.id}/main` };
}

const proxied = (link, abs) => {
  addHost(link, abs);
  return `/link/${link.id}/r?u=${encodeURIComponent(abs)}`;
};

// Point every URL in an HLS playlist back at this server. A line whose
// address can't be read is left out.
function rewritePlaylist(link, text, base) {
  const abs = (u) => { try { return new URL(u, base).href; } catch { return null; } };
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) { out.push(line); continue; }
    if (t.startsWith('#')) {
      let bad = false;
      const tag = line.replace(/URI="([^"]+)"/g, (all, u) => {
        const a = abs(u);
        if (!a) { bad = true; return all; }
        return `URI="${proxied(link, a)}"`;
      });
      if (!bad) out.push(tag);
      continue;
    }
    const a = abs(t);
    if (a) out.push(proxied(link, a));
  }
  return out.join('\n');
}

class TooBig extends Error {}

// A response body as text, but no more than `limit` bytes of it.
async function readText(body, limit) {
  if (!body) return '';
  const reader = body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new TooBig();
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).toString('utf8');
}

// GET /link/<id>/main  or  /link/<id>/r?u=<absolute url>
export async function serveLink(req, res, url) {
  const m = /^\/link\/([\w-]+)\/(main|r)$/.exec(url.pathname);
  const link = m && links.get(m[1]);
  if (!link) { res.writeHead(404); return res.end('Unknown link'); }

  let target = link.url;
  if (m[2] === 'r') {
    try { target = new URL(url.searchParams.get('u')).href; } catch { res.writeHead(400); return res.end(); }
    // Only hosts this link has led to: the proxy isn't a way to fetch anything.
    if (!/^https?:$/.test(new URL(target).protocol) || !link.hosts.has(new URL(target).host)) {
      res.writeHead(403, PROXY_SEC_HEADERS); return res.end('Not part of this video');
    }
  }

  const ac = new AbortController();
  res.on('close', () => ac.abort());
  const extra = req.headers.range ? { Range: req.headers.range } : {};
  let up, finalUrl;
  try {
    ({ res: up, finalUrl } = await safeFetch(target, { headers: upstreamHeaders(link, extra), signal: ac.signal }));
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(err instanceof LinkError ? 403 : 502, PROXY_SEC_HEADERS);
      res.end(err instanceof LinkError ? err.message : 'Video host unreachable');
    }
    return;
  }
  addHost(link, finalUrl);

  const type = up.headers.get('content-type') || '';
  if (up.ok && (link.kind === 'hls' && (m[2] === 'main' || isPlaylist(type, finalUrl)))) {
    // The viewer may go away mid-read (the fetch is then aborted), and a
    // playlist can be anything: never let either take the server down.
    try {
      const text = await readText(up.body, MAX_PLAYLIST);
      if (res.destroyed) return;
      if (/^\s*#EXTM3U/.test(text)) {
        const body = rewritePlaylist(link, text, finalUrl);
        res.writeHead(200, { ...PROXY_SEC_HEADERS, 'Content-Type': 'application/vnd.apple.mpegurl' });
        return res.end(req.method === 'HEAD' ? undefined : body);
      }
      res.writeHead(up.status, { ...PROXY_SEC_HEADERS, 'Content-Type': 'application/octet-stream' });
      return res.end(text);
    } catch (err) {
      if (res.destroyed) return;
      if (!res.headersSent) {
        const big = err instanceof TooBig;
        res.writeHead(502, PROXY_SEC_HEADERS);
        return res.end(big ? 'That playlist is too big' : 'Video host unreachable');
      }
      return res.destroy();
    }
  }

  const headers = { ...PROXY_SEC_HEADERS };
  for (const h of ['content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
    const v = up.headers.get(h);
    if (v) headers[h] = v;
  }
  // fetch() unzips compressed bodies, so the original length would be wrong.
  if (up.headers.get('content-encoding')) delete headers['content-length'];
  // Never pass through upstream text/html or SVG: force safe video/audio or octet-stream.
  const cleanType = (type.split(';')[0] || '').trim();
  headers['Content-Type'] = SAFE_MEDIA_TYPE.test(cleanType)
    ? cleanType
    : link.kind === 'file'
      ? 'video/mp4'
      : 'application/octet-stream';
  res.writeHead(up.status, headers);
  if (req.method === 'HEAD' || !up.body) return res.end();
  Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
}
