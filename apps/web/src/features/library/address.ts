import type { LibrarySort, LibraryTab, LibraryView } from '@/screens/library/Library.tsx';

// What the Library's addresses say. The router reads these first, so nothing else is loaded for it.

const oneOf = <T extends string>(value: unknown, all: readonly T[]): T =>
  all.find((one) => one === value) ?? (all[0] as T);
/** Whatever is in the address, as a page there is. */
export const readView = (search: Record<string, unknown>): LibraryView => ({
  tab: oneOf<LibraryTab>(search.tab, ['playlists', 'videos', 'history', 'shared']),
  sort: oneOf<LibrarySort>(search.sort, ['new', 'az', 'za']),
  level: oneOf(search.level, ['any', 'private', 'unlisted', 'public']),
  loose: search.loose === true,
  q: String(search.q ?? '').slice(0, 100),
});

/** Apps put the link wherever they like: Android's own share has it in the text, others in the address. */
export const readShared = (search: Record<string, unknown>): { text: string } => ({
  text: [search.url, search.text, search.title].filter((part) => typeof part === 'string').join('\n'),
});
