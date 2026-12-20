// Video links shared into the watch party (for example from CloudStream).
//
// The browser can't add a Referer or other headers to <video> requests, and
// many hosts refuse requests from other sites. So every shared link is played
// through this server: it fetches the video with the headers the link needs
// and passes the bytes on, range requests included. HLS playlists (.m3u8) are
// rewritten so their segments, keys and sub-playlists also come through here.
import crypto from 'node:crypto';
import { Readable } from 'node:stream';

const DEFAULT_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const KEEP = 30;                         // links remembered (newest kept)
const PROBE_TIMEOUT = 15_000;

const links = new Map();                 // id -> { id, url, title, headers, kind, hosts:Set }

// Headers a person may set for a link. Anything else is ignored.
const ALLOWED = new Map(['referer', 'origin', 'user-agent', 'cookie', 'authorization', 'x-requested-with']
  .map((h) => [h, h.replace(/(^|-)\w/g, (c) => c.toUpperCase())]));

export class LinkError extends Error {}

// "https://host/v.m3u8|Referer=https://site/&User-Agent=Foo" (Kodi style) is
// accepted too, as some apps copy links that way.
export function parseLink(raw, headerText = '') {
  let text = String(raw ?? '').trim();
  const found = text.match(/https?:\/\/[^\s"'<>]+/i);
  if (!found) throw new LinkError('That doesn\'t contain a web link (http:// or https://).');
  let url = found[0];
  const headers = {};
  const pipe = url.indexOf('|');
  if (pipe !== -1) {
    for (const part of url.slice(pipe + 1).split('&')) {
      const eq = part.indexOf('=');
      if (eq > 0) addHeader(headers, decodeURIComponent(part.slice(0, eq)), decodeURIComponent(part.slice(eq + 1)));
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
  let res;
  try {
    res = await fetch(url, {
      headers: upstreamHeaders(link, { Range: 'bytes=0-4095' }),
      redirect: 'follow',
      signal: AbortSignal.timeout(PROBE_TIMEOUT),
    });
  } catch (err) {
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
  link.hosts.add(new URL(res.url).host);

  if (isPlaylist(type, res.url, head)) link.kind = 'hls';
  else if (/^\s*</.test(head) || /text\/html/i.test(type)) {
    throw new LinkError('That link opens a web page, not a video. In CloudStream, share or copy the video link itself (long-press the episode, then copy link).');
  } else if (/\.mpd(\?|$)/i.test(res.url) || /dash\+xml/i.test(type)) {
    throw new LinkError('That is a DASH (.mpd) stream, which this player doesn\'t support yet. Pick another source in CloudStream.');
  }

  link.title = (title || '').trim().slice(0, 120) || guessTitle(url);
  links.set(link.id, link);
  while (links.size > KEEP) links.delete(links.keys().next().value);
  return link;
}

function guessTitle(url) {
  const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
  const name = last.replace(/\.(m3u8?|mp4|mkv|webm|m4v|ts)$/i, '').replace(/[._]+/g, ' ').trim();
  return name && !/^(index|master|playlist|video|stream)$/i.test(name) ? name : new URL(url).host;
}

export const getLink = (id) => links.get(id);

export function linkInfo(link) {
  return { title: link.title, kind: link.kind, src: `/link/${link.id}/main` };
}

const proxied = (link, abs) => {
  link.hosts.add(new URL(abs).host);
  return `/link/${link.id}/r?u=${encodeURIComponent(abs)}`;
};

// Point every URL in an HLS playlist back at this server.
function rewritePlaylist(link, text, base) {
  const abs = (u) => new URL(u, base).href;
  return text.split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (!t) return line;
    if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${proxied(link, abs(u))}"`);
    return proxied(link, abs(t));
  }).join('\n');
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
      res.writeHead(403); return res.end('Not part of this video');
    }
  }

  const ac = new AbortController();
  res.on('close', () => ac.abort());
  const extra = req.headers.range ? { Range: req.headers.range } : {};
  let up;
  try {
    up = await fetch(target, { headers: upstreamHeaders(link, extra), redirect: 'follow', signal: ac.signal });
  } catch {
    if (!res.headersSent) { res.writeHead(502); res.end('Video host unreachable'); }
    return;
  }
  link.hosts.add(new URL(up.url).host);

  const type = up.headers.get('content-type') || '';
  if (up.ok && (link.kind === 'hls' && (m[2] === 'main' || isPlaylist(type, up.url)))) {
    const text = await up.text();
    if (/^\s*#EXTM3U/.test(text)) {
      const body = rewritePlaylist(link, text, up.url);
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    res.writeHead(up.status, { 'Content-Type': type || 'application/octet-stream' });
    return res.end(text);
  }

  const headers = { 'Cache-Control': 'no-store' };
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
    const v = up.headers.get(h);
    if (v) headers[h] = v;
  }
  // fetch() unzips compressed bodies, so the original length would be wrong.
  if (up.headers.get('content-encoding')) delete headers['content-length'];
  // Some hosts label video as text or images; the player only needs bytes.
  if (link.kind === 'file' && !/^(video|audio)\//.test(headers['content-type'] || '')) headers['content-type'] = 'video/mp4';
  res.writeHead(up.status, headers);
  if (req.method === 'HEAD' || !up.body) return res.end();
  Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
}
