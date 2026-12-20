// One hosted room as a Durable Object: the same room engine as the PC's
// server (../../room.js), with films from links only: Google Drive, YouTube
// or a direct video link. Every browser loads the film straight from its
// source; only small messages pass through here.
import { createRoomEngine, makeRoom, people, running, position, TIMING } from '../../room.js';
import { parseDrive, parseYouTube, lookUpDrive, driveMedia, driveThumb, lookUpYouTube, youTubeMedia, DriveError, YouTubeError } from '../../sources.js';
import { SCHEMA, checkValue } from '../../switches.js';

const TICK_MS = 5_000;

// The site's switches: defaults, then SANG_SWITCHES (JSON) from the Worker's
// settings. Uploads need a PC to receive them, so they're always off here.
export function siteSwitches(env) {
  const out = Object.fromEntries(Object.entries(SCHEMA).map(([k, [, d]]) => [k, d]));
  let extra = {};
  try { extra = JSON.parse(env.SANG_SWITCHES || '{}'); } catch { /* keep the defaults */ }
  for (const [k, v] of Object.entries(extra)) { try { out[k] = checkValue(k, v); } catch { /* skip */ } }
  out.uploads = false;
  return out;
}

// A direct link: an MP4/WebM file or an HLS playlist that a browser can load
// from anywhere (no Referer or cookies needed).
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
    this.known = { drive: {}, yt: {}, links: {} };   // titles and details of what's been played here
    this.nextId = 1;
    this.timer = null;
    this.saving = null;

    const send = (ws, msg) => { try { ws.send(JSON.stringify(msg)); } catch { /* gone */ } };
    this.engine = createRoomEngine({
      send,
      close: (ws, code, why) => { try { ws.close(code, why); } catch { /* gone */ } },
      settings: () => siteSwitches(env),
      media: (key) => this.media(key),
      title: (key) => this.media(key)?.title || 'a film',
      canSelect: () => false,              // no library here, only links
      changed: () => this.save(),
    });
  }

  media(key) {
    if (!key) return null;
    if (key.startsWith('drive:')) { const id = key.slice(6); return driveMedia(id, this.known.drive[id], this.env.SANG_DRIVE_KEY || ''); }
    if (key.startsWith('yt:')) { const id = key.slice(3); return youTubeMedia(id, this.known.yt[id]); }
    if (key.startsWith('link:')) {
      const l = this.known.links[key.slice(5)];
      return l ? { kind: l.kind, title: l.title, src: l.url, url: l.url } : null;
    }
    return null;
  }

  async load(id, name) {
    if (this.room) { if (name) this.room.name = name; return; }
    const saved = (await this.state.storage.get('room')) || {};
    this.room = makeRoom({ id, name: name || saved.name || id });
    // After a restart the film is where it was, paused: nobody is connected yet.
    Object.assign(this.room, { movie: saved.movie || null, pos: saved.pos || 0, rate: saved.rate || 1, chat: saved.chat || [], playing: false, at: Date.now() });
    if (saved.known) this.known = saved.known;
  }

  save() {
    if (this.saving) return;
    this.saving = setTimeout(async () => {
      this.saving = null;
      const r = this.room;
      if (!r) return;
      await this.state.storage.put('room', { name: r.name, movie: r.movie, pos: position(r), rate: r.rate, chat: r.chat.slice(-100), known: this.known });
    }, 1000);
  }

  ticking() {
    if (this.timer || !this.room) return;
    this.timer = setInterval(() => {
      if (!this.room.clients.size) { clearInterval(this.timer); this.timer = null; return; }
      for (const ws of this.engine.tick(this.room, Date.now(), TIMING)) { try { ws.close(4000, 'No answer'); } catch { /* gone */ } this.engine.disconnect(this.room, ws, 1006); }
    }, TICK_MS);
  }

  async fetch(req) {
    const url = new URL(req.url);
    const id = req.headers.get('X-Sang-Room');
    const name = decodeURIComponent(req.headers.get('X-Sang-Room-Name') || '');
    await this.load(id, name);
    const room = this.room;

    if (url.pathname === '/info') {
      const media = this.media(room.movie);
      return Response.json({
        people: people(room).length,
        names: people(room).map((c) => c.name),
        watching: media ? media.title : null,
        thumb: /^yt:[\w-]{11}$/.test(room.movie || '') ? `https://i.ytimg.com/vi/${room.movie.slice(3)}/mqdefault.jpg`
          : /^drive:[\w-]{20,}$/.test(room.movie || '') ? driveThumb(room.movie.slice(6)) : null,
        playing: running(room),
        position: room.movie ? Math.floor(position(room)) : null,
        rate: room.rate,
      });
    }
    // Its libraries changed: the pages in it list them again.
    if (url.pathname === '/library') {
      this.engine.broadcast(room, { type: 'library' });
      return new Response('ok');
    }
    if (url.pathname === '/close') {
      for (const ws of room.clients.keys()) { try { ws.close(4404, 'This room was deleted'); } catch { /* gone */ } }
      room.clients.clear();
      await this.state.storage.deleteAll();
      this.room = null;
      return new Response('closed');
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });

    const { 0: client, 1: ws } = new WebSocketPair();
    ws.accept();
    const me = { id: this.nextId++, address: req.headers.get('CF-Connecting-IP') || '', kind: 'internet' };
    ws.addEventListener('message', async (ev) => {
      this.engine.heard(room, me);
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (!msg || typeof msg.type !== 'string') return;
      if (this.engine.handle(room, ws, me, msg)) return;
      if (msg.type === 'link' && me.name) await this.link(ws, me, msg);
    });
    const gone = (ev) => this.engine.disconnect(room, ws, ev?.code ?? 1006);
    ws.addEventListener('close', gone);
    ws.addEventListener('error', () => gone());
    this.engine.connect(room, ws, me);
    this.ticking();
    return new Response(null, { status: 101, webSocket: client });
  }

  // A pasted link: a Drive file, a YouTube video or a direct video link.
  async link(ws, me, msg) {
    const room = this.room;
    const status = (m) => { try { ws.send(JSON.stringify({ type: 'link-status', ...m })); } catch { /* gone */ } };
    const text = String(msg.url || '').slice(0, 2000);
    const gd = parseDrive(text);
    const yt = gd ? null : parseYouTube(text);
    try {
      if (gd) {
        if (!this.env.SANG_DRIVE_KEY) throw new DriveError('Drive links aren’t set up on this Sang (it needs a Drive API key).');
        status({ ok: true, pending: true, text: 'Checking the Drive file…' });
        this.known.drive[gd.id] = await lookUpDrive(gd.id, this.env.SANG_DRIVE_KEY, `${this.env.SANG_PUBLIC_URL || 'https://localhost'}/`);
        this.engine.start(room, `drive:${gd.id}`, { playing: true });
        const title = this.media(`drive:${gd.id}`).title;
        status({ ok: true, text: `Playing "${title}" from Google Drive for everyone.` });
        return this.engine.system(room, `${me.name} started ${title} (Google Drive)`);
      }
      if (yt) {
        status({ ok: true, pending: true, text: 'Checking the YouTube video…' });
        this.known.yt[yt.id] = await lookUpYouTube(yt.id);
        this.engine.start(room, `yt:${yt.id}`, { pos: yt.start });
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
      this.engine.start(room, `link:${lid}`);
      status({ ok: true, text: `Playing "${link.title}" for everyone.` });
      return this.engine.system(room, `${me.name} shared ${link.title}${link.kind === 'hls' ? ' (stream)' : ''}`);
    } catch (err) {
      const known = err instanceof DriveError || err instanceof YouTubeError;
      if (!known) console.error(err);
      return status({ ok: false, text: known ? err.message : 'Something went wrong opening that link.' });
    }
  }
}
