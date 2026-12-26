// A room: its clock, people, chat and calls, and the messages that change
// them. Shared by the Node server (server.js) and the hosted Worker
// (worker/), so it knows nothing about sockets, files or storage: whoever
// runs it passes in how to send a message and what a film is.
//
// The room owns the playback clock. `pos` is the position (seconds) at
// wall-clock time `at`; while the room is running, the current position is
// pos + elapsed × rate. "Running" means someone pressed play, nobody asked
// to hold on, and nobody is still loading.

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
export const CHAT_KEEP = 200;

// Someone whose connection breaks doesn't hold the room up: it keeps playing
// for everyone else (and on their device from its saved copy). Only if they
// are still gone dropPauseMs after we last heard from them does the room
// pause, and anyone can press play to carry on without them.
export const TIMING = { deadMs: 15_000, quietMs: 7_000, dropPauseMs: 30_000 };

/** The playlist a video was opened from, as the room keeps it: where each came from and its title. null if there is none. */
function playlistOf(list) {
  const out = (Array.isArray(list) ? list.slice(0, 50) : []).flatMap((x) => {
    const movie = typeof x?.movie === 'string' ? x.movie.trim().slice(0, 500) : '';
    const url = typeof x?.url === 'string' ? x.url.trim().slice(0, 2000) : '';
    return movie || url ? [{ movie: movie || null, url: url || null, title: text(x.title).trim().slice(0, 140) || movie || url }] : [];
  });
  return out.length ? out : null;
}

/**
 * A film from the queue is about to play: remember where we have been, so watched
 * videos stay in the list as "Earlier". `title` is the title of the film now playing.
 */
export function keepTrail(room, next, title) {
  const keyOf = (x) => x.movie || x.url || '';
  const trail = Array.isArray(room.list) ? [...room.list] : [];
  const add = (x) => { if (keyOf(x) && !trail.some((t) => keyOf(t) === keyOf(x))) trail.push(x); };
  if (room.movie) {
    const link = room.movie.startsWith('url:') ? room.movie.slice(4) : null;
    add({ movie: link ? null : room.movie, url: link, title: text(title).trim().slice(0, 140) || room.movie });
  }
  add({ movie: next.movie || null, url: next.url || null, title: text(next.title).trim().slice(0, 140) || next.movie || next.url });
  room.list = playlistOf(trail.slice(-50));
}

export function makeRoom({ id, name, pass = null, version = 1, created = Date.now(), ...rest }) {
  return {
    id, name, pass, version, created, ...rest,
    movie: null, playing: false, pos: 0, at: Date.now(), hold: null, rate: 1,
    boost: null,                    // someone holding the video for 2×: { id, name, prev }
    queue: [],                      // what plays after this: [{ id, movie, url, title, kind, addedBy }]
    list: null,                     // the playlist a video was opened from, in order, so the queue can show the earlier ones: [{ movie, url, title }]
    p2p: null,                      // direct P2P local file stream: { hostId, hostName, title, duration }
    clients: new Map(),             // connection -> { id, name, clientId, loading, voice, call, seen, quiet }
    dropped: new Map(),             // name -> when we last heard from someone whose connection broke
    chat: [],                       // recent chat, replayed to newcomers
    marks: null,                    // where in the film people reacted: { movie, list: [[second, emoji, how many]] }
    counting: null,                 // the timer of a 3-2-1 start
  };
}

