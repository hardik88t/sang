import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.join(import.meta.dirname, '..', '..');

export const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });

/** Every file git has or would add, from the top of the repository. */
export const files = (): string[] =>
  git('ls-files', '--cached', '--others', '--exclude-standard', '-z')
    .split('\0')
    .filter((file) => file && fs.existsSync(path.join(ROOT, file)));

/** Says it here, and on the run's page when GitHub runs this. */
export function report(lines: string[]): void {
  const text = `${lines.join('\n')}\n`;
  console.info(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}
