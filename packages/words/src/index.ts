// What Sang says to people, in the language they read. The English stands in the code, and is the key to the other
// languages: `t('Play')`. TypeScript refuses a text that has no Gujarati, so none is ever left half translated.
//
// Two kinds of text:
// - `t(…)`: what the page itself says. Only while it draws or does something, never when a file loads: the words come
//   just before the first drawing. A text that stands outside a function is a `Phrase`, and `t` is where it's drawn.
// - `heard(…)`: what the server, the room or a package says. It's sent and kept in English, since a room says one thing
//   to people of many languages; each page says it in its own. Whoever writes such a text gives it the type `Said`.
import type { Heard, Page } from './gu/index.ts';

/** The languages Sang speaks, as an address of a language names them. */
export const LANGUAGES = ['en', 'gu'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Everything the page can say: `{name}` is a hole for something it gets with it. */
export type Word = keyof Page;
/** What stands in a text's holes. */
export type Hole<T extends string> = T extends `${string}{${infer Name}}${infer Rest}` ? Name | Hole<Rest> : never;
type With<T extends string, Value> = [Hole<T>] extends [never] ? [] : [Record<Hole<T>, Value>];
/** A text without holes: for lists of them outside a function, and for what a piece of the page takes to say itself. */
export type Phrase = { [T in Word]: [Hole<T>] extends [never] ? T : never }[Word];
/** Something to count, which has a text for one and for more: `film`, `films`. */
export type Countable = { [T in Phrase]: `${T}s` extends Phrase ? T : never }[Phrase];

/** A sentence of the server or the room, holes and all: `You have ${MOST} rooms already`. */
export type Said = Filled<keyof Heard>;
type Filled<T extends string> = T extends `${infer Before}{${string}}${infer Rest}`
  ? `${Before}${string}${Filled<Rest>}`
  : T;

let spoken = 'en';
let page: Partial<Record<string, string>> = {};
let others: Partial<Record<string, string>> = {};
let patterns: Pattern[] | null = null;

/** Brings the words of a language, `gu` or `gu-IN`. English is here already, and stays when nothing comes. */
export async function speak(language: string): Promise<void> {
  const words = language.startsWith('gu') ? await import('./gu/index.ts') : { page: {}, heard: {} };
  spoken = language;
  page = words.page;
  others = words.heard;
  patterns = null;
}

/** For dates, times and the names of languages, so they come in the language of the texts around them. */
export const locale = () => spoken;

/** What the page says: `t('Play')`, `t('Close {name}?', { name })`. */
export function t<const T extends Word>(text: T, ...[holes]: With<T, string | number>): string {
  const said = page[text] ?? text;
  return holes ? fill(said, holes) : said;
}

/** The same in pieces, for a text with something else than text in it: a name in bold, a link. */
export function pieces<const T extends Word, Value>(
  text: T,
  holes: Record<Hole<T>, Value>,
): (string | Value | undefined)[] {
  // Every second one is the name of a hole.
  return (page[text] ?? text).split(/\{(\w+)\}/).map((part, n) => (n % 2 ? holes[part as Hole<T>] : part));
}

/** What the server, the room or a package said, in the page's language. What we have no words for stays as it is. */
export function heard(text: string): string {
  const whole = others[text];
  if (whole) return whole;
  patterns ??= patternsOf(others);
  for (const { says, reads } of patterns) {
    const found = says.exec(text);
    if (found) return fill(reads, translated(found.groups ?? {}));
  }
  return text;
}

/** A sentence can hold another one: why a film didn't open, how many videos went in. */
const translated = ({ why, videos, ...rest }: Record<string, string>) => ({
  ...rest,
  ...(why && { why: heard(why) }),
  ...(videos && { videos: heard(videos) }),
});

const fill = (text: string, holes: Readonly<Record<string, string | number>>) =>
  text.replace(/\{(\w+)\}/g, (hole, name: string) => String(holes[name] ?? hole));

interface Pattern {
  says: RegExp;
  reads: string;
}

/** Holes that no space can be in: a film called "The night Mira left" doesn't make anyone leave. */
const ONE_WORD: ReadonlySet<string> = new Set(['who', 'whom', 'system']);

/** The sentences with holes, to know them again once they're filled. The one with the most words of its own comes first. */
function patternsOf(all: Partial<Record<string, string>>): Pattern[] {
  const own = (text: string) => text.replace(/\{\w+\}/g, '').length;
  return Object.entries(all)
    .filter(([text]) => text.includes('{'))
    .sort(([a], [b]) => own(b) - own(a))
    .map(([text, reads = text]) => {
      const parts = text.split(/\{(\w+)\}/).map((part, n) => {
        if (n % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return `(?<${part}>${ONE_WORD.has(part) ? '\\S+' : '.+'})`;
      });
      return { says: new RegExp(`^${parts.join('')}$`, 's'), reads };
    });
}
