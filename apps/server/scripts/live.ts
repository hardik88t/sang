// Whether the version that was just deployed answers, and works.

/** What is wrong with the site; null: nothing. `before`: it's well, and still the version before. */
type Trouble = { why: string; before?: boolean } | null;

/** It asks for the database, a page and one of its files. */
async function trouble(domain: string, version: string): Promise<Trouble> {
  const get = (path: string) => fetch(`https://${domain}${path}`, { signal: AbortSignal.timeout(10_000) });
  try {
    const health = await get('/api/health');
    const text = await health.text();
    const why = `health: ${health.status} ${text.slice(0, 200)}`;
    if (!health.ok) return { why };
    const said = JSON.parse(text) as { ok?: boolean; version?: string };
    if (said.version !== version) return { why, before: said.ok === true };
    const page = await get('/');
    const script = /src="(\/assets\/[^"]+)"/.exec(await page.text())?.[1];
    if (!page.ok || !script) return { why: `page: ${page.status}` };
    const file = await get(script);
    return file.ok ? null : { why: `${script}: ${file.status}` };
  } catch (error) {
    return { why: error instanceof Error ? error.message : String(error) };
  }
}

/** Cloudflare's machines get a new version one after the other: mostly within seconds, some days after minutes. */
const ON_ITS_WAY_MS = 300_000;

/**
 * Null once the site was well five times in a row, otherwise what was wrong the last time. While the version before
 * answers, nothing is wrong yet. Anything else may be wrong for as long as `patience`, all together.
 */
export async function isLive(
  domain: string,
  version: string,
  { patience, pause = (ms) => new Promise((done) => setTimeout(done, ms)) }: Waits,
): Promise<string | null> {
  const end = Date.now() + Math.max(patience, ON_ITS_WAY_MS);
  let why = 'nobody asked it';
  let wrongFor = 0;
  for (let well = 0; Date.now() < end && wrongFor < patience; ) {
    const began = Date.now();
    const wrong = await trouble(domain, version);
    well = wrong ? 0 : well + 1;
    if (well === 5) return null;
    await pause(wrong ? 1500 : 200);
    if (wrong) why = wrong.why;
    if (wrong && !wrong.before) wrongFor += Date.now() - began;
  }
  return why;
}
interface Waits {
  /** Milliseconds. */
  patience: number;
  pause?: (ms: number) => Promise<unknown>;
}
