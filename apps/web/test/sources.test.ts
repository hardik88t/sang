import { expect, it } from 'vitest';
import { googlesMidnight } from '../src/screens/admin/Sources.tsx';

it('Google counts anew at midnight in California, in winter and in summer', () => {
  const at = (iso: string) => new Date(googlesMidnight(Date.parse(iso))).toISOString();
  expect(at('2026-12-29T18:00:42Z')).toBe('2026-12-30T08:00:00.000Z');
  expect(at('2026-12-30T07:59:59Z')).toBe('2026-12-30T08:00:00.000Z');
  expect(at('2026-12-30T08:00:00Z')).toBe('2026-12-31T08:00:00.000Z');
  expect(at('2026-07-01T12:30:00Z')).toBe('2026-07-02T07:00:00.000Z');
});
