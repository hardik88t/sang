import { describe, expect, it } from 'vitest';
import { contentPolicy, pageHeaders } from '../src/core/headers.ts';

const url = 'https://sang.test/r/room';
const chrome = 'Mozilla/5.0 Chrome/140.0';
const from = (headers: Record<string, string>, to = url) => new Request(to, { headers });
const browser = from({ 'user-agent': chrome, cookie: 'sang=x; not-sang-app=1' });
const app = from({ 'user-agent': `${chrome} SangApp/12` });
const appsWorker = from({ 'user-agent': chrome, cookie: 'sang=x; sang-app=12' });
const part = (policy: string, name: string) =>
  policy
    .split('; ')
    .find((p) => p.startsWith(`${name} `))
    ?.split(' ')
    .slice(1);

describe('what a page may load', () => {
  const policy = contentPolicy(browser);

  it('is nothing unless it is named', () => expect(part(policy, 'default-src')).toEqual(["'none'"]));
  it('is never a script written into the page but our own, or one from anywhere', () => {
    const scripts = part(policy, 'script-src') ?? [];
    for (const open of ["'unsafe-inline'", "'unsafe-eval'", 'https:', 'data:', 'blob:'])
      expect(scripts).not.toContain(open);
    expect(scripts.filter((s) => s.startsWith("'sha256-"))).toHaveLength(1);
    for (const from of scripts.filter((s) => s.startsWith('http')))
      expect(new URL(from).pathname.length).toBeGreaterThan(5);
  });
  it('can’t be shown inside another site', () => expect(part(policy, 'frame-ancestors')).toEqual(["'none'"]));
  it('has its own socket', () => {
    expect(part(policy, 'connect-src')).toContain('wss://sang.test');
    expect(part(contentPolicy(from({}, 'http://localhost:5173/')), 'connect-src')).toContain('ws://localhost:5173');
  });
  it('reaches into this device only in the app', () => {
    expect(policy).not.toContain('127.0.0.1');
    for (const request of [app, appsWorker]) {
      for (const what of ['media-src', 'connect-src'])
        expect(part(contentPolicy(request), what)).toContain('http://127.0.0.1:*');
      expect(part(contentPolicy(request), 'script-src')?.join()).not.toContain('127.0.0.1');
    }
  });
});

it('are headers a server can send', () => {
  const headers = new Headers(pageHeaders(app));
  expect(headers.get('referrer-policy')).toBe('strict-origin');
  expect(headers.get('permissions-policy')).toContain('geolocation=()');
});
