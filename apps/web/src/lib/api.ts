import {
  AdminOverviewSchema,
  LibrariesResponseSchema,
  MeSchema,
  MoviesResponseSchema,
  RoomsResponseSchema,
  VideoDetailsSchema,
  type AdminOverview,
  type FilmCopy,
  type LibrariesResponse,
  type LibrarySource,
  type MeResponse,
  type MoviesResponse,
  type RoomMedia,
  type RoomRules,
  type RoomSummary,
  type StorageView,
  type TidyView,
  type VideoAudioTrack,
  type VideoDetails,
  type Visibility,
} from '@sang/core';
import type { ShrinkTo } from './storage';

export class ApiError extends Error {
  status: number;
  /** Sang was turned away, but this browser may get in (POST /api/play). */
  maybe: boolean;
  constructor(status: number, message: string, maybe = false) {
    super(message);
    this.status = status;
    this.maybe = maybe;
  }
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, data?.maybe === true);
  }
  return data as T;
}

/** Something to put in a playlist: a pasted link, a video of yours, a film on the PC, or all of another playlist. */
export type PlaylistEntry = { link: string; title?: string } | { media: string } | { film: string; title?: string } | { playlist: string };

const CACHE_ME_KEY = 'sang-cache-me';
const CACHE_MOVIES_KEY = 'sang-cache-movies';
const PENDING_PROGRESS_KEY = 'sang-pending-progress';

interface ProgressEntry {
  movie: string;
  title?: string;
  pos: number;
  duration?: number;
  /** When it was watched; left out for "now". Undo sends the old time. */
  at?: number;
}

// Videos taken off Continue watching while they still play on this device (in
// the mini player, say): their place isn't saved until they are opened again.
const forgotten = new Set<string>();

function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch { /* quota */ }
}

function queueOfflineProgress(entry: ProgressEntry) {
  const list = readCache<ProgressEntry[]>(PENDING_PROGRESS_KEY) || [];
  const next = [entry, ...list.filter((x) => x.movie !== entry.movie)].slice(0, 20);
  writeCache(PENDING_PROGRESS_KEY, next);
}

export async function flushOfflineProgress(): Promise<void> {
  if (!navigator.onLine) return;
  const list = readCache<ProgressEntry[]>(PENDING_PROGRESS_KEY);
  if (!list?.length) return;
  writeCache(PENDING_PROGRESS_KEY, []);
  for (const item of list) {
    try {
      await reqJson('/api/progress', { method: 'POST', body: JSON.stringify(item) });
    } catch {
      queueOfflineProgress(item);
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { void flushOfflineProgress(); });
}

// Nothing of the previous account's may linger for the next one (saved films stay).
function forgetAccount() {
  for (const key of [CACHE_ME_KEY, CACHE_MOVIES_KEY, PENDING_PROGRESS_KEY]) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
  }
}

