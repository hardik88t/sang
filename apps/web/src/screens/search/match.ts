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

/** A link to somewhere in this Sang, as an address: a friend's room or playlist, an invite. */
export function ownLink(text: string, origin: string): string | null {
  if (!URL.canParse(text.trim())) return null;
  const url = new URL(text.trim());
  if (url.origin !== origin || !/^\/(r|l|invite|signin|playlist|video)\//.test(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}
