import { expect, it } from 'vitest';
import { MB, Player, settle, World } from './world.ts';

it('a film that’s deleted while it plays sends the player to its site', async () => {
  const world = new World(40 * MB);
  const loader = world.loader();
  loader.start('whole');
  await world.pass(60_000, () => loader.done);
  const player = new Player(loader, 0, 40 * MB, 3 * MB);
  await world.pass(1000);
  let reads = 0;
  const { read } = world.disk;
  world.disk.read = async (...asked) => {
    reads++;
    await settle(); // as a real disk does: without it an endless loop would hang the test instead of failing it
    return read(...asked);
  };
  loader.close();
  world.files.clear();
  player.want(100 * MB);
  for (let i = 0; i < 20; i++) await settle();
  player.stop();
  expect(player.passed).toBe(player.at);
  expect(reads).toBeLessThan(5);
});