export const api = {
  async me(): Promise<MeResponse> {
    try {
      const raw = await reqJson<unknown>('/api/me');
      const parsed = MeSchema.parse(raw);
      writeCache(CACHE_ME_KEY, parsed);
      return parsed;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      const cached = readCache<MeResponse>(CACHE_ME_KEY);
      if (cached) return cached;
      return { hosted: true, accountOnly: false, user: null };
    }
  },

  async login(username: string, password: string): Promise<{ ok: boolean }> {
    return reqJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },

  async signup(input: { username: string; password: string; code?: string; invite?: string }): Promise<{ ok: boolean }> {
    return reqJson('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async checkInvite(code: string): Promise<{ valid: boolean; reason?: 'invalid' | 'used' | 'expired'; error?: string }> {
    return reqJson(`/api/auth/invite/${encodeURIComponent(code)}`);
  },

  /** Sign in with a link from the admin. It works once. */
  async useLoginLink(token: string): Promise<{ ok: boolean }> {
    const res = await reqJson<{ ok: boolean }>('/api/auth/link', { method: 'POST', body: JSON.stringify({ token }) });
    forgetAccount();
    return res;
  },

  async logout(): Promise<{ ok: boolean }> {
    try {
      return await reqJson('/api/auth/logout', { method: 'POST', body: '{}' });
    } finally {
      forgetAccount();
    }
  },

  async rooms(): Promise<RoomSummary[]> {
    try {
      const raw = await reqJson<unknown>('/api/rooms');
      return RoomsResponseSchema.parse(raw).rooms;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      return [];
    }
  },

  async room(id: string): Promise<RoomSummary> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}`);
  },

  async createRoom(input: { name: string; password?: string; libraries?: string[]; ephemeral?: boolean; visibility?: Visibility; maxPeople?: number | null }): Promise<{ id: string; name: string; locked: boolean; pinned?: boolean }> {
    return reqJson('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  /** A room's name, limit and rules (only those given change). `over`: more people are in it than the new limit (they stay). */
  async updateRoom(id: string, input: { name?: string; maxPeople?: number | null; rules?: { videoCalls?: boolean; chat?: boolean; callMax?: number | null } }): Promise<{ ok: boolean; name: string; maxPeople: number | null; rules: RoomRules; people: number; over: boolean }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/edit`, { method: 'POST', body: JSON.stringify(input) });
  },

  async pinRoom(id: string, pinned: boolean): Promise<{ ok: boolean; pinned: boolean }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/pin`, {
      method: 'POST',
      body: JSON.stringify({ pinned }),
    });
  },

  async changeRoomPeople(id: string, input: { add: string } | { remove: string }): Promise<{ ok: boolean; added: string[] }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/people`, { method: 'POST', body: JSON.stringify(input) });
  },

  async changeRoomBlocks(id: string, input: { add: string } | { remove: string }): Promise<{ ok: boolean; blocked: string[] }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/blocks`, { method: 'POST', body: JSON.stringify(input) });
  },

  async setRoomVisibility(id: string, visibility: Visibility): Promise<{ ok: boolean }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/visibility`, {
      method: 'POST',
      body: JSON.stringify({ visibility }),
    });
  },

  /** Call when a video is opened: from here on its place is saved again. */
  watching(movie: string): void {
    forgotten.delete(movie);
  },

  /** Take a video off your Continue watching. Throws when it couldn't. */
  async forgetProgress(movie: string): Promise<{ ok: boolean }> {
    const had = forgotten.has(movie);
    forgotten.add(movie);
    try {
      const res = await reqJson<{ ok: boolean }>('/api/progress/forget', { method: 'POST', body: JSON.stringify({ movie }) });
      api.notWatching(movie);     // a place noted while offline must not bring it back later
      return res;
    } catch (err) {
      if (!had) forgotten.delete(movie);
      throw err;
    }
  },

  /** Undo of forgetProgress: back in its old place in the list. */
  async restoreProgress(entry: ProgressEntry): Promise<{ ok: boolean }> {
    forgotten.delete(entry.movie);
    return api.saveProgress(entry);
  },

  async saveProgress(input: ProgressEntry): Promise<{ ok: boolean }> {
    if (forgotten.has(input.movie)) return { ok: true };
    if (!navigator.onLine) {
      queueOfflineProgress(input);
      return { ok: true };
    }
    try {
      return await reqJson('/api/progress', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    } catch {
      queueOfflineProgress(input);
      return { ok: false };
    }
  },

  async deleteRoom(id: string): Promise<{ ok: boolean }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/delete`, { method: 'POST', body: '{}' });
  },

  async joinRoom(id: string, password: string): Promise<{ ok: boolean }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/join`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  async setRoomPassword(id: string, password: string): Promise<{ ok: boolean }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  async leaveRoomAuth(id: string): Promise<{ ok: boolean }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/leave`, { method: 'POST', body: '{}' });
  },

  async convertMovie(path: string): Promise<{ ok?: boolean }> {
    return reqJson('/api/convert', { method: 'POST', body: JSON.stringify({ path }) });
  },

  async setRoomLibraries(id: string, libraries: string[] | null): Promise<{ ok: boolean; libraries: string[] | null }> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}/libraries`, {
      method: 'POST',
      body: JSON.stringify({ libraries }),
    });
  },

  async movies(params?: { room?: string; library?: string }): Promise<MoviesResponse> {
    const q = new URLSearchParams();
    if (params?.room) q.set('room', params.room);
    if (params?.library) q.set('library', params.library);
    const suffix = q.size ? `?${q.toString()}` : '';
    try {
      const raw = await reqJson<unknown>(`/api/movies${suffix}`);
      const parsed = MoviesResponseSchema.parse(raw);
      if (!suffix) writeCache(CACHE_MOVIES_KEY, parsed);
      return parsed;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      const cached = readCache<MoviesResponse>(CACHE_MOVIES_KEY);
      if (cached) return cached;
      return { libraries: [], movies: [], recent: [], progress: {} };
    }
  },

  // What a room would load for a film ({ src, size, version, type, prepare }),
  // for downloading it ahead. A server without GET /api/film answers nothing
  // usable: then null, and the caller works it out itself.
  async filmSource(movie: string): Promise<{ src: string; size: number; version: string; type?: string; prepare?: boolean } | null> {
    try {
      const raw = await reqJson<Record<string, unknown>>(`/api/film?movie=${encodeURIComponent(movie)}`);
      const m = (raw && typeof raw.media === 'object' && raw.media ? raw.media : raw) as Record<string, unknown>;
      if (typeof m?.src !== 'string' || typeof m.size !== 'number' || m.size <= 0 || typeof m.version !== 'string') return null;
      return {
        src: m.src,
        size: m.size,
        version: m.version,
        ...(typeof m.type === 'string' ? { type: m.type } : {}),
        ...(typeof m.prepare === 'boolean' ? { prepare: m.prepare } : {}),
      };
    } catch {
      return null;
    }
  },

  /** Watching solo: what to load for a film or a pasted link (a room is told by its server). */
  async play(input: { movie?: string; link?: string; title?: string; headers?: string; seen?: boolean }): Promise<{ movie: string; media: RoomMedia; pos: number; hold?: string; copies?: boolean }> {
    return reqJson('/api/play', { method: 'POST', body: JSON.stringify(input) });
  },

  /** A player gave up on a video: the server looks whether it still opens, for the note in the Library. */
  async checkVideo(input: { movie?: string; link?: string }): Promise<void> {
    await reqJson('/api/play', { method: 'POST', body: JSON.stringify({ ...input, check: true }) });
  },

  /** An address a TV can play a film of Sang's by, from what a player here loads. */
  async castLink(src: string): Promise<{ url: string; type: string }> {
    return reqJson('/api/cast', { method: 'POST', body: JSON.stringify({ src }) });
  },

  async libraries(): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>('/api/libraries');
    return LibrariesResponseSchema.parse(raw);
  },

  async createLibrary(input: { name?: string; videos?: PlaylistEntry[]; visibility?: Visibility; add?: PlaylistEntry | { folder: string } | { path: string } }): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>('/api/libraries', { method: 'POST', body: JSON.stringify(input) });
    return LibrariesResponseSchema.parse(raw);
  },

  async updateLibrary(id: string, input: {
    name?: string;
    add?: PlaylistEntry;
    videos?: PlaylistEntry[];
    remove?: string | string[];
    /** The PC's Sang only: the hosted one renames the video itself (renameMedia). */
    rename?: { media: string; title: string };
    move?: { media: string; to: number };
    hide?: string[];
    show?: string[];
    visibility?: Visibility;
  }): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/libraries/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify(input) });
    return LibrariesResponseSchema.parse(raw);
  },

  // Your Library on the hosted Sang (kept with your account).
  async addMedia(input: { link: string; title?: string }): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>('/api/media', { method: 'POST', body: JSON.stringify(input) });
    return LibrariesResponseSchema.parse(raw);
  },

  async removeMedia(id: string): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/media/${encodeURIComponent(id)}/delete`, { method: 'POST', body: '{}' });
    return LibrariesResponseSchema.parse(raw);
  },

  /** Many of your own at once. */
  async removeMediaList(ids: string[]): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>('/api/media/delete', { method: 'POST', body: JSON.stringify({ ids }) });
    return LibrariesResponseSchema.parse(raw);
  },

  /** Your own video's name, everywhere it's listed. Empty: its first one back. */
  async renameMedia(id: string, title: string): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/media/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ title }) });
    return LibrariesResponseSchema.parse(raw);
  },

  /** Mark videos as watched, or as not. */
  async markWatched(videos: Array<{ movie: string; title?: string }>, watched: boolean): Promise<void> {
    for (let i = 0; i < videos.length; i += 200) {
      await reqJson('/api/progress/watched', { method: 'POST', body: JSON.stringify({ videos: videos.slice(i, i + 200), watched }) });
    }
  },

  /** A removed video that still plays here (in the mini player) doesn't come back by itself. */
  notWatching(movie: string): void {
    forgotten.add(movie);
    const waiting = readCache<ProgressEntry[]>(PENDING_PROGRESS_KEY);
    if (waiting?.length) writeCache(PENDING_PROGRESS_KEY, waiting.filter((x) => x.movie !== movie));
  },

  async setMediaVisibility(id: string, visibility: Visibility): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/media/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ visibility }) });
    return LibrariesResponseSchema.parse(raw);
  },

  async video(id: string): Promise<VideoDetails> {
    const raw = await reqJson<unknown>(`/api/video?id=${encodeURIComponent(id)}`);
    return VideoDetailsSchema.parse(raw);
  },

  async uploadVideoAudio(input: {
    hosted: boolean;
    mediaId?: string;
    videoId: string;
    file: File;
    label?: string;
  }): Promise<{ mediaId?: string; track?: VideoAudioTrack; audioTracks: VideoAudioTrack[] }> {
    const q = new URLSearchParams({ name: input.file.name });
    if (input.label?.trim()) q.set('label', input.label.trim());
    if (!input.hosted) q.set('id', input.videoId);
    const url = input.hosted
      ? `/api/media/${encodeURIComponent(input.mediaId || input.videoId)}/audio?${q.toString()}`
      : `/api/video/audio?${q.toString()}`;
    const res = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': input.file.type || 'application/octet-stream',
      },
      body: input.file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = typeof data?.error === 'string' ? data.error : `Upload failed (${res.status})`;
      throw new ApiError(res.status, msg);
    }
    return data as { mediaId?: string; track?: VideoAudioTrack; audioTracks: VideoAudioTrack[] };
  },

  async deleteVideoAudio(input: {
    hosted: boolean;
    mediaId?: string;
    trackId: string;
  }): Promise<{ ok: boolean; audioTracks: VideoAudioTrack[] }> {
    const url = input.hosted
      ? `/api/media/${encodeURIComponent(input.mediaId || '')}/audio/${encodeURIComponent(input.trackId)}/delete`
      : `/api/video/audio/${encodeURIComponent(input.trackId)}/delete`;
    return reqJson(url, { method: 'POST', body: '{}' });
  },

  // Someone else's unlisted playlist or item, off your own pages.
  async forgetShared(kind: 'libraries' | 'media', id: string): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/${kind}/${encodeURIComponent(id)}/forget`, { method: 'POST', body: '{}' });
    return LibrariesResponseSchema.parse(raw);
  },

  async openByLink(key: string): Promise<{ kind: 'library' | 'media'; id: string; name: string; libraries: LibrariesResponse }> {
    const raw = await reqJson<{ kind: 'library' | 'media'; id: string; name: string }>('/api/open', { method: 'POST', body: JSON.stringify({ key }) });
    return { kind: raw.kind, id: raw.id, name: raw.name, libraries: LibrariesResponseSchema.parse(raw) };
  },

  // On the PC's Sang: what a link is, for this device's own Library.
  async resolveMedia(input: { link: string; title?: string }): Promise<{ item: LibrarySource }> {
    return reqJson('/api/media/resolve', { method: 'POST', body: JSON.stringify(input) });
  },

  async refreshLibrary(id: string): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/libraries/${encodeURIComponent(id)}/refresh`, { method: 'POST', body: '{}' });
    return LibrariesResponseSchema.parse(raw);
  },

  async deleteLibrary(id: string): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/libraries/${encodeURIComponent(id)}/delete`, { method: 'POST', body: '{}' });
    return LibrariesResponseSchema.parse(raw);
  },

  /** Keep a copy of a film in Sang's own storage. `why`: 'unplayable' when a player gave up on it. */
  async saveCopy(input: { movie?: string; link?: string; title?: string; why?: 'asked' | 'unplayable'; hold?: string }): Promise<{ copy: FilmCopy }> {
    return reqJson('/api/copies', { method: 'POST', body: JSON.stringify(input) });
  },

  async copyStatus(c: { id: string; key?: string }): Promise<{ copy: FilmCopy; media: RoomMedia | null }> {
    return reqJson(`/api/copies/${c.id}/${c.key}`);
  },

  async adminStorage(): Promise<StorageView> {
    return reqJson('/api/admin/storage');
  },

  /** What "Clean up now" would clear. */
  async adminTidyLook(): Promise<TidyView> {
    return reqJson('/api/admin/storage/tidy');
  },

  async adminTidy(): Promise<StorageView & { cleared: number; bytes: number }> {
    return reqJson('/api/admin/storage/tidy', { method: 'POST', body: '{}' });
  },

  async adminCopy(id: string, what: 'keep' | 'mine' | 'delete' | 'shrink', input: { for?: 'week' | 'month' | 'forever'; keep?: boolean } & ShrinkTo = {}): Promise<StorageView> {
    return reqJson(`/api/admin/storage/${id}/${what}`, { method: 'POST', body: JSON.stringify(input) });
  },

  async adminTrust(id: number, trusted: boolean): Promise<{ ok: boolean }> {
    return reqJson(`/api/admin/users/${id}/trust`, { method: 'POST', body: JSON.stringify({ trusted }) });
  },

  async adminOverview(): Promise<AdminOverview> {
    const raw = await reqJson<unknown>('/api/admin/overview');
    return AdminOverviewSchema.parse(raw);
  },

  async adminCreateUser(input: { username: string; password: string; role?: 'user' | 'admin' }): Promise<{ ok: boolean; id: number; username: string }> {
    return reqJson('/api/admin/users', { method: 'POST', body: JSON.stringify(input) });
  },

  async adminRevokeUser(id: number): Promise<{ ok: boolean }> {
    return reqJson(`/api/admin/users/${id}/revoke`, { method: 'POST', body: '{}' });
  },

  async adminLoginLink(id: number): Promise<{ url: string; expires_at: number }> {
    return reqJson(`/api/admin/users/${id}/login-link`, { method: 'POST', body: '{}' });
  },

  async adminDeleteUser(id: number): Promise<{ ok: boolean }> {
    return reqJson(`/api/admin/users/${id}/delete`, { method: 'POST', body: '{}' });
  },

  async adminCreateInvite(): Promise<{ code: string; url: string; expires_at: number }> {
    return reqJson('/api/admin/invites', { method: 'POST', body: '{}' });
  },

  async adminDeleteInvite(code: string): Promise<{ ok: boolean }> {
    return reqJson(`/api/admin/invites/${encodeURIComponent(code)}/delete`, { method: 'POST', body: '{}' });
  },

  async adminUpdateSettings(input: { signups?: 'open' | 'closed'; switches?: Record<string, unknown> }): Promise<{ ok: boolean; signups?: 'open' | 'closed'; switches?: Record<string, unknown> }> {
    return reqJson('/api/admin/settings', { method: 'POST', body: JSON.stringify(input) });
  },

  async adminCloseRoom(id: string): Promise<{ ok: boolean }> {
    return reqJson(`/api/admin/rooms/${encodeURIComponent(id)}/close`, { method: 'POST', body: '{}' });
  },

  async adminKick(roomId: string, id: number, minutes = 10): Promise<{ ok: boolean }> {
    return reqJson(`/api/admin/rooms/${encodeURIComponent(roomId)}/kick`, {
      method: 'POST',
      body: JSON.stringify({ id, minutes }),
    });
  },
};
