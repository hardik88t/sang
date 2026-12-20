// Film names, tidied for people: "Some Show S01E03 The Long Night" from
// "Some.Show.S01E03.The.Long.Night-site.is.1080p.mkv". Used by the home page
// and the room's library.

// Release clutter: quality, codec, source and site tags.
const JUNK = /\b(2160p|1080p|720p|480p|4k|uhd|10bit|8bit|hdr\d*|dv|web[- ]?dl|webrip|bluray|brrip|bdrip|hdrip|dvdrip|amzn|nf|dsnp|hmax|hulu|x26[45]|h\.?26[45]|hevc|avc|aac\d?(\.\d)?|ddp?\d?(\.\d)?|dts|ac3|eac3|atmos|\d\.1|hindi|english|dual[- ]audio|multi|esub|proper|repack)\b.*$/i;
export function tidy(s) {
  return s
    .replace(/\s*[-–]\s*[a-z0-9]+\.(is|com|org|net|in|to|xyz|cc|me|co|lol|nl|vip|site|pw)\b/gi, '')   // "-somesite.is"
    .replace(/^\s*\[?www\.[^\s\]]+\]?\s*[-–]?/i, '')                                        // "www.site.com - "
    .replace(/[._]+/g, ' ')
    .replace(/\[[^\]]*\]|\([^)]*(rip|web|1080|720|x26)[^)]*\)/gi, '')
    .replace(JUNK, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–·]+|[\s\-–·]+$/g, '');
}

// { show, season, episode, title } for an episode, { title } for anything else.
export function parseItem(m) {
  const base = m.path.split('/').pop().replace(/\.[^.]+$/, '');
  const ep = /^(.*?)[\s._-]*S(\d{1,2})[\s._-]*E(\d{1,3})(?:[\s._-]*E\d{1,3})?(.*)$/i.exec(base);
  if (ep) {
    const folder = m.path.includes('/') ? m.path.split('/').slice(-2, -1)[0] : '';
    const show = tidy(ep[1]) || tidy(folder.replace(/S\d{1,2}.*$/i, '')) || 'Unknown show';
    return { show, season: Number(ep[2]), episode: Number(ep[3]), title: tidy(ep[4]) };
  }
  const year = /^(.*?)[\s._(]+((?:19|20)\d\d)\b/.exec(base);
  return { title: year ? `${tidy(year[1])} (${year[2]})` : tidy(base) || base };
}

export const folderOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const epLabel = (it) => `S${String(it.season).padStart(2, '0')}E${String(it.episode).padStart(2, '0')}`;
export const minutes = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`);
// 1:42:03, 4:05
export function clock(s) {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
// A colour that stays the same for a name.
export function hue(text) {
  let h = 0;
  for (const c of text || '?') h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}
