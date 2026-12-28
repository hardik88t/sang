// One hosted room as a Durable Object: the same room engine as the PC's
// server (../../room.js), with films from links only: Google Drive, YouTube
// or a direct video link. Every browser loads the film straight from its
// source; only small messages pass through here.
//
// Uses Cloudflare's WebSocket Hibernation API (state.acceptWebSocket + alarm)
// so idle or empty rooms hibernate at near-$0 DO duration cost.
import { createRoomEngine, headcount, keepTrail, makeRoom, people, running, position, readRules, TIMING } from '../../room.js';
import { parseDrive, parseMediaLink, parseYouTube, lookUpDrive, driveMedia, driveThumb, lookUpYouTube, youTubeMedia, gone, parseZipEntry, DriveError, YouTubeError } from '../../sources.js';
import { SCHEMA, checkValue } from '../../switches.js';
import { keepWatched, noteLink } from './libraries.js';
import { audioTracksForVideo } from './audio.js';
import { entryLink, ZipError } from './zips.js';
import { askForCopy, carryOn, copiesOn, copyFor, copyView, CopyError, holdLink, letGo, playable, withCopy } from './copies.js';
import { PRINT_BYTES, factsOf } from './film-file.js';

const TICK_MS = 10_000;
const IDLE_CLOSE_MS = 30 * 60_000;
// Cost guardrails: messages per connection (token bucket), connections that
// haven't said hello yet, connections per account, how often the room's
// summary row in D1 is written, and how many looked-up links are kept.
const MSG_RATE = 20;            // tokens a second
const MSG_BURST = 200;         // room for a burst of call and P2P signalling (ICE candidates)
const ABUSE_WINDOW_MS = 10_000;
const ABUSE_DROPS = 200;        // dropped messages in a window before the socket is closed (4008)
const MAX_UNNAMED = 8;
const MAX_PER_ACCOUNT = 8;
const SUMMARY_MIN_MS = 5_000;
const KNOWN_KEEP = 200;
const PLAYS_MS = 10_000;        // a link that has played for everyone this long is fine

export function siteSwitches(env) {
  const out = Object.fromEntries(Object.entries(SCHEMA).map(([k, [, d]]) => [k, d]));
  let extra = {};
  try { extra = JSON.parse(env.SANG_SWITCHES || '{}'); } catch { /* keep the defaults */ }
  for (const [k, v] of Object.entries(extra)) { try { out[k] = checkValue(k, v); } catch { /* skip */ } }
  out.uploads = false;
  return out;
}

// Only https: the page is served over https, so the browser would block an
// http video. (An http Sang, as in local testing, may also play http links.)
function webLink(url, allowHttp) {
  let u;
  try { u = new URL(url); } catch { throw new DriveError('That isn’t a link.'); }
  if (!(u.protocol === 'https:' || (allowHttp && u.protocol === 'http:'))) {
    throw new DriveError(allowHttp ? 'Only http and https links can play.' : 'Only https links can play here.');
  }
  return u;
}
const isHls = (u) => /\.m3u8(\?|$)/i.test(u.pathname + u.search);
const nameOf = (u) => (decodeURIComponent(u.pathname.split('/').pop() || '').replace(/\.[a-z0-9]{2,4}$/i, '') || u.hostname).slice(0, 120);

// A link Sang couldn't open or make sense of may still play in someone's
// browser (`maybe`): some sites turn servers away. The page tries, and says so.
const maybe = (err) => Object.assign(err, { maybe: true });

