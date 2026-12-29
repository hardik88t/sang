// The session cookie. `__Host-` makes the browser refuse it from any other site,
// also from one that shares our parent domain, so nobody can plant a session here.
const NAME = '__Host-sang';
const LOCAL_NAME = 'sang';

// Browsers keep a cookie 400 days at most. The server decides when a session
// ends, so the cookie only has to outlive the longest one.
const MAX_AGE = 370 * 24 * 60 * 60;

// `__Host-` needs https. Development on this machine or in the house has none.
const isLocal = (url: URL): boolean =>
  url.protocol === 'http:' && /^(localhost|127\.|10\.|192\.168\.|\[::1\])/.test(url.hostname);

export function readCookie(req: Request): string | null {
  const name = isLocal(new URL(req.url)) ? LOCAL_NAME : NAME;
  for (const part of (req.headers.get('Cookie') ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim() || null;
  }
  return null;
}

const build = (url: URL, value: string, age: number): string => {
  const rest = `Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax`;
  return isLocal(url) ? `${LOCAL_NAME}=${value}; ${rest}` : `${NAME}=${value}; ${rest}; Secure`;
};
export const sessionCookie = (url: URL, word: string): string => build(url, word, MAX_AGE);
export const noCookie = (url: URL): string => build(url, '', 0);
