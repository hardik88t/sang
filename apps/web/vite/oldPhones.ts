import type { Plugin } from 'vite';

/**
 * What the oldest WebView we meet doesn't know: Android 14 comes with Chrome 113, and a phone without the Play Store
 * keeps it. The build translates new words of the language, but not new functions: the page would stop at the first one.
 * TypeScript refuses those of the language in our own code; this sees the browser's own and what packages bring along.
 */
const TOO_NEW = [
  /\bURL\.(?:canParse|parse)\(/,
  /\bAbortSignal\.any\(/,
  /\bPromise\.(?:withResolvers|try)\(/,
  /\b(?:Map|Object)\.groupBy\(/,
  /\bArray\.fromAsync\(/,
  /\bRegExp\.escape\(/,
  /\.(?:values|keys|entries)\(\)\.(?:map|filter|toArray|some|every|find|reduce|take|drop|flatMap|forEach)\(/,
];

/** Stops the build at a function that older Android phones don't have. */
export function oldPhones(): Plugin {
  return {
    name: 'old-phones',
    apply: 'build',
    generateBundle(_options, bundle) {
      const found = Object.values(bundle).flatMap((file) =>
        file.type === 'chunk'
          ? TOO_NEW.flatMap((name) => file.code.match(name)?.[0] ?? []).map((name) => `${name}…) in ${file.fileName}`)
          : [],
      );
      if (found.length) throw new Error(`Older Android phones don't have ${found.join(', ')}: see vite/oldPhones.ts`);
    },
  };
}
