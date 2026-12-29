import { thumbOf } from '@sang/library';
import type { PartialWhy, PlaylistCard, Site, VideoCard, Viewer, Visibility } from '@sang/protocol';
import { type SQL, sql } from 'drizzle-orm';
import type * as z from 'zod/mini';
import type { VideoInfo } from '../db/schema/library.ts';

export const MOST_FAILS = 2;
export const isKey = (text: string) => /^[a-z0-9]{16}$/.test(text);

/** Many values as one parameter: D1 takes a hundred at most. */
export const each = (values: unknown): SQL => sql`json_each(${JSON.stringify(values)})`;
export const inList = (keys: readonly string[]): SQL => sql`(SELECT value FROM ${each(keys)})`;

export interface VideoRow {
  key: string;
  title: string;
  kind: Site;
  ref: string;
  info: string;
  fails: number;
  mine: number;
  by: string | null;
  level: Visibility | null;
  since: number;
  folder: string | null;
  within: string | null;
  hidden: number;
  closed: number;
  place: number;
  at: number | null;
  length: number | null;
  watched: number | null;
}

export function toVideo(row: VideoRow): VideoCard {
  const info = JSON.parse(row.info) as VideoInfo;
  return {
    key: row.key,
    title: row.title,
    site: row.kind,
    thumb: row.closed ? null : thumbOf(row.kind, row.ref),
    length: info.duration ?? row.length,
    size: row.closed ? null : info.size || null,
    at: row.at ?? 0,
    watched: Boolean(row.watched),
    failing: row.fails >= MOST_FAILS,
    closed: Boolean(row.closed),
    mine: Boolean(row.mine),
    by: row.by,
    visibility: row.level,
    when: row.since,
    folder: row.folder,
    within: row.within ? (JSON.parse(row.within) as string[]) : [],
    hidden: Boolean(row.hidden),
  };
}

export interface PlaylistRow {
  id: string;
  name: string;
  ownerId: number;
  owner: string;
  visibility: Visibility;
  shareKey: string;
  createdAt: number;
  sourceId: string | null;
  follows: 'drive_folder' | 'youtube_playlist' | 'zip' | null;
  ref: string | null;
  partial: z.infer<typeof PartialWhy> | null;
  listedAt: number | null;
  checkedAt: number | null;
  problem: string | null;
  videos: number;
  hidden: number;
  length: number | null;
  has: number;
  /** It's on their own pages, not only in a room they're in. */
  listed: number;
  firsts: string;
}

export const toPlaylist = (viewer: Viewer, row: PlaylistRow): PlaylistCard => ({
  id: row.id,
  name: row.name,
  videos: row.videos,
  thumbs: (JSON.parse(row.firsts) as [Site, string][]).map(([kind, ref]) => thumbOf(kind, ref)),
  mine: row.ownerId === viewer.id,
  by: row.ownerId === viewer.id ? null : row.owner,
  visibility: row.visibility,
  follows: row.follows,
  createdAt: row.createdAt,
  has: row.has,
});
