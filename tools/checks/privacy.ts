// The repository is public. This knows what may never be in it: a home folder, a machine's name, an
// address, a key, an account's id, a film. gitleaks looks for keys as well, in the whole history;
// this looks for what gitleaks doesn't know.

const PLACEHOLDER = /^(example|user|you|me|name|runner|node|<.*)$/i;

const SECRETS: { what: string; found: RegExp; fine?: (match: RegExpMatchArray) => boolean }[] = [
  {
    what: 'a home folder',
    found: /(?:\/home\/|\/Users\/|C:\\Users\\)([\w.<-]+)/g,
    // `screens/home/Home.tsx` is a file of ours: nobody's folder ends in .tsx.
    fine: ([, name]) => PLACEHOLDER.test(name ?? '') || /\.tsx?$/.test(name ?? ''),
  },
  { what: 'a tailnet name', found: /([\w<>-]+)\.ts\.net\b/g, fine: ([, name]) => PLACEHOLDER.test(name ?? '') },
  {
    what: 'a tailnet address',
    found: /\b100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/g,
    // The two ends of the range, which code that knows it has to name.
    fine: ([address]) => /^100\.(64\.0\.[01]|127\.255\.255)$/.test(address),
  },
  {
    what: 'an email address',
    found: /[\w.+-]+@([\w-]+(?:\.[\w-]+)*\.[a-z]{2,})\b/gi,
    fine: ([all, host]) =>
      /^(noreply|git)@/.test(all) ||
      /(^|\.)(example(\.(com|org))?|test|invalid|noreply\.github\.com)$/.test(host ?? ''),
  },
  { what: 'a Google key', found: /AIza[\w-]{30,}/g },
  { what: 'a private key', found: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  {
    what: 'a Cloudflare id',
    found:
      /(?:account|zone|database)_?id["']?\s*[:=]\s*["']?([0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/gi,
    fine: ([, id]) => /^[0-]+$/.test(id ?? ''),
  },
];

const NEVER =
  /(^|\/)\.env(\.(?!schema$|example$)[\w.]+)?$|\.log$|\.(mp4|mkv|webm|mov|m4v|avi|zip|apk|jks|keystore|p12|pem)$|(^|\/)settings\.local\.json$/i;

/** What a file gives away: its line and what it is, never the thing itself, since runs are public too. */
export function givesAway(text: string): { line: number; what: string }[] {
  return text
    .split('\n')
    .flatMap((line, i) =>
      SECRETS.flatMap(({ what, found, fine }) =>
        [...line.matchAll(found)].some((match) => !fine?.(match)) ? [{ line: i + 1, what }] : [],
      ),
    );
}

export const neverHere = (file: string): boolean => NEVER.test(file);
