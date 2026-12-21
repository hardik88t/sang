// One hosted room as a Durable Object: the same room engine as the PC's
// server (../../room.js), with films from links only: Google Drive, YouTube
// or a direct video link. Every browser loads the film straight from its
// source; only small messages pass through here.
//
// Uses Cloudflare's WebSocket Hibernation API (state.acceptWebSocket + alarm)
// so idle or empty rooms hibernate at near-$0 DO duration cost.
import { createRoomEngine, makeRoom, people, running, position, TIMING } from '../../room.js';
import { parseDrive, parseYouTube, lookUpDrive, driveMedia, driveThumb, lookUpYouTube, youTubeMedia, DriveError, YouTubeError } from '../../sources.js';
import { SCHEMA, checkValue } from '../../switches.js';

const TICK_MS = 10_000;
const IDLE_CLOSE_MS = 30 * 60_000;

export function siteSwitches(env) {
  const out = Object.fromEntries(Object.entries(SCHEMA).map(([k, [, d]]) => [k, d]));
  let extra = {};
  try { extra = JSON.parse(env.SANG_SWITCHES || '{}'); } catch { /* keep the defaults */ }
  for (const [k, v] of Object.entries(extra)) { try { out[k] = checkValue(k, v); } catch { /* skip */ } }
  out.uploads = false;
  return out;
}

