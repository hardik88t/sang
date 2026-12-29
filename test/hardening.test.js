// Review fixes that need no server running: bad input never throws, password
// tries are counted before they're checked, the room engine's flood limit,
// deliberate leaves, P2P signalling, and the HLS proxy's playlist handling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseCookies, createLimiter } from '../auth.js';
import { addressKey } from '../address.js';
import { createRoomEngine, makeRoom, cleanName, text, num, FLOOD } from '../room.js';
import { addLink, serveLink } from '../links.js';

test('parseCookies keeps a malformed value instead of throwing', () => {
  assert.deepEqual(parseCookies('a=%; b=ok%20yes'), { a: '%', b: 'ok yes' });
});

test('limiter counts a try before it is checked, so a burst is held back', () => {
  const limiter = createLimiter({ free: 3, maxInFlight: 2 });
  const now = 1_000_000;
  const a = limiter.attempt('k', now);
  const b = limiter.attempt('k', now);
  assert.equal(a.wait, 0);
  assert.equal(b.wait, 0);
  assert.ok(limiter.attempt('k', now).wait > 0, 'a third at once waits (two in flight)');
  a.done(false); b.done(false);
  const c = limiter.attempt('k', now);
  assert.equal(c.wait, 0, 'the third try itself goes ahead');
  assert.ok(limiter.attempt('k', now).wait > 0, 'after three, the next waits');
  c.done(false);
  // Several keys are reserved together, and a right password clears them all.
  const d = limiter.attempt(['x', 'y'], now);
  d.done(true);
  assert.equal(limiter.wait('x', now), 0);
  assert.equal(limiter.attempt(['x', 'k'], now).wait > 0, true, 'refused when any key waits');
});

test('an address, as wrong passwords are counted: IPv4 as it is, IPv6 by its home', () => {
  const same = (...list) => assert.equal(new Set(list.map(addressKey)).size, 1, list.join(' '));
  same('2001:db8:0:7::1', '2001:DB8:0:7:ffff:1:2:3', '2001:0db8:0000:0007::', '2001:db8::7:0:0:0:1');
  same('192.0.2.1', '::ffff:192.0.2.1');
  assert.notEqual(addressKey('192.0.2.1'), addressKey('192.0.2.2'));
  assert.notEqual(addressKey('2001:db8:0:7::1'), addressKey('2001:db8:0:8::1'));
  assert.equal(addressKey(undefined), '');
});

test('names and numbers from messages: only real strings and numbers', () => {
  const evil = { toString: 1, valueOf: 1 };
  assert.equal(cleanName(evil), '');
  assert.equal(cleanName('  Ann   Lee '), 'Ann Lee');
  assert.equal(text(evil), '');
  assert.ok(Number.isNaN(num(evil)));
  assert.equal(num('1.5'), 1.5);
});

function engineWith() {
  const sent = [];
  const closed = [];
  const engine = createRoomEngine({
    send: (conn, msg) => sent.push({ conn, msg }),
    close: (conn, code) => closed.push({ conn, code }),
    settings: () => ({}),
    media: () => null,
    title: (m) => m,
    canSelect: () => true,
  });
  return { engine, sent, closed };
}

test('room messages with objects where text or numbers go never throw', () => {
  const { engine } = engineWith();
  const room = makeRoom({ id: 'r', name: 'R' });
  const ws = {};
  const me = { id: 1 };
  engine.connect(room, ws, me);
  const evil = { toString: 1, valueOf: 1 };
  engine.handle(room, ws, me, { type: 'hello', name: evil });
  assert.equal(me.name, 'Guest 1');
  for (const msg of [
    { type: 'rate', rate: evil }, { type: 'chat', text: evil }, { type: 'queue-add', movie: 'a.mp4', title: evil },
    { type: 'queue-move', from: evil, to: evil }, { type: 'queue-remove', id: evil }, { type: 'p2p-start', title: evil },
  ]) assert.doesNotThrow(() => engine.handle(room, ws, me, msg), msg.type);
});

