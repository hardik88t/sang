// YouTube links. Each browser plays the video straight from YouTube in its
// embedded player; this server only works out which video a link means, asks
// YouTube for its title (and whether it may be embedded), and keeps the room
// in sync as it does for films. Nothing is downloaded or passed through here.
import fs from 'node:fs';
import path from 'node:path';
import { lookUpYouTube, youTubeMedia, YouTubeError } from './sources.js';

export { parseYouTube, YouTubeError } from './sources.js';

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

  const info = (id) => youTubeMedia(id, titles[id]);
  return { check, info, title: (id) => titles[id] || 'YouTube video' };
}