// `look` opens the link and says what it answered (film-file.js factsOf).
export async function checkLink(url, allowHttp = false, look = peek) {
  const u = webLink(url, allowHttp);
  const { ok, status, type, format, size, print } = await look(u.href).catch(() => { throw maybe(gone(new DriveError('Couldn’t reach that link.'))); });
  if (status === 403 || status === 401) throw maybe(gone(new DriveError('That link refused (it may have expired, or need the site’s cookies).')));
  if (status === 429) throw maybe(new DriveError('That link is asked for too often right now. Try again in a while.'));
  if (!ok) throw maybe(gone(new DriveError(`That link answered ${status}.`)));
  // What the file is goes by its first bytes: names and types are often wrong.
  if (format === 'page' || (!format && /text\/html/.test(type))) throw maybe(gone(new DriveError('That’s a web page, not a video. Copy the video’s own link.')));
  const hls = isHls(u) || format === 'hls' || /mpegurl/i.test(type);
  if (!hls && !format && !/^video\//.test(type) && !/octet-stream/.test(type)) throw maybe(new DriveError(`That link isn’t a video (${type || 'unknown type'}).`));
  return { url: u.href, kind: hls ? 'hls' : 'direct', title: nameOf(u), ...(hls ? {} : { size, print }) };
}

/** A link that plays in someone's browser though Sang itself couldn't open it. */
export function unseenLink(url, allowHttp = false) {
  const u = webLink(url, allowHttp);
  return { url: u.href, kind: isHls(u) ? 'hls' : 'direct', title: nameOf(u) };
}

async function peek(url) {
  const res = await fetch(url, { headers: { Range: `bytes=0-${PRINT_BYTES - 1}` }, redirect: 'follow', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) res.body?.cancel().catch(() => {});
  return factsOf(res, res.ok ? await start(res.body, PRINT_BYTES) : new Uint8Array(0));
}

// The first bytes of a body, and no more of it.
async function start(body, most) {
  const reader = body?.getReader();
  const parts = [];
  let n = 0;
  while (reader && n < most) {
    const { value, done } = await reader.read();
    if (done) break;
    parts.push(value.subarray(0, most - n));
    n += parts.at(-1).length;
  }
  reader?.cancel().catch(() => {});
  const out = new Uint8Array(n);
  parts.reduce((i, x) => { out.set(x, i); return i + x.length; }, 0);
  return out;
}

export class Room {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.room = null;
    this.known = { drive: {}, yt: {}, links: {}, copies: {}, by: {}, audio: {} };
    this.asking = new Set();        // films a copy is being asked for
    this.held = null;               // { movie, id, ok }: the link of the film on now, held open (copies.js holdLink)
    this.switchesOverride = null;
    this.nextId = 1;
    this.lastActivity = Date.now();
    this.saving = null;
    this.alarmAt = null;            // when the pending alarm fires, as far as this instance knows
    this.advancingFrom = undefined; // the film a queue advance is leaving, while it's under way
    this.summary = { last: null, at: 0, timer: null };

    const send = (ws, msg) => { try { ws.send(JSON.stringify(msg)); } catch { /* gone */ } };
    this.engine = createRoomEngine({
      send,
      close: (ws, code, why) => { try { ws.close(code, why); } catch { /* gone */ } },
      settings: () => this.switchesOverride || siteSwitches(env),
      media: (key) => this.media(key),
      title: (key) => this.media(key)?.title || 'a film',
      canSelect: () => false,
      copies: () => copiesOn(env),
      changed: () => { this.save(); this.considerCopy(); this.watchHold(); },
      presence: () => { this.syncRoomRow(); this.considerCopy(); },
    });
  }

  media(key) {
    if (!key) return null;
    if (key.startsWith('p2p:') && this.room?.p2p) {
      return { kind: 'p2p', title: this.room.p2p.title, hostId: this.room.p2p.hostId, hostName: this.room.p2p.hostName };
    }
    const withAudio = (m) => {
      if (!m) return m;
      const extra = (this.known.audio?.[key] || []).map(({ label, src }) => ({ label, src }));
      if (!extra.length) return m;
      const base = Array.isArray(m.audioTracks) ? m.audioTracks : [];
      return { ...m, audioTracks: [...base, ...extra] };
    };
    if (key.startsWith('drive:')) { const id = key.slice(6); return withAudio(withCopy(driveMedia(id, this.known.drive[id], this.env.SANG_DRIVE_KEY || ''), this.copyOf(key))); }
    if (key.startsWith('yt:')) { const id = key.slice(3); return withAudio(youTubeMedia(id, this.known.yt[id])); }
    if (key.startsWith('link:')) {
      const l = this.known.links[key.slice(5)];
      return l ? withAudio(withCopy({ kind: l.kind, title: l.title, src: l.url, url: l.url, ...(l.prepare ? { prepare: true, size: l.size, version: l.version, type: l.type } : {}) }, this.copyOf(key))) : null;
    }
    return null;
  }

  // Where a film comes from, if it's one that can be copied: { kind, ref, size }.
  sourceOf(movie) {
    if (movie?.startsWith('drive:')) return { kind: 'drive_file', ref: movie.slice(6), size: this.known.drive[movie.slice(6)]?.size || 0 };
    const l = movie?.startsWith('link:') ? this.known.links[movie.slice(5)] : null;
    return l ? { kind: 'link', ref: l.ref || l.url, size: l.size || 0, stream: l.kind === 'hls' } : null;
  }

  copyOf(movie) {
    const from = this.sourceOf(movie);
    return from ? this.known.copies?.[`${from.kind}:${from.ref}`] || null : null;
  }

  // Does the film on now need a copy in Sang's storage? Asked after every
  // change to the room. A link never does by itself, only when someone's player
  // gave up on it or someone asked for a copy (`why`), and a stream in pieces
  // only when someone asked. A Drive film plays from
  // Google for everyone, however many watch, and is copied only when asked: one
  // device's Drive error says nothing about the others, and a device that can't
  // read it as it is converts it itself (public/prepare.js).
  considerCopy(why = null, tell = null) {
    const { room, env } = this;
    if (!room?.movie || !copiesOn(env)) return;
    const from = this.sourceOf(room.movie);
    if (!from) { tell?.('Only a Drive video or a video link can be copied'); return; }
    const key = `${from.kind}:${from.ref}`;
    const reason = (from.kind === 'drive_file' || from.stream) && why === 'unplayable' ? null : why;
    if (!reason || this.asking.has(key)) return;
    const had = this.known.copies?.[key];
    if (had && (!why || (had.state !== 'failed' && had.state !== 'part' && !(why === 'unplayable' && had.state === 'ready')))) return;
    const movie = room.movie;
    const title = this.media(movie)?.title || 'Video';
    this.asking.add(key);
    const task = (async () => {
      const name = this.known.by?.[movie] || people(room)[0]?.account;
      const user = name && await env.DB.prepare('SELECT id, username, role FROM users WHERE username = ?').bind(name).first();
      if (!user) return;
      this.setCopy(key, await askForCopy(env, user, { kind: from.kind, ref: from.ref, title, why: reason, room: room.id, size: from.size, hold: this.takeHold(movie) }));
    })().catch((err) => {
      if (!(err instanceof CopyError)) console.error(err);
      const said = err instanceof CopyError ? err.message : 'That didn’t work';
      // Not asked for again by itself; the film goes on from its link.
      this.known.copies[key] = { id: '', state: 'failed', pct: 0, why: reason, error: said };
      if (tell) tell(said);
      if (this.room?.movie === movie) this.engine.broadcast(room, { type: 'copy', movie, copy: copyView(this.known.copies[key]) });
    }).finally(() => this.asking.delete(key));
    this.state?.waitUntil?.(task);
    return task;
  }

  // ---------- A link held open ----------

  // The film on now plays from its link, which Sang opened first and still
  // holds, in case someone's player can't. Once it plays for everyone, or it
  // isn't on any more, Sang lets go.
  watchHold() {
    const { held, room } = this;
    if (!held) return;
    const fine = room?.movie === held.movie && room.playing && people(room).length && people(room).every((c) => !c.loading);
    if (!fine) held.ok = 0;
    else held.ok ||= Date.now();
    if (room?.movie !== held.movie || (held.ok && Date.now() - held.ok > PLAYS_MS)) {
      this.held = null;
      letGo(this.env, held.id);
    }
  }

  takeHold(movie) {
    if (this.held?.movie !== movie) return null;
    const { id } = this.held;
    this.held = null;
    return id;
  }

  // News of a copy. Everyone moves over together when there's something new to play.
  setCopy(key, row) {
    const { room } = this;
    const before = this.known.copies?.[key];
    const { id, key: word, state, pct, why, size, file, file_size, type, duration, print, error, expires_at } = row;
    (this.known.copies ||= {})[key] = { id, key: word, state, pct, why, size, file, file_size, type, duration, print, error, expires_at };
    const on = this.sourceOf(room?.movie);
    if (!on || `${on.kind}:${on.ref}` !== key) return this.save();
    const now = this.known.copies[key];
    if ((playable(before) ? before.file : null) !== (playable(now) ? now.file : null)) this.engine.update(room, () => {});
    else this.engine.broadcast(room, { type: 'copy', movie: room.movie, copy: copyView(now) });
    return this.save();
  }

  // The room's summary row in D1 (for the home page): written only when it
  // changed, and at most every SUMMARY_MIN_MS, except at once when the room
  // empties (so an empty room never stays listed as busy).
  syncRoomRow() {
    const r = this.room;
    if (!r || !this.env?.DB) return;
    const list = people(r);
    const media = this.media(r.movie);
    const thumb = /^yt:[\w-]{11}$/.test(r.movie || '') ? `https://i.ytimg.com/vi/${r.movie.slice(3)}/mqdefault.jpg`
      : /^drive:[\w-]{20,}$/.test(r.movie || '') ? driveThumb(r.movie.slice(6)) : null;
    const n = headcount(r);
    const names = JSON.stringify([...new Set(list.map((c) => c.name))]);
    const watching = media ? media.title : null;
    const playingFlag = running(r) ? 1 : 0;
    const sum = this.summary;
    const key = JSON.stringify([r.id, n, names, watching, thumb, playingFlag]);
    if (key === sum.last) return;
    const now = Date.now();
    const wait = sum.at + SUMMARY_MIN_MS - now;
    if (wait > 0 && list.length > 0) {
      if (!sum.timer) sum.timer = setTimeout(() => { sum.timer = null; this.syncRoomRow(); }, wait);
      return;
    }
    if (sum.timer) { clearTimeout(sum.timer); sum.timer = null; }
    sum.last = key;
    sum.at = now;
    const task = this.env.DB.prepare(
      'UPDATE rooms SET active_people = ?, active_names = ?, watching = ?, watching_thumb = ?, playing = ?, last_used_at = ? WHERE id = ?',
    ).bind(n, names, watching, thumb, playingFlag, now, r.id).run().catch(() => {});
    this.state?.waitUntil?.(task);
  }

  async load(id, name) {
    if (this.room) { if (name) this.room.name = name; return; }
    const saved = (await this.state.storage.get('room')) || {};
    this.room = makeRoom({ id: id || saved.id || 'room', name: name || saved.name || id || 'room' });
    const savedPlaying = Boolean(saved.playing && saved.movie);
    const savedAt = typeof saved.at === 'number' && Number.isFinite(saved.at) ? saved.at : Date.now();
    Object.assign(this.room, {
      movie: saved.movie || null,
      pos: saved.pos || 0,
      rate: saved.rate || 1,
      chat: saved.chat || [],
      marks: saved.marks || null,
      queue: Array.isArray(saved.queue) ? saved.queue : [],
      list: Array.isArray(saved.list) ? saved.list : null,
      maxPeople: saved.maxPeople || null,
      rules: readRules(saved.rules),
      playing: savedPlaying,
      at: savedPlaying ? savedAt : Date.now(),
    });
    if (saved.known) this.known = { copies: {}, by: {}, audio: {}, ...saved.known };
    // The admin's switches as this room last heard them, so a room woken from
    // hibernation keeps them instead of falling back to SANG_SWITCHES.
    if (!this.switchesOverride) {
      const sw = await this.state.storage.get('switches');
      if (typeof sw === 'string') this.switchesOverride = siteSwitches({ SANG_SWITCHES: sw });
    }
    // Bans from a kick, kept in storage so they outlast the object being evicted.
    const kicked = await this.state.storage.get('kicked');
    if (kicked && typeof kicked === 'object') {
      const now = Date.now();
      this.room.kicked = new Map(Object.entries(kicked).filter(([, until]) => typeof until === 'number' && until > now));
    }
    // Rehydrate any hibernated WebSockets after a DO wake-up.
    if (typeof this.state.getWebSockets === 'function') {
      for (const ws of this.state.getWebSockets()) {
        const meta = ws.deserializeAttachment?.() || {};
        const me = { id: meta.id || this.nextId++, address: meta.address || '', kind: 'internet', account: meta.account || null, name: meta.name || meta.account || null, clientId: meta.clientId || '' };
        if (me.id >= this.nextId) this.nextId = me.id + 1;
        this.room.clients.set(ws, { ...me, loading: false, seen: Date.now(), voice: false, call: null });
      }
    }
    if (!this.room.clients.size) this.room.playing = false;
  }

  save() {
    if (this.saving) return;
    this.saving = setTimeout(async () => {
      this.saving = null;
      const r = this.room;
      if (!r) return;
      this.pruneKnown();
      await this.state.storage.put('room', {
        id: r.id, name: r.name, maxPeople: r.maxPeople || null, rules: readRules(r.rules), movie: r.movie, pos: position(r), rate: r.rate,
        playing: r.playing, at: Date.now(),
        chat: r.chat.slice(-100), marks: r.marks || null, queue: (r.queue || []).slice(0, 50), list: r.list || null, known: this.known,
      });
    }, 1000);
  }

  // Keep only the newest KNOWN_KEEP looked-up films of each kind (and always
  // the one playing), so the saved room can't grow without end.
  pruneKnown() {
    const playing = this.room?.movie || '';
    const on = this.sourceOf(playing);
    for (const [map, now] of [[this.known.copies, on && `${on.kind}:${on.ref}`], [this.known.by, playing], [this.known.audio, playing]]) {
      const keys = Object.keys(map || {});
      for (let i = 0; i < keys.length - KNOWN_KEEP; i++) if (keys[i] !== now) delete map[keys[i]];
    }
    for (const [kind, prefix] of [['drive', 'drive:'], ['yt', 'yt:'], ['links', 'link:']]) {
      const map = this.known[kind];
      if (!map) continue;
      const keys = Object.keys(map);
      for (let i = 0; i < keys.length - KNOWN_KEEP; i++) {
        if (playing !== prefix + keys[i]) delete map[keys[i]];
      }
    }
  }

  async persistKicked() {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    const bans = Object.fromEntries([...(room.kicked || new Map())].filter(([, until]) => until > now));
    if (Object.keys(bans).length) await this.state.storage.put('kicked', bans);
    else await this.state.storage.delete('kicked');
  }

  // Set the tick alarm only if none is due sooner: setting it on every message
  // would keep pushing it back, and the tick (drop pause, dead connections)
  // would never run while anyone is connected.
  async scheduleAlarm() {
    if (!this.room?.clients.size) return;
    const storage = this.state.storage;
    if (typeof storage?.setAlarm !== 'function') return;
    const now = Date.now();
    if (this.alarmAt && this.alarmAt > now) return;
    const pending = typeof storage.getAlarm === 'function' ? await storage.getAlarm().catch(() => null) : null;
    if (pending != null && pending > now) { this.alarmAt = pending; return; }
    this.alarmAt = now + TICK_MS;
    await storage.setAlarm(this.alarmAt).catch(() => { this.alarmAt = null; });
  }

  // A socket that sends more than MSG_RATE a second (beyond a MSG_BURST
  // burst) has the extra dropped; one that keeps it up is closed with 4008.
  overLimit(ws, me) {
    const now = Date.now();
    const b = me.bucket || (me.bucket = { tokens: MSG_BURST, at: now, drops: 0, since: now });
    b.tokens = Math.min(MSG_BURST, b.tokens + ((now - b.at) / 1000) * MSG_RATE);
    b.at = now;
    if (b.tokens >= 1) { b.tokens -= 1; return false; }
    if (now - b.since > ABUSE_WINDOW_MS) { b.drops = 0; b.since = now; }
    if (++b.drops > ABUSE_DROPS) {
      try { ws.close(4008, 'Too many messages'); } catch { /* gone */ }
      this.engine.disconnect(this.room, ws, 1006);
    }
    return true;
  }

  // New switches from the Worker (on each join, and when the admin changes
  // them): kept in storage, and if they differ, everyone in the room gets the
  // new state at once (calls or voice turned off end for those in them).
  async setSwitches(raw) {
    const next = siteSwitches({ SANG_SWITCHES: raw });
    const before = JSON.stringify(this.switchesOverride);
    this.switchesOverride = next;
    if (JSON.stringify(next) === before) return false;
    await this.state.storage.put('switches', JSON.stringify(next));
    if (this.room?.clients.size) this.engine.applySettings(this.room);
    return true;
  }

  // Close every connection of one account (signed out, removed or deleted by the admin).
  dropAccount(account, code, why) {
    const room = this.room;
    let n = 0;
    for (const [ws, c] of [...room.clients]) {
      if (c.account !== account) continue;
      try { ws.close(code, why); } catch { /* gone */ }
      this.engine.disconnect(room, ws, 1001);
      n++;
    }
    return n;
  }

  async alarm() {
    this.alarmAt = null;
    await this.load();
    if (!this.room || !this.room.clients.size) return;
    const now = Date.now();
    // If paused and completely idle for 30 min, let the DO hibernate without waking again.
    if (!running(this.room) && now - this.lastActivity > IDLE_CLOSE_MS) return;
    for (const ws of this.engine.tick(this.room, now, TIMING)) {
      // Not 4000: that's the page's own code for leaving on purpose.
      try { ws.close(4408, 'No answer'); } catch { /* gone */ }
      this.engine.disconnect(this.room, ws, 1006);
    }
    this.watchHold();
    if (this.room.clients.size) await this.scheduleAlarm();
  }

  async webSocketMessage(ws, raw) {
    await this.load();
    const room = this.room;
    const me = room.clients.get(ws);
    if (!me) return;
    if (this.overLimit(ws, me)) return;
    this.lastActivity = Date.now();
    this.engine.heard(room, me);
    let msg;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'hello' && ws.serializeAttachment) {
      ws.serializeAttachment({
        id: me.id,
        address: me.address,
        account: me.account || null,
        name: String(me.account || msg.name || me.name || '').slice(0, 24),
        clientId: typeof msg.clientId === 'string' ? msg.clientId.slice(0, 64) : '',
      });
    }
    // Support popping & playing the next explicit queued item (library Drive, YouTube, or URL)
    if (msg.type === 'queue-play-next' && me.name) {
      // H4 fix: ignore duplicate queue-play-next from multiple viewers when movie already advanced
      if (typeof msg.after === 'string' && room.movie !== msg.after) return;
      // The page names the item it expects to play next: anything else means
      // someone else's request already took it.
      if (msg.id != null && room.queue?.[0]?.id !== msg.id) return;
      // An advance from this film is still looking up its link (room.movie
      // only changes after that): don't pop a second item.
      if (typeof msg.after === 'string' && this.advancingFrom === msg.after) return;
      const next = Array.isArray(room.queue) ? room.queue.shift() : null;
      if (!next) return;
      const from = room.movie;
      keepTrail(room, next, this.media(from)?.title);
      this.advancingFrom = from;      // marked before any await
      this.save();
      this.engine.broadcastState(room);
      try {
        if (next.movie && next.movie.startsWith('drive:')) {
          await this.link(ws, me, { url: `https://drive.google.com/file/d/${next.movie.slice(6)}/view`, title: next.title });
        } else if (next.movie && next.movie.startsWith('yt:')) {
          await this.link(ws, me, { url: `https://www.youtube.com/watch?v=${next.movie.slice(3)}`, title: next.title });
        } else if (next.url) {
          await this.link(ws, me, { url: next.url, title: next.title });
        }
      } finally {
        if (this.advancingFrom === from) this.advancingFrom = undefined;
      }
      return;
    }
    // Support selecting Drive or YouTube items directly via { type: 'select', movie: 'drive:<id>' | 'yt:<id>' }
    if (msg.type === 'select' && typeof msg.movie === 'string' && me.name) {
      if (msg.movie.startsWith('drive:')) {
        await this.link(ws, me, { url: `https://drive.google.com/file/d/${msg.movie.slice(6)}/view`, pos: msg.pos });
        return;
      }
      if (msg.movie.startsWith('yt:')) {
        await this.link(ws, me, { url: `https://www.youtube.com/watch?v=${msg.movie.slice(3)}`, pos: msg.pos });
        return;
      }
    }
    // A device can't play the film as it is, or someone wants a copy kept.
    if ((msg.type === 'cant-play' || msg.type === 'save-copy') && me.name) {
      if (msg.movie !== room.movie) return;
      const now = this.copyOf(room.movie);
      const tell = (text) => { try { ws.send(JSON.stringify({ type: 'copy', movie: room.movie, copy: { state: 'failed', pct: 0, error: text } })); } catch { /* gone */ } };
      if (msg.type === 'cant-play' && now?.state === 'ready' && msg.copy === true) return;   // nothing more to try
      await this.considerCopy(msg.type === 'cant-play' ? 'unplayable' : 'asked', tell);
      return;
    }
    if (this.engine.handle(room, ws, me, msg)) {
      await this.scheduleAlarm();
      return;
    }
    if (msg.type === 'link' && me.name) await this.link(ws, me, msg);
  }

  // 1000 or 4000 from the page means it left on purpose (the engine's 1001):
  // the person goes at once, with no wait for them to come back.
  async webSocketClose(ws, code) {
    await this.load();
    const deliberate = code === 1000 || code === 4000 || code === 1001;
    if (this.room) this.engine.disconnect(this.room, ws, deliberate ? 1001 : (code ?? 1006));
  }

  async webSocketError(ws) {
    await this.load();
    if (this.room) this.engine.disconnect(this.room, ws, 1006);
  }

  async fetch(req) {
    const url = new URL(req.url);
    const id = req.headers.get('X-Sang-Room');
    const name = decodeURIComponent(req.headers.get('X-Sang-Room-Name') || '');
    const sw = req.headers.get('X-Sang-Switches');
    await this.load(id, name);
    const room = this.room;
    const changed = sw ? await this.setSwitches(sw) : false;

    if (url.pathname === '/switches') return Response.json({ ok: true, changed });
    // A new name, limit or rules, from its maker's page. `people`: who's in it now.
    if (url.pathname === '/edit') {
      const body = await req.json().catch(() => ({}));
      this.engine.edit(room, body);
      return Response.json({ ok: true, people: headcount(room) });
    }
    // The limit (0: none) and the rules as D1 has them, on every join.
    const max = req.headers.get('X-Sang-Room-Max');
    if (max !== null) room.maxPeople = Number(max) || null;
    const rules = req.headers.get('X-Sang-Room-Rules');
    if (rules !== null) this.engine.edit(room, { rules: readRules(rules) });

    if (url.pathname === '/info') {
      const media = this.media(room.movie);
      const list = people(room);
      return Response.json({
        people: list.length,
        names: list.map((c) => c.name),
        members: list.map((c) => ({ id: c.id, name: c.name })),
        watching: media ? media.title : null,
        thumb: /^yt:[\w-]{11}$/.test(room.movie || '') ? `https://i.ytimg.com/vi/${room.movie.slice(3)}/mqdefault.jpg`
          : /^drive:[\w-]{20,}$/.test(room.movie || '') ? driveThumb(room.movie.slice(6)) : null,
        playing: running(room),
        position: room.movie ? Math.floor(position(room)) : null,
        rate: room.rate,
      });
    }
    if (url.pathname === '/library') {
      this.engine.broadcast(room, { type: 'library' });
      return new Response('ok');
    }
    if (url.pathname === '/has-audio') {
      const trackId = url.searchParams.get('track') || '';
      const ok = Boolean(trackId && (this.known.audio?.[room.movie] || []).some((t) => t.id === trackId));
      return Response.json({ ok });
    }
    // How a copy of a film is doing, from its Copier (./copier.js).
    if (url.pathname === '/copy') {
      const body = await req.json().catch(() => ({}));
      const key = `${body.kind}:${body.ref}`;
      const on = this.sourceOf(room.movie);
      const showing = on && `${on.kind}:${on.ref}` === key;
      if (body.gone) {
        const title = showing ? this.media(room.movie).title : '';
        const was = this.known.copies?.[key];
        if (was && body.id && was.id !== body.id) return new Response('ok');
        if (this.known.copies) delete this.known.copies[key];
        if (showing && body.end) {
          this.engine.update(room, () => Object.assign(room, { movie: null, playing: false, pos: 0 }));
          this.engine.system(room, `${title} was deleted by the admin`);
        } else if (showing && playable(was)) this.engine.update(room, () => {});
        this.save();
      } else if (body.row) this.setCopy(key, body.row);
      if (body.say && showing) this.engine.system(room, String(body.say).slice(0, 500));
      return new Response('ok');
    }
    if (url.pathname === '/kick') {
      const body = await req.json().catch(() => ({}));
      const targetId = Number(body?.id);
      const mins = Math.max(1, Math.min(120, Number(body?.minutes) || 10));
      const target = [...room.clients.values()].find((c) => c.id === targetId);
      const ok = this.engine.kick(room, targetId, mins * 60_000);
      // The same account's other tabs and devices go too.
      if (ok && target?.account) this.dropAccount(target.account, 4003, 'Removed by admin');
      if (ok) await this.persistKicked();
      return Response.json({ ok }, { status: ok ? 200 : 404 });
    }
    if (url.pathname === '/drop-account') {
      const body = await req.json().catch(() => ({}));
      const account = typeof body?.account === 'string' ? body.account : '';
      const closed = account ? this.dropAccount(account, 4401, 'Signed out') : 0;
      return Response.json({ ok: true, closed });
    }
    // Blocked from this room: out on every device, and the page doesn't try again.
    if (url.pathname === '/block') {
      const body = await req.json().catch(() => ({}));
      const account = typeof body?.account === 'string' ? body.account : '';
      return Response.json({ ok: true, closed: account ? this.dropAccount(account, 4404, 'You can’t open this room') : 0 });
    }
    // The room is private: everyone but its owner and the people added goes.
    if (url.pathname === '/only') {
      const body = await req.json().catch(() => ({}));
      const stay = Array.isArray(body?.accounts) ? body.accounts : [];
      for (const account of new Set([...room.clients.values()].map((c) => c.account))) {
        if (!stay.includes(account)) this.dropAccount(account, 4404, 'This room is private now');
      }
      return Response.json({ ok: true });
    }
    if (url.pathname === '/close') {
      for (const ws of room.clients.keys()) { try { ws.close(4404, 'This room was deleted'); } catch { /* gone */ } }
      room.clients.clear();
      await this.state.storage.deleteAlarm?.().catch(() => {});
      await this.state.storage.deleteAll();
      this.room = null;
      this.switchesOverride = null;
      return new Response('closed');
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });

    const account = req.headers.get('X-Sang-User') || null;
    const address = req.headers.get('CF-Connecting-IP') || '';
    // Refusals are a WebSocket closed with a code the page understands, not an
    // HTTP error (which the browser only reports as 1006, and the page retries).
    const refuse = (code, why) => {
      const { 0: client, 1: ws } = new WebSocketPair();
      ws.accept();
      ws.close(code, why);
      return new Response(null, { status: 101, webSocket: client });
    };
    if (this.engine.isKicked(room, { account, address })) return refuse(4003, 'You were removed from this room');
    const all = [...room.clients.values()];
    if (account && all.filter((c) => c.account === account).length >= MAX_PER_ACCOUNT) {
      return refuse(4029, 'Too many connections for this account');
    }
    if (all.filter((c) => !c.name).length >= MAX_UNNAMED) return refuse(4013, 'Too many connections joining: try again');
    const { 0: client, 1: ws } = new WebSocketPair();
    const me = { id: this.nextId++, address, kind: 'internet', account };
    this.lastActivity = Date.now();

    if (typeof this.state.acceptWebSocket === 'function') {
      this.state.acceptWebSocket(ws);
      ws.serializeAttachment?.({ id: me.id, address: me.address, account, name: account });
    } else {
      ws.accept();
      ws.addEventListener('message', (ev) => this.webSocketMessage(ws, ev.data));
      ws.addEventListener('close', (ev) => this.webSocketClose(ws, ev?.code));
      ws.addEventListener('error', () => this.webSocketError(ws));
    }
    this.engine.connect(room, ws, me);
    await this.scheduleAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  // Whoever plays a link has it in their own Library from then on. Nobody else
  // in the room is told, or gets it from here.
  // `opened`: false when a copy plays in place of the link.
  keep(me, item, opened = true) {
    if (!me.account || !this.env?.DB) return;
    const task = (async () => {
      const row = await this.env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(me.account).first();
      if (row) await keepWatched(this.env, row.id, item);
      if (opened) await noteLink(this.env, item, true);
    })().catch((err) => console.error(err));     // the film plays either way
    this.state?.waitUntil?.(task);
  }

  // The copy a film has already, if it does; the room hears about it from now on.
  async copyAlready(movie, kind, ref) {
    const row = await copyFor(this.env, kind, ref).catch(() => null);
    if (!row || row.state === 'failed') { if (this.known.copies) delete this.known.copies[`${kind}:${ref}`]; return null; }
    await askForCopy(this.env, null, { kind, ref, why: 'join', room: this.room.id }).catch(() => {});
    this.setCopy(`${kind}:${ref}`, row);
    return row;
  }

  // The copy on now stopped partway, and this is a new link to the same file:
  // the copy carries on from there and nobody's place changes.
  async sameFilm(me, from, status, hold = null) {
    const row = this.copyOf(this.room.movie);
    const on = this.sourceOf(this.room.movie);
    if (row?.state !== 'part' || !from.size || from.size !== row.size || (from.print && row.print && from.print !== row.print)) return false;
    if (hold) letGo(this.env, hold);
    this.setCopy(`${on.kind}:${on.ref}`, await carryOn(this.env, row, from));
    status({ ok: true, text: 'That’s the same film, so its copy is carrying on.' });
    this.engine.system(this.room, `${me.name} found a new link, so the rest of ${this.media(this.room.movie).title} is on its way`);
    return true;
  }

  async loadAudio(me, movie, kind, ref) {
    if (!this.known.audio) this.known.audio = {};
    if (!me?.account || !this.env?.DB) {
      delete this.known.audio[movie];
      return;
    }
    const starter = await this.env.DB.prepare('SELECT id, username, role FROM users WHERE username = ?').bind(me.account).first().catch(() => null);
    if (!starter) {
      delete this.known.audio[movie];
      return;
    }
    const tracks = await audioTracksForVideo(this.env, starter, { kind, ref }, { roomId: this.room.id }).catch(() => []);
    if (tracks.length) {
      this.known.audio[movie] = tracks.map(({ id, mediaId, label, src }) => ({ id, mediaId, label, src }));
    } else {
      delete this.known.audio[movie];
    }
  }

  async link(ws, me, msg) {
    const room = this.room;
    const status = (m) => { try { ws.send(JSON.stringify({ type: 'link-status', ...m })); } catch { /* gone */ } };
    const text = String(msg.url || '').slice(0, 2000);
    const gd = parseDrive(text);
    const yt = gd ? null : parseYouTube(text);
    const startPos = typeof msg.pos === 'number' && Number.isFinite(msg.pos) && msg.pos > 0 ? msg.pos : 0;
    const playing = msg.play !== false;      // false: brought here paused (from watching solo)
    try {
      if (gd) {
        if (!this.env.SANG_DRIVE_KEY) throw new DriveError('Drive links aren’t set up on this Sang (it needs a Drive API key).');
        status({ ok: true, pending: true, text: 'Checking the Drive file…' });
        const copy = await this.copyAlready(`drive:${gd.id}`, 'drive_file', gd.id);
        this.known.drive[gd.id] = await lookUpDrive(gd.id, this.env.SANG_DRIVE_KEY, `${this.env.SANG_PUBLIC_URL || 'https://localhost'}/`, this.env.SANG_DRIVE_API || undefined)
          .catch((err) => { if (playable(copy)) return this.known.drive[gd.id] || { name: `${copy.title}.mp4`, size: copy.size }; throw err; });
        if (await this.sameFilm(me, { kind: 'drive_file', ref: gd.id, size: this.known.drive[gd.id].size }, status)) return undefined;
        this.known.by[`drive:${gd.id}`] = me.account;
        await this.loadAudio(me, `drive:${gd.id}`, 'drive_file', gd.id);
        this.engine.start(room, `drive:${gd.id}`, { playing, pos: startPos });
        const title = this.media(`drive:${gd.id}`).title;
        this.keep(me, { kind: 'drive_file', ref: gd.id, title, info: { size: this.known.drive[gd.id]?.size, version: this.known.drive[gd.id]?.version } });
        status({ ok: true, text: `Playing "${title}" from Google Drive for everyone.` });
        return this.engine.system(room, `${me.name} started ${title} (Google Drive)`);
      }
      if (yt) {
        status({ ok: true, pending: true, text: 'Checking the YouTube video…' });
        this.known.yt[yt.id] = await lookUpYouTube(yt.id);
        await this.loadAudio(me, `yt:${yt.id}`, 'youtube', yt.id);
        this.engine.start(room, `yt:${yt.id}`, { playing, pos: startPos || yt.start });
        this.keep(me, { kind: 'youtube', ref: yt.id, title: this.known.yt[yt.id] });
        status({ ok: true, text: `Playing "${this.known.yt[yt.id]}" for everyone.` });
        return this.engine.system(room, `${me.name} started ${this.known.yt[yt.id]} (YouTube)`);
      }
      const found = text.match(/https?:\/\/[^\s"'<>]+/i);
      if (!found) throw new DriveError('Paste a Google Drive, YouTube or video link.');
      status({ ok: true, pending: true, text: 'Checking the link…' });
      let allowHttp = false;
      try { allowHttp = new URL(this.env.SANG_PUBLIC_URL || 'https://x').protocol === 'http:'; } catch { /* https only */ }
      const parsed = parseMediaLink(found[0]);
      if (parsed.kind === 'zip') throw new DriveError('A zip is a playlist of its own: add it in your Library, then play a video from it.');
      const { ref } = parsed;
      const who = me.account && parseZipEntry(ref) ? await this.env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(me.account).first() : null;
      const inZip = await entryLink(this.env, who?.id, ref);
      const lid = crypto.randomUUID().slice(0, 8);
      // A copy plays even when its link doesn't work any more.
      const copy = await this.copyAlready(`link:${lid}`, 'link', ref);
      let hold = null;
      const look = copiesOn(this.env) && !inZip ? async () => { hold = await holdLink(this.env, ref); return hold; } : undefined;
      const link = playable(copy) ? { url: ref, kind: unseenLink(ref, allowHttp).kind, title: copy.title, size: copy.size } : inZip ? { ...inZip } : msg.seen === true ? unseenLink(found[0], allowHttp) : await checkLink(found[0], allowHttp, look);
      if (msg.title) link.title = String(msg.title).slice(0, 120);
      link.ref = ref;
      if (await this.sameFilm(me, { kind: 'link', ref, size: link.size, print: link.print }, status, hold?.id)) return undefined;
      this.known.links[lid] = link;
      this.known.by[`link:${lid}`] = me.account;
      await this.loadAudio(me, `link:${lid}`, 'link', ref);
      this.engine.start(room, `link:${lid}`, { playing, pos: startPos });
      this.watchHold();                                     // the last film's
      this.held = hold?.id ? { movie: `link:${lid}`, id: hold.id, ok: 0 } : null;
      this.keep(me, { kind: 'link', ref, title: link.title }, !playable(copy));
      status({ ok: true, text: `Playing "${link.title}" for everyone.` });
      return this.engine.system(room, `${me.name} shared ${link.title}${link.kind === 'hls' ? ' (stream)' : ''}`);
    } catch (err) {
      const known = err instanceof DriveError || err instanceof YouTubeError || err instanceof CopyError || err instanceof ZipError;
      if (!known) console.error(err);
      if (err.gone) await noteLink(this.env, parseMediaLink(text), false);
      return status({ ok: false, text: known ? err.message : 'Something went wrong opening that link.', ...(err.maybe ? { maybe: { url: msg.url, title: msg.title, pos: msg.pos, play: msg.play } } : {}) });
    }
  }
}
