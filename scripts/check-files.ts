// Rules a linter doesn't know: how long a file may be, and what may never be committed here.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const MOST_LINES = 400;
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);
const problems: string[] = [];

for (const file of files) {
  if (
    !/\.(ts|tsx|css|kt|kts|js|mjs|md|json|jsonc|yml|yaml|sh|html|txt|xml|properties)$/.test(file) ||
    file === 'pnpm-lock.yaml'
  )
    continue;
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // deleted, not committed yet
  }
  const lines = text.split('\n').length;
  if (/\.(ts|tsx|css|kt)$/.test(file) && lines > MOST_LINES)
    problems.push(`${file}: ${lines} lines, at most ${MOST_LINES}. Split it by what it does.`);

  // This repository is public.
  const never: [RegExp, string][] = [
    [/\bAIza[\w-]{35}\b/, 'a Google API key'],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
    [/\b[a-z0-9-]+\.(?!example\b)[a-z0-9-]+\.ts\.net\b/, 'a real ts.net name'],
    [/\/(?:home|Users)\/(?!user\b|you\b|runner\b)[a-z]\w+\//, 'a home path'],
    [/"(?:account_id|zone_id)"\s*:\s*"[0-9a-f]{32}"/, 'a Cloudflare id'],
    [/"database_id"\s*:\s*"(?!0{8}-)[0-9a-f-]{36}"/, 'a D1 id'],
  ];
  for (const [pattern, what] of never) if (pattern.test(text)) problems.push(`${file}: looks like ${what}.`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.info(`${files.length} files looked at.`);
