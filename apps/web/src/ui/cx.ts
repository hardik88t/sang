import { type ClassNameValue, extendTailwindMerge } from 'tailwind-merge';

// Our text sizes aren't Tailwind's own, so it has to be told that text-label is a size and not a colour.
const merge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['display', 'title', 'heading', 'body', 'label', 'small', 'micro'],
      radius: ['chip', 'field', 'film', 'sheet', 'emblem', 'full'],
    },
  },
});

/** Class names in one string; a later one wins over an earlier one that says the same thing. */
export const cx = (...parts: ClassNameValue[]): string => merge(...parts);
