import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// Stable and the beta share one database, and the beta's deploy changes it while stable still runs the version before.
// So a migration only adds. The second half of a change, taking the old away, comes once stable no longer reads it, and
// says so in its file: `-- stable is past it: <why>`.

const folder = `${import.meta.dirname}/../migrations`;
/** Up to this one the beta had a database to itself. */
const LAST_ALONE = '0009';

/** What in this migration could break the version before; empty when nothing does. */
function breaks(sql: string): string[] {
  if (/^-- stable is past it: \S/m.test(sql)) return [];
  const made = new Set([...sql.matchAll(/CREATE TABLE `(\w+)`/gi)].map(([, table]) => table));
  return sql
    .replaceAll(/--.*$/gm, '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => {
      if (/^DROP (TABLE|TRIGGER)|^ALTER TABLE .* (DROP|RENAME) |^(DELETE|UPDATE|PRAGMA)\b/is.test(part)) return true;
      const table = /^CREATE UNIQUE INDEX .* ON `(\w+)`|^CREATE TRIGGER .* ON `(\w+)`/is.exec(part);
      return Boolean(table && !made.has(table[1] ?? table[2] ?? ''));
    });
}

test('a migration doesn’t break the version that stable still runs', () => {
  const files = readdirSync(folder).filter((name) => name.endsWith('.sql') && name.slice(0, 4) > LAST_ALONE);
  expect(files.flatMap((name) => breaks(readFileSync(`${folder}/${name}`, 'utf8')).map((s) => [name, s]))).toEqual([]);
});

test.each([
  'DROP TABLE `items`;',
  'ALTER TABLE `items` DROP COLUMN `title`;',
  'ALTER TABLE `items` RENAME COLUMN `title` TO `name`;',
  'UPDATE `items` SET `title` = NULL;',
  'CREATE UNIQUE INDEX `one` ON `items` (`title`);',
  'ALTER TABLE `items` ADD `mood` text;--> statement-breakpoint\nDROP TABLE `items`;',
])('refuses %s', (sql) => {
  expect(breaks(sql)).toHaveLength(1);
  expect(breaks(`-- stable is past it: it reads the new one since 2027.01.02\n${sql}`)).toEqual([]);
});

test('lets through what only adds', () => {
  const sql = 'CREATE TABLE `new` (`id` text);--> statement-breakpoint\nCREATE UNIQUE INDEX `n` ON `new` (`id`);';
  expect(breaks(sql)).toEqual([]);
  expect(breaks('ALTER TABLE `items` ADD `mood` text;')).toEqual([]);
});
