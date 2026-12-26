// Picking many videos in the Library and a playlist, and naming one, on the PC's Sang.
import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let proc: ChildProcess;
let base = '';
let dir = '';

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sang-select-'));
  fs.mkdirSync(path.join(dir, 'films'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  proc = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MOVIES_DIR: path.join(dir, 'films'), SANG_DIR: path.join(dir, 'made'), SANG_SETTINGS_FILE: path.join(dir, 'settings.json'), XDG_STATE_HOME: path.join(dir, 'state') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((r) => proc.stdout!.once('data', r));
});
test.afterAll(() => { proc?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const names = ['Beach day', 'Garden walk', 'Hill climb', 'Night train'];
const row = (page: Page, name: string) => page.locator('button, [role=checkbox]').filter({ hasText: name }).first();
async function hold(page: Page, name: string) {
  const box = (await row(page, name).boundingBox())!;
  await page.mouse.move(box.x + 150, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
}

test('hold one, tap the others: watched, a playlist, taken out, deleted; and a new name', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/library`);
  await page.evaluate((list) => localStorage.setItem('sang-my-media', JSON.stringify(list)),
    names.map((name, i) => ({ key: `url:https://cdn.example/${i}.mp4`, type: 'link', id: `https://cdn.example/${i}.mp4`, url: `https://cdn.example/${i}.mp4`, name })));
  await page.reload();

  // The hold picks, and doesn't open the video.
  await hold(page, 'Beach day');
  await expect(page.getByText('1 picked')).toBeVisible();
  await expect(page).toHaveURL(/\/library$/);
  await row(page, 'Garden walk').click();
  await expect(page.getByText('2 picked')).toBeVisible();
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  // Back lets go of them and stays on the page.
  await page.goBack();
  await expect(page.getByText(/picked$/)).toHaveCount(0);
  await expect(page).toHaveURL(/\/library$/);

  const bar = (name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
  await hold(page, 'Beach day');
  await row(page, 'Garden walk').click();
  await bar('Watched').click();
  await expect(page.getByText('Marked 2 videos as watched')).toBeVisible();
  await expect(row(page, 'Garden walk').getByText('Watched')).toBeVisible();
  await expect(row(page, 'Hill climb').getByText('Watched')).toHaveCount(0);

  // A new playlist of three.
  await hold(page, 'Beach day');
  await row(page, 'Garden walk').click();
  await row(page, 'Hill climb').click();
  await bar('Playlist').click();
  await page.getByRole('dialog').getByRole('button', { name: 'New playlist' }).click();
  await page.getByLabel('Playlist name').fill('Trips');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Saved 3 videos to Trips')).toBeVisible();
  await expect(page.getByText(/picked$/)).toHaveCount(0);

  // Its own name, everywhere.
  await page.getByRole('button', { name: 'More for Hill climb' }).click();
  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('Video name').fill('Mr. Hill, 2nd try');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(row(page, 'Mr. Hill, 2nd try')).toBeVisible();
  await page.getByRole('link', { name: /Trips/ }).filter({ visible: true }).first().click();
  await expect(row(page, 'Mr. Hill, 2nd try')).toBeVisible();

  // Out of the playlist, still in the Library.
  await page.getByRole('button', { name: 'More for Beach day' }).click();
  await page.getByRole('button', { name: /^Select/ }).click();
  await row(page, 'Garden walk').click();
  await bar('Remove').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('1 video', { exact: true })).toBeVisible();
  await page.goto(`${base}/library`);

  // Deleted, after a question.
  await hold(page, 'Beach day');
  await row(page, 'Mr. Hill, 2nd try').click();
  await bar('Delete').click();
  await expect(page.getByRole('dialog').getByText('Delete 2 videos?')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Deleted 2 videos')).toBeVisible();
  await expect(row(page, 'Beach day')).toHaveCount(0);
  await expect(row(page, 'Night train')).toBeVisible();
  await page.reload();
  await expect(row(page, 'Garden walk')).toBeVisible();
  await expect(row(page, 'Beach day')).toHaveCount(0);
  expect(errors).toEqual([]);
});