export const people = (room) => [...room.clients.values()].filter((c) => c.name);
export const inCall = (room) => people(room).filter((c) => c.call);
// One person may be here more than once (a second tab, or a phone still
// letting go of its old connection). With accounts that's the account; without
// them, the same name from the same address.
export const personOf = (c) => (c.account ? `u:${c.account}` : `n:${c.name}|${c.address || ''}`);
export const headcount = (room) => new Set(people(room).map(personOf)).size;
// How many people a room holds: its own limit (null: none), never past the site's.
export const roomMax = (room, f) => Math.min(room.maxPeople || Infinity, f.maxPeople);
// A limit someone asked for: null for none, else a whole number from 2 to the
// site's most. undefined when it isn't one.
export function cleanMax(v, siteMax) {
  if (v === null) return null;
  return Number.isInteger(v) ? Math.max(2, Math.min(siteMax, v)) : undefined;
}
// A new room starts with this many, unless whoever makes it says otherwise. A
// site that allows no more than that needs no limit on the room itself.
export const NEW_ROOM_MAX = 4;
export const newMax = (v, siteMax) => (v === undefined ? (siteMax > NEW_ROOM_MAX ? NEW_ROOM_MAX : null) : cleanMax(v, siteMax));
// A room's own rules. They only narrow the site's switches: `false` turns calls or
// chat off here, `callMax` lowers how many a call holds, and what isn't there
// follows the site.
/** Rules as they were kept (an object, or its JSON), with anything odd left out. */
export function readRules(v) {
  let r = v;
  if (typeof v === 'string') { try { r = JSON.parse(v); } catch { r = null; } }
  const out = {};
  if (r?.videoCalls === false) out.videoCalls = false;
  if (r?.chat === false) out.chat = false;
  if (Number.isInteger(r?.callMax) && r.callMax >= 2) out.callMax = r.callMax;
  return out;
}
/** Changes someone asked for, each a rule or null (follow the site again). undefined when they aren't that. */
export function cleanRules(v, site) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out = {};
  for (const [key, value] of Object.entries(v)) {
    if (key === 'videoCalls' || key === 'chat') {
      if (typeof value !== 'boolean') return undefined;
      out[key] = value ? null : false;
    } else if (key === 'callMax') {
      const n = cleanMax(value, site.callMax);
      if (n === undefined) return undefined;
      out[key] = n === null || n >= site.callMax ? null : n;
    } else return undefined;
  }
  return out;
}
export const BAD_RULES = 'A room’s rules are calls and chat on or off, and how many a call holds (2 or more)';
/** What the site lets any room do, for the page where a room's rules are set. */
export const siteRules = (s) => ({ videoCalls: s.videoCalls !== false, chat: s.chat !== false, callMax: s.callMax, maxPeople: s.maxPeople });
export const waitingFor = (room) => (room.movie ? people(room).filter((c) => c.loading && !c.quiet && !c.skipped).map((c) => c.name) : []);
export const running = (room) => Boolean(room.movie && room.playing && !room.hold && waitingFor(room).length === 0);
export const position = (room, now = Date.now()) => room.pos + (running(room) ? ((now - room.at) / 1000) * room.rate : 0);
// Messages come from anyone: only real strings and finite numbers are read
// from them (an object would make String() or Number() throw).
export const text = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
export const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
export const cleanName = (s) => text(s).replace(/\s+/g, ' ').trim().slice(0, 24);
const toSeconds = (v) => (Number.isFinite(v) && v >= 0 ? v : null);

// Messages one connection may send: a bucket of `burst` that refills at
// `rate` a second. Past it, messages are dropped; a connection that keeps
// sending far more than that (`strikes` dropped, net of the refill) is closed.
export const FLOOD = { rate: 20, burst: 200, strikes: 200 };
// Closing on purpose (1000, 1001, or 4000 from Sang's own Leave): no waiting
// for them to come back.
export const LEAVE_CODES = new Set([1000, 1001, 4000]);

// What the people in a room may use: the site's settings, and the room's own
// rules within them.
export function features(s, rules = {}) {
  const calls = rules.videoCalls !== false;
  return {
    chat: s.chat !== false && rules.chat !== false,
    voice: s.voiceChat !== false && calls,
    calls: s.videoCalls !== false && calls,
    uploads: s.uploads !== false,
    callMax: Math.min(s.callMax || 4, rules.callMax || Infinity),
    maxPeople: s.maxPeople || 8,
  };
}

// Reactions are kept on the film's timeline: the same emoji within MARK_SECS is
// one mark, and past MARKS_KEEP the smallest one goes.
export const MARK_SECS = 5;
export const MARKS_KEEP = 300;
export function addMark(room, emoji, sec) {
  if (!room.movie) return;
  if (room.marks?.movie !== room.movie) room.marks = { movie: room.movie, list: [] };
  const at = Math.floor(sec / MARK_SECS) * MARK_SECS;
  const { list } = room.marks;
  const same = list.find((m) => m[0] === at && m[1] === emoji);
  if (same) { same[2]++; return; }
  if (list.length >= MARKS_KEEP) list.splice(list.reduce((low, m, i) => (m[2] < list[low][2] ? i : low), 0), 1);
  list.push([at, emoji, 1]);
}

// "3, 2, 1" before a film starts for everyone.
export const COUNT_SECS = 3;

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

