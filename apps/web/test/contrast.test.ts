import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Reads the colours people get, so a changed token can't quietly become unreadable.
const css = readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8');
function theme(name: 'dark' | 'light'): Record<string, string> {
  const at = css.indexOf(`[data-theme="${name}"] {`);
  const block = css.slice(at, css.indexOf('}', at));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
}
const light = (hex: string) => {
  const part = (i: number) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const WORDS = ['text', 'muted', 'faint', 'accent-text', 'live', 'link', 'ok', 'bad', 'warn'];
const BEHIND = ['bg', 'surface', 'raised'];

describe.each(['dark', 'light'] as const)('%s', (name) => {
  const t = theme(name);
  const get = (key: string) => {
    const hex = t[key];
    if (!hex) throw new Error(`no --${key}`);
    return hex;
  };
  it.each(WORDS.flatMap((w) => BEHIND.map((b) => [w, b] as const)))('%s can be read on %s', (word, behind) => {
    expect(ratio(get(word), get(behind))).toBeGreaterThanOrEqual(4.5);
  });
  it('text can be read where it is pressed, and on marigold', () => {
    expect(ratio(get('text'), get('pressed'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(get('on-accent'), get('accent'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(get('on-accent'), get('accent-press'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio('#ffffff', get('live-fill'))).toBeGreaterThanOrEqual(4.5);
  });
  it('the edge of a box to type in can be seen', () => {
    for (const b of ['bg', 'surface']) expect(ratio(get('edge'), get(b))).toBeGreaterThanOrEqual(3);
  });
});
