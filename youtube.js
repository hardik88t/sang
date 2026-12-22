// YouTube links. Each browser plays the video straight from YouTube in its
// embedded player; this server only works out which video a link means, asks
// YouTube for its title (and whether it may be embedded), and keeps the room
// in sync as it does for films. Nothing is downloaded or passed through here.
import fs from 'node:fs';
import path from 'node:path';
import { listYouTubePlaylist, lookUpYouTube, youTubeAt, youTubeMedia, YouTubeError } from './sources.js';

export { parseYouTube, YouTubeError } from './sources.js';

// Titles, remembered across restarts so Recently played can name them.
// `key` and `referer` are for the YouTube Data API, which lists playlists.
export function createYouTube(stateDir, { key = () => '', referer = () => '' } = {}) {
  const file = path.join(stateDir, 'youtube.json');
  let titles = {};
  try { titles = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { titles = {}; }
  const save = () => {
    const keep = Object.fromEntries(Object.entries(titles).slice(-200));
    titles = keep;
    fs.mkdir(stateDir, { recursive: true }, () => fs.writeFile(file, JSON.stringify(keep), () => {}));
  };

  // Playlists that libraries hold: what's in each, listed now and then (on
  // demand, and when a list is over half an hour old).
  const listFile = path.join(stateDir, 'youtube-playlists.json');
  let lists = {};
  try { lists = JSON.parse(fs.readFileSync(listFile, 'utf8')) || {}; } catch { lists = {}; }
  const inLists = new Map();             // video id -> its title, from every playlist listed
  const index = () => { inLists.clear(); for (const l of Object.values(lists)) for (const v of l.videos || []) inLists.set(v.id, v.title); };
  index();
  const listing = new Map();
  const STALE_MS = 30 * 60_000;

  // Lists a playlist (or returns the list it has, if fresh). A full list isn't
  // replaced by a partial one. Throws a YouTubeError.
  async function listPlaylist(id, { force = false } = {}) {
    const had = lists[id];
    if (!force && had && Date.now() - had.at < STALE_MS) return had;
    if (listing.has(id)) return listing.get(id);
    const job = (async () => {
      let found;
      try {
        found = await listYouTubePlaylist(id, key(), referer(), youTubeAt(process.env.SANG_YOUTUBE_API));
      } catch (err) {
        if (err instanceof YouTubeError) throw err;
        if (had) return had;                      // offline: keep the old list
        throw new YouTubeError('Couldn’t reach YouTube from the PC. Check its internet connection.');
      }
      if (found.partial && had && !had.partial) found = had;
      lists[id] = { ...found, at: Date.now() };
      index();
      fs.mkdir(stateDir, { recursive: true }, () => fs.writeFile(listFile, JSON.stringify(lists), () => {}));
      return lists[id];
    })();
    listing.set(id, job);
    try { return await job; } finally { listing.delete(id); }
  }
  // What's known about a playlist now, without asking YouTube (null: never listed).
  const playlist = (id) => lists[id] || null;

  async function check(id) {
    let title;
    try {
      title = await lookUpYouTube(id);
    } catch (err) {
      if (err instanceof YouTubeError) throw err;
      return titles[id] || 'YouTube video';       // offline or slow: let the players try anyway
    }
    titles[id] = title;
    save();
    return title;
  }

  const title = (id) => titles[id] || inLists.get(id) || 'YouTube video';
  const info = (id) => youTubeMedia(id, title(id));
  return { check, info, title, listPlaylist, playlist };
}
