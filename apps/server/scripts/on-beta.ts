// Says which version the beta runs, for stable to take the same: .github/workflows/stable.yml. Its end is the commit.
import { betaDomain } from './config.ts';
import { need } from './release.ts';

const answer = await fetch(`https://${betaDomain(need('SANG_WORKER_DOMAIN'))}/version.json`, {
  signal: AbortSignal.timeout(20_000),
});
const { version } = (await answer.json()) as { version?: string };
if (!version || !/^[\d.]+-[0-9a-f]{7,}$/.test(version)) throw new Error('The beta doesn’t say which version it runs');
console.info(version);
