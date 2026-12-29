type Part = string | false | null | undefined | 0 | 0n;

/** Class names in one string. It only joins: two that say the same thing may not meet on one element
    (`looks` checks that), so a piece that can look different takes a prop for it. */
export const cx = (...parts: Part[]): string => parts.filter(Boolean).join(' ');
