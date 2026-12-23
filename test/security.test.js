import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { visitorKind } from '../gate.js';
import { clientAddress } from '../auth.js';
import { createRoomEngine, makeRoom } from '../room.js';
import { addLink } from '../links.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('gate & clientAddress ignore forged proxy headers from non-loopback sockets (H1)', () => {
  const forged = {
    socket: { remoteAddress: '192.168.1.44' },
    headers: { 'x-forwarded-for': '100.64.0.9', 'tailscale-user-login': 'spoof@example' },
  };
  assert.equal(visitorKind(forged), 'network');
  assert.equal(clientAddress(forged), '192.168.1.44');

  const trustedProxy = {
    socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-forwarded-for': '100.64.0.9', 'tailscale-user-login': 'friend@example' },
  };
  assert.equal(visitorKind(trustedProxy), 'tailnet');
  assert.equal(clientAddress(trustedProxy), '100.64.0.9');
});

test('room engine kick closes the socket with 4003 and blocks the account (H3)', () => {
  const closed = [];
  const engine = createRoomEngine({
    send: () => {},
    close: (conn, code, why) => closed.push({ conn, code, why }),
    settings: () => ({}),
    media: () => null,
    title: (m) => m,
    canSelect: () => true,
  });
  const room = makeRoom({ id: 'test', name: 'Test' });
  const ws = {};
  const me = { id: 7, address: '203.0.113.5', account: 'alice', kind: 'internet' };
  engine.connect(room, ws, me);
  engine.handle(room, ws, me, { type: 'hello', name: 'spoofed' });
  assert.equal(me.name, 'alice'); // M16: authenticated account name wins

  assert.equal(engine.kick(room, 7, 60_000), true);
  assert.equal(closed.length, 1);
  assert.equal(closed[0].code, 4003);
  assert.equal(engine.isKicked(room, { account: 'alice', address: '198.51.100.2' }), true);
  assert.equal(engine.isKicked(room, { account: 'bob', address: '198.51.100.2' }), false);
});

test('link proxy refuses loopback and private IP targets by default (C1)', async () => {
  const prev = process.env.SANG_ALLOW_LOCAL_LINKS;
  delete process.env.SANG_ALLOW_LOCAL_LINKS;
  try {
    await assert.rejects(
      () => addLink({ url: 'http://127.0.0.1:8080/secret', title: '', headers: {} }),
      /Private or local network/,
    );
    await assert.rejects(
      () => addLink({ url: 'http://169.254.169.254/latest/meta-data', title: '', headers: {} }),
      /Private or local network/,
    );
  } finally {
    if (prev !== undefined) process.env.SANG_ALLOW_LOCAL_LINKS = prev;
  }
});

test('/media serves only video/sidecar extensions and refuses dotfiles and notes.txt (C2)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sec-'));
  const sangDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sec-sang-'));
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sec-state-'));
  const confDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-sec-conf-'));
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'top secret');
  fs.writeFileSync(path.join(dir, '.hidden.mp4'), 'not allowed');
  fs.writeFileSync(path.join(dir, 'clip.mp4'), '0000');
  const PORT = 20000 + Math.floor(Math.random() * 20000);
  const base = `http://127.0.0.1:${PORT}`;
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      MOVIES_DIR: dir,
      SANG_DIR: sangDir,
      XDG_STATE_HOME: stateDir,
      SANG_SETTINGS_FILE: path.join(confDir, 'settings.json'),
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    await new Promise((resolve) => proc.stdout.once('data', resolve));
    assert.equal((await fetch(`${base}/media/notes.txt`)).status, 404);
    assert.equal((await fetch(`${base}/media/.hidden.mp4`)).status, 404);
    assert.equal((await fetch(`${base}/media/clip.mp4`)).status, 200);
  } finally {
    proc.kill();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(sangDir, { recursive: true, force: true });
    fs.rmSync(stateDir, { recursive: true, force: true });
    fs.rmSync(confDir, { recursive: true, force: true });
  }
});
