// Uploaded separate audio tracks on the hosted Sang.
// Stored in R2 under audio/ (separate from films/ copies so copies.js clutter
// sweeps never touch them), with metadata in D1 (media_audio_tracks).
// Works for YouTube items even though YouTube video itself is never copied to R2.
import {
  AUDIO_TRACK_ID,
  MAX_AUDIO_TRACKS,
  MAX_HOSTED_AUDIO_BYTES,
  cleanAudioLabel,
  looksUnsafeAudio,
  resolveAudioFormat,
} from '../../audio-format.js';
import { isSource } from '../../sources.js';
import { mediaVisibleFor } from './access.js';
import { rangeOf } from './copies.js';

const json = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const bad = (status, text) => new Response(text, { status, headers: { 'Cache-Control': 'no-store' } });
const MEDIA_ID = /^[\w-]{1,64}$/;
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const audioStorageOn = (env) => Boolean(env?.FILMS);

function safeDecode(raw) {
  try { return decodeURIComponent(raw); } catch { return String(raw || ''); }
}

const trackView = (row, { canDelete = false, roomId = null } = {}) => ({
  id: row.id,
  mediaId: row.media_id,
  label: row.label,
  src: `/api/media/${encodeURIComponent(row.media_id)}/audio/${encodeURIComponent(row.id)}${roomId ? `?room=${encodeURIComponent(roomId)}` : ''}`,
  size: Number(row.size) || 0,
  contentType: row.content_type,
  source: 'uploaded',
  canDelete: Boolean(canDelete),
  createdAt: Number(row.created_at) || 0,
});

export async function tracksForMedia(env, mediaId, { canDelete = false, roomId = null } = {}) {
  if (!env?.DB || !mediaId) return [];
  const { results } = await env.DB.prepare(
    'SELECT id, media_id, owner_id, label, content_type, size, created_at FROM media_audio_tracks WHERE media_id = ? ORDER BY created_at ASC',
  ).bind(mediaId).all().catch(() => ({ results: [] }));
  return (results || []).map((r) => trackView(r, { canDelete, roomId }));
}

