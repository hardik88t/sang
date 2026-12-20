// YouTube links. Each browser plays the video straight from YouTube in its
// embedded player; this server only works out which video a link means, asks
// YouTube for its title (and whether it may be embedded), and keeps the room
// in sync as it does for films. Nothing is downloaded or passed through here.
import fs from 'node:fs';
import path from 'node:path';

const ID = /^[\w-]{11}$/;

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
  if (!id || !ID.test(id)) return null;
  return { id, start: toSeconds(u.searchParams.get('t') || u.searchParams.get('start') || (u.hash.match(/t=([^&]+)/) || [])[1]) };
}

function toSeconds(t) {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Number(t);
  const m = String(t).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0) : 0;
}

export class YouTubeError extends Error {}

// Titles, remembered across restarts so Recently played can name them.
export function createYouTube(stateDir) {
  const file = path.join(stateDir, 'youtube.json');
  let titles = {};
  try { titles = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { titles = {}; }
  const save = () => {
    const keep = Object.fromEntries(Object.entries(titles).slice(-200));
    titles = keep;
    fs.mkdir(stateDir, { recursive: true }, () => fs.writeFile(file, JSON.stringify(keep), () => {}));
  };

  // YouTube's oEmbed answers 401 when the owner turned off embedding, and
  // 404/400 for a private, removed or made-up video.
  async function check(id) {
    let res;
    try {
      res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: AbortSignal.timeout(10_000) });
    } catch {
      // Offline or slow: let the players try anyway.
      return titles[id] || 'YouTube video';
    }
    if (res.status === 401 || res.status === 403) throw new YouTubeError('That YouTube video can’t be played here: its owner doesn’t allow it on other sites.');
    if (!res.ok) throw new YouTubeError('That YouTube video isn’t available: it may be private or removed.');
    const data = await res.json().catch(() => ({}));
    const title = String(data.title || 'YouTube video').slice(0, 200);
    titles[id] = title;
    save();
    return title;
  }

  const info = (id) => ({
    kind: 'youtube',
    videoId: id,
    title: titles[id] || 'YouTube video',
    url: `https://www.youtube.com/watch?v=${id}`,
    thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
  });

  return { check, info, title: (id) => titles[id] || 'YouTube video' };
}