test('a deliberate leave (1000, 4000) is not a dropped connection', () => {
  const { engine } = engineWith();
  const room = makeRoom({ id: 'r', name: 'R' });
  for (const [code, dropped] of [[1000, false], [4000, false], [1001, false], [1006, true]]) {
    const ws = {};
    const me = { id: code };
    engine.connect(room, ws, me);
    engine.handle(room, ws, me, { type: 'hello', name: `P${code}` });
    engine.disconnect(room, ws, code);
    assert.equal(room.dropped.has(`P${code}`), dropped, String(code));
    assert.equal(room.clients.has(ws), false);
  }
});

test('p2p-rtc passes only between the sharer and a viewer', () => {
  const { engine, sent } = engineWith();
  const room = makeRoom({ id: 'r', name: 'R' });
  const conns = [{}, {}, {}];
  const mes = [{ id: 1 }, { id: 2 }, { id: 3 }];
  conns.forEach((c, i) => { engine.connect(room, c, mes[i]); engine.handle(room, c, mes[i], { type: 'hello', name: `P${i}` }); });
  engine.handle(room, conns[0], mes[0], { type: 'p2p-start', title: 'Clip' });
  const relayed = () => sent.filter((s) => s.msg.type === 'p2p-rtc');
  engine.handle(room, conns[1], mes[1], { type: 'p2p-rtc', to: 3, data: {} });     // viewer to viewer: no
  assert.equal(relayed().length, 0);
  engine.handle(room, conns[1], mes[1], { type: 'p2p-rtc', to: 1, data: {} });     // viewer to sharer
  engine.handle(room, conns[0], mes[0], { type: 'p2p-rtc', to: 3, data: {} });     // sharer to viewer
  assert.deepEqual(relayed().map((s) => [s.conn, s.msg.from]), [[conns[0], 2], [conns[2], 1]]);
});

test('flood limit: a burst is allowed, the rest dropped, sustained abuse closed with 4008', () => {
  const { engine, closed } = engineWith();
  const room = makeRoom({ id: 'r', name: 'R' });
  const ws = {};
  const me = { id: 1 };
  engine.connect(room, ws, me);
  const now = 5_000_000;
  let ok = 0;
  for (let i = 0; i < FLOOD.burst + FLOOD.strikes + 5; i++) if (engine.allow(room, ws, me, now)) ok++;
  assert.equal(ok, FLOOD.burst);
  assert.deepEqual(closed.map((c) => c.code), [4008]);
  // A second later the bucket has refilled a little.
  const me2 = { id: 2 };
  engine.connect(room, {}, me2);
  for (let i = 0; i < FLOOD.burst; i++) engine.allow(room, {}, me2, now);
  assert.equal(engine.allow(room, {}, me2, now), false);
  assert.equal(engine.allow(room, {}, me2, now + 1000), true);
});

test('HLS proxy: unreadable playlist lines are left out, and a huge playlist is refused', async () => {
  const big = '#EXTM3U\n' + 'seg.ts\n'.repeat(400_000);
  const host = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
    if (req.url.startsWith('/big')) return res.end(big);
    res.end('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="http://[bad"\nhttp://[nope/x.ts\nseg1.ts\n');
  });
  await new Promise((r) => host.listen(0, '127.0.0.1', r));
  const prev = process.env.SANG_ALLOW_LOCAL_LINKS;
  process.env.SANG_ALLOW_LOCAL_LINKS = '1';
  const proxy = http.createServer((req, res) => serveLink(req, res, new URL(req.url, 'http://x')));
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${host.address().port}`;
    const ok = await addLink({ url: `${base}/list.m3u8`, title: 'x', headers: {} });
    const res = await fetch(`http://127.0.0.1:${proxy.address().port}/link/${ok.id}/main`);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.ok(!body.includes('[bad') && !body.includes('[nope'));
    assert.match(body, /\/link\/[\w-]+\/r\?u=.*seg1\.ts/);
    const huge = await addLink({ url: `${base}/big.m3u8`, title: 'y', headers: {} });
    const res2 = await fetch(`http://127.0.0.1:${proxy.address().port}/link/${huge.id}/main`);
    assert.equal(res2.status, 502);
  } finally {
    if (prev === undefined) delete process.env.SANG_ALLOW_LOCAL_LINKS; else process.env.SANG_ALLOW_LOCAL_LINKS = prev;
    host.close();
    proxy.close();
  }
});