// hooks:
//   send(conn, msg)        deliver one message to one connection
//   close(conn, code, why) close a connection
//   settings()             the current settings (see settings.js)
//   media(movie)           what players should load for a pick, or null
//   title(movie)           a pick's name for the chat
//   canSelect(movie, room) may this room pick this (it exists, and is in the room's libraries)?
//   remember(room)         keep the place in the current film (optional)
//   changed(room)          after any change to the clock (optional; the Worker saves)
//   copies()               does this Sang have storage for copies of films (optional)?
// One emoji (a single picture or flag), or null. The page checks the same (prefs.js).
const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
export function oneEmoji(text) {
  const s = typeof text === 'string' ? text.trim() : '';
  if (!s || s.length > 32 || /[\p{L}\p{N}]/u.test(s.replace(/[#*0-9]\uFE0F?\u20E3/gu, ''))) return null;
  if (graphemes && [...graphemes.segment(s)].length !== 1) return null;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(s) ? s : null;
}

export function createRoomEngine(hooks) {
  const { send } = hooks;
  const feat = (room) => features(hooks.settings(), room?.rules);
  // Who turned it off: the whole Sang, or this room.
  const offIn = (key) => (hooks.settings()[key] === false ? 'in this Sang' : 'in this room');

  // sendMany(conns, msg), when given, sends one message to many connections
  // (the Node server turns it into text once instead of once per person).
  const broadcast = (room, msg) => {
    if (hooks.sendMany) return hooks.sendMany([...room.clients.keys()], msg);
    for (const conn of room.clients.keys()) send(conn, msg);
  };

  function stateMessage(room) {
    const f = feat(room);
    return {
      type: 'state',
      room: { id: room.id, name: room.name, locked: Boolean(room.pass), maxPeople: room.maxPeople ?? null },
      movie: room.movie,
      media: hooks.media(room.movie),
      playing: room.playing,
      running: running(room),
      pos: position(room),
      hold: room.hold,
      rate: room.rate,
      boost: room.boost ? { id: room.boost.id, name: room.boost.name } : null,
      waiting: waitingFor(room),
      // Who is still making their own MP4 of the film (a Drive MKV), and how far along.
      preparing: people(room).filter((c) => c.loading && c.prep !== null && c.prep !== undefined && !c.quiet).map((c) => ({ name: c.name, pct: c.prep })),
      users: people(room).map((c) => ({ id: c.id, name: c.name, voice: c.voice, call: c.call, companion: Boolean(c.companion) })),
      // How long the film is, as told by a device that plays it (a companion has no video to ask).
      length: room.length && room.length.movie === room.movie ? room.length.secs : null,
      queue: room.queue || [],
      list: room.list || null,
      p2p: room.p2p || null,
      callMax: f.callMax,
      copies: Boolean(hooks.copies?.()),        // can this Sang keep copies of films?
      features: f,
    };
  }
  const broadcastState = (room) => broadcast(room, stateMessage(room));

  // Freeze the clock at the current position, apply a change, restart the clock.
  function update(room, change) {
    room.pos = position(room);
    room.at = Date.now();
    if (room.pos > 0) hooks.remember?.(room);   // keep the old film's place before switching
    change();
    room.at = Date.now();
    hooks.changed?.(room);
    hooks.presence?.(room);
    broadcastState(room);
  }

  function postChat(room, said) {
    const entry = said.system ? said : { id: newId(), ...said };   // people react to a message by its id
    room.chat.push(entry);
    if (room.chat.length > CHAT_KEEP) room.chat.shift();
    hooks.changed?.(room);
    broadcast(room, { type: 'chat', ...entry });
  }
  const system = (room, text) => postChat(room, { system: true, text, ts: Date.now() });

  // Anything that moves the film ends a count that is still going.
  function stopCount(room) {
    if (!room.counting) return;
    clearTimeout(room.counting);
    room.counting = null;
    broadcast(room, { type: 'countdown', secs: 0 });
  }

  // Start something new for everyone (a pick, a link, a file from a phone).
  function start(room, movie, { playing = false, pos = 0 } = {}) {
    stopCount(room);
    for (const c of room.clients.values()) { c.loading = false; c.skipped = false; c.prep = null; }
    update(room, () => Object.assign(room, { movie, playing, pos, hold: null, p2p: null }));
    hooks.remember?.(room);
  }

  function endBoost(room, me) {
    if (!room.boost || room.boost.id !== me.id) return;
    const prev = room.boost.prev;
    update(room, () => { room.rate = prev; room.boost = null; });
  }

  // A connection arrives: it gets the state, and joins once it says hello.
  function connect(room, conn, me) {
    Object.assign(me, { name: me.name || '', loading: false, voice: false, call: null, seen: Date.now(), quiet: false, companion: false });
    room.clients.set(conn, me);
    send(conn, stateMessage(room));
  }

  // 1000, 1001 or 4000 (LEAVE_CODES): they left on purpose. Anything else
  // may be a dropped connection: they get dropPauseMs to come back.
  function disconnect(room, conn, code) {
    const me = room.clients.get(conn);
    if (!me) return;
    if (me.name && !LEAVE_CODES.has(code) && !people(room).some((c) => c !== me && c.name === me.name)) room.dropped.set(me.name, me.seen);
    endBoost(room, me);
    const wasP2pHost = Boolean(room.p2p && room.p2p.hostId === me.id);
    update(room, () => {
      room.clients.delete(conn);
      if (wasP2pHost) {
        room.p2p = null;
        if (room.movie === `p2p:${me.id}`) {
          room.movie = null;
          room.playing = false;
          room.pos = 0;
        }
      }
    });
    if (me.name) system(room, `${me.name} left` + (me.call ? (inCall(room).length ? ' (and the call)' : ', which ended the call') : ''));
  }

  // May this connection's message be handled (FLOOD)? false: drop it.
  function allow(room, conn, me, now = Date.now(), flood = FLOOD) {
    const b = me.bucket || (me.bucket = { tokens: flood.burst, over: 0, at: now });
    const secs = Math.max(0, now - b.at) / 1000;
    b.at = now;
    b.tokens = Math.min(flood.burst, b.tokens + secs * flood.rate);
    b.over = Math.max(0, b.over - secs * flood.rate);
    if (b.tokens >= 1) { b.tokens -= 1; return true; }
    if (++b.over > flood.strikes && !b.closed) {
      b.closed = true;
      hooks.close?.(conn, 4008, 'Too many messages');
    }
    return false;
  }

  // Heard from a connection: it isn't quiet any more.
  function heard(room, me) {
    me.seen = Date.now();
    if (me.quiet) update(room, () => { me.quiet = false; });
  }

  // Every few seconds: connections silent too long are returned to be closed,
  // quiet ones stop holding the room up, and someone gone past dropPauseMs
  // pauses the room.
  function tick(room, now = Date.now(), timing = TIMING) {
    const dead = [];
    for (const [conn, c] of room.clients) {
      if (now - c.seen > timing.deadMs) dead.push(conn);
      else if (!c.quiet && now - c.seen > timing.quietMs) update(room, () => { c.quiet = true; });
    }
    for (const [name, since] of room.dropped) {
      if (people(room).some((c) => c.name === name)) { room.dropped.delete(name); continue; }
      if (now - since < timing.dropPauseMs) continue;
      room.dropped.delete(name);
      if (room.movie && room.playing) {
        update(room, () => { room.playing = false; });
        system(room, `Paused: ${name} lost their connection. Press play to carry on without them.`);
      }
    }
    return dead;
  }

  // Switches turned off while people use them: end what's going.
  function applySettings(room) {
    const f = feat(room);
    for (const c of room.clients.values()) {
      if (!f.calls && c.call) c.call = null;
      if (!f.voice && c.voice) c.voice = false;
    }
    broadcastState(room);
  }

  // Kick a member by id (closes socket with 4003 and cleans up boost/p2p/hold).
  function kick(room, targetId, ms = 10 * 60_000) {
    let found = null;
    for (const [conn, c] of [...room.clients.entries()]) {
      if (c.id === targetId) {
        found = { conn, client: c };
        break;
      }
    }
    if (!found) return false;
    const { conn, client } = found;
    if (!room.kicked) room.kicked = new Map();
    const until = Date.now() + Math.max(10_000, num(ms) || 10 * 60_000);
    if (client.account) room.kicked.set(`u:${client.account}`, until);
    if (client.address) room.kicked.set(`ip:${client.address}`, until);
    endBoost(room, client);
    const wasP2pHost = Boolean(room.p2p && room.p2p.hostId === client.id);
    update(room, () => {
      room.clients.delete(conn);
      if (room.hold?.id === client.id) room.hold = null;
      if (wasP2pHost) {
        room.p2p = null;
        if (room.movie === `p2p:${client.id}`) {
          room.movie = null;
          room.playing = false;
          room.pos = 0;
        }
      }
    });
    hooks.close?.(conn, 4003, 'Removed by admin');
    if (client.name) system(room, `${client.name} was removed from the room`);
    return true;
  }

  function isKicked(room, { account, address } = {}, now = Date.now()) {
    if (!room.kicked || !room.kicked.size) return false;
    for (const [k, until] of room.kicked) {
      if (until <= now) room.kicked.delete(k);
    }
    if (account && (room.kicked.get(`u:${account}`) || 0) > now) return true;
    if (address && (room.kicked.get(`ip:${address}`) || 0) > now) return true;
    return false;
  }

  // Is there room for this person? Yes if they're already in it. Someone whose
  // connection just dropped keeps their place while the room waits for them.
  function fits(room, who, max, now = Date.now()) {
    const here = new Set(people(room).map(personOf));
    if (here.has(personOf(who))) return true;
    const names = new Set(people(room).map((c) => c.name));
    const away = [...room.dropped].filter(([name, since]) => name !== who.name && !names.has(name) && now - since < TIMING.dropPauseMs);
    return here.size + away.length < max;
  }

  // New rules (all of the room's, as readRules gives them), at once. Turning calls
  // off ends the one going on; a lower number on a call sends nobody out of it.
  function setRules(room, rules) {
    const before = feat(room);
    if (JSON.stringify(readRules(room.rules)) === JSON.stringify(rules)) return;
    room.rules = rules;
    const now = feat(room);
    applySettings(room);
    if (now.calls !== before.calls) system(room, now.calls ? 'Calls are on in this room again' : 'Calls are off in this room now');
    if (now.chat !== before.chat) system(room, now.chat ? 'Chat is on in this room again' : 'Chat is off in this room now');
    if (now.calls && now.callMax !== before.callMax) system(room, `A call here now holds ${now.callMax} people at most`);
    hooks.changed?.(room);
  }

  // A new name, limit or rules, for everyone in it at once. Nobody is sent out: a
  // lower limit only stops others coming in.
  function edit(room, { name, maxPeople, rules }) {
    if (rules !== undefined) setRules(room, readRules(rules));
    const renamed = name !== undefined && name !== room.name;
    const resized = maxPeople !== undefined && maxPeople !== (room.maxPeople ?? null);
    if (renamed) room.name = name;
    if (resized) room.maxPeople = maxPeople;
    if (!renamed && !resized) return;
    if (renamed) system(room, `This room is now called ${name}`);
    if (resized) system(room, maxPeople ? `This room now holds ${maxPeople} people at most` : 'This room has no limit of its own any more');
    hooks.changed?.(room);
    broadcastState(room);
  }

  // A companion device takes part (chat, reactions, the call, the controls) but
  // plays no film, so the room never waits for it. Counts as the same person.
  function setCompanion(room, me, on, announce) {
    if (Boolean(me.companion) === on) return;
    if (on && room.p2p && room.p2p.hostId === me.id) return;   // it is sharing a file: that needs its video
    me.companion = on;
    if (on) { me.loading = false; me.skipped = false; me.prep = null; }
    if (announce) hooks.presence?.(room);
    broadcastState(room);
  }

  // The messages every Sang understands. Returns false for one it doesn't
  // (the server handles those: links, the library, conversions).
  function handle(room, conn, me, msg) {
    if (msg.type === 'ping') { send(conn, { type: 'pong' }); return true; }
    if (msg.type === 'hello') {
      const name = cleanName(me.account || msg.name) || `Guest ${me.id}`;
      const clientId = typeof msg.clientId === 'string' && msg.clientId.trim() ? msg.clientId.trim().slice(0, 64) : '';
      let replaced = false;
      if (clientId) {
        for (const [otherConn, other] of [...room.clients.entries()]) {
          if (otherConn !== conn && other.clientId === clientId) {
            endBoost(room, other);
            if (room.hold?.id === other.id) room.hold = null;
            if (room.p2p && room.p2p.hostId === other.id) {
              room.p2p = null;
              if (room.movie === `p2p:${other.id}`) {
                room.movie = null;
                room.playing = false;
                room.pos = 0;
              }
            }
            room.clients.delete(otherConn);
            hooks.close?.(otherConn, 4001, 'Replaced');
            replaced = true;
          }
        }
      }
      const f = feat(room);
      const max = roomMax(room, f);
      if (!me.name && !replaced && !fits(room, { ...me, name }, max)) {
        send(conn, { type: 'error', text: max === 2 ? 'This room is for two people, and it’s full.' : `This room is full (${max} people at most).` });
        hooks.close?.(conn, 4029, 'The room is full');
        return true;
      }
      room.dropped.delete(name);                // back in time: nothing to pause for
      const old = me.name;
      me.name = name;
      if (msg.companion !== undefined) setCompanion(room, me, Boolean(msg.companion), false);
      if (clientId) me.clientId = clientId;
      if (!old) {
        send(conn, { type: 'welcome', id: me.id, chat: room.chat, marks: room.marks });
        if (!replaced) system(room, `${name} joined`);
      } else if (old !== name) {
        system(room, `${old} is now ${name}`);
      }
      hooks.presence?.(room);
      broadcastState(room);
      return true;
    }
    if (!me.name) return true;                // say hello first

    const f = feat(room);
    if (['play', 'pause', 'seek', 'hold', 'boost', 'p2p-start'].includes(msg.type)) stopCount(room);
    switch (msg.type) {
      case 'select': {
        const movie = typeof msg.movie === 'string' ? msg.movie : '';
        if (!movie || !hooks.canSelect(movie, room)) { send(conn, { type: 'error', text: 'That film isn’t there any more, or isn’t in this room’s playlists.' }); return true; }
        // `play`: one click opens it and plays it; the room still waits for
        // every player to have loaded enough.
        start(room, movie, { playing: msg.play === true, pos: toSeconds(msg.pos) ?? 0 });
        system(room, `${me.name} picked ${hooks.title(movie)}`);
        return true;
      }
      case 'play':
        update(room, () => {
          if (toSeconds(msg.pos) !== null) room.pos = msg.pos;
          room.playing = true;
          room.hold = null;
        });
        return true;
      // 3, 2, 1, then the film plays for everyone. The room counts, so it starts
      // even if whoever asked drops out.
      case 'countdown': {
        if (!room.movie || room.playing || room.counting) return true;
        const { movie } = room;
        if (toSeconds(msg.pos) !== null) update(room, () => { room.pos = msg.pos; });
        room.counting = setTimeout(() => {
          room.counting = null;
          if (room.movie !== movie || room.playing || !people(room).length) return;
          update(room, () => { room.playing = true; room.hold = null; });
        }, COUNT_SECS * 1000);
        broadcast(room, { type: 'countdown', secs: COUNT_SECS, by: me.name });
        return true;
      }
      case 'pause':
        update(room, () => {
          if (toSeconds(msg.pos) !== null) room.pos = msg.pos;
          room.playing = false;
        });
        return true;
      case 'seek':
        if (toSeconds(msg.pos) !== null) update(room, () => { room.pos = msg.pos; });
        return true;
      case 'rate': {
        const rate = num(msg.rate);
        if (!SPEEDS.includes(rate) || rate === room.rate) return true;
        update(room, () => { room.rate = rate; room.boost = null; });   // a chosen speed outlasts a hold
        system(room, `${me.name} set the speed to ${rate === 1 ? 'normal' : `${rate}×`}`);
        return true;
      }
      // Press and hold the video: 2× for everyone until they let go (or leave).
      case 'boost':
        if (!msg.on) { endBoost(room, me); return true; }
        if (room.boost || !room.movie) return true;
        update(room, () => { room.boost = { id: me.id, name: me.name, prev: room.rate }; room.rate = 2; });
        system(room, `${me.name} is holding for 2×`);
        return true;
      case 'hold':
        if (room.hold) return true;
        update(room, () => { room.hold = { id: me.id, name: me.name }; });
        system(room, `${me.name}: hold on!`);
        return true;
      case 'release':
        if (room.hold) update(room, () => { room.hold = null; room.playing = true; });
        return true;
      case 'companion':
        setCompanion(room, me, Boolean(msg.on), true);
        return true;
      case 'length': {
        // A device that plays the film says how long it is; a companion can't know.
        const secs = num(msg.secs);
        if (me.companion || msg.movie !== room.movie || !(secs > 0) || !Number.isFinite(secs) || room.length?.movie === room.movie) return true;
        room.length = { movie: room.movie, secs };
        broadcastState(room);
        return true;
      }
      case 'loading': {
        if (me.companion) return true;           // it plays nothing, so nobody waits for it
        const loading = Boolean(msg.loading);
        const prep = loading && Number.isFinite(msg.prep) ? Math.max(0, Math.min(100, Math.round(msg.prep))) : null;
        if (!loading && msg.movie === room.movie) me.skipped = false; // caught up: waited for again next time
        if (msg.movie === room.movie && (me.loading !== loading || (me.prep ?? null) !== prep)) update(room, () => { me.loading = loading; me.prep = prep; });
        return true;
      }
      case 'force':                             // "play anyway"
        // Whoever is behind stays skipped until their video is ready: a stuck player
        // says it's loading again and again.
        update(room, () => { for (const c of room.clients.values()) if (c.loading) { c.loading = false; c.skipped = true; } });
        return true;
      // Voice chat. Each browser connects straight to the others (WebRTC);
      // the server only says who has their mic on and passes the setup
      // messages between two people in the room.
      case 'voice': {
        const on = Boolean(msg.on) && f.voice;
        if (msg.on && !f.voice) send(conn, { type: 'error', text: `Voice chat is off ${offIn('voiceChat')}.` });
        if (me.voice !== on) { me.voice = on; broadcastState(room); }
        return true;
      }
      case 'rtc': {
        if (!f.voice) return true;
        const to = [...room.clients].find(([, c]) => c.id === msg.to && c.name);
        if (to && to[1] !== me && msg.data && typeof msg.data === 'object') send(to[0], { type: 'rtc', from: me.id, data: msg.data });
        return true;
      }
      // Video call: the same with cameras, for up to callMax people. Setup
      // messages pass only between two people who are both in the call.
      case 'call': {
        if (!msg.on) {
          if (!me.call) return true;
          me.call = null;
          system(room, inCall(room).length ? `${me.name} left the call` : `${me.name} ended the call`);
          broadcastState(room);
          return true;
        }
        if (!f.calls) { send(conn, { type: 'error', text: `Video calls are off ${offIn('videoCalls')}.` }); return true; }
        const media = { cam: msg.cam !== false, mic: msg.mic !== false };
        // Muted by someone: only their own press of the mic (`unmute`) ends it,
        // not a camera switched on or a message sent before they heard of it.
        // The same for a camera someone turned off (`uncam`).
        if (me.call?.muted && !msg.unmute) Object.assign(media, { mic: false, muted: true });
        if (me.call?.camOff && !msg.uncam) Object.assign(media, { cam: false, camOff: true });
        if (!me.call) {
          const n = inCall(room).length;
          if (n >= f.callMax) { send(conn, { type: 'call-full', max: f.callMax }); return true; }
          system(room, n ? `${me.name} joined the call` : (media.cam ? `${me.name} started a video call` : `${me.name} started a call`));
        }
        me.call = media;
        broadcastState(room);
        return true;
      }
      // Anyone in the call may turn off someone else's mic, for everyone.
      // Nobody can turn another person's on.
      case 'call-mute': {
        if (!f.calls || !me.call) return true;
        const [conn2, them] = [...room.clients].find(([, c]) => c.id === msg.id && c.call) || [];
        if (!them || them === me || !them.call.mic) return true;
        them.call = { ...them.call, mic: false, muted: true };
        send(conn2, { type: 'call-muted', by: me.name });
        system(room, `${me.name} muted ${them.name}`);
        broadcastState(room);
        return true;
      }
      // The same for someone else's camera.
      case 'call-cam-off': {
        if (!f.calls || !me.call) return true;
        const [conn2, them] = [...room.clients].find(([, c]) => c.id === msg.id && c.call) || [];
        if (!them || them === me || !them.call.cam) return true;
        them.call = { ...them.call, cam: false, camOff: true };
        send(conn2, { type: 'call-cam-off', by: me.name });
        system(room, `${me.name} turned off ${them.name}’s camera`);
        broadcastState(room);
        return true;
      }
      case 'call-rtc': {
        if (!f.calls || !me.call || !msg.data || typeof msg.data !== 'object') return true;
        const to = [...room.clients].find(([, c]) => c.id === msg.to && c.call);
        if (to && to[1] !== me) send(to[0], { type: 'call-rtc', from: me.id, data: msg.data });
        return true;
      }
      case 'react': {
        // Each person picks their own reactions, so any one emoji will do (never words).
        const emoji = oneEmoji(msg.emoji);
        if (!emoji) return true;
        // Held down before it was sent: 2 is big, 3 is huge.
        const size = msg.size === 2 || msg.size === 3 ? msg.size : 1;
        const at = room.movie ? Math.floor(position(room)) : null;
        if (at !== null) { addMark(room, emoji, at); hooks.changed?.(room); }
        broadcast(room, { type: 'react', emoji, size, from: me.name, fromId: me.id, movie: room.movie, at });
        return true;
      }
      // One reaction each on a chat message; the same one again takes it back.
      case 'chat-react': {
        const emoji = oneEmoji(msg.emoji);
        const entry = f.chat && emoji && typeof msg.id === 'string' && room.chat.find((c) => c.id === msg.id && !c.system);
        if (!entry) return true;
        const had = (entry.reacts || []).find((x) => x.names.includes(me.name));
        const rest = (entry.reacts || []).map((x) => ({ ...x, names: x.names.filter((n) => n !== me.name) }));
        if (had?.emoji !== emoji) {
          const same = rest.find((x) => x.emoji === emoji);
          if (same) same.names.push(me.name); else rest.push({ emoji, names: [me.name] });
        }
        entry.reacts = rest.filter((x) => x.names.length).slice(-20).map((x) => ({ ...x, names: x.names.slice(-20) }));
        hooks.changed?.(room);
        broadcast(room, { type: 'chat-react', id: entry.id, reacts: entry.reacts });
        return true;
      }
      case 'typing':
        if (f.chat) for (const [c, who] of room.clients) if (who !== me && who.name) send(c, { type: 'typing', from: me.name, fromId: me.id });
        return true;
      case 'chat': {
        if (!f.chat) { send(conn, { type: 'error', text: `Chat is off ${offIn('chat')}.` }); return true; }
        const said = text(msg.text).trim().slice(0, 1000);
        if (said) postChat(room, { from: me.name, fromId: me.id, text: said, ts: Date.now() });
        return true;
      }
      // The room's queue, the same for everyone in it. This is the rest of a
      // playlist (Play all): ahead of what's waiting, in order, with one line in
      // the chat for all of it. `replace`: a playlist started here is the queue
      // from now on, and what was waiting goes.
      case 'queue-list': {
        if (!Array.isArray(room.queue)) room.queue = [];
        const items = (Array.isArray(msg.items) ? msg.items : []).slice(0, 50).flatMap((x) => {
          const movie = typeof x?.movie === 'string' ? x.movie.trim().slice(0, 500) : '';
          const url = typeof x?.url === 'string' ? x.url.trim().slice(0, 2000) : '';
          if (!movie && !url) return [];
          return [{ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`, movie: movie || null, url: url || null, title: text(x.title).trim().slice(0, 140) || movie || url, kind: url ? 'link' : 'library', addedBy: me.name }];
        }).slice(0, msg.replace === true ? 50 : 50 - room.queue.length);
        if (!items.length && msg.replace === true && playlistOf(msg.list)) {   // the last of a playlist: nothing after it
          update(room, () => { room.queue = []; room.list = playlistOf(msg.list); });
          return true;
        }
        if (!items.length) {
          if (room.queue.length >= 50) send(conn, { type: 'error', text: 'The queue is full (50 videos at most).' });
          return true;
        }
        update(room, () => {
          if (msg.replace === true) { room.queue = items; room.list = playlistOf(msg.list); } else room.queue.unshift(...items);
        });
        system(room, `${me.name} added ${items.length} ${items.length === 1 ? 'video' : 'videos'} from ${text(msg.name).trim().slice(0, 40) || 'a playlist'} to the queue`);
        return true;
      }
      case 'queue-add': {
        const movie = typeof msg.movie === 'string' ? msg.movie.trim().slice(0, 500) : '';
        const url = typeof msg.url === 'string' ? msg.url.trim().slice(0, 2000) : '';
        const title = text(msg.title).trim().slice(0, 140) || movie || url;
        if (!movie && !url) return true;
        const kind = typeof msg.kind === 'string' ? msg.kind.slice(0, 24) : (url ? 'link' : 'library');
        const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        if (!Array.isArray(room.queue)) room.queue = [];
        if (room.queue.length >= 50) {
          send(conn, { type: 'error', text: 'The queue is full (50 videos at most).' });
          return true;
        }
        update(room, () => {
          room.queue.push({ id, movie: movie || null, url: url || null, title, kind, addedBy: me.name });
        });
        system(room, `${me.name} added ${title} to the queue`);
        return true;
      }
      case 'queue-move': {
        const from = num(msg.from);
        const to = num(msg.to);
        if (!Array.isArray(room.queue) || !Number.isInteger(from) || !Number.isInteger(to)) return true;
        if (from < 0 || to < 0 || from >= room.queue.length || to >= room.queue.length || from === to) return true;
        update(room, () => {
          const [moved] = room.queue.splice(from, 1);
          if (moved) room.queue.splice(to, 0, moved);
        });
        return true;
      }
      case 'queue-remove': {
        const id = text(msg.id);
        if (!Array.isArray(room.queue) || !id) return true;
        const idx = room.queue.findIndex((x) => x.id === id);
        if (idx === -1) return true;
        update(room, () => { room.queue.splice(idx, 1); });
        return true;
      }
      case 'queue-clear': {
        if (!Array.isArray(room.queue) || room.queue.length === 0) {
          if (room.list) update(room, () => { room.list = null; });
          return true;
        }
        update(room, () => { room.queue = []; room.list = null; });
        system(room, `${me.name} cleared the queue`);
        return true;
      }
      // Direct peer-to-peer local video file streaming (0 server media egress)
      case 'p2p-start': {
        if (me.companion) return true;
        const title = text(msg.title).trim().slice(0, 140) || 'Local video';
        const duration = Number.isFinite(msg.duration) && msg.duration > 0 ? Number(msg.duration) : null;
        for (const c of room.clients.values()) { c.loading = false; c.skipped = false; c.prep = null; }
        update(room, () => {
          room.p2p = { hostId: me.id, hostName: me.name, title, duration };
          room.movie = `p2p:${me.id}`;
          room.playing = true;
          room.pos = 0;
          room.hold = null;
        });
        system(room, `${me.name} is sharing "${title}" peer-to-peer from their device`);
        return true;
      }
      case 'p2p-stop': {
        if (!room.p2p || room.p2p.hostId !== me.id) return true;
        const title = room.p2p.title;
        update(room, () => {
          room.p2p = null;
          if (room.movie === `p2p:${me.id}`) {
            room.movie = null;
            room.playing = false;
            room.pos = 0;
          }
        });
        system(room, `${me.name} stopped sharing "${title}"`);
        return true;
      }
      // Only between the person sharing and someone watching, either way.
      case 'p2p-rtc': {
        if (!room.p2p || !msg.data || typeof msg.data !== 'object') return true;
        const to = [...room.clients].find(([, c]) => c.id === msg.to && c.name);
        if (!to || to[1] === me) return true;
        if (me.id !== room.p2p.hostId && to[1].id !== room.p2p.hostId) return true;
        send(to[0], { type: 'p2p-rtc', from: me.id, data: msg.data });
        return true;
      }
    }
    return false;
  }

  return { stateMessage, broadcast, broadcastState, update, postChat, system, start, endBoost, connect, disconnect, allow, heard, tick, applySettings, edit, kick, isKicked, handle, features: feat };
}
