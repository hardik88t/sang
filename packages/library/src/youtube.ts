import { type Answer, askJson, type Fetch, type Google, listOf, Problem, record, textOf } from './ask.ts';
import type { Listed } from './drive.ts';
import { isYouTubeId } from './links.ts';
import { tidy } from './names.ts';

const API = 'https://youtube.googleapis.com/youtube/v3';
const FEED = 'https://www.youtube.com/feeds/videos.xml';
const FEED_HOLDS = 15;
const NOT_THERE = 'YouTube says that playlist doesn’t exist or is private. On YouTube, make it unlisted or public.';

/** Why only the newest videos of a playlist are listed. */
export type PartialWhy = 'nokey' | 'off' | 'blocked' | 'limit' | 'refused' | 'long';

export interface YouTubeFilm {
  id: string;
  title: string;
}

/** The title. oEmbed also says when the owner doesn't allow a video on other sites. */
export async function youTubeTitle(id: string, fetch: Fetch): Promise<string> {
  const page = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
  let res: Response;
  try {
    res = await fetch(`https://www.youtube.com/oembed?format=json&url=${page}`, {
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Problem('busy', 'YouTube didn’t answer. Try again in a while.');
  }
  if (res.status === 401 || res.status === 403)
    throw new Problem('refused', 'That YouTube video can’t be played here: its owner doesn’t allow it on other sites.');
  if (res.status === 400 || res.status === 404)
    throw new Problem('gone', 'That YouTube video isn’t available: it may be private or removed.');
  if (!res.ok) throw new Problem('busy', `YouTube answered ${res.status}. Try again in a while.`);
  return nameOf(record(await res.json().catch(() => ({}))).title);
}

const nameOf = (x: unknown) => tidy(textOf(x), 200) || 'YouTube video';

/** What the key can't do is no reason to go without: YouTube's own feed has the newest. */
function whyNot({ status, data }: Answer): PartialWhy {
  const said = JSON.stringify(data.error ?? {});
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(said)) return 'off';
  if (/API_KEY_|API key/i.test(said)) return 'blocked';
  return status === 429 || /quota|rateLimit/i.test(said) ? 'limit' : 'refused';
}

export async function youTubePlaylist(
  id: string,
  google: Google,
  { most = 1000 } = {},
): Promise<Listed<YouTubeFilm> & { partial: PartialWhy | null }> {
  if (/^(WL|LL|HL)$/.test(id))
    throw new Problem(
      'wrong',
      'YouTube keeps Watch later, Liked videos and History to your own account. Put the videos in a playlist that’s unlisted or public.',
    );
  if (id.startsWith('RD'))
    throw new Problem(
      'wrong',
      'That’s a YouTube Mix, which YouTube makes up for each person. Only playlists somebody made can be added.',
    );
  const read = google.key ? await fromApi(id, google, google.key, most) : 'nokey';
  return typeof read === 'string' ? fromFeed(id, google.fetch, read) : read;
}

async function fromApi(
  id: string,
  google: Google,
  key: string,
  most: number,
): Promise<(Listed<YouTubeFilm> & { partial: PartialWhy | null }) | PartialWhy> {
  const get = async (what: string, query: Record<string, string>): Promise<Record<string, unknown> | PartialWhy> => {
    const answer = await askJson(google, `${API}/${what}?${new URLSearchParams({ ...query, key })}`, 'YouTube');
    if (answer.status === 404) throw new Problem('gone', NOT_THERE);
    return answer.ok ? answer.data : whyNot(answer);
  };
  const about = await get('playlists', { part: 'snippet', id });
  if (typeof about === 'string') return about;
  const [list] = listOf(about.items);
  if (!list) throw new Problem('gone', NOT_THERE);

  const films = new Map<string, YouTubeFilm>();
  let token = '';
  do {
    const page = await get('playlistItems', {
      part: 'snippet,status',
      playlistId: id,
      maxResults: '50',
      ...(token ? { pageToken: token } : {}),
    });
    if (typeof page === 'string') return page;
    for (const item of listOf(page.items)) {
      const about_ = record(item.snippet);
      const video = record(about_.resourceId).videoId;
      const level = textOf(record(item.status).privacyStatus) || 'public';
      // Private and deleted videos stay in the list, but nobody can play them.
      if (!isYouTubeId(video) || !['public', 'unlisted'].includes(level) || films.has(video)) continue;
      films.set(video, { id: video, title: nameOf(about_.title) });
    }
    token = textOf(page.nextPageToken);
  } while (token && films.size < most);
  const more = Boolean(token) || films.size > most;
  return {
    name: tidy(textOf(record(list.snippet).title), 120) || 'YouTube playlist',
    films: [...films.values()].slice(0, most),
    more,
    partial: more ? 'long' : null,
  };
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unXml = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
    const code = dec ? Number(dec) : hex ? Number.parseInt(hex, 16) : 0;
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : (NAMED[name ?? ''] ?? all);
  });
const field = (xml: string, name: string) => unXml(new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? '');

async function fromFeed(id: string, fetch: Fetch, why: PartialWhy) {
  let res: Response;
  try {
    res = await fetch(`${FEED}?playlist_id=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Problem('busy', 'YouTube didn’t answer. Try again in a while.');
  }
  if (res.status === 404 || res.status === 400) throw new Problem('gone', NOT_THERE);
  if (!res.ok) throw new Problem('busy', `YouTube refused (${res.status}). Try again later.`);
  const [head = '', ...entries] = (await res.text()).split('<entry>');
  const films = entries
    .map((e) => ({ id: field(e, 'yt:videoId'), title: nameOf(field(e, 'title')) }))
    .filter((f) => isYouTubeId(f.id));
  const more = entries.length >= FEED_HOLDS;
  return { name: tidy(field(head, 'title'), 120) || 'YouTube playlist', films, more, partial: more ? why : null };
}