async function checkLink(url) {
  let u;
  try { u = new URL(url); } catch { throw new DriveError('That isn’t a link.'); }
  if (!/^https?:$/.test(u.protocol)) throw new DriveError('Only http and https links can play.');
  const hls = /\.m3u8(\?|$)/i.test(u.pathname + u.search);
  let res;
  try {
    res = await fetch(u, { method: 'GET', headers: { Range: 'bytes=0-1023' }, redirect: 'follow', signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new DriveError('Couldn’t reach that link.');
  }
  res.body?.cancel();
  if (res.status === 403 || res.status === 401) throw new DriveError('That link refused (it may have expired, or need the site’s cookies).');
  if (!res.ok) throw new DriveError(`That link answered ${res.status}.`);
  const type = res.headers.get('Content-Type') || '';
  if (/text\/html/.test(type)) throw new DriveError('That’s a web page, not a video. Copy the video’s own link.');
  const isHls = hls || /mpegurl/i.test(type);
  if (!isHls && !/^video\//.test(type) && !/octet-stream/.test(type)) throw new DriveError(`That link isn’t a video (${type || 'unknown type'}).`);
  const name = decodeURIComponent(u.pathname.split('/').pop() || '').replace(/\.[a-z0-9]{2,4}$/i, '') || u.hostname;
  return { url: u.href, kind: isHls ? 'hls' : 'direct', title: name.slice(0, 120) };
}

export class Room {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.room = null;
    this.known = { drive: {}, yt: {}, links: {} };
    this.switchesOverride = null;
    this.nextId = 1;
    this.lastActivity = Date.now();
    this.saving = null;

    const send = (ws, msg) => { try { ws.send(JSON.stringify(msg)); } catch { /* gone */ } };
    this.engine = createRoomEngine({
      send,
      close: (ws, code, why) => { try { ws.close(code, why); } catch { /* gone */ } },
      settings: () => this.switchesOverride || siteSwitches(env),
      media: (key) => this.media(key),
      title: (key) => this.media(key)?.title || 'a film',
      canSelect: () => false,
      changed: () => this.save(),
      presence: () => this.syncRoomRow(),
    });
  }

  media(key) {
    if (!key) return null;
    if (key.startsWith('p2p:') && this.room?.p2p) {
      return { kind: 'p2p', title: this.room.p2p.title, hostId: this.room.p2p.hostId, hostName: this.room.p2p.hostName };
    }
    if (key.startsWith('drive:')) { const id = key.slice(6); return driveMedia(id, this.known.drive[id], this.env.SANG_DRIVE_KEY || ''); }
    if (key.startsWith('yt:')) { const id = key.slice(3); return youTubeMedia(id, this.known.yt[id]); }
    if (key.startsWith('link:')) {
      const l = this.known.links[key.slice(5)];
      return l ? { kind: l.kind, title: l.title, src: l.url, url: l.url } : null;
    }
    return null;
  }

  syncRoomRow() {
    const r = this.room;
    if (!r || !this.env?.DB) return;
    const list = people(r);
    const media = this.media(r.movie);
    const thumb = /^yt:[\w-]{11}$/.test(r.movie || '') ? `https://i.ytimg.com/vi/${r.movie.slice(3)}/mqdefault.jpg`
      : /^drive:[\w-]{20,}$/.test(r.movie || '') ? driveThumb(r.movie.slice(6)) : null;
    const names = JSON.stringify(list.map((c) => c.name));
    const watching = media ? media.title : null;
    const playingFlag = running(r) ? 1 : 0;
    const task = this.env.DB.prepare(
      'UPDATE rooms SET active_people = ?, active_names = ?, watching = ?, watching_thumb = ?, playing = ?, last_used_at = ? WHERE id = ?',
    ).bind(list.length, names, watching, thumb, playingFlag, Date.now(), r.id).run().catch(() => {});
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
      queue: Array.isArray(saved.queue) ? saved.queue : [],
      playing: savedPlaying,
      at: savedPlaying ? savedAt : Date.now(),
    });
    if (saved.known) this.known = saved.known;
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
      await this.state.storage.put('room', {
        id: r.id, name: r.name, movie: r.movie, pos: position(r), rate: r.rate,
        playing: r.playing, at: Date.now(),
        chat: r.chat.slice(-100), queue: (r.queue || []).slice(0, 50), known: this.known,
      });
    }, 1000);
  }

  async scheduleAlarm() {
    if (!this.room?.clients.size) return;
    if (typeof this.state.storage?.setAlarm === 'function') {
      await this.state.storage.setAlarm(Date.now() + TICK_MS).catch(() => {});
    }
  }

  async alarm() {
    await this.load();
    if (!this.room || !this.room.clients.size) return;
    const now = Date.now();
    // If paused and completely idle for 30 min, let the DO hibernate without waking again.
    if (!running(this.room) && now - this.lastActivity > IDLE_CLOSE_MS) return;
    for (const ws of this.engine.tick(this.room, now, TIMING)) {
      try { ws.close(4000, 'No answer'); } catch { /* gone */ }
      this.engine.disconnect(this.room, ws, 1006);
    }
    if (this.room.clients.size) await this.scheduleAlarm();
  }

  async webSocketMessage(ws, raw) {
    await this.load();
    const room = this.room;
    const me = room.clients.get(ws);
    if (!me) return;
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
      const next = Array.isArray(room.queue) ? room.queue.shift() : null;
      if (!next) return;
      this.save();
      this.engine.broadcastState(room);
      if (next.movie && next.movie.startsWith('drive:')) {
        await this.link(ws, me, { url: `https://drive.google.com/file/d/${next.movie.slice(6)}/view`, title: next.title });
      } else if (next.movie && next.movie.startsWith('yt:')) {
        await this.link(ws, me, { url: `https://www.youtube.com/watch?v=${next.movie.slice(3)}`, title: next.title });
      } else if (next.url) {
        await this.link(ws, me, { url: next.url, title: next.title });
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
    if (this.engine.handle(room, ws, me, msg)) {
      if (running(room)) await this.scheduleAlarm();
      return;
    }
    if (msg.type === 'link' && me.name) await this.link(ws, me, msg);
  }

  async webSocketClose(ws, code) {
    await this.load();
    if (this.room) this.engine.disconnect(this.room, ws, code ?? 1006);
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
    if (sw) this.switchesOverride = siteSwitches({ SANG_SWITCHES: sw });
    await this.load(id, name);
    const room = this.room;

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
    if (url.pathname === '/kick') {
      const body = await req.json().catch(() => ({}));
      const targetId = Number(body?.id);
      const mins = Math.max(1, Math.min(120, Number(body?.minutes) || 10));
      const ok = this.engine.kick(room, targetId, mins * 60_000);
      return Response.json({ ok }, { status: ok ? 200 : 404 });
    }
    if (url.pathname === '/close') {
      for (const ws of room.clients.keys()) { try { ws.close(4404, 'This room was deleted'); } catch { /* gone */ } }
      room.clients.clear();
      await this.state.storage.deleteAlarm?.().catch(() => {});
      await this.state.storage.deleteAll();
      this.room = null;
      return new Response('closed');
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });

    const account = req.headers.get('X-Sang-User') || null;
    const address = req.headers.get('CF-Connecting-IP') || '';
    if (this.engine.isKicked(room, { account, address })) {
      return new Response('You were removed from this room', { status: 403 });
    }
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

  async link(ws, me, msg) {
    const room = this.room;
    const status = (m) => { try { ws.send(JSON.stringify({ type: 'link-status', ...m })); } catch { /* gone */ } };
    const text = String(msg.url || '').slice(0, 2000);
    const gd = parseDrive(text);
    const yt = gd ? null : parseYouTube(text);
    const startPos = typeof msg.pos === 'number' && Number.isFinite(msg.pos) && msg.pos > 0 ? msg.pos : 0;
    try {
      if (gd) {
        if (!this.env.SANG_DRIVE_KEY) throw new DriveError('Drive links aren’t set up on this Sang (it needs a Drive API key).');
        status({ ok: true, pending: true, text: 'Checking the Drive file…' });
        this.known.drive[gd.id] = await lookUpDrive(gd.id, this.env.SANG_DRIVE_KEY, `${this.env.SANG_PUBLIC_URL || 'https://localhost'}/`);
        this.engine.start(room, `drive:${gd.id}`, { playing: true, pos: startPos });
        const title = this.media(`drive:${gd.id}`).title;
        status({ ok: true, text: `Playing "${title}" from Google Drive for everyone.` });
        return this.engine.system(room, `${me.name} started ${title} (Google Drive)`);
      }
      if (yt) {
        status({ ok: true, pending: true, text: 'Checking the YouTube video…' });
        this.known.yt[yt.id] = await lookUpYouTube(yt.id);
        this.engine.start(room, `yt:${yt.id}`, { playing: true, pos: startPos || yt.start });
        status({ ok: true, text: `Playing "${this.known.yt[yt.id]}" for everyone.` });
        return this.engine.system(room, `${me.name} started ${this.known.yt[yt.id]} (YouTube)`);
      }
      const found = text.match(/https?:\/\/[^\s"'<>]+/i);
      if (!found) throw new DriveError('Paste a Google Drive, YouTube or video link.');
      status({ ok: true, pending: true, text: 'Checking the link…' });
      const link = await checkLink(found[0]);
      if (msg.title) link.title = String(msg.title).slice(0, 120);
      const lid = crypto.randomUUID().slice(0, 8);
      this.known.links[lid] = link;
      this.engine.start(room, `link:${lid}`, { playing: true });
      status({ ok: true, text: `Playing "${link.title}" for everyone.` });
      return this.engine.system(room, `${me.name} shared ${link.title}${link.kind === 'hls' ? ' (stream)' : ''}`);
    } catch (err) {
      const known = err instanceof DriveError || err instanceof YouTubeError;
      if (!known) console.error(err);
      return status({ ok: false, text: known ? err.message : 'Something went wrong opening that link.' });
    }
  }
}
