import {
  AdminOverviewSchema,
  LibrariesResponseSchema,
  MeSchema,
  MoviesResponseSchema,
  RoomsResponseSchema,
  type AdminOverview,
  type LibrariesResponse,
  type MeResponse,
  type MoviesResponse,
  type RoomSummary,
} from '@sang/core';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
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
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export const api = {
  async me(): Promise<MeResponse> {
    const raw = await reqJson<unknown>('/api/me');
    return MeSchema.parse(raw);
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

  async logout(): Promise<{ ok: boolean }> {
    return reqJson('/api/auth/logout', { method: 'POST', body: '{}' });
  },

  async rooms(): Promise<RoomSummary[]> {
    const raw = await reqJson<unknown>('/api/rooms');
    return RoomsResponseSchema.parse(raw).rooms;
  },

  async room(id: string): Promise<RoomSummary> {
    return reqJson(`/api/rooms/${encodeURIComponent(id)}`);
  },

  async createRoom(input: { name: string; password?: string; libraries?: string[] }): Promise<{ id: string; name: string; locked: boolean }> {
    return reqJson('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(input),
    });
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
    const raw = await reqJson<unknown>(`/api/movies${suffix}`);
    return MoviesResponseSchema.parse(raw);
  },

  async libraries(): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>('/api/libraries');
    return LibrariesResponseSchema.parse(raw);
  },

  async createLibrary(input: { name: string; sources: Array<{ drive?: string; path?: string; folder?: string }> }): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>('/api/libraries', { method: 'POST', body: JSON.stringify(input) });
    return LibrariesResponseSchema.parse(raw);
  },

  async updateLibrary(id: string, input: { name?: string; sources?: unknown[]; hide?: string[]; show?: string[] }): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/libraries/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify(input) });
    return LibrariesResponseSchema.parse(raw);
  },

  async refreshLibrary(id: string): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/libraries/${encodeURIComponent(id)}/refresh`, { method: 'POST', body: '{}' });
    return LibrariesResponseSchema.parse(raw);
  },

  async deleteLibrary(id: string): Promise<LibrariesResponse> {
    const raw = await reqJson<unknown>(`/api/libraries/${encodeURIComponent(id)}/delete`, { method: 'POST', body: '{}' });
    return LibrariesResponseSchema.parse(raw);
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

  async adminDeleteUser(id: number): Promise<{ ok: boolean }> {
    return reqJson(`/api/admin/users/${id}/delete`, { method: 'POST', body: '{}' });
  },

  async adminCreateInvite(): Promise<{ code: string; url: string; expires_at: number }> {
    return reqJson('/api/admin/invites', { method: 'POST', body: '{}' });
  },

  async adminDeleteInvite(code: string): Promise<{ ok: boolean }> {
    return reqJson(`/api/admin/invites/${encodeURIComponent(code)}/delete`, { method: 'POST', body: '{}' });
  },

  async adminUpdateSettings(input: { signups?: 'open' | 'closed'; switches?: Record<string, unknown> }): Promise<{ ok: boolean }> {
    return reqJson('/api/admin/settings', { method: 'POST', body: JSON.stringify(input) });
  },

  async adminKick(roomId: string, id: number, minutes = 10): Promise<{ ok: boolean }> {
    return reqJson(`/api/admin/rooms/${encodeURIComponent(roomId)}/kick`, {
      method: 'POST',
      body: JSON.stringify({ id, minutes }),
    });
  },
};
