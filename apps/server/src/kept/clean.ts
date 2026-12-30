import { cleanUp, type FilmFacts } from '@sang/film-jobs';
import type { Clearing } from '@sang/protocol';
import { sql } from 'drizzle-orm';
import { batch, change, read } from '../core/batch.ts';
import { database } from '../core/db.ts';
import type { Env } from '../core/env.ts';
import { each } from '../library/rows.ts';
import { filesOf } from './book.ts';
import { deleteKept, erase, filmsBesides } from './space.ts';

/** A job that is being made right now may have written a file nobody knows of yet. */
const NEW_MS = 10 * 60_000;

type Groups = Clearing['groups'];
interface Found {
  bytes: number;
  /** When the last of it was written. */
  at: number;
}

/** What is in the bucket, by file: one that is a row of objects counts as one. */
async function everythingIn(bucket: R2Bucket): Promise<Map<string, Found>> {
  const found = new Map<string, Found>();
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ ...(cursor ? { cursor } : {}) });
    for (const { key, size, uploaded } of page.objects) {
      const name = key.replace(/\/\d{5}$/, '');
      const { bytes, at } = found.get(name) ?? { bytes: 0, at: 0 };
      found.set(name, { bytes: bytes + size, at: Math.max(at, uploaded.getTime()) });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return found;
}

type Files = { [K in 'file' | 'poster' | 'captions' | 'half']: string | null };
const parse = <T>(text: string | null) => (text === null ? null : (JSON.parse(text) as T));

/**
 * Files no film has and no job needs, such as what a job left behind when it broke off. None where the bucket may hold
 * films that this database doesn't know: there they'd all be taken for such files.
 */
async function strays(env: Env): Promise<Map<string, number>> {
  if (!env.FILMS || env.SWEEPS !== 'yes') return new Map();
  const found = await everythingIn(env.FILMS);
  // Read after the bucket was: a film that came in between isn't on that list.
  const [films, jobs, sounds, leaving] = await batch(database(env), [
    read<Files>(sql`SELECT file, poster, captions, half FROM kept`),
    read<{ id: string; film: string }>(sql`SELECT id, film FROM film_jobs WHERE ended_at IS NULL`),
    read<{ id: string }>(sql`SELECT id FROM sounds`),
    read<{ name: string }>(sql`SELECT name FROM leaving`),
  ]);
  const known = new Set([
    ...films.flatMap(({ file, poster, captions, half }) => [
      ...filesOf({
        file: parse<FilmFacts['file']>(file),
        poster,
        captions: parse<FilmFacts['captions']>(captions),
        half: parse<FilmFacts['half']>(half),
      }).keys(),
    ]),
    ...sounds.map(({ id }) => `sounds/${id}`),
    ...leaving.map(({ name }) => name),
  ]);
  const inUse = new Set([...jobs.flatMap(({ id, film }) => [`work/${id}`, `films/${film}`]), ...known]);
  const old = Date.now() - NEW_MS;
  const isStray = (name: string, { at }: Found) =>
    at < old && !known.has(name) && !inUse.has(name.split('/', 2).join('/'));
  return new Map([...found].flatMap(([name, file]) => (isStray(name, file) ? [[name, file.bytes] as const] : [])));
}

/** What may go now, and why. */
async function whatGoes(env: Env) {
  const [films] = await batch(database(env), [filmsBesides()]);
  const { twice, ...others } = cleanUp(films, Date.now());
  return { sizes: new Map(films.map(({ id, size }) => [id, size])), twice, others, files: await strays(env) };
}
const sum = (sizes: Iterable<number>) => [...sizes].reduce((all, one) => all + one, 0);

/** Says what cleaning up would delete, and how much comes back. */
export async function clearing(env: Env): Promise<Clearing> {
  const { sizes, twice, others, files } = await whatGoes(env);
  const group = (why: Groups[number]['why'], ids: readonly string[]) => ({
    why,
    count: ids.length,
    bytes: sum(ids.map((id) => sizes.get(id) ?? 0)),
  });
  const again = twice.map(({ id }) => id);
  const groups: Groups = [
    group('past', others.past),
    group('failed', others.failed),
    group('twice', again),
    group('unwanted', others.unwanted),
    { why: 'files', count: files.size, bytes: sum(files.values()) },
  ];
  return {
    groups: groups.filter(({ count }) => count),
    bytes: sum(groups.map(({ bytes }) => bytes)),
    ids: [...others.past, ...others.failed, ...again, ...others.unwanted],
  };
}

/** Deletes what may go now; with `only`, nothing that isn't on that list. Gives back how many bytes that was. */
export async function clear(env: Env, only?: readonly string[]): Promise<number> {
  const { sizes, twice, others, files } = await whatGoes(env);
  const asked = only && new Set(only);
  const isAsked = (id: string) => !asked || asked.has(id);
  const again = twice.filter(({ id }) => isAsked(id));
  // Whoever has a film that's there twice plays the one that stays.
  await batch(database(env), [
    change(sql`UPDATE videos SET kept_id = k.value ->> 'same' FROM ${each(again)} k WHERE kept_id = k.value ->> 'id'`),
  ]);
  const ids = [...others.past, ...others.failed, ...again.map(({ id }) => id), ...others.unwanted].filter(isAsked);
  await deleteKept(env, ids);
  for (const name of files.keys()) if (env.FILMS) await erase(env.FILMS, name);
  return sum(ids.map((id) => sizes.get(id) ?? 0)) + sum(files.values());
}
