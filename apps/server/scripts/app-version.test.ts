import { expect, it } from 'vitest';
import { assetLinks, fingerprint, nextCode, versionOf } from './app-version.ts';

it('gives every release a higher number', () => {
  expect(nextCode('20261231', null)).toBe(2026123101);
  expect(nextCode('20261231', 2026123101)).toBe(2026123102);
  expect(nextCode('20270101', 2026123102)).toBe(2027010101);
  // A clock that runs behind doesn't give a lower one.
  expect(nextCode('20261230', 2026123102)).toBe(2026123103);
  expect(() => nextCode('2026-12-31', null)).toThrow();
  // Android's largest number.
  expect(nextCode('20991231', null)).toBeLessThan(2_100_000_000);
});

it('names it like the site names its versions', () => {
  expect(versionOf(2026123102)).toBe('2026.12.31.2');
  expect(versionOf(2027010112)).toBe('2027.01.01.12');
});

it('writes a fingerprint the way Android wants it', () => {
  const plain = 'ab'.repeat(32);
  const wanted = Array(32).fill('AB').join(':');
  expect(fingerprint(plain)).toBe(wanted);
  expect(fingerprint(`${wanted}\n`)).toBe(wanted);
  expect(() => fingerprint('ab')).toThrow();
  expect(assetLinks(plain)[0]?.target).toMatchObject({
    package_name: 'app.sang.watch',
    sha256_cert_fingerprints: [wanted],
  });
});
