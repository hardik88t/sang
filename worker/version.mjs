// Names the version that is about to go live: the date in India, plus a counter
// from the second one that day (2026.12.23, 2026.12.23.2, 2026.12.23.3). What
// went live before is read from the live site itself, so nobody has to raise a
// number, and a deploy that failed doesn't use one up.
//   node worker/version.mjs   prints the next one for SANG_WORKER_DOMAIN
import { fileURLToPath } from 'node:url';

/** The date alone. */
export function dateVersion(now = new Date()) {
  const part = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  return `${part.year}.${part.month}.${part.day}`;
}

/** What a build calls itself: the name its deploy gave it (deploy.yml,
 * pnpm worker:deploy), or the date for any other build. */
export const buildVersion = () => process.env.SANG_VERSION || dateVersion();

/** The version after `live`, the one the site runs now (null: none yet). */
export function nextVersion(live, now = new Date()) {
  const today = dateVersion(now);
  const [, day, count] = /^(\d{4}\.\d{2}\.\d{2})(?:\.(\d+))?$/.exec(live ?? '') ?? [];
  return day === today ? `${today}.${Number(count ?? 1) + 1}` : today;
}

/** What the site runs now, or null if it has never had a version. Asks three
 * times, then throws. */
export async function liveVersion(domain, { get = fetch, wait = 3000 } = {}) {
  let why;
  for (let tries = 0; tries < 3; tries++) {
    if (tries) await new Promise((done) => { setTimeout(done, wait); });
    try {
      const res = await get(`https://${domain}/version.json?t=${Date.now()}`, { signal: AbortSignal.timeout(10_000) });
      if (res.status === 404) return null;
      if (res.ok) return (await res.json()).version ?? null;
      why = `it answered ${res.status}`;
    } catch (e) { why = e.message; }
  }
  throw new Error(`Could not read the live version from ${domain}: ${why}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await import('../env.js');
  const domain = process.env.SANG_WORKER_DOMAIN;
  let live = null;
  try { if (domain) live = await liveVersion(domain); } catch (e) {
    // A site that is down must still be fixable by a deploy.
    console.error(`${e.message}. Going by the date alone.`);
  }
  console.log(nextVersion(live));
}