export async function audioTracksForVideo(env, user, { kind, ref }, { roomId = null } = {}) {
  if (!env?.DB || !user || !kind || !ref) return [];
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.media_id, t.owner_id, t.label, t.content_type, t.size, t.created_at, m.owner_id AS media_owner
     FROM media_audio_tracks t JOIN media m ON m.id = t.media_id
     WHERE m.kind = ?2 AND m.ref = ?3 AND ${mediaVisibleFor('m', 1)}
     ORDER BY (m.owner_id = ?1) DESC, t.created_at ASC
     LIMIT ${MAX_AUDIO_TRACKS}`,
  ).bind(user.id, kind, ref).all().catch(() => ({ results: [] }));
  return (results || []).map((r) => trackView(r, { canDelete: r.media_owner === user.id, roomId }));
}

async function deleteKeys(env, keys) {
  if (!env?.FILMS || !keys.length) return;
  for (let i = 0; i < keys.length; i += 1000) {
    await env.FILMS.delete(keys.slice(i, i + 1000)).catch(() => {});
  }
}

export async function deleteMediaAudioFiles(env, mediaIds) {
  if (!env?.DB || !mediaIds?.length) return;
  const { results } = await env.DB.prepare(
    'SELECT file_key FROM media_audio_tracks WHERE media_id IN (SELECT value FROM json_each(?))',
  ).bind(JSON.stringify(mediaIds)).all().catch(() => ({ results: [] }));
  await deleteKeys(env, (results || []).map((r) => r.file_key).filter(Boolean));
}

export async function deleteUserAudioFiles(env, userId) {
  if (!env?.DB || !userId) return;
  const { results } = await env.DB.prepare(
    'SELECT file_key FROM media_audio_tracks WHERE owner_id = ?',
  ).bind(userId).all().catch(() => ({ results: [] }));
  await deleteKeys(env, (results || []).map((r) => r.file_key).filter(Boolean));
}

async function readBodyCapped(body, maxBytes) {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const parts = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error('Couldn’t read the audio file');
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

export async function audioApi(env, req, user, mediaIdParam, trackId, sub, url, { ensureOwnedMedia, canRoomStream } = {}) {
  if (!user) return json(401, { error: 'Sign in first' });

  // GET /api/media/<mediaId>/audio
  if (!trackId && !sub && req.method === 'GET') {
    if (!MEDIA_ID.test(mediaIdParam || '')) return json(404, { error: 'That video isn’t there any more, or it’s private' });
    const m = await env.DB.prepare(
      `SELECT m.* FROM media m WHERE m.id = ?2 AND ${mediaVisibleFor('m', 1)}`,
    ).bind(user.id, mediaIdParam).first();
    if (!m || isSource(m.kind)) return json(404, { error: 'That video isn’t there any more, or it’s private' });
    const audioTracks = await tracksForMedia(env, m.id, { canDelete: m.owner_id === user.id });
    return json(200, { audioTracks, audioStorage: audioStorageOn(env) });
  }

  // POST /api/media/<mediaId>/audio
  if (!trackId && !sub && req.method === 'POST') {
    let m = null;
    if (String(mediaIdParam || '').startsWith('k~')) {
      m = ensureOwnedMedia ? await ensureOwnedMedia(env, user, mediaIdParam) : null;
      if (!m) return json(404, { error: 'That video isn’t there any more, or it’s private' });
    } else {
      if (!MEDIA_ID.test(mediaIdParam || '')) return json(404, { error: 'That video isn’t there any more, or it’s private' });
      m = await env.DB.prepare(
        `SELECT m.* FROM media m WHERE m.id = ?2 AND ${mediaVisibleFor('m', 1)}`,
      ).bind(user.id, mediaIdParam).first();
      if (!m) return json(404, { error: 'That video isn’t there any more, or it’s private' });
      if (m.owner_id !== user.id) return json(403, { error: 'Only whoever added this video can upload audio tracks' });
      if (isSource(m.kind)) return json(400, { error: 'Upload audio tracks on a single video, not a playlist' });
    }
    if (!audioStorageOn(env)) return json(503, { error: 'This Sang has no storage set up for uploaded audio tracks' });
    const countRow = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM media_audio_tracks WHERE media_id = ?',
    ).bind(m.id).first();
    if (Number(countRow?.n || 0) >= MAX_AUDIO_TRACKS) {
      return json(400, { error: `A video can have up to ${MAX_AUDIO_TRACKS} uploaded audio tracks` });
    }
    const filename = url.searchParams.get('name') || safeDecode(req.headers.get('X-Sang-Filename') || '');
    const rawLabel = url.searchParams.get('label') || safeDecode(req.headers.get('X-Audio-Label') || '');
    const format = resolveAudioFormat(filename, req.headers.get('Content-Type') || '');
    if (!format) {
      return json(400, { error: 'Upload an .m4a, .mp3, .wav, .ogg, .opus, .aac, or .flac audio file' });
    }
    const lenHeader = Number(req.headers.get('Content-Length') || 0);
    if (Number.isFinite(lenHeader) && lenHeader > MAX_HOSTED_AUDIO_BYTES) {
      return json(413, { error: 'That audio file is too large (max 100 MB)' });
    }
    let bytes;
    try {
      bytes = await readBodyCapped(req.body, MAX_HOSTED_AUDIO_BYTES);
    } catch (err) {
      return json(400, { error: err.message || 'Couldn’t read the audio file' });
    }
    if (bytes === null) return json(413, { error: 'That audio file is too large (max 100 MB)' });
    if (bytes.byteLength === 0) return json(400, { error: 'That audio file is empty' });
    if (looksUnsafeAudio(bytes)) return json(400, { error: 'That file doesn’t look like audio' });

    const id = hex(8);
    const fileKey = `audio/${id}${format.ext}`;
    const label = cleanAudioLabel(rawLabel, filename);
    const createdAt = Date.now();
    await env.FILMS.put(fileKey, bytes, { httpMetadata: { contentType: format.contentType } });
    try {
      await env.DB.prepare(
        'INSERT INTO media_audio_tracks (id, media_id, owner_id, label, file_key, content_type, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(id, m.id, user.id, label, fileKey, format.contentType, bytes.byteLength, createdAt).run();
    } catch (err) {
      await env.FILMS.delete(fileKey).catch(() => {});
      throw err;
    }
    const audioTracks = await tracksForMedia(env, m.id, { canDelete: true });
    const track = audioTracks.find((t) => t.id === id) || trackView({
      id, media_id: m.id, label, content_type: format.contentType, size: bytes.byteLength, created_at: createdAt,
    }, { canDelete: true });
    return json(201, { mediaId: m.id, track, audioTracks });
  }

  // GET / HEAD /api/media/<mediaId>/audio/<trackId>
  if (trackId && !sub && (req.method === 'GET' || req.method === 'HEAD')) {
    if (!MEDIA_ID.test(mediaIdParam || '') || !AUDIO_TRACK_ID.test(trackId)) {
      return bad(404, 'That audio track isn’t there any more');
    }
    let allowed = Boolean(await env.DB.prepare(
      `SELECT 1 FROM media m WHERE m.id = ?2 AND ${mediaVisibleFor('m', 1)}`,
    ).bind(user.id, mediaIdParam).first());
    if (!allowed) {
      const rid = url.searchParams.get('room') || '';
      if (rid && canRoomStream) allowed = Boolean(await canRoomStream(rid, trackId));
    }
    if (!allowed) return bad(404, 'That audio track isn’t there any more');
    const track = await env.DB.prepare(
      'SELECT * FROM media_audio_tracks WHERE id = ? AND media_id = ?',
    ).bind(trackId, mediaIdParam).first();
    if (!track) return bad(404, 'That audio track isn’t there any more');
    if (!audioStorageOn(env)) return bad(503, 'Audio storage isn’t set up on this Sang');
    const head = await env.FILMS.head(track.file_key);
    if (!head) return bad(404, 'That audio track isn’t there any more');
    const range = rangeOf(req.headers.get('Range'), head.size);
    if (range === false) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${head.size}` } });
    const headers = new Headers({
      'Content-Type': track.content_type,
      'Accept-Ranges': 'bytes',
      ETag: `"audio-${track.id}"`,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': String(range ? range.length : head.size),
    });
    if (range) headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
    if (req.method === 'HEAD') return new Response(null, { status: range ? 206 : 200, headers });
    const got = await env.FILMS.get(track.file_key, range ? { range } : undefined);
    if (!got) return bad(404, 'That audio track isn’t there any more');
    return new Response(got.body, { status: range ? 206 : 200, headers });
  }

  // POST /api/media/<mediaId>/audio/<trackId>/delete  or  DELETE /api/media/<mediaId>/audio/<trackId>
  if (trackId && ((sub === 'delete' && req.method === 'POST') || (!sub && req.method === 'DELETE'))) {
    if (!MEDIA_ID.test(mediaIdParam || '') || !AUDIO_TRACK_ID.test(trackId)) {
      return json(404, { error: 'That audio track isn’t there any more' });
    }
    const m = await env.DB.prepare(
      `SELECT m.* FROM media m WHERE m.id = ?2 AND ${mediaVisibleFor('m', 1)}`,
    ).bind(user.id, mediaIdParam).first();
    if (!m) return json(404, { error: 'That audio track isn’t there any more' });
    if (m.owner_id !== user.id) return json(403, { error: 'Only whoever added this video can remove its audio tracks' });
    const track = await env.DB.prepare(
      'SELECT * FROM media_audio_tracks WHERE id = ? AND media_id = ?',
    ).bind(trackId, m.id).first();
    if (!track) return json(404, { error: 'That audio track isn’t there any more' });
    if (env.FILMS) await env.FILMS.delete(track.file_key).catch(() => {});
    await env.DB.prepare('DELETE FROM media_audio_tracks WHERE id = ?').bind(track.id).run();
    const audioTracks = await tracksForMedia(env, m.id, { canDelete: true });
    return json(200, { ok: true, audioTracks });
  }

  return json(405, { error: 'Not allowed' });
}
