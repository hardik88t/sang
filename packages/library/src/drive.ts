import type { Said } from '@sang/words';
import { type Answer, askJson, type Google, listOf, Problem, type ProblemKind, record, textOf } from './ask.ts';
import { type KeyState, keyState } from './key.ts';
import { isDriveId } from './links.ts';
import { byPath, filmName, tidy } from './names.ts';

export const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
const FILM_NAME = /\.(mp4|m4v|webm|mov|mkv|avi|ogv|ts|m2ts|mpg|mpeg|wmv|flv)$/i;
const FIELDS = 'id,name,mimeType,size,md5Checksum,modifiedTime,videoMediaMetadata(durationMillis)';
const DEPTH = 3;

export interface DriveFilm {
  id: string;
  title: string;
  /** As it's called in Drive, which also says what kind of file it is. */
  file: string;
  size: number;
  type: string;
  /** Another one when the file changed. */
  version: string;
  seconds: number | null;
}

const reasonOf = ({ data }: Answer) => textOf(listOf(record(data.error).errors)[0]?.reason);
/** Not about the film but about Sang's key, so the same for every film. */
const REFUSED = 'Google refuses this Sang’s key for Drive. Whoever runs Sang sees what to do on the Admin page.';
const KEY: Partial<Record<KeyState, [ProblemKind, Said]>> = {
  wrong: ['off', REFUSED],
  site: ['off', REFUSED],
  service: ['off', REFUSED],
  spent: ['busy', 'Sang has asked Google Drive for as much as it may in a day. Try again tomorrow.'],
};

function refused(answer: Answer, what: 'file' | 'folder'): Problem {
  const reason = reasonOf(answer);
  if (answer.status === 404)
    return new Problem(
      'gone',
      `Drive says that ${what} doesn’t exist or isn’t shared. In Drive, share it as “Anyone with the link”.`,
    );
  const state = keyState(answer);
  if (reason === 'downloadQuotaExceeded' || state === 'busy')
    return new Problem(
      'busy',
      'Google is limiting downloads of that file for now (too many today). Try again later, or upload a fresh copy.',
    );
  const said = KEY[state];
  return said
    ? new Problem(...said)
    : new Problem('refused', `Drive refused (${answer.status}${reason ? `, ${reason}` : ''}).`);
}

const keyOf = (google: Google) => {
  if (!google.key) throw new Problem('off', 'Drive links aren’t set up on this Sang (it needs a Drive API key).');
  return encodeURIComponent(google.key);
};

function filmOf(f: Record<string, unknown>, id: string): DriveFilm {
  const file = tidy(textOf(f.name).replaceAll('/', ' '), 200) || 'Drive video';
  const millis = Number(record(f.videoMediaMetadata).durationMillis);
  return {
    id,
    file,
    title: filmName(file) || 'Drive video',
    size: Number(f.size) || 0,
    type: textOf(f.mimeType),
    version: textOf(f.md5Checksum) || textOf(f.modifiedTime),
    seconds: millis > 0 ? Math.round(millis / 1000) : null,
  };
}

const isFilm = (f: Record<string, unknown>) => /^video\//.test(textOf(f.mimeType)) || FILM_NAME.test(textOf(f.name));

/** What a file is. Asked the way a viewer's browser asks for it, so what's refused here is refused there. */
export async function driveFile(id: string, google: Google): Promise<DriveFilm> {
  const url = `${DRIVE_API}/files/${id}?fields=${encodeURIComponent(FIELDS)}&supportsAllDrives=true&key=${keyOf(google)}`;
  const answer = await askJson(google, url, 'Google Drive');
  if (!answer.ok) throw refused(answer, 'file');
  const type = textOf(answer.data.mimeType);
  if (type === FOLDER) throw new Problem('wrong', 'That’s a Drive folder: share the video file inside it.');
  if (!isFilm(answer.data)) throw new Problem('wrong', `That file isn’t a video (${type || 'unknown type'}).`);
  return filmOf(answer.data, id);
}

export interface Listed<F> {
  name: string;
  films: F[];
  /** How many there are, when they didn't all fit. */
  more: boolean;
}

/** The videos in a folder and in its folders, in the order people would look for them. */
export async function driveFolder(
  id: string,
  google: Google,
  { most = 2000 } = {},
): Promise<Listed<DriveFilm & { path: string }>> {
  const key = keyOf(google);
  const get = async (url: string) => {
    const answer = await askJson(google, `${url}&supportsAllDrives=true&key=${key}`, 'Google Drive');
    if (!answer.ok) throw refused(answer, 'folder');
    return answer.data;
  };
  const top = await get(`${DRIVE_API}/files/${id}?fields=name,mimeType`);
  if (top.mimeType !== FOLDER) throw new Problem('wrong', 'That’s a file, not a folder: play it as a link instead.');

  const films = new Map<string, DriveFilm & { path: string }>();
  let more = false;
  const walk = async (folder: string, prefix: string, left: number): Promise<void> => {
    const inside: [string, string][] = [];
    let token = '';
    do {
      const q = encodeURIComponent(`'${folder}' in parents and trashed = false`);
      const page = await get(
        `${DRIVE_API}/files?q=${q}&fields=${encodeURIComponent(`nextPageToken,files(${FIELDS})`)}&pageSize=1000&includeItemsFromAllDrives=true${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`,
      );
      for (const f of listOf(page.files)) {
        if (!isDriveId(f.id)) continue;
        const name = tidy(textOf(f.name).replaceAll('/', ' '), 200);
        if (!name) continue;
        if (f.mimeType === FOLDER) inside.push([f.id, name]);
        else if (isFilm(f)) {
          if (films.size >= most) more = true;
          else films.set(f.id, { ...filmOf(f, f.id), path: prefix + name });
        }
      }
      token = textOf(page.nextPageToken);
    } while (token && !more);
    // Their folders side by side: a show with ten seasons is ten questions.
    if (left > 0 && !more) await inTurns(inside, 4, ([sub, name]) => walk(sub, `${prefix}${name}/`, left - 1));
  };
  await walk(id, '', DEPTH);
  const list = [...films.values()].sort((a, b) => byPath(a.path, b.path));
  return { name: tidy(textOf(top.name), 120) || 'Drive folder', films: list, more };
}

/** Does something for each, so many at a time, and stops at the first that fails. */
export async function inTurns<T, R>(all: readonly T[], atOnce: number, what: (one: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const lane = async () => {
    while (next < all.length) {
      const i = next++;
      out[i] = await what(all[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, all.length) }, lane));
  return out;
}

/** Where a browser gets the film from: Google itself. The key in it only works on Sang's own pages. */
export const driveAddress = (id: string, key: string): string =>
  `${DRIVE_API}/files/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(key)}`;
