import { type CheckedLink, checkLink, checkRedirect, MAX_REDIRECTS } from '@sang/safe-url';
import { Fail } from './failure.ts';
import type { Fetch } from './ports.ts';

const linkIn = (checked: CheckedLink): string => {
  if (checked.ok) return checked.link;
  throw checked.why === 'not_https' ? new Fail('not_https') : new Fail('link_gone', `Not to be opened: ${checked.why}`);
};

/** The link, when it's one Sang may open. `anywhere`: only on someone's own computer, or in tests. */
export const webAddress = (link: string, anywhere = false): string => linkIn(checkLink(link, { local: anywhere }));

const SENDS_ON = new Set([301, 302, 303, 307, 308]);

/** Opens a link. Where it sends us on to is opened only when that's a place Sang may open too. `url`: where it ended. */
export async function openLink(
  fetch: Fetch,
  link: string,
  { anywhere = false, ...init }: Omit<NonNullable<Parameters<Fetch>[1]>, 'redirect'> & { anywhere?: boolean } = {},
): Promise<{ res: Response; url: string }> {
  let url = webAddress(link, anywhere);
  for (let sent = 0; ; sent++) {
    const res = await fetch(url, { ...init, redirect: 'manual' });
    const to = SENDS_ON.has(res.status) ? res.headers.get('Location') : null;
    if (to === null) return { res, url };
    res.body?.cancel().catch(() => {});
    if (sent === MAX_REDIRECTS) throw new Fail('link_gone', 'It keeps sending us on');
    url = linkIn(checkRedirect(url, to, { local: anywhere }));
  }
}
