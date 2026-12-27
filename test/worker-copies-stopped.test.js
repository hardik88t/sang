// Copies whose link gives up partway (see worker-copies.test.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sang, makeFilms, another, probe, skip } from './copies-kit.js';

let s, film, asha, link, serve, save, ready, room;

before(async () => {
  if (skip.skip) return;
  s = await sang();
  ({ link, serve, save, ready, room } = s);
  film = makeFilms();
  asha = await s.user('asha');
});
after(async () => { if (s) await s.stop(); });

test('stopped before ten minutes: cleared, with a plain reason', skip, async () => {
  const copy = await save(asha, serve('j.mkv', another(film['ten.mkv']), { cut: 17_000_000 }));
  const row = await ready(copy.id, 'failed');
  assert.match(row.error, /link stopped working/);
  assert.equal(row.space, 0);
  assert.equal([...s.env.FILMS.files.keys()].filter((k) => k.includes(copy.id)).length, 0);
});

for (const kind of ['ten.mkv', 'end.mp4']) {
  test(`stopped after ten minutes (${kind}): that much plays, and a new link to the same film finishes it`, skip, async () => {
    const bytes = another(film[kind]);
    room(`k-${kind[0]}`);
    const a = s.enter(`k-${kind[0]}`, asha);
    await a.say({ type: 'link', url: serve(`k-${kind}`, bytes, { cut: Math.floor(bytes.length * 0.95), later: 1500 }) });
    await a.say({ type: 'save-copy', movie: a.state().movie });
    await s.until(() => a.state().media.copy?.state === 'part');
    const { movie, media } = a.state();
    assert.ok(media.copy.until >= 600 && media.copy.until < 790, `${media.copy.until}`);
    assert.match(a.chat().at(-1), /stopped at \d+ min.*paste a new link/);
    const part = probe(s.env.FILMS.files.get(s.row(media.copy.id).file).bytes);
    assert.ok(Math.abs(Number(part.format.duration) - media.copy.until) < 1);
    // Another film's link doesn't carry it on: it starts as itself.
    await a.say({ type: 'link', url: serve('other.mp4', another(film['start.mp4']).subarray(0, 9_000_000)) });
    assert.notEqual(a.state().movie, movie);
    // Back to the film (its own link is dead, but its copy isn't), and on with a new link.
    await a.say({ type: 'link', url: link(`k-${kind}`) });
    assert.equal(a.state().media.src, media.src);
    const now = a.state().movie;
    await a.say({ type: 'link', url: serve(`k2-${kind}`, bytes) });
    assert.equal(a.state().movie, now, 'nobody’s place changes');
    const row = await ready(media.copy.id);
    await s.until(() => a.state().media.copy.state === 'ready');
    assert.equal(a.state().media.src, `/copies/${row.id}/${row.key}/${row.file.split('/').pop()}`);
    const whole = probe(s.env.FILMS.files.get(row.file).bytes);
    assert.ok(Math.abs(Number(whole.format.duration) - 800) < 2);
    const third = s.asked.filter((x) => x.path === `/k2-${kind}` && !/-65535$/.test(x.range));
    assert.equal(third.filter((x) => x.range === 'bytes=0-').length, 1, 'only the look at it starts at the start');
    assert.ok(third.some((x) => Number(/=(\d+)/.exec(x.range)[1]) > 0), 'the rest came from the new link');
    await s.until(() => [...s.env.FILMS.files.keys()].filter((k) => k.includes(row.id)).length === 1);
  });
}
