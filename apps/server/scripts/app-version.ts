// What the Android app's releases are called, and what the site says about the newest one.

/** The same fields as `Latest` in android/core. A phone with an old app reads this, so only ever add to it. */
export interface Latest {
  code: number;
  version: string;
  /** Apps older than this can't use the site any more, and ask to be updated. */
  minCode: number;
  bytes: number;
  sha256: string;
  url: string;
}

/** What the site gives out now, or null when there is no app yet. */
export async function newest(site: string): Promise<Latest | null> {
  const answer = await fetch(`${site}/app/latest.json`, { signal: AbortSignal.timeout(20_000) });
  if (answer.status === 404) return null;
  // Not knowing the last number could give a lower one, which phones refuse.
  if (!answer.ok) throw new Error(`The site answered ${answer.status} when asked for the newest app`);
  return (await answer.json()) as Latest;
}

/** The day and a number: 2026123102 is the second release of 31 December 2026. Android only takes a higher one. */
export function nextCode(day: string, last: number | null): number {
  if (!/^20\d{6}$/.test(day)) throw new Error(`Not a day: ${day}`);
  return Math.max(Number(day) * 100 + 1, (last ?? 0) + 1);
}

export function versionOf(code: number): string {
  const text = String(code);
  return [text.slice(0, 4), text.slice(4, 6), text.slice(6, 8), Number(text.slice(8))].join('.');
}

/** `AA:BB:…`, as Android and assetlinks.json write a key's fingerprint. */
export function fingerprint(text: string): string {
  const hex = text.replaceAll(/[^0-9a-f]/gi, '').toUpperCase();
  if (hex.length !== 64) throw new Error('That is not a SHA-256 fingerprint');
  return hex.match(/../g)?.join(':') ?? '';
}

/** Lets Android open links to the site in the app. */
export const assetLinks = (print: string) => [
  {
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: 'app.sang.watch',
      sha256_cert_fingerprints: [fingerprint(print)],
    },
  },
];
