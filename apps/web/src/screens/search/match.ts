const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Every word typed is somewhere in it, in any order; accents and capitals don't matter. */
export function matcher(q: string): (...texts: (string | null | undefined)[]) => boolean {
  const words = plain(q).split(/\s+/).filter(Boolean);
  return (...texts) => {
    const all = plain(texts.filter(Boolean).join(' '));
    return words.every((word) => all.includes(word));
  };
}

// Not `URL.canParse`: Chrome before 120 doesn't have it.
function asUrl(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/** The link in a text that has more around it. */
export const linkIn = (text: string): string | null => /https?:\/\/[^\s"'<>]+/i.exec(text)?.[0] ?? null;

/** What another app shared: the link, wherever that app put it, or else the words. */
export function shared({ title = '', text = '', url = '' }: { title?: string; text?: string; url?: string }): string {
  return linkIn(url) ?? linkIn(text) ?? linkIn(title) ?? (text || title).trim();
}

/** A link to somewhere in this Sang, as an address: a friend's room or playlist, an invite. */
export function ownLink(text: string, origin: string): string | null {
  const url = asUrl(text.trim());
  if (!url) return null;
  const place = /^\/(r|l|playlist|video)\/./.test(url.pathname);
  // Their word is after the #, so it never reaches a server's log.
  const word = /^\/(invite|signin)$/.test(url.pathname) && url.hash.length > 1;
  if (url.origin !== origin || !(place || word)) return null;
  return url.pathname + url.search + url.hash;
}
