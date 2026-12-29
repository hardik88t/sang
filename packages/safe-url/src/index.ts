// Links people paste are opened by our own machines. This is the one place that says which of them
// may be: public https sites, and nothing that could reach a private network or carry a name and
// password.
import { isPublicAddress } from './address.ts';

export { isPublicAddress, parseV6 } from './address.ts';

// The page, the Worker and Node all have it; this package takes no types from any of them.
declare const URL: {
  new (
    link: string,
    from?: string,
  ): Record<'href' | 'protocol' | 'hostname' | 'port' | 'username' | 'password', string>;
  canParse(link: string, from?: string): boolean;
};

export type LinkProblem = 'not_a_link' | 'not_https' | 'has_login' | 'odd_port' | 'not_public';
/** `link`: written out in full, in the one way a link is written. */
export type CheckedLink = { ok: true; link: string } | { ok: false; why: LinkProblem };

export interface LinkOptions {
  /** Development only: also take http and this machine's own addresses, for films served by a test. */
  local?: boolean;
}

export const MAX_LINK = 4096;
/** How many times a link may send us on before we give up. */
export const MAX_REDIRECTS = 5;

// Names that only mean something inside a network, or nothing at all.
const PRIVATE_ENDINGS = new Set(
  'arpa corp home internal intranet invalid lan local localhost onion private'.split(' '),
);

const no = (why: LinkProblem): CheckedLink => ({ ok: false, why });

/** May Sang open this link? Ask again for every redirect (`checkRedirect`). */
export function checkLink(text: string, options: LinkOptions = {}): CheckedLink {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > MAX_LINK || !URL.canParse(trimmed)) return no('not_a_link');
  const url = new URL(trimmed);
  if (options.local && (url.protocol === 'http:' || url.protocol === 'https:')) return { ok: true, link: url.href };
  if (url.protocol !== 'https:') return no(url.protocol === 'http:' ? 'not_https' : 'not_a_link');
  if (url.username || url.password) return no('has_login');
  // The ports below 1024 belong to other services (mail, files, databases): a film is never there.
  if (url.port && Number(url.port) < 1024) return no('odd_port');
  return isPublicHost(url.hostname) ? { ok: true, link: url.href } : no('not_public');
}

/** Where a redirect leads, checked like the first link. `location` may be relative. */
export function checkRedirect(from: string, location: string, options: LinkOptions = {}): CheckedLink {
  return URL.canParse(location, from) ? checkLink(new URL(location, from).href, options) : no('not_a_link');
}

/**
 * A host name that can be on the public internet. Bare addresses are refused even when they're
 * public: no film site uses one, and they're how people look around. `URL` has already turned every
 * other way to write an address (0x7f.1, 2130706433) into this one.
 */
export function isPublicHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') || /^\d+(\.\d+){3}$/.test(host)) return false;
  const labels = host.split('.');
  return labels.length > 1 && labels.every(Boolean) && !PRIVATE_ENDINGS.has(labels.at(-1) ?? '');
}

/** The addresses a name led to, when every one of them is public; else null. Connect to one of these. */
export function publicAddresses(found: readonly string[]): readonly string[] | null {
  return found.length > 0 && found.every(isPublicAddress) ? found : null;
}
